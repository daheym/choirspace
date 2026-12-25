import { build } from "esbuild";
import { parseArgs } from "node:util";
import { loopback } from "../../lib/supabase/project-target.mjs";
import { SetupError, verifyInstall } from "./operator-database.mjs";

export function ownerInput(args, config, env = process.env) {
  let values;
  try {
    ({ values } = parseArgs({
      args: args[0] === "--" ? args.slice(1) : args,
      options: { email: { type: "string" }, name: { type: "string" },
        project: { type: "string" }, resend: { type: "boolean" } },
    }));
  } catch {
    throw new SetupError("Use pnpm setup:owner -- --email address --name \"Display name\" [--project ref] [--resend].");
  }
  const email = values.email?.trim().toLowerCase();
  const name = values.name?.trim();
  if (!email || email.length > 254 || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/u.test(email)) {
    throw new SetupError("Provide the intended owner's valid email address with --email.");
  }
  if (!name || name.length > 80 || /[\u0000-\u001f\u007f]/u.test(name)) {
    throw new SetupError("Provide a display name of 1–80 characters with --name.");
  }
  const local = loopback(new URL(config.url).hostname);
  const target = local ? "local" : env.EXPECTED_SUPABASE_PROJECT_REF;
  if ((!local && !values.project) || (values.project && values.project !== target)) {
    throw new SetupError("Confirm the exact Supabase project with --project. Check EXPECTED_SUPABASE_PROJECT_REF.");
  }
  if (local !== loopback(new URL(config.site).hostname) || env.VERCEL_ENV === "preview") {
    throw new SetupError("Use a matching local app and project, or the canonical public URL. Do not set up an owner from a preview.");
  }
  if (env.CHOIRSPACE_WRITE_FREEZE && env.CHOIRSPACE_WRITE_FREEZE !== "0") {
    throw new SetupError("Disable the maintenance freeze before setting up the first owner.");
  }
  return { email, name, resend: Boolean(values.resend) };
}

async function onboarding() {
  // Use the application's own signed recovery intent and delivery client.
  const bundle = await build({
    bundle: true, conditions: ["react-server"], format: "esm", platform: "node",
    entryPoints: ["lib/supabase/privileged-client.ts"], write: false, logLevel: "silent",
  });
  const esm = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
  return {
    create: async (email, name) => {
      const { data, error } = await esm.createAuthAdminClient().auth.admin.createUser({
        email, email_confirm: true,
        // No known initial password. Only Auth administrators can set app_metadata.
        app_metadata: { password_setup_completed: false, choirspace_initial_owner: true },
        user_metadata: { display_name: name },
      });
      if (error || !data?.user || data.user.email?.toLowerCase() !== email) {
        throw new SetupError("Auth did not create the intended user. Check the server key and address, then retry with the same email.");
      }
      return data.user.id;
    },
    deliver: esm.sendOnboardingRecoveryLink,
  };
}

const conflict = "Setup stopped. Existing accounts or membership data cannot be adopted. Check the selected project and use the current owner for administration.";

export async function provisionFirstOwner(sql, config, input, auth) {
  const { email, name, resend } = input;
  const gateway = auth ?? await onboarding();
  const result = await sql.begin(async (tx) => {
    await tx`set local lock_timeout = '5s'`;
    await tx`select pg_advisory_xact_lock(hashtextextended('choirspace:initial-owner', 0))`;
    await verifyInstall(tx);
    // Keep an incomplete Auth creation recoverable without accepting accounts
    // created through sign-up, dashboard invites or editable user metadata.
    const members = await tx`select user_id, role, status, account_setup_status, onboarding_method,
      email_normalized from public.organization_memberships order by id limit 2`;
    const owner = members[0];
    if (members.length && (members.length !== 1 || owner.role !== 'owner' || owner.status !== 'active'
        || owner.onboarding_method !== 'admin_created' || owner.account_setup_status !== 'setup_required'
        || owner.email_normalized !== email)) {
      throw new SetupError("An owner or other membership already exists. Use sign-in, password recovery or owner settings.");
    }
    const [state] = await tx`select exists(select from public.choir_invitations) as invitations,
      (select count(*)::int from public.profiles) as profiles`;
    if (state.invitations || state.profiles !== members.length) throw new SetupError(conflict);
    let accountId;
    const accounts = await tx`select id from auth.users limit 2`;
    if (!accounts.length && !members.length) {
      accountId = await gateway.create(email, name);
    } else {
      if (accounts.length !== 1) throw new SetupError(conflict);
      accountId = accounts[0].id;
    }
    // A competing setup or Auth change must not let us attach a different
    // account. Never promote an existing regular user, even for a matching email.
    const [account] = await tx`select id from auth.users
      where id=${accountId} and lower(email)=${email} and email_confirmed_at is not null
        and deleted_at is null and is_anonymous is not true and is_sso_user is not true
        and raw_app_meta_data @> '{"choirspace_initial_owner":true,"password_setup_completed":false}'::jsonb
      for update`;
    if (!account || (owner && owner.user_id !== account.id)) throw new SetupError(conflict);
    await tx`lock table public.organization_memberships in share row exclusive mode`;
    if (!owner) {
      const [current] = await tx`select exists(select from public.organization_memberships) as present`;
      if (current.present) throw new SetupError(conflict);
      await tx`insert into public.organization_memberships
        (id, user_id, email_normalized, display_name, role, status, approved_at, onboarding_method, account_setup_status)
        values (gen_random_uuid(), ${account.id}, ${email}, ${name}, 'owner', 'active', now(), 'admin_created', 'setup_required')`;
    }
    const [linked] = await tx`select 1 from public.organization_memberships m
      join public.profiles p on p.membership_id=m.id and p.id=m.user_id
      where m.user_id=${account.id} and m.role='owner' and m.status='active'
        and m.account_setup_status='setup_required' and p.role='admin' and p.status='active'
        and p.account_setup_status=m.account_setup_status`;
    if (!linked) throw new SetupError("Membership and profile are inconsistent. Verify the migration before retrying with the same email.");
    return owner ? "pending" : "created";
  });

  // Deliver only after the profile and deferred owner checks have committed.
  if (result === "pending" && !resend) return "pending";
  try {
    await gateway.deliver({ email, redirectTo: new URL("/auth/recovery-redirect", config.site).href });
  } catch {
    throw new SetupError("Owner setup is pending. Check SMTP, rate limits and recovery redirects. Retry the same command with --resend after the cooldown.");
  }
  return result === "pending" ? "resent" : "sent";
}
