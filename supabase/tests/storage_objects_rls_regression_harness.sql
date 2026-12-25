-- Exact authenticated storage.objects SELECT equivalence and hardening harness.
-- The legacy oracle is the five permissive SELECT-policy predicates as they
-- existed at migration 20260830160200. Every fixture mutation rolls back.

\set ON_ERROR_STOP on
\pset format unaligned
\pset tuples_only on

begin;
set local lock_timeout = '5s';
set local statement_timeout = '180s';
set local role postgres;

do $$
declare
  scopes_oid pg_catalog.oid :=
    'private.current_storage_read_scopes()'::pg_catalog.regprocedure;
  candidate_oid pg_catalog.oid :=
    'private.can_read_storage_object_candidate(text,text,jsonb,jsonb)'
      ::pg_catalog.regprocedure;
begin
  if (select pg_catalog.count(*) from storage.objects) < 100
     or (select pg_catalog.count(*) from public.organization_memberships
         ) < 20 then
    raise exception 'Current synthetic Storage fixture is missing';
  end if;

  if not exists (
    select 1
    from pg_catalog.pg_class as relation
    where relation.oid = 'storage.objects'::pg_catalog.regclass
      and relation.relowner = 'supabase_storage_admin'::pg_catalog.regrole
      and relation.relrowsecurity = true
      and relation.relforcerowsecurity = false
  ) then
    raise exception 'storage.objects ownership or RLS state drifted';
  end if;

  if pg_catalog.to_regprocedure(
       'private.current_user_readable_storage_objects()'
     ) is not null
     or not exists (
    select 1
    from pg_catalog.pg_proc as function_row
    join pg_catalog.pg_roles as owner_role
      on owner_role.oid = function_row.proowner
    where function_row.oid = scopes_oid
      and function_row.proowner = 'phase3_authorization_owner'::pg_catalog.regrole
      and function_row.prosecdef = true
      and function_row.provolatile = 'v'
      and function_row.proretset = true
      and pg_catalog.pg_get_function_result(function_row.oid) =
        'TABLE(scopes jsonb)'
      and function_row.proconfig @> array['search_path=""']::text[]
      and function_row.prosrc not like '%storage.objects%'
      and owner_role.rolcanlogin = false
      and owner_role.rolinherit = false
      and owner_role.rolbypassrls = true
  )
  or not exists (
    select 1
    from pg_catalog.pg_proc as function_row
    where function_row.oid = candidate_oid
      and function_row.proowner = 'phase3_authorization_owner'::pg_catalog.regrole
      and function_row.prosecdef = true
      and function_row.provolatile = 'v'
      and function_row.proretset = false
      and pg_catalog.pg_get_function_result(function_row.oid) = 'boolean'
      and function_row.proconfig @> array['search_path=""']::text[]
      and function_row.prosrc not like '%storage.objects%'
      and function_row.prosrc not like '%can_read_choir_file_storage_object%'
      and function_row.prosrc not like '%can_read_pending_storage_object%'
      and function_row.prosrc not like '%can_read_managed_storage_object%'
  ) then
    raise exception 'Candidate-first Storage helper hardening drifted';
  end if;

  if not pg_catalog.has_function_privilege('authenticated', scopes_oid, 'EXECUTE')
     or not pg_catalog.has_function_privilege('authenticated', candidate_oid, 'EXECUTE')
     or pg_catalog.has_function_privilege('public', scopes_oid, 'EXECUTE')
     or pg_catalog.has_function_privilege('anon', scopes_oid, 'EXECUTE')
     or pg_catalog.has_function_privilege('service_role', scopes_oid, 'EXECUTE')
     or pg_catalog.has_function_privilege('public', candidate_oid, 'EXECUTE')
     or pg_catalog.has_function_privilege('anon', candidate_oid, 'EXECUTE')
     or pg_catalog.has_function_privilege('service_role', candidate_oid, 'EXECUTE')
     or not pg_catalog.has_schema_privilege('authenticated', 'private', 'USAGE')
     or pg_catalog.has_schema_privilege(
       'phase3_authorization_owner', 'private', 'CREATE'
     ) then
    raise exception 'Candidate-first Storage helper ACL or owner hardening drifted';
  end if;

  if (select pg_catalog.count(*)
      from pg_catalog.pg_policy as policy
      where policy.polrelid = 'storage.objects'::pg_catalog.regclass
        and policy.polcmd in ('r', '*')) <> 1
     or not exists (
       select 1
       from pg_catalog.pg_policy as policy
       where policy.polrelid = 'storage.objects'::pg_catalog.regclass
         and policy.polname = 'Read authorized exact Storage objects'
         and policy.polcmd = 'r'
         and policy.polroles =
           array['authenticated'::pg_catalog.regrole::pg_catalog.oid]
         and pg_catalog.pg_get_expr(policy.polqual, policy.polrelid)
           like '%storage.allow_any_operation%'
         and pg_catalog.pg_get_expr(policy.polqual, policy.polrelid)
           like '%SELECT storage.allow_any_operation%'
         and pg_catalog.pg_get_expr(policy.polqual, policy.polrelid)
           like '%can_read_storage_object_candidate%'
         and pg_catalog.pg_get_expr(policy.polqual, policy.polrelid)
           like '%current_storage_read_scopes%'
         and pg_catalog.pg_get_expr(policy.polqual, policy.polrelid)
           not like '%storage.object.list%'
     ) then
    raise exception 'Authenticated Storage SELECT policy is not exact-operation gated';
  end if;

  if exists (
    select 1
    from pg_catalog.pg_policy as policy
    where policy.polrelid = 'storage.objects'::pg_catalog.regclass
      and policy.polname in (
        'Batch 8 read bound choir file objects',
        'Batch 8 read pending managed objects',
        'Phase 5D read managed objects for management',
        'Phase 6.5F read associated Concert recording objects'
      )
  ) then
    raise exception 'A legacy row-correlated Storage SELECT policy reappeared';
  end if;

  if (select pg_catalog.count(*)
      from pg_catalog.pg_policy as policy
      where policy.polrelid = 'storage.objects'::pg_catalog.regclass
        and policy.polcmd in ('a', 'w', 'd')) <> 5
     or not exists (
       select 1 from pg_catalog.pg_policy as policy
       where policy.polrelid = 'storage.objects'::pg_catalog.regclass
         and policy.polname = 'Batch 8 insert reserved managed objects'
         and policy.polcmd = 'a'
         and pg_catalog.pg_get_expr(policy.polwithcheck, policy.polrelid) =
           'private.can_insert_storage_object(bucket_id, name)'
     )
     or not exists (
       select 1 from pg_catalog.pg_policy as policy
       where policy.polrelid = 'storage.objects'::pg_catalog.regclass
         and policy.polname = 'Batch 8 delete managed objects'
         and policy.polcmd = 'd'
         and pg_catalog.pg_get_expr(policy.polqual, policy.polrelid) =
           'private.can_delete_storage_object(bucket_id, name)'
     )
     or (select pg_catalog.count(*)
         from pg_catalog.pg_policy as policy
         where policy.polrelid = 'storage.objects'::pg_catalog.regclass
           and policy.polname like '%organization branding objects'
           and policy.polcmd in ('a', 'w', 'd')) <> 3
     or exists (
       select 1 from pg_catalog.pg_policy as policy
       where policy.polrelid = 'storage.objects'::pg_catalog.regclass
         and policy.polcmd = 'w'
         and policy.polname <> 'Batch 8 manage organization branding objects'
     ) then
    raise exception 'Storage INSERT, UPDATE, or DELETE policy catalog changed';
  end if;

  if (select pg_catalog.count(*)
      from pg_catalog.pg_auth_members as membership
      where membership.roleid in (
          'phase3_authorization_owner'::pg_catalog.regrole,
          'phase3_storage_owner'::pg_catalog.regrole
        )
        and membership.member = 'postgres'::pg_catalog.regrole) <> 2
     or exists (
       select 1
       from pg_catalog.pg_auth_members as membership
       where membership.roleid in (
           'phase3_authorization_owner'::pg_catalog.regrole,
           'phase3_storage_owner'::pg_catalog.regrole
         )
         and membership.member = 'postgres'::pg_catalog.regrole
         and (
           membership.grantor <> 'supabase_admin'::pg_catalog.regrole
           or membership.admin_option <> true
           or membership.inherit_option <> false
           or membership.set_option <> false
         )
     ) then
    raise exception 'Hardened owner membership options were not restored';
  end if;
end;
$$;
select 'STORAGE_OBJECTS_RLS|PASS|catalog_privileges_and_write_policies';

create function pg_temp.legacy_storage_keys(
  target_user_id uuid,
  target_bucket_id text default null,
  target_object_name text default null
)
returns text[]
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  result text[];
begin
  perform pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.json_build_object(
      'sub', target_user_id,
      'role', 'authenticated'
    )::text,
    true
  );
  perform pg_catalog.set_config(
    'storage.operation', 'storage.object.sign', true
  );
  select coalesce(
    pg_catalog.array_agg(
      pg_catalog.jsonb_build_array(object_row.bucket_id, object_row.name)::text
      order by object_row.bucket_id, object_row.name
    ),
    array[]::text[]
  )
  into result
  from storage.objects as object_row
  where (target_bucket_id is null or object_row.bucket_id = target_bucket_id)
    and (target_object_name is null or object_row.name = target_object_name)
    and (
      (
        object_row.bucket_id = 'organization-branding'
        and object_row.name ~
          '^organization/[0-9a-f-]{36}/[a-z0-9][a-z0-9._-]*$'
        and private.has_org_capability(
          'organization_settings_management'
        )
      )
      or private.can_read_pending_storage_object(
        object_row.bucket_id, object_row.name
      )
      or private.can_read_managed_storage_object(
        object_row.bucket_id, object_row.name
      )
      or (
        private.has_finalized_storage_binding(
          object_row.bucket_id, object_row.name
        )
        and private.can_read_choir_file_storage_object(
          object_row.bucket_id, object_row.name, object_row.metadata
        )
      )
      or (
        object_row.bucket_id = 'concert-recordings'
        and private.has_finalized_storage_binding(
          object_row.bucket_id, object_row.name
        )
        and exists (
          select 1
          from public.recordings as recording
          where recording.storage_path = object_row.name
            and recording.is_published = true
            and private.can_read_project(recording.project_id
            )
            and (
              recording.piece_id is null
              or private.can_read_piece(recording.piece_id
              )
            )
        )
      )
    );
  return result;
end;
$$;

set local role authenticated;
create function pg_temp.actual_storage_keys(
  target_user_id uuid,
  target_bucket_id text default null,
  target_object_name text default null
)
returns text[]
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  result text[];
begin
  if current_user <> 'authenticated'
     or pg_catalog.current_setting('row_security') <> 'on' then
    raise exception 'Actual Storage probe is not authenticated with active RLS';
  end if;
  perform pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.json_build_object(
      'sub', target_user_id,
      'role', 'authenticated'
    )::text,
    true
  );
  perform pg_catalog.set_config(
    'storage.operation', 'storage.object.sign', true
  );
  select coalesce(
    pg_catalog.array_agg(
      pg_catalog.jsonb_build_array(object_row.bucket_id, object_row.name)::text
      order by object_row.bucket_id, object_row.name
    ),
    array[]::text[]
  )
  into result
  from storage.objects as object_row
  where (target_bucket_id is null or object_row.bucket_id = target_bucket_id)
    and (target_object_name is null or object_row.name = target_object_name);
  return result;
end;
$$;
set local role postgres;

do $$
declare
  actor record;
  legacy text[];
  actual text[];
  key_record record;
begin
  for actor in
    select membership.user_id, membership.role, membership.status
    from public.organization_memberships as membership
    where true
    union all
    select 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid, 'none', 'missing'
  loop
    legacy := pg_temp.legacy_storage_keys(actor.user_id);
    actual := pg_temp.actual_storage_keys(actor.user_id);
    if actual is distinct from legacy then
      raise exception 'Production Storage key mismatch for % (%/%): legacy %, actual %',
        actor.user_id, actor.role, actor.status, legacy, actual;
    end if;

    for key_record in
      select object_row.bucket_id, object_row.name
      from storage.objects as object_row
      order by object_row.bucket_id, object_row.name
    loop
      legacy := pg_temp.legacy_storage_keys(
        actor.user_id, key_record.bucket_id, key_record.name
      );
      actual := pg_temp.actual_storage_keys(
        actor.user_id, key_record.bucket_id, key_record.name
      );
      if actual is distinct from legacy then
        raise exception 'Point-lookup Storage key mismatch for % and (%, %)',
          actor.user_id, key_record.bucket_id, key_record.name;
      end if;
    end loop;
  end loop;
end;
$$;
select 'STORAGE_OBJECTS_RLS|PASS|all_synthetic_actors_broad_and_point_exact_keys';

-- Give production Piece and learning-resource objects realistic Storage MIME
-- metadata, including every Piece-file class supported by the legacy parser.
with ranked_files as (
  select file.id, file.storage_path,
    row_number() over (order by file.id) as ordinal
  from public.piece_files as file

), typed_files as (
  update public.piece_files as file
  set file_type = case ranked.ordinal
    when 1 then 'musicxml'
    when 2 then 'audio'
    when 3 then 'text'
    when 4 then 'other'
    else 'pdf'
  end,
  is_sheet_music = ranked.ordinal <> 2 and ranked.ordinal <> 3
    and ranked.ordinal <> 4
  from ranked_files as ranked
  where file.id = ranked.id
  returning file.storage_path, file.file_type
)
update storage.objects as object_row
set metadata = pg_catalog.jsonb_build_object(
  'mimetype', case typed.file_type
    when 'musicxml' then 'application/vnd.recordare.musicxml+xml'
    when 'audio' then 'audio/mpeg'
    when 'text' then 'text/plain'
    when 'other' then 'application/octet-stream'
    else 'application/pdf'
  end
)
from typed_files as typed
where object_row.bucket_id = 'choir-files'
  and object_row.name = typed.storage_path;

update storage.objects as object_row
set metadata = pg_catalog.jsonb_build_object('mimetype', 'application/pdf')
from public.learning_resources as resource
where object_row.bucket_id = 'choir-files'
  and object_row.name = resource.file_path;

do $$
declare
  actor record;
  legacy text[];
  actual text[];
begin
  for actor in
    select membership.user_id
    from public.organization_memberships as membership
    where true
    union all
    select 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid
  loop
    legacy := pg_temp.legacy_storage_keys(actor.user_id);
    actual := pg_temp.actual_storage_keys(actor.user_id);
    if actual is distinct from legacy then
      raise exception 'MIME/file-class Storage mismatch for %: legacy %, actual %',
        actor.user_id, legacy, actual;
    end if;
  end loop;
end;
$$;
select 'STORAGE_OBJECTS_RLS|PASS|pdf_musicxml_audio_text_other_learning_exact_keys';

-- Branding, malformed paths, duplicate names across buckets, placeholders,
-- case sensitivity, misleading metadata, and owner_id are discovery probes.
insert into storage.objects (bucket_id, name, owner_id, metadata, user_metadata)
values
  ('organization-branding', 'organization/00000000-0000-0000-0000-000000000001/logo-v1.png',
    'ffffffff-ffff-ffff-ffff-ffffffffffff', '{"mimetype":"image/png"}', '{"organization_id":"ffffffff-ffff-ffff-ffff-ffffffffffff"}'),
  ('organization-branding', 'organization/00000000-0000-0000-0000-000000000001/stale-logo.svg',
    null, '{"mimetype":"image/svg+xml"}', null),
  ('organization-branding', 'organization/00000000-0000-0000-0000-000000000001/Logo.PNG', null, null, null),
  ('organization-branding', 'organization/00000000-0000-0000-0000-000000000001//logo.png', null, null, null),
  ('organization-branding', '/organization/00000000-0000-0000-0000-000000000001/logo.png', null, null, null),
  ('organization-branding', 'organization/00000000-0000-0000-0000-000000000001-suffix/logo.png', null, null, null),
  ('organization-branding', 'organization/00000000-0000-0000-0000-000000000001/logo%2Fforeign.png', null, null, null),
  ('choir-files', 'organization/00000000-0000-0000-0000-000000000001/logo-v1.png', null, '{"mimetype":"application/pdf"}', null),
  ('choir-files', 'folder/', null, '{"mimetype":"application/pdf"}', null),
  ('choir-files', '00000000-0000-0000-0000-000000000001//empty.pdf', null, '{"mimetype":"application/pdf"}', null),
  ('choir-files', ' 00000000-0000-0000-0000-000000000001/space.pdf', null, '{"mimetype":"application/pdf"}', null);

do $$
declare
  actor_id uuid;
  legacy text[];
  actual text[];
begin
  foreach actor_id in array array[
    'cd000001-0000-4000-8000-000000000001'::uuid,
    'cd000001-0000-4000-8000-000000000002'::uuid,
    'cd000001-0000-4000-8000-000000000003'::uuid,
    'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid
  ]
  loop
    legacy := pg_temp.legacy_storage_keys(actor_id);
    actual := pg_temp.actual_storage_keys(actor_id);
    if actual is distinct from legacy then
      raise exception 'Branding/path-spoof Storage mismatch for %: legacy %, actual %',
        actor_id, legacy, actual;
    end if;
  end loop;
end;
$$;
select 'STORAGE_OBJECTS_RLS|PASS|branding_paths_buckets_and_spoofing_exact_keys';

-- Upload lifecycle: owner-only pending discovery, finalized bound Piece-file
-- discovery, then an orphaned finalized binding. The legacy management branch
-- intentionally continues to expose the orphan to managers.
reset role;
create temporary table storage_upload_fixture as
select
  association.piece_id,
  pg_catalog.format(
    '00000000-0000-0000-0000-000000000001/pieces/%s/files/f3000000-0000-0000-0000-000000000001/f3000000-0000-0000-0000-000000000001-upload.pdf',
    association.piece_id
  ) as object_name
from public.ensemble_pieces as association

order by association.id
limit 1;

insert into storage.objects (bucket_id, name, owner_id, metadata)
select
  'choir-files', fixture.object_name,
  'ffffffff-ffff-ffff-ffff-ffffffffffff',
  '{"mimetype":"application/pdf"}'
from storage_upload_fixture as fixture;
insert into private.storage_object_bindings (
  bucket_id, object_name, resource_kind, resource_id,
  reservation_token, reserved_by, state, expires_at
)
select
  'choir-files', fixture.object_name, 'piece_file', null,
  'f3000000-0000-0000-0000-000000000002',
  'cd000001-0000-4000-8000-000000000001', 'reserved',
  pg_catalog.clock_timestamp() + interval '15 minutes'
 from storage_upload_fixture as fixture;

do $$
declare
  actor_id uuid;
begin
  foreach actor_id in array array[
    'cd000001-0000-4000-8000-000000000001'::uuid,
    'cd000001-0000-4000-8000-000000000002'::uuid,
    'cd000001-0000-4000-8000-000000000003'::uuid
  ]
  loop
    if pg_temp.actual_storage_keys(actor_id) is distinct from
       pg_temp.legacy_storage_keys(actor_id) then
      raise exception 'Pending-upload key mismatch for %', actor_id;
    end if;
  end loop;
end;
$$;

select pg_catalog.set_config(
  'request.jwt.claims',
  pg_catalog.json_build_object(
    'sub', 'cd000001-0000-4000-8000-000000000001',
    'role', 'authenticated'
  )::text,
  true
) \gset

insert into public.piece_files (
  id, piece_id, file_type, title, storage_path,
  is_sheet_music
)
select
  'f3000000-0000-0000-0000-000000000001', fixture.piece_id,
  'pdf', 'Pending-to-bound fixture',
  fixture.object_name,
  true
 from storage_upload_fixture as fixture;

insert into public.ensemble_piece_file_audiences (ensemble_id, ensemble_piece_id, piece_id,
  piece_file_id, audience_scope
)
select association.ensemble_id, association.id,
  association.piece_id, 'f3000000-0000-0000-0000-000000000001', 'all'
 from public.ensemble_pieces as association
where association.piece_id = (
    select file.piece_id from public.piece_files as file
    where file.id = 'f3000000-0000-0000-0000-000000000001'
  )
on conflict do nothing;

update private.storage_object_bindings
set state = 'finalized',
    resource_id = 'f3000000-0000-0000-0000-000000000001',
    object_size_bytes = 512,
    finalized_at = pg_catalog.clock_timestamp()
where reservation_token = 'f3000000-0000-0000-0000-000000000002';

do $$
declare
  actor_id uuid;
begin
  foreach actor_id in array array[
    'cd000001-0000-4000-8000-000000000001'::uuid,
    'cd000001-0000-4000-8000-000000000003'::uuid
  ]
  loop
    if pg_temp.actual_storage_keys(actor_id) is distinct from
       pg_temp.legacy_storage_keys(actor_id) then
      raise exception 'Pending-to-bound key mismatch for %', actor_id;
    end if;
  end loop;
end;
$$;

delete from public.ensemble_piece_file_audiences
where piece_file_id = 'f3000000-0000-0000-0000-000000000001';
delete from public.piece_files
where id = 'f3000000-0000-0000-0000-000000000001';

do $$
declare
  actor_id uuid;
begin
  foreach actor_id in array array[
    'cd000001-0000-4000-8000-000000000001'::uuid,
    'cd000001-0000-4000-8000-000000000003'::uuid
  ]
  loop
    if pg_temp.actual_storage_keys(actor_id) is distinct from
       pg_temp.legacy_storage_keys(actor_id) then
      raise exception 'Orphaned-binding key mismatch for %', actor_id;
    end if;
  end loop;
end;
$$;

delete from private.storage_object_bindings
where reservation_token = 'f3000000-0000-0000-0000-000000000002';
do $$
declare
  actor_id uuid;
begin
  foreach actor_id in array array[
    'cd000001-0000-4000-8000-000000000001'::uuid,
    'cd000001-0000-4000-8000-000000000003'::uuid
  ]
  loop
    if pg_temp.actual_storage_keys(actor_id) is distinct from
       pg_temp.legacy_storage_keys(actor_id) then
      raise exception 'Deleted-binding key mismatch for %', actor_id;
    end if;
  end loop;
end;
$$;
select 'STORAGE_OBJECTS_RLS|PASS|pending_bound_orphan_deleted_lifecycle_exact_keys';

-- Membership, choir settings, ensemble, voice-group and guest/project transitions.
set local session_replication_role = replica;
do $$
declare
  membership_status text;
  actor_id uuid := 'cd000001-0000-4000-8000-000000000003';
begin
  foreach membership_status in array array[
    'active', 'pending', 'inactive', 'rejected', 'blocked'
  ]
  loop
    update public.organization_memberships
    set status = membership_status
    where user_id = actor_id;
    if pg_temp.actual_storage_keys(actor_id) is distinct from
       pg_temp.legacy_storage_keys(actor_id) then
      raise exception 'Membership-state key mismatch for %', membership_status;
    end if;
  end loop;

  update public.organization_memberships
  set status = 'active', role = 'guest', guest_can_view_sheet_music = true,
      guest_access_expires_at = pg_catalog.now() + interval '1 day'
  where user_id = actor_id;
  if pg_temp.actual_storage_keys(actor_id) is distinct from
     pg_temp.legacy_storage_keys(actor_id) then
    raise exception 'Active guest/project key mismatch';
  end if;

  update public.organization_memberships
  set guest_access_expires_at = pg_catalog.now() - interval '1 second'
  where user_id = actor_id;
  if pg_temp.actual_storage_keys(actor_id) is distinct from
     pg_temp.legacy_storage_keys(actor_id) then
    raise exception 'Expired guest key mismatch';
  end if;
end;
$$;

-- Restore the actor to an active member, then prove same-statement revocation
-- for Ensemble membership, Voice Group and audience mutations.
update public.organization_memberships
set status = 'active', role = 'member', guest_can_view_sheet_music = false,
    guest_access_expires_at = null
where user_id = 'cd000001-0000-4000-8000-000000000003';

create temporary table storage_saved_ensemble_membership as
select ensemble_membership.*
from public.ensemble_memberships as ensemble_membership
join public.organization_memberships as membership
  on membership.id = ensemble_membership.organization_membership_id
where membership.user_id = 'cd000001-0000-4000-8000-000000000003'
order by ensemble_membership.id
limit 1;

delete from public.ensemble_memberships
where id = (select id from storage_saved_ensemble_membership);
do $$
begin
  if pg_temp.actual_storage_keys('cd000001-0000-4000-8000-000000000003')
     is distinct from
     pg_temp.legacy_storage_keys('cd000001-0000-4000-8000-000000000003') then
    raise exception 'Ensemble-membership removal key mismatch';
  end if;
end;
$$;
insert into public.ensemble_memberships (
  id, organization_membership_id, ensemble_id,
  voice_group_id, created_at, updated_at
)
select id, organization_membership_id, ensemble_id,
  voice_group_id, created_at, updated_at
 from storage_saved_ensemble_membership;

update public.ensemble_memberships as ensemble_membership
set voice_group_id = (
  select voice_group.id
  from public.voice_groups as voice_group
  where voice_group.ensemble_id = ensemble_membership.ensemble_id
    and voice_group.id <> ensemble_membership.voice_group_id
  order by voice_group.id
  limit 1
)
where ensemble_membership.id = (
  select id from storage_saved_ensemble_membership
);
do $$
begin
  if pg_temp.actual_storage_keys('cd000001-0000-4000-8000-000000000003')
     is distinct from
     pg_temp.legacy_storage_keys('cd000001-0000-4000-8000-000000000003') then
    raise exception 'Voice-Group reassignment key mismatch';
  end if;
end;
$$;
update public.ensemble_memberships as ensemble_membership
set voice_group_id = saved.voice_group_id
from storage_saved_ensemble_membership as saved
where ensemble_membership.id = saved.id;

create temporary table storage_saved_voice_audience as
select voice_audience.*
from public.ensemble_piece_file_voice_groups as voice_audience
join storage_saved_ensemble_membership as membership
  on membership.ensemble_id = voice_audience.ensemble_id
 and membership.voice_group_id = voice_audience.voice_group_id
order by voice_audience.audience_id
limit 1;
delete from public.ensemble_piece_file_voice_groups
where (audience_id, voice_group_id) = (
  select audience_id, voice_group_id from storage_saved_voice_audience
);
do $$
begin
  if pg_temp.actual_storage_keys('cd000001-0000-4000-8000-000000000003')
     is distinct from
     pg_temp.legacy_storage_keys('cd000001-0000-4000-8000-000000000003') then
    raise exception 'Voice audience removal key mismatch';
  end if;
end;
$$;
insert into public.ensemble_piece_file_voice_groups (ensemble_id, audience_id, voice_group_id, created_at
)
select ensemble_id, audience_id, voice_group_id, created_at
 from storage_saved_voice_audience;

create temporary table storage_saved_file_audience as
select audience.*
from public.ensemble_piece_file_audiences as audience
join storage_saved_ensemble_membership as membership
  on membership.ensemble_id = audience.ensemble_id
where audience.audience_scope = 'all'
order by audience.id
limit 1;
delete from public.ensemble_piece_file_audiences
where id = (select id from storage_saved_file_audience);
do $$
begin
  if pg_temp.actual_storage_keys('cd000001-0000-4000-8000-000000000003')
     is distinct from
     pg_temp.legacy_storage_keys('cd000001-0000-4000-8000-000000000003') then
    raise exception 'File audience removal key mismatch';
  end if;
end;
$$;
insert into public.ensemble_piece_file_audiences (
  id, ensemble_id, ensemble_piece_id, piece_id,
  piece_file_id, audience_scope, created_at, updated_at
)
select id, ensemble_id, ensemble_piece_id, piece_id,
  piece_file_id, audience_scope, created_at, updated_at
 from storage_saved_file_audience;

create temporary table storage_saved_concert_recording as
select recording.*
from public.recordings as recording
where recording.storage_path is not null
order by recording.id
limit 1;
update public.recordings
set is_published = false
where id = (select id from storage_saved_concert_recording);
do $$
begin
  if pg_temp.actual_storage_keys('cd000001-0000-4000-8000-000000000003')
     is distinct from
     pg_temp.legacy_storage_keys('cd000001-0000-4000-8000-000000000003') then
    raise exception 'Concert publication change key mismatch';
  end if;
end;
$$;
update public.recordings as recording
set is_published = saved.is_published
from storage_saved_concert_recording as saved
where recording.id = saved.id;

update public.ensembles set status = 'archived'
;
do $$
begin
  if pg_temp.actual_storage_keys('cd000001-0000-4000-8000-000000000003')
     is distinct from
     pg_temp.legacy_storage_keys('cd000001-0000-4000-8000-000000000003') then
    raise exception 'Archived-Ensemble key mismatch';
  end if;
end;
$$;

do $$ begin
  begin
    update public.choir set status = 'suspended';
    raise exception 'Suspension is not supported on the singleton';
  exception when check_violation then null; end;
end $$;
select 'STORAGE_OBJECTS_RLS|PASS|membership_ensemble_voice_guest_and_singleton_states';

set local role anon;
do $$
begin
  if current_user <> 'anon'
     or pg_catalog.current_setting('row_security') <> 'on'
     or (select pg_catalog.count(*) from storage.objects) <> 0 then
    raise exception 'Anonymous Storage visibility changed';
  end if;
end;
$$;
set local role service_role;
do $$
begin
  if current_user <> 'service_role'
     or not (select rolbypassrls from pg_catalog.pg_roles where rolname = current_user)
     or (select pg_catalog.count(*) from storage.objects) < 100 then
    raise exception 'service_role BYPASSRLS behavior changed';
  end if;
end;
$$;
set local role postgres;
select 'STORAGE_OBJECTS_RLS|PASS|anon_denied_and_service_role_unchanged';

rollback;

select case
  when exists (
    select 1 from public.piece_files
    where id = 'f3000000-0000-0000-0000-000000000001'
  ) or exists (
    select 1 from private.storage_object_bindings
    where reservation_token = 'f3000000-0000-0000-0000-000000000002'
  ) then pg_catalog.current_setting('storage_objects_harness.residue', true)
  else 'STORAGE_OBJECTS_RLS|PASS|residue_rollback'
end;
