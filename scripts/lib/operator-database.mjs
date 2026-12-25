import { existsSync, readFileSync, readdirSync } from "node:fs";
import { parseEnv } from "node:util";
import postgres from "postgres";
import { readLocalSupabaseStatus } from "./local-supabase.mjs";
import { applicationTables } from "./schema-contract.mjs";
import { loopback } from "../../lib/supabase/project-target.mjs";

export class SetupError extends Error {}

// Keep the operator's database password entirely outside the Next environment.
export function hostedConnection(raw, ref) {
  const url = raw && URL.parse(raw);
  if (!url || !/^[a-z0-9]{20}$/u.test(ref) ||
      !["postgres:", "postgresql:"].includes(url.protocol) || !url.password ||
      (url.port && url.port !== "5432") || url.pathname !== "/postgres" ||
      url.hash || url.search) {
    throw new SetupError("Use a direct or session pooler Postgres URL on port 5432, database postgres, without query parameters.");
  }
  const direct = url.hostname === "db." + ref + ".supabase.co" && url.username === "postgres";
  const pooler = /^[a-z0-9-]+\.pooler\.supabase\.com$/u.test(url.hostname) &&
    url.username === "postgres." + ref;
  if (!direct && !pooler) throw new SetupError("The setup database does not match the configured Supabase project.");
  return url.href;
}

export function operatorDatabase({ url }) {
  const options = { max: 1, prepare: false, connect_timeout: 12, idle_timeout: 10, onnotice() {} };
  if (loopback(new URL(url).hostname)) {
    let local;
    try {
      local = readLocalSupabaseStatus(process.env.OFFLINE_MEDIA_SUPABASE_WORKDIR);
    } catch {
      throw new SetupError("Run pnpm db:start first. Cannot identify local Supabase.");
    }
    if (new URL(local.API_URL).origin !== url ||
        local.SERVICE_ROLE_KEY !== process.env.SUPABASE_SERVICE_ROLE_KEY ||
        local.PUBLISHABLE_KEY !== process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) {
      throw new SetupError("The app and local CLI project must use the same URL and keys. Check .env.local.");
    }
    return postgres(local.DB_URL, { ...options, ssl: false });
  }
  const setup = existsSync(".env.setup") ? parseEnv(readFileSync(".env.setup", "utf8")) : {};
  const raw = process.env.CHOIRSPACE_SETUP_DATABASE_URL ?? setup.CHOIRSPACE_SETUP_DATABASE_URL;
  const ca = process.env.CHOIRSPACE_DB_CA_FILE ?? setup.CHOIRSPACE_DB_CA_FILE;
  if (!raw) throw new SetupError("Set CHOIRSPACE_SETUP_DATABASE_URL in private .env.setup on your workstation only.");
  return postgres(hostedConnection(raw, process.env.EXPECTED_SUPABASE_PROJECT_REF), {
    ...options, ssl: { rejectUnauthorized: true, ...(ca ? { ca: readFileSync(ca, "utf8") } : {}) },
  });
}

export async function verifyInstall(sql, { empty = false } = {}) {
  const versions = readdirSync("supabase/migrations").filter((file) => /^\d+_.+\.sql$/u.test(file))
    .map((file) => file.split("_", 1)[0]).sort();
  const [{ migrated }] = await sql`select to_regclass('supabase_migrations.schema_migrations') is not null as migrated`;
  if (!migrated || !versions.length) throw new SetupError("No migration history. Initialize the database before setup.");
  const history = await sql`select version from supabase_migrations.schema_migrations order by version`;
  if (history.length !== versions.length || history.some(({ version }, i) => version !== versions[i])) {
    throw new SetupError("Migration history differs from this release. Check the target and apply pending migrations.");
  }
  const [inventory] = await sql`
    select count(*)::int as tables, bool_and(relrowsecurity) as protected,
           count(*) filter (where n.nspname || '.' || c.relname in
             (select jsonb_array_elements_text(${JSON.stringify(applicationTables)}::text::jsonb)))::int as required,
           count(*) filter (where has_table_privilege('anon', c.oid, 'select,insert,update,delete'))::int as exposed
    from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname in ('public','private') and c.relkind in ('r','p')
  `;
  if (inventory.required !== applicationTables.length || !inventory.protected || inventory.exposed) {
    throw new SetupError("Missing application tables, RLS or unexpected anonymous privileges. Review database permissions.");
  }
  const expected = JSON.parse(readFileSync("supabase/tests/db_advisor_allowlist.json", "utf8"))
    .authenticatedSecurityDefinerFunctions;
  const [security] = await sql`
    with allowed as (
      select pg_catalog.to_regprocedure(signature)::oid as id
      from pg_catalog.jsonb_array_elements_text(${JSON.stringify(expected)}::text::jsonb) as item(signature)
    ), actual as (
      select oid as id from pg_catalog.pg_proc
      where pronamespace in ('public'::regnamespace,'private'::regnamespace)
        and prokind in ('f','p') and prosecdef
        and pg_catalog.has_function_privilege('authenticated',oid,'execute')
    )
    select (select count(*)::int from actual) as functions,
      not exists(select from allowed full join actual using(id)
        where allowed.id is null or actual.id is null) as matches
  `;
  if (!security.matches || !expected.length || security.functions !== expected.length) {
    throw new SetupError("Authenticated privileged functions differ from the reviewed allowlist. Inspect grants and migrations.");
  }
  const [flags] = await sql`
    select
      (select count(*)=1 from public.choir c join public.organization_settings s using(id)
        where c.id='00000000-0000-0000-0000-000000000001' and c.slug='choirspace'
        and c.status='active' and s.is_active and c.name=s.organization_name) as choir,
      (select count(*)=3 from storage.buckets where
        (id='choir-files' and not public and file_size_limit=52428800 and
         allowed_mime_types @> array['application/pdf','audio/mpeg','application/vnd.recordare.musicxml+xml']) or
        (id='concert-recordings' and not public and file_size_limit=104857600 and
         allowed_mime_types @> array['audio/mpeg','video/mp4']) or
        (id='organization-branding' and public and file_size_limit=2097152 and
         allowed_mime_types @> array['image/webp'])) as buckets,
      (select count(*)=9 and bool_and(rolbypassrls and not rolcanlogin and not rolsuper
        and not rolcreaterole and not rolcreatedb and not rolreplication
        and not pg_has_role('anon', oid, 'MEMBER') and not pg_has_role('authenticated', oid, 'MEMBER')
        and not pg_has_role('service_role', oid, 'MEMBER'))
        from pg_roles where rolname in ('choirspace_identity_owner', 'phase1a_compatibility_owner',
          'phase3_activity_owner', 'phase3_authorization_owner', 'phase3_background_owner',
          'phase3_control_plane_owner', 'phase3_storage_owner', 'phase6_5h1_ensemble_management_owner',
          'phase6_settings_owner')) as roles,
      (has_schema_privilege('phase3_storage_owner','storage','USAGE') and
       has_table_privilege('phase3_storage_owner','storage.objects','SELECT') and
       (select relrowsecurity from pg_class where oid='storage.objects'::regclass)) as storage,
      (select count(*)=6 and bool_and(policyname in ('Read authorized exact Storage objects','Batch 8 delete managed objects',
        'Batch 8 delete organization branding objects','Batch 8 insert organization branding objects',
        'Batch 8 insert reserved managed objects','Batch 8 manage organization branding objects'))
        from pg_policies where schemaname='storage' and tablename='objects') as policies,
      (select count(*)=3 from cron.job where active and jobname in
        ('cleanup-member-resource-activity','reconcile-orphaned-auth-identities','practice-assignment-retention-cleanup')) as jobs,
      (select count(*)=5 from pg_trigger where tgrelid='auth.users'::regclass
        and tgenabled in ('O','A') and tgname in ('auth_users_complete_password_setup','auth_users_mark_password_setup',
          'auth_users_reject_deletion_pending_email_change','auth_users_serialize_relationship_email_change','on_auth_user_created')) as auth,
      (select count(*)=3 from pg_trigger where tgrelid='public.organization_memberships'::regclass
        and tgenabled in ('O','A') and tgname in ('organization_memberships_sync_profile',
          'organization_memberships_require_active_owner','organization_memberships_require_password_setup')) as membership,
      (not has_table_privilege('authenticated','public.organization_memberships','insert,update,delete')
        and not has_table_privilege('service_role','public.organization_memberships','insert,update,delete')
        and has_column_privilege('service_role','public.organization_settings','organization_name','select')
        and not exists(select from pg_proc where pronamespace in ('public'::regnamespace,'private'::regnamespace)
          and (has_function_privilege('anon',oid,'execute') or
            (prosecdef and not coalesce(proconfig,'{}') @> array['search_path=""'])))) as permissions
  `;
  for (const [area, valid] of Object.entries(flags)) {
    if (!valid) throw new SetupError("Installation check failed for " + area + ". Review migrations and provider settings.");
  }
  if (empty) {
    const [state] = await sql`select not exists(select from auth.users) and not exists(select from storage.objects)
      and not exists(select from public.organization_memberships) and not exists(select from public.profiles)
      and not exists(select from public.choir_invitations) and not exists(select from public.ensembles)
      and not exists(select from public.pieces) and not exists(select from public.voice_groups)
      and not exists(select from public.piece_files) and not exists(select from public.projects)
      and not exists(select from public.rehearsals) and not exists(select from public.calendar_events)
      and not exists(select from public.practice_assignments) and not exists(select from public.recordings)
      and not exists(select from public.learning_resources) and not exists(select from private.storage_object_bindings) as empty`;
    if (!state.empty) throw new SetupError("This installation already contains accounts, content or choir setup data.");
  }
  return { tables: inventory.tables, migrations: versions.length, authenticatedDefiners: security.functions };
}

export function explainFailure(error) {
  if (error instanceof SetupError) return error.message;
  if (error?.code === "42P01" || error?.code === "42883") return "The schema is incomplete. Check your project and run migrations.";
  if (error?.code === "42501") return "Insufficient database privileges. Use the operator connection for this project.";
  if (error?.code === "55P03") return "Another setup is running. Wait for it to finish, then check owner status.";
  return "Could not complete the database operation. Check the target, TLS certificate, connection and migration history.";
}
