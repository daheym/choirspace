-- Piece-file read-policy equivalence and hardening regression harness.
-- Requires the synthetic repertoire fixture and rolls back
-- all membership, Voice Group, and write-path probes.

\set ON_ERROR_STOP on
\pset format unaligned
\pset tuples_only on

begin;
set local lock_timeout = '5s';
set local statement_timeout = '120s';
set local role postgres;

do $$
declare
  helper_oid pg_catalog.oid :=
    'private.current_user_readable_piece_files()'::pg_catalog.regprocedure;
  completion_oid pg_catalog.oid :=
    'private.complete_practice_assignment(uuid,uuid)'::pg_catalog.regprocedure;
  required_relation pg_catalog.regclass;
begin
  if (select pg_catalog.count(*) from public.piece_files
      ) < 75
     or (select pg_catalog.count(*) from public.organization_memberships
         where status = 'active') < 20 then
    raise exception 'Synthetic fixture is missing; use the disposable replay runner';
  end if;

  if not exists (
    select 1
    from pg_catalog.pg_class as relation
    where relation.oid = 'public.piece_files'::pg_catalog.regclass
      and relation.relrowsecurity = true
  ) then
    raise exception 'piece_files RLS is disabled';
  end if;

  if not exists (
    select 1
    from pg_catalog.pg_proc as function_row
    where function_row.oid = helper_oid
      and function_row.proowner = 'phase3_authorization_owner'::pg_catalog.regrole
      and function_row.prosecdef = true
      and function_row.provolatile = 's'
      and function_row.proconfig @> array['search_path=""']::text[]
  ) then
    raise exception 'Piece-file set helper hardening drift';
  end if;

  if not pg_catalog.has_function_privilege(
       'authenticated', helper_oid, 'EXECUTE'
     )
     or pg_catalog.has_function_privilege('public', helper_oid, 'EXECUTE')
     or pg_catalog.has_function_privilege('anon', helper_oid, 'EXECUTE')
     or pg_catalog.has_function_privilege('service_role', helper_oid, 'EXECUTE') then
    raise exception 'Piece-file set helper ACL drift';
  end if;

  if not exists (
    select 1
    from pg_catalog.pg_roles as owner_role
    where owner_role.rolname = 'phase3_authorization_owner'
      and owner_role.rolcanlogin = false
      and owner_role.rolinherit = false
      and owner_role.rolbypassrls = true
  ) then
    raise exception 'Authorization owner role attributes drifted';
  end if;

  foreach required_relation in array array[
    'public.organization_memberships'::pg_catalog.regclass,
    'public.choir'::pg_catalog.regclass,
    'public.ensemble_memberships'::pg_catalog.regclass,
    'public.ensembles'::pg_catalog.regclass,
    'public.ensemble_pieces'::pg_catalog.regclass,
    'public.pieces'::pg_catalog.regclass,
    'public.project_pieces'::pg_catalog.regclass,
    'public.projects'::pg_catalog.regclass,
    'public.project_ensembles'::pg_catalog.regclass,
    'public.piece_files'::pg_catalog.regclass,
    'public.ensemble_piece_file_audiences'::pg_catalog.regclass,
    'public.ensemble_piece_file_voice_groups'::pg_catalog.regclass,
    'public.playback_tracks'::pg_catalog.regclass,
    'public.playback_sets'::pg_catalog.regclass
  ]
  loop
    if not pg_catalog.has_table_privilege(
      'phase3_authorization_owner', required_relation, 'SELECT'
    ) then
      raise exception 'Authorization owner lost SELECT on %', required_relation;
    end if;
  end loop;

  if exists (
    select 1
    from pg_catalog.pg_proc as function_row
    join pg_catalog.pg_namespace as namespace
      on namespace.oid = function_row.pronamespace
    where namespace.nspname in ('public', 'private')
      and pg_catalog.has_function_privilege(
        'public', function_row.oid, 'EXECUTE'
      )
  ) then
    raise exception 'A public/private function is executable by PUBLIC';
  end if;

  if not exists (
    select 1
    from pg_catalog.pg_proc as function_row
    where function_row.oid = completion_oid
      and function_row.proowner = 'phase3_activity_owner'::pg_catalog.regrole
      and function_row.prosecdef = true
      and function_row.proconfig @> array['search_path=""']::text[]
  )
  or not pg_catalog.has_function_privilege(
       'authenticated', completion_oid, 'EXECUTE'
     )
  or pg_catalog.has_function_privilege('public', completion_oid, 'EXECUTE')
  or pg_catalog.has_function_privilege('anon', completion_oid, 'EXECUTE')
  or pg_catalog.has_function_privilege('service_role', completion_oid, 'EXECUTE') then
    raise exception 'Practice-completion ACL hardening drift';
  end if;

  if (
    select pg_catalog.count(*)
    from pg_catalog.pg_auth_members as membership
    where membership.roleid in (
        'phase3_authorization_owner'::pg_catalog.regrole,
        'phase3_activity_owner'::pg_catalog.regrole
      )
      and membership.member = 'postgres'::pg_catalog.regrole
  ) <> 2
  or exists (
    select 1
    from pg_catalog.pg_auth_members as membership
    where membership.roleid in (
        'phase3_authorization_owner'::pg_catalog.regrole,
        'phase3_activity_owner'::pg_catalog.regrole
      )
      and membership.member = 'postgres'::pg_catalog.regrole
      and (
        membership.grantor <> 'supabase_admin'::pg_catalog.regrole
        or membership.admin_option <> true
        or membership.inherit_option <> false
        or membership.set_option <> false
      )
  ) then
    raise exception 'Hardened owner-role membership options drifted';
  end if;

  if (
    select pg_catalog.count(*)
    from pg_catalog.pg_policy as policy
    where policy.polrelid = 'public.piece_files'::pg_catalog.regclass
      and policy.polcmd in ('a', 'w', 'd')
      and (
        coalesce(pg_catalog.pg_get_expr(policy.polqual, policy.polrelid), '') =
          'private.has_org_capability(''content_management''::text)'
        or coalesce(pg_catalog.pg_get_expr(policy.polwithcheck, policy.polrelid), '') =
          'private.has_org_capability(''content_management''::text)'
      )
  ) <> 3 then
    raise exception 'Piece-file INSERT, UPDATE, or DELETE policy changed';
  end if;
end;
$$;
select 'PIECE_FILES_RLS|PASS|catalog_hardening_and_write_policies';

create function pg_temp.legacy_piece_file_ids(
  target_user_id uuid,
  target_organization_id uuid default null
)
returns uuid[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  result uuid[];
begin
  perform pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.json_build_object(
      'sub', target_user_id,
      'role', 'authenticated'
    )::text,
    true
  );
  select coalesce(pg_catalog.array_agg(file.id order by file.id), array[]::uuid[])
  into result
  from public.piece_files as file
  where (
    target_organization_id is null
    or target_organization_id = '00000000-0000-0000-0000-000000000001'::uuid
  )
  and private.can_read_piece_file(
    file.piece_id,
    file.id
  );
  return result;
end;
$$;

set local role authenticated;
create function pg_temp.actual_piece_file_ids(
  target_user_id uuid,
  target_organization_id uuid default null
)
returns uuid[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  result uuid[];
begin
  if current_user <> 'authenticated' then
    raise exception 'Actual Piece-file probe is not running as authenticated';
  end if;
  perform pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.json_build_object(
      'sub', target_user_id,
      'role', 'authenticated'
    )::text,
    true
  );
  select coalesce(pg_catalog.array_agg(file.id order by file.id), array[]::uuid[])
  into result
  from public.piece_files as file
  where (
    target_organization_id is null
    or target_organization_id = '00000000-0000-0000-0000-000000000001'::uuid
  );
  return result;
end;
$$;
set local role postgres;

do $$
declare
  actor record;
  expected uuid[];
  actual uuid[];
begin
  for actor in
    select membership.user_id, membership.role, membership.status
    from public.organization_memberships as membership

    order by membership.user_id
  loop
    expected := pg_temp.legacy_piece_file_ids(
      actor.user_id,
      '00000000-0000-0000-0000-000000000001'
    );
    actual := pg_temp.actual_piece_file_ids(
      actor.user_id,
      '00000000-0000-0000-0000-000000000001'
    );
    if actual is distinct from expected then
      raise exception 'Piece-file ID mismatch for actor % (%/%): expected %, got %',
        actor.user_id, actor.role, actor.status, expected, actual;
    end if;
    if actor.status <> 'active' and actual <> array[]::uuid[] then
      raise exception 'Inactive/pending actor % retained Piece-file access: %',
        actor.user_id, actual;
    end if;
  end loop;
end;
$$;
select 'PIECE_FILES_RLS|PASS|all_seed_actor_exact_identifier_sets';

-- The synthetic fixture intentionally has no Guest memberships. Reuse a
-- representative Ensemble member inside this rolled-back transaction so the
-- Guest-only branch remains equivalent to the legacy helper and keeps its two
-- independent gates: an active Guest membership and explicit sheet-music
-- access. Restore the member before the remaining lifecycle and write probes.
set local session_replication_role = replica;
update public.organization_memberships
set role = 'guest',
    guest_can_view_sheet_music = false,
    guest_access_expires_at = pg_catalog.now() + interval '1 day'
where user_id = 'cd000001-0000-4000-8000-000000000003';
set local session_replication_role = origin;

do $$
declare
  actor_id constant uuid := 'cd000001-0000-4000-8000-000000000003';
  expected uuid[];
  actual uuid[];
begin
  expected := pg_temp.legacy_piece_file_ids(
    actor_id, '00000000-0000-0000-0000-000000000001'
  );
  actual := pg_temp.actual_piece_file_ids(
    actor_id, '00000000-0000-0000-0000-000000000001'
  );
  if expected <> array[]::uuid[]
     or actual <> array[]::uuid[]
     or actual is distinct from expected then
    raise exception 'Guest without sheet-music access retained Piece-file IDs: expected %, got %',
      expected, actual;
  end if;
end;
$$;
select 'PIECE_FILES_RLS|PASS|guest_without_sheet_music_access_denied';

set local session_replication_role = replica;
update public.organization_memberships
set guest_can_view_sheet_music = true
where user_id = 'cd000001-0000-4000-8000-000000000003';
set local session_replication_role = origin;

do $$
declare
  actor_id constant uuid := 'cd000001-0000-4000-8000-000000000003';
  expected uuid[];
  actual uuid[];
begin
  expected := pg_temp.legacy_piece_file_ids(
    actor_id, '00000000-0000-0000-0000-000000000001'
  );
  actual := pg_temp.actual_piece_file_ids(
    actor_id, '00000000-0000-0000-0000-000000000001'
  );
  if pg_catalog.cardinality(expected) = 0
     or actual is distinct from expected then
    raise exception 'Guest sheet-music Piece-file IDs differ: expected %, got %',
      expected, actual;
  end if;

  if exists (
    select 1
    from public.piece_files as file
    where file.id = any(actual)
      and (
        file.file_type is distinct from 'pdf'
        or file.is_sheet_music is not true
      )
  ) then
    raise exception 'Guest read a non-PDF, non-sheet-music, or foreign Piece file: %',
      actual;
  end if;
end;
$$;
select 'PIECE_FILES_RLS|PASS|guest_with_sheet_music_access_exact_identifier_set';

set local session_replication_role = replica;
update public.organization_memberships
set guest_access_expires_at = pg_catalog.now() - interval '1 day'
where user_id = 'cd000001-0000-4000-8000-000000000003';
set local session_replication_role = origin;

do $$
declare
  actor_id constant uuid := 'cd000001-0000-4000-8000-000000000003';
  expected uuid[];
  actual uuid[];
begin
  expected := pg_temp.legacy_piece_file_ids(
    actor_id, '00000000-0000-0000-0000-000000000001'
  );
  actual := pg_temp.actual_piece_file_ids(
    actor_id, '00000000-0000-0000-0000-000000000001'
  );
  if expected <> array[]::uuid[]
     or actual <> array[]::uuid[]
     or actual is distinct from expected then
    raise exception 'Expired Guest retained Piece-file IDs: expected %, got %',
      expected, actual;
  end if;
end;
$$;
select 'PIECE_FILES_RLS|PASS|expired_guest_denied';

set local session_replication_role = replica;
update public.organization_memberships
set role = 'member',
    guest_can_view_sheet_music = false,
    guest_access_expires_at = null
where user_id = 'cd000001-0000-4000-8000-000000000003';
set local session_replication_role = origin;

do $$
declare
  member_id constant uuid := 'cd000001-0000-4000-8000-000000000003';
  foreign_ids uuid[];
begin
  select coalesce(pg_catalog.array_agg(file.id order by file.id), array[]::uuid[])
  into foreign_ids
  from public.piece_files as file
  where file.id not in (select unnest(pg_temp.legacy_piece_file_ids(member_id,null)))
    and file.id = any(pg_temp.actual_piece_file_ids(member_id, null));
  if foreign_ids <> array[]::uuid[] then
    raise exception 'Seed member read foreign Piece-file ids: %', foreign_ids;
  end if;
end;
$$;
select 'PIECE_FILES_RLS|PASS|unassigned_direct_ids_denied';

do $$
declare
  actor_id constant uuid := 'cd000001-0000-4000-8000-000000000005';
begin
  set local session_replication_role = replica;
  update public.organization_memberships
  set status = 'inactive'
  where user_id = actor_id;
  set local session_replication_role = origin;
  if pg_temp.actual_piece_file_ids(
       actor_id, '00000000-0000-0000-0000-000000000001'
     ) <> array[]::uuid[]
     or pg_temp.actual_piece_file_ids(
       actor_id, '00000000-0000-0000-0000-000000000001'
     ) is distinct from pg_temp.legacy_piece_file_ids(
       actor_id, '00000000-0000-0000-0000-000000000001'
     ) then
    raise exception 'Inactive membership equivalence failed';
  end if;
end;
$$;
select 'PIECE_FILES_RLS|PASS|inactive_membership_denied';

do $$
declare
  actor_id constant uuid := 'cd000001-0000-4000-8000-000000000006';
  membership_id uuid;
begin
  select membership.id into membership_id
  from public.organization_memberships as membership
  where membership.user_id = actor_id;
  set local session_replication_role = replica;
  delete from public.ensemble_memberships as ensemble_membership
  where ensemble_membership.organization_membership_id = membership_id;
  set local session_replication_role = origin;
  if pg_temp.actual_piece_file_ids(
       actor_id, '00000000-0000-0000-0000-000000000001'
     ) <> array[]::uuid[]
     or pg_temp.actual_piece_file_ids(
       actor_id, '00000000-0000-0000-0000-000000000001'
     ) is distinct from pg_temp.legacy_piece_file_ids(
       actor_id, '00000000-0000-0000-0000-000000000001'
     ) then
    raise exception 'Missing Ensemble membership equivalence failed';
  end if;
end;
$$;
select 'PIECE_FILES_RLS|PASS|missing_ensemble_membership_denied';

do $$
declare
  actor_id constant uuid := 'cd000001-0000-4000-8000-000000000003';
  before_ids uuid[];
  after_ids uuid[];
  target_membership public.ensemble_memberships%rowtype;
  replacement_voice_group_id uuid;
begin
  before_ids := pg_temp.actual_piece_file_ids(
    actor_id, '00000000-0000-0000-0000-000000000001'
  );
  select ensemble_membership.* into strict target_membership
  from public.ensemble_memberships as ensemble_membership
  join public.organization_memberships as membership
    on membership.id = ensemble_membership.organization_membership_id
  where membership.user_id = actor_id;
  select voice_group.id into strict replacement_voice_group_id
  from public.voice_groups as voice_group
  where voice_group.ensemble_id = target_membership.ensemble_id
    and voice_group.id <> target_membership.voice_group_id
    and voice_group.is_active = true
  order by voice_group.id
  limit 1;
  update public.ensemble_memberships
  set voice_group_id = replacement_voice_group_id
  where id = target_membership.id;
  after_ids := pg_temp.actual_piece_file_ids(
    actor_id, '00000000-0000-0000-0000-000000000001'
  );
  if after_ids is distinct from pg_temp.legacy_piece_file_ids(
       actor_id, '00000000-0000-0000-0000-000000000001'
     )
     or after_ids = before_ids then
    raise exception 'Voice Group change did not preserve equivalence or alter the exact audience set';
  end if;
end;
$$;
select 'PIECE_FILES_RLS|PASS|voice_group_change_exact_identifier_set';

set local role supabase_admin;
insert into private.storage_object_bindings (
  bucket_id, object_name, resource_kind, resource_id,
  state, finalized_at, is_legacy
) values (
  'choir-files', 'legacy-denied-member-file.pdf', 'piece_file',
  'af700000-0000-4000-8000-000000000001',
  'finalized', pg_catalog.clock_timestamp(), true
);
set local role postgres;

select pg_catalog.set_config(
  'request.jwt.claims',
  '{"sub":"cd000001-0000-4000-8000-000000000003","role":"authenticated"}',
  true
);
set local role authenticated;
do $$
declare
  affected integer;
begin
  update public.piece_files
  set title = title || ' denied'
  ;
  get diagnostics affected = row_count;
  if affected <> 0 then
    raise exception 'Ordinary member updated Piece files';
  end if;

  delete from public.piece_files
  ;
  get diagnostics affected = row_count;
  if affected <> 0 then
    raise exception 'Ordinary member deleted Piece files';
  end if;

  begin
    insert into public.piece_files (
      id, piece_id, file_type, title, storage_path
    ) values (
      'af700000-0000-4000-8000-000000000001',
      'cd000006-0000-4000-8000-000000000001',
      'pdf', 'Denied member insert',
      'legacy-denied-member-file.pdf'
    );
    raise exception 'Ordinary member inserted a Piece file';
  exception when insufficient_privilege then
    null;
  end;
end;
$$;
select 'PIECE_FILES_RLS|PASS|member_write_behavior_unchanged';

set local role postgres;
select pg_catalog.set_config(
  'request.jwt.claims',
  '{"sub":"cd000001-0000-4000-8000-000000000001","role":"authenticated"}',
  true
);
set local role authenticated;
do $$
declare
  target_file_id uuid;
begin
  select file.id into strict target_file_id
  from public.piece_files as file

  order by file.id
  limit 1;
  update public.piece_files
  set title = title || ' owner update'
  where id = target_file_id;
  if not found then
    raise exception 'Owner could not update a Piece file';
  end if;
  delete from public.piece_files where id = target_file_id;
  if not found then
    raise exception 'Owner could not delete a Piece file';
  end if;
end;
$$;
select 'PIECE_FILES_RLS|PASS|owner_update_delete_behavior_unchanged';

set local role postgres;
rollback;
select 'PIECE_FILES_RLS|PASS|residue_rollback';
