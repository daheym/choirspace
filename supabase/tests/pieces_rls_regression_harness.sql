-- Piece read-policy equivalence and hardening regression harness.
-- Requires the synthetic repertoire fixture and rolls back
-- every purpose-built membership, repertoire, Project, and write-path probe.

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
    'private.current_user_readable_pieces()'::pg_catalog.regprocedure;
  legacy_oid pg_catalog.oid :=
    'private.can_read_piece(uuid)'::pg_catalog.regprocedure;
  required_relation pg_catalog.regclass;
begin
  if (select pg_catalog.count(*) from public.pieces
      ) < 25
     or (select pg_catalog.count(*) from public.organization_memberships
         where status = 'active') < 20 then
    raise exception 'Synthetic fixture is missing; use the disposable replay runner';
  end if;

  if not exists (
    select 1
    from pg_catalog.pg_class as relation
    where relation.oid = 'public.pieces'::pg_catalog.regclass
      and relation.relrowsecurity = true
      and relation.relforcerowsecurity = false
      and relation.relowner = 'postgres'::pg_catalog.regrole
  ) then
    raise exception 'pieces RLS or ownership drifted';
  end if;

  if not exists (
    select 1
    from pg_catalog.pg_proc as function_row
    where function_row.oid = helper_oid
      and function_row.proowner = 'phase3_authorization_owner'::pg_catalog.regrole
      and function_row.prosecdef = true
      and function_row.provolatile = 's'
      and function_row.proretset = true
      and pg_catalog.pg_get_function_result(function_row.oid) =
        'TABLE(authorization_keys text[])'
      and function_row.proconfig @> array['search_path=""']::text[]
      and function_row.prosrc not like '%current_user_readable_piece_files%'
      and function_row.prosrc not like '%piece_files%'
      and function_row.prosrc not like '%playback_%'
      and function_row.prosrc not like '%practice_%'
      and function_row.prosrc not like '%rehearsal_%'
      and function_row.prosrc not like '%can_read_piece(%'
  ) then
    raise exception 'Piece set helper hardening or dependency drift';
  end if;

  if not exists (
    select 1
    from pg_catalog.pg_proc as function_row
    where function_row.oid = legacy_oid
      and function_row.proowner = 'phase3_authorization_owner'::pg_catalog.regrole
      and function_row.prosecdef = true
      and function_row.provolatile = 's'
      and function_row.proconfig @> array['search_path=""']::text[]
      and function_row.prosrc like '%private.can_read_ensemble_piece(%'
      and function_row.prosrc like '%public.ensemble_pieces%'
  ) then
    raise exception 'Legacy Piece helper changed or disappeared despite other callers';
  end if;

  if not pg_catalog.has_function_privilege(
       'authenticated', helper_oid, 'EXECUTE'
     )
     or pg_catalog.has_function_privilege('public', helper_oid, 'EXECUTE')
     or pg_catalog.has_function_privilege('anon', helper_oid, 'EXECUTE')
     or pg_catalog.has_function_privilege('service_role', helper_oid, 'EXECUTE') then
    raise exception 'Piece set helper ACL drift';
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

  if not pg_catalog.has_schema_privilege(
       'phase3_authorization_owner', 'private', 'USAGE'
     )
     or not pg_catalog.has_schema_privilege(
       'authenticated', 'private', 'USAGE'
     ) then
    raise exception 'Piece set helper schema USAGE drift';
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
    'public.project_ensembles'::pg_catalog.regclass
  ]
  loop
    if not pg_catalog.has_table_privilege(
      'phase3_authorization_owner', required_relation, 'SELECT'
    ) then
      raise exception 'Authorization owner lost SELECT on %', required_relation;
    end if;
  end loop;

  if (
    select pg_catalog.count(*)
    from pg_catalog.pg_policy as policy
    where policy.polrelid = 'public.pieces'::pg_catalog.regclass
      and policy.polcmd = 'r'
  ) <> 1
  or not exists (
    select 1
    from pg_catalog.pg_policy as policy
    where policy.polrelid = 'public.pieces'::pg_catalog.regclass
      and policy.polname = 'Phase 6.5F read Organization repertoire'
      and policy.polroles =
        array['authenticated'::pg_catalog.regrole::pg_catalog.oid]
      and pg_catalog.pg_get_expr(
        policy.polqual, policy.polrelid
      ) like '%current_user_readable_pieces%'
      and pg_catalog.pg_get_expr(
        policy.polqual, policy.polrelid
      ) like '%manage%'
      and pg_catalog.pg_get_expr(
        policy.polqual, policy.polrelid
      ) like '%piece:%'
      and pg_catalog.pg_get_expr(
        policy.polqual, policy.polrelid
      ) like '%authorization_keys%'
      and pg_catalog.pg_get_expr(
        policy.polqual, policy.polrelid
      ) not like '%can_read_piece%'
  ) then
    raise exception 'Piece SELECT policy is not the set-based authenticated policy';
  end if;

  if (
    select pg_catalog.count(*)
    from pg_catalog.pg_policy as policy
    where policy.polrelid = 'public.pieces'::pg_catalog.regclass
      and policy.polcmd in ('a', 'w', 'd')
  ) <> 3
  or (
    select pg_catalog.count(*)
    from pg_catalog.pg_policy as policy
    where policy.polrelid = 'public.pieces'::pg_catalog.regclass
      and policy.polroles =
        array['authenticated'::pg_catalog.regrole::pg_catalog.oid]
      and (
        (
          policy.polname = 'Batch 4 insert pieces'
          and policy.polcmd = 'a'
          and policy.polqual is null
          and pg_catalog.pg_get_expr(policy.polwithcheck, policy.polrelid) =
            'private.has_org_capability(''content_management''::text)'
        )
        or (
          policy.polname = 'Batch 4 update pieces'
          and policy.polcmd = 'w'
          and pg_catalog.pg_get_expr(policy.polqual, policy.polrelid) =
            'private.has_org_capability(''content_management''::text)'
          and pg_catalog.pg_get_expr(policy.polwithcheck, policy.polrelid) =
            'private.has_org_capability(''content_management''::text)'
        )
        or (
          policy.polname = 'Batch 4 delete pieces'
          and policy.polcmd = 'd'
          and pg_catalog.pg_get_expr(policy.polqual, policy.polrelid) =
            'private.has_org_capability(''content_management''::text)'
          and policy.polwithcheck is null
        )
      )
  ) <> 3 then
    raise exception 'Piece INSERT, UPDATE, or DELETE policy changed';
  end if;

  if (
    select pg_catalog.count(*)
    from pg_catalog.pg_auth_members as membership
    where membership.roleid = 'phase3_authorization_owner'::pg_catalog.regrole
      and membership.member = 'postgres'::pg_catalog.regrole
  ) <> 1
  or not exists (
    select 1
    from pg_catalog.pg_auth_members as membership
    where membership.roleid = 'phase3_authorization_owner'::pg_catalog.regrole
      and membership.member = 'postgres'::pg_catalog.regrole
      and membership.grantor = 'supabase_admin'::pg_catalog.regrole
      and membership.admin_option = true
      and membership.inherit_option = false
      and membership.set_option = false
  )
  or pg_catalog.has_schema_privilege(
    'phase3_authorization_owner', 'private', 'CREATE'
  ) then
    raise exception 'Authorization-owner membership options or schema privilege drifted';
  end if;
end;
$$;
select 'PIECES_RLS|PASS|catalog_hardening_write_policies_and_no_cycle';

create function pg_temp.legacy_piece_ids(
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
  select coalesce(pg_catalog.array_agg(piece.id order by piece.id), array[]::uuid[])
  into result
  from public.pieces as piece
  where (
    target_organization_id is null
    or target_organization_id = '00000000-0000-0000-0000-000000000001'::uuid
  )
  and private.can_read_piece(piece.id);
  return result;
end;
$$;

set local role authenticated;
create function pg_temp.actual_piece_ids(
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
  if current_user <> 'authenticated'
     or pg_catalog.current_setting('row_security') <> 'on' then
    raise exception 'Actual Piece probe is not running as authenticated with RLS';
  end if;
  perform pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.json_build_object(
      'sub', target_user_id,
      'role', 'authenticated'
    )::text,
    true
  );
  select coalesce(pg_catalog.array_agg(piece.id order by piece.id), array[]::uuid[])
  into result
  from public.pieces as piece
  where (
    target_organization_id is null
    or target_organization_id = '00000000-0000-0000-0000-000000000001'::uuid
  );
  return result;
end;
$$;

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
  if current_user <> 'authenticated'
     or pg_catalog.current_setting('row_security') <> 'on' then
    raise exception 'Actual Piece-file probe is not running as authenticated with RLS';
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
    expected := pg_temp.legacy_piece_ids(
      actor.user_id,
      '00000000-0000-0000-0000-000000000001'
    );
    actual := pg_temp.actual_piece_ids(
      actor.user_id,
      '00000000-0000-0000-0000-000000000001'
    );
    if actual is distinct from expected then
      raise exception 'Synthetic Piece ID mismatch for actor % (%/%): expected %, got %',
        actor.user_id, actor.role, actor.status, expected, actual;
    end if;
    if actor.status = 'active'
       and pg_catalog.cardinality(actual) <> 25 then
      raise exception 'Active synthetic actor % returned % Pieces, expected 25',
        actor.user_id, pg_catalog.cardinality(actual);
    end if;
    if actor.status <> 'active' and actual <> array[]::uuid[] then
      raise exception 'Non-active synthetic actor % retained Piece access: %',
        actor.user_id, actual;
    end if;
  end loop;
end;
$$;
select 'PIECES_RLS|PASS|all_synthetic_actor_exact_identifier_sets';

set local session_replication_role = replica;

insert into auth.users (
  id, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select
  actor.user_id,
  'pieces-rls-' || actor.ordinality || '@example.invalid',
  '{}'::jsonb,
  '{}'::jsonb,
  pg_catalog.now(),
  pg_catalog.now()
from pg_catalog.unnest(array[
  'a8601000-0000-4000-8000-000000000001'::uuid,
  'a8601000-0000-4000-8000-000000000002'::uuid,
  'a8601000-0000-4000-8000-000000000003'::uuid,
  'a8601000-0000-4000-8000-000000000004'::uuid,
  'a8601000-0000-4000-8000-000000000005'::uuid,
  'a8601000-0000-4000-8000-000000000006'::uuid,
  'a8601000-0000-4000-8000-000000000007'::uuid,
  'a8601000-0000-4000-8000-000000000008'::uuid,
  'a8601000-0000-4000-8000-000000000009'::uuid,
  'a8601000-0000-4000-8000-00000000000a'::uuid,
  'a8601000-0000-4000-8000-00000000000b'::uuid,
  'a8601000-0000-4000-8000-00000000000c'::uuid,
  'a8601000-0000-4000-8000-00000000000d'::uuid,
  'a8601000-0000-4000-8000-00000000000e'::uuid,
  'a8601000-0000-4000-8000-00000000000f'::uuid
]) with ordinality as actor(user_id, ordinality);

insert into public.organization_memberships (
  id, user_id, email_normalized, display_name, role, status,
  guest_can_view_sheet_music, guest_access_expires_at, approved_at,
  onboarding_method, account_setup_status
) values
  ('a8601000-0000-4000-8000-000000000001', 'a8601000-0000-4000-8000-000000000001', 'pieces-owner@example.invalid', 'Owner', 'owner', 'active', false, null, now(), 'admin_created', 'ready'),
  ('a8601000-0000-4000-8000-000000000002', 'a8601000-0000-4000-8000-000000000002', 'pieces-admin@example.invalid', 'Admin', 'admin', 'active', false, null, now(), 'admin_created', 'ready'),
  ('a8601000-0000-4000-8000-000000000003', 'a8601000-0000-4000-8000-000000000003', 'pieces-member-a1@example.invalid', 'Member A1', 'member', 'active', false, null, now(), 'admin_created', 'ready'),
  ('a8601000-0000-4000-8000-000000000004', 'a8601000-0000-4000-8000-000000000004', 'pieces-member-a2@example.invalid', 'Member A2', 'member', 'active', false, null, now(), 'admin_created', 'ready'),
  ('a8601000-0000-4000-8000-000000000005', 'a8601000-0000-4000-8000-000000000005', 'pieces-member-none@example.invalid', 'Member none', 'member', 'active', false, null, now(), 'admin_created', 'ready'),
  ('a8601000-0000-4000-8000-000000000006', 'a8601000-0000-4000-8000-000000000006', 'pieces-member-archived@example.invalid', 'Member archived Ensemble', 'member', 'active', false, null, now(), 'admin_created', 'ready'),
  ('a8601000-0000-4000-8000-000000000007', 'a8601000-0000-4000-8000-000000000007', 'pieces-guest@example.invalid', 'Guest', 'guest', 'active', false, now() + interval '1 day', now(), 'admin_created', 'ready'),
  ('a8601000-0000-4000-8000-000000000008', 'a8601000-0000-4000-8000-000000000008', 'pieces-guest-expired@example.invalid', 'Expired guest', 'guest', 'active', true, now() - interval '1 day', now(), 'admin_created', 'ready'),
  ('a8601000-0000-4000-8000-000000000009', 'a8601000-0000-4000-8000-000000000009', 'pieces-pending@example.invalid', 'Pending', 'member', 'pending', false, null, null, 'admin_created', 'ready'),
  ('a8601000-0000-4000-8000-00000000000a', 'a8601000-0000-4000-8000-00000000000a', 'pieces-inactive@example.invalid', 'Inactive', 'member', 'inactive', false, null, now(), 'admin_created', 'ready'),
  ('a8601000-0000-4000-8000-00000000000b', 'a8601000-0000-4000-8000-00000000000b', 'pieces-rejected@example.invalid', 'Rejected', 'member', 'rejected', false, null, null, 'admin_created', 'ready'),
  ('a8601000-0000-4000-8000-00000000000f', 'a8601000-0000-4000-8000-00000000000f', 'pieces-blocked@example.invalid', 'Blocked', 'member', 'blocked', false, null, now(), 'admin_created', 'ready'),
  ('a8601000-0000-4000-8000-00000000000d', 'a8601000-0000-4000-8000-00000000000d', 'pieces-cross@example.invalid', 'Other ensemble', 'member', 'active', false, null, now(), 'admin_created', 'ready'),
  ('a8601000-0000-4000-8000-00000000000e', 'a8601000-0000-4000-8000-00000000000e', 'pieces-suspended-owner@example.invalid', 'Inactive owner', 'owner', 'inactive', false, null, now(), 'admin_created', 'ready');

insert into public.ensembles (
  id, name, short_name, status, sort_order
) values
  ('a8603000-0000-4000-8000-000000000001', 'A1', 'A1', 'active', 1),
  ('a8603000-0000-4000-8000-000000000002', 'A2', 'A2', 'active', 2),
  ('a8603000-0000-4000-8000-000000000003', 'Archived', 'AR', 'archived', 3),
  ('a8603000-0000-4000-8000-000000000004', 'B1', 'B1', 'active', 1);

insert into public.ensemble_memberships (
  id, organization_membership_id, ensemble_id
) values
  ('a8604000-0000-4000-8000-000000000001', 'a8601000-0000-4000-8000-000000000003', 'a8603000-0000-4000-8000-000000000001'),
  ('a8604000-0000-4000-8000-000000000002', 'a8601000-0000-4000-8000-000000000004', 'a8603000-0000-4000-8000-000000000002'),
  ('a8604000-0000-4000-8000-000000000003', 'a8601000-0000-4000-8000-000000000006', 'a8603000-0000-4000-8000-000000000003'),
  ('a8604000-0000-4000-8000-000000000004', 'a8601000-0000-4000-8000-000000000007', 'a8603000-0000-4000-8000-000000000001'),
  ('a8604000-0000-4000-8000-000000000005', 'a8601000-0000-4000-8000-000000000008', 'a8603000-0000-4000-8000-000000000001'),
  ('a8604000-0000-4000-8000-000000000006', 'a8601000-0000-4000-8000-000000000009', 'a8603000-0000-4000-8000-000000000001'),
  ('a8604000-0000-4000-8000-000000000007', 'a8601000-0000-4000-8000-00000000000a', 'a8603000-0000-4000-8000-000000000001'),
  ('a8604000-0000-4000-8000-000000000008', 'a8601000-0000-4000-8000-00000000000b', 'a8603000-0000-4000-8000-000000000001'),
  ('a8604000-0000-4000-8000-000000000009', 'a8601000-0000-4000-8000-00000000000f', 'a8603000-0000-4000-8000-000000000001'),
  ('a8604000-0000-4000-8000-00000000000a', 'a8601000-0000-4000-8000-00000000000d', 'a8603000-0000-4000-8000-000000000004');

insert into public.pieces (
  id, title, slug, status, is_visible, sort_order
) values
  ('a8602000-0000-4000-8000-000000000001', 'Unbound', 'unbound', 'ready', true, 1),
  ('a8602000-0000-4000-8000-000000000002', 'A1 active', 'a1-active', 'ready', true, 2),
  ('a8602000-0000-4000-8000-000000000003', 'A2 active', 'a2-active', 'ready', true, 3),
  ('a8602000-0000-4000-8000-000000000004', 'Multi Ensemble', 'multi-ensemble', 'ready', true, 4),
  ('a8602000-0000-4000-8000-000000000005', 'Hidden', 'hidden', 'ready', false, 5),
  ('a8602000-0000-4000-8000-000000000006', 'Archived allowed', 'archived-allowed', 'archived', true, 6),
  ('a8602000-0000-4000-8000-000000000007', 'Ready archived association', 'ready-archived-association', 'ready', true, 7),
  ('a8602000-0000-4000-8000-000000000008', 'Guest published', 'guest-published', 'ready', true, 8),
  ('a8602000-0000-4000-8000-000000000009', 'Guest unpublished', 'guest-unpublished', 'ready', true, 9),
  ('a8602000-0000-4000-8000-00000000000a', 'Archived active association', 'archived-active-association', 'archived', true, 10),
  ('a8602000-0000-4000-8000-00000000000b', 'Inactive Ensemble only', 'inactive-ensemble-only', 'ready', true, 11),
  ('a8602000-0000-4000-8000-00000000000c', 'Foreign B', 'foreign-b', 'ready', true, 1),
  ('a8602000-0000-4000-8000-00000000000d', 'Suspended Organization', 'suspended-organization', 'ready', true, 1);

insert into public.ensemble_pieces (
  id, ensemble_id, piece_id, status, sort_order
) values
  ('a8605000-0000-4000-8000-000000000001', 'a8603000-0000-4000-8000-000000000001', 'a8602000-0000-4000-8000-000000000002', 'active', 1),
  ('a8605000-0000-4000-8000-000000000002', 'a8603000-0000-4000-8000-000000000002', 'a8602000-0000-4000-8000-000000000003', 'active', 1),
  ('a8605000-0000-4000-8000-000000000003', 'a8603000-0000-4000-8000-000000000001', 'a8602000-0000-4000-8000-000000000004', 'active', 2),
  ('a8605000-0000-4000-8000-000000000004', 'a8603000-0000-4000-8000-000000000002', 'a8602000-0000-4000-8000-000000000004', 'active', 2),
  ('a8605000-0000-4000-8000-000000000005', 'a8603000-0000-4000-8000-000000000001', 'a8602000-0000-4000-8000-000000000005', 'active', 3),
  ('a8605000-0000-4000-8000-000000000006', 'a8603000-0000-4000-8000-000000000001', 'a8602000-0000-4000-8000-000000000006', 'archived', 4),
  ('a8605000-0000-4000-8000-000000000007', 'a8603000-0000-4000-8000-000000000001', 'a8602000-0000-4000-8000-000000000007', 'archived', 5),
  ('a8605000-0000-4000-8000-000000000008', 'a8603000-0000-4000-8000-000000000001', 'a8602000-0000-4000-8000-000000000008', 'active', 6),
  ('a8605000-0000-4000-8000-000000000009', 'a8603000-0000-4000-8000-000000000001', 'a8602000-0000-4000-8000-000000000009', 'active', 7),
  ('a8605000-0000-4000-8000-00000000000a', 'a8603000-0000-4000-8000-000000000001', 'a8602000-0000-4000-8000-00000000000a', 'active', 8),
  ('a8605000-0000-4000-8000-00000000000b', 'a8603000-0000-4000-8000-000000000003', 'a8602000-0000-4000-8000-00000000000b', 'active', 1),
  ('a8605000-0000-4000-8000-00000000000c', 'a8603000-0000-4000-8000-000000000004', 'a8602000-0000-4000-8000-00000000000c', 'active', 1);

insert into public.projects (
  id, title, slug, starts_at, is_published
) values
  ('a8606000-0000-4000-8000-000000000001', 'Published', 'published', now() + interval '1 day', true),
  ('a8606000-0000-4000-8000-000000000002', 'Unpublished', 'unpublished', now() + interval '2 days', false);

insert into public.project_ensembles (
  id, project_id, ensemble_id
) values
  ('a8607000-0000-4000-8000-000000000001', 'a8606000-0000-4000-8000-000000000001', 'a8603000-0000-4000-8000-000000000001'),
  ('a8607000-0000-4000-8000-000000000002', 'a8606000-0000-4000-8000-000000000002', 'a8603000-0000-4000-8000-000000000001');

insert into public.project_pieces (project_id, piece_id, sort_order
) values
  ('a8606000-0000-4000-8000-000000000001', 'a8602000-0000-4000-8000-000000000008', 1),
  ('a8606000-0000-4000-8000-000000000002', 'a8602000-0000-4000-8000-000000000009', 1);

set local session_replication_role = origin;

do $$
declare
  actor record;
  legacy uuid[];
  actual uuid[];
begin
  for actor in
    select *
    from (values
      ('owner', 'a8601000-0000-4000-8000-000000000001'::uuid, array[
        'a8602000-0000-4000-8000-000000000001'::uuid, 'a8602000-0000-4000-8000-000000000002'::uuid, 'a8602000-0000-4000-8000-000000000003'::uuid, 'a8602000-0000-4000-8000-000000000004'::uuid, 'a8602000-0000-4000-8000-000000000005'::uuid, 'a8602000-0000-4000-8000-000000000006'::uuid, 'a8602000-0000-4000-8000-000000000007'::uuid, 'a8602000-0000-4000-8000-000000000008'::uuid, 'a8602000-0000-4000-8000-000000000009'::uuid, 'a8602000-0000-4000-8000-00000000000a'::uuid, 'a8602000-0000-4000-8000-00000000000b'::uuid, 'a8602000-0000-4000-8000-00000000000c'::uuid, 'a8602000-0000-4000-8000-00000000000d'::uuid
      ]),
      ('admin', 'a8601000-0000-4000-8000-000000000002'::uuid, array[
        'a8602000-0000-4000-8000-000000000001'::uuid, 'a8602000-0000-4000-8000-000000000002'::uuid, 'a8602000-0000-4000-8000-000000000003'::uuid, 'a8602000-0000-4000-8000-000000000004'::uuid, 'a8602000-0000-4000-8000-000000000005'::uuid, 'a8602000-0000-4000-8000-000000000006'::uuid, 'a8602000-0000-4000-8000-000000000007'::uuid, 'a8602000-0000-4000-8000-000000000008'::uuid, 'a8602000-0000-4000-8000-000000000009'::uuid, 'a8602000-0000-4000-8000-00000000000a'::uuid, 'a8602000-0000-4000-8000-00000000000b'::uuid, 'a8602000-0000-4000-8000-00000000000c'::uuid, 'a8602000-0000-4000-8000-00000000000d'::uuid
      ]),
      ('member_a1', 'a8601000-0000-4000-8000-000000000003'::uuid, array[
        'a8602000-0000-4000-8000-000000000002'::uuid, 'a8602000-0000-4000-8000-000000000004'::uuid, 'a8602000-0000-4000-8000-000000000008'::uuid, 'a8602000-0000-4000-8000-000000000009'::uuid, 'a8602000-0000-4000-8000-00000000000a'::uuid
      ]),
      ('member_a2', 'a8601000-0000-4000-8000-000000000004'::uuid, array[
        'a8602000-0000-4000-8000-000000000003'::uuid, 'a8602000-0000-4000-8000-000000000004'::uuid
      ]),
      ('member_no_ensemble', 'a8601000-0000-4000-8000-000000000005'::uuid, array[]::uuid[]),
      ('member_archived_ensemble', 'a8601000-0000-4000-8000-000000000006'::uuid, array[]::uuid[]),
      ('active_guest', 'a8601000-0000-4000-8000-000000000007'::uuid, array['a8602000-0000-4000-8000-000000000008'::uuid]),
      ('expired_guest', 'a8601000-0000-4000-8000-000000000008'::uuid, array[]::uuid[]),
      ('pending', 'a8601000-0000-4000-8000-000000000009'::uuid, array[]::uuid[]),
      ('inactive', 'a8601000-0000-4000-8000-00000000000a'::uuid, array[]::uuid[]),
      ('rejected', 'a8601000-0000-4000-8000-00000000000b'::uuid, array[]::uuid[]),
      ('missing_membership', 'a8601000-0000-4000-8000-00000000000c'::uuid, array[]::uuid[]),
      ('blocked', 'a8601000-0000-4000-8000-00000000000f'::uuid, array[]::uuid[]),
      ('other_ensemble', 'a8601000-0000-4000-8000-00000000000d'::uuid, array['a8602000-0000-4000-8000-00000000000c'::uuid]),
      ('inactive_owner', 'a8601000-0000-4000-8000-00000000000e'::uuid, array[]::uuid[])
    ) as expected(label, user_id, piece_ids)
  loop
    legacy := array(select id from unnest(pg_temp.legacy_piece_ids(actor.user_id)) id where id::text like 'a8602000-%' order by id);
    actual := array(select id from unnest(pg_temp.actual_piece_ids(actor.user_id)) id where id::text like 'a8602000-%' order by id);
    if legacy is distinct from actor.piece_ids
       or actual is distinct from actor.piece_ids
       or actual is distinct from legacy then
      raise exception 'Purpose-built Piece IDs for % differ: expected %, legacy %, actual %',
        actor.label, actor.piece_ids, legacy, actual;
    end if;
  end loop;
end;
$$;
select 'PIECES_RLS|PASS|purpose_built_authorization_matrix_exact_ids';

do $$
declare
  target constant uuid := 'a8602000-0000-4000-8000-000000000006';
  singer constant uuid := 'a8601000-0000-4000-8000-000000000003';
  task_id uuid;
  blocking_constraint text;
  link text;
  state text;
begin
  update public.ensemble_pieces set status = 'active' where piece_id = target;
  insert into public.practice_assignments(ensemble_id, piece_id, title, is_active, audience_scope)
    values ('a8603000-0000-4000-8000-000000000001', target, 'Linked exercise', true, 'all')
    returning id into task_id;
  insert into public.practice_assignment_completions(user_id, resource_id, completed_at)
    values (singer, task_id, now());
  insert into public.recordings(project_id, piece_id, title, recording_type, external_url, is_published)
    values ('a8606000-0000-4000-8000-000000000001', target, 'Restricted', 'external_link', 'https://example.invalid/restricted', true);
  foreach link in array array['active','archived'] loop
    update public.ensemble_pieces set status = link where piece_id = target;
    foreach state in array array['in_progress','ready','archived'] loop
      update public.pieces set status = state where id = target;
      if (target = any(pg_temp.actual_piece_ids(singer))) <> (link = 'active')
         or (target = any(pg_temp.legacy_piece_ids(singer))) <> (link = 'active') then
        raise exception 'Inconsistent repertoire access for %, %', link, state;
      end if;
    end loop;
  end loop;
  begin
    delete from public.pieces where id = target;
    raise exception 'Deletion silently widened the audience of a linked recording';
  exception when foreign_key_violation then
    get stacked diagnostics blocking_constraint = constraint_name;
    if blocking_constraint is distinct from 'recordings_organization_piece_fkey' then raise; end if;
  end;
  if not exists (select 1 from public.practice_assignment_completions where resource_id = task_id) then
    raise exception 'Blocked deletion lost assignment progress';
  end if;
  delete from public.recordings where piece_id = target;
  delete from public.pieces where id = target;
  if exists (select 1 from public.practice_assignments where id = task_id)
     or exists (select 1 from public.practice_assignment_completions where resource_id = task_id) then
    raise exception 'Deleted piece left a task or completion behind';
  end if;
  if exists (select 1 from public.ensemble_pieces where piece_id = target) then
    raise exception 'Piece deletion left an archived association';
  end if;
end;
$$;

do $$
declare
  member_id constant uuid := 'a8601000-0000-4000-8000-000000000003';
  readable_keys text[];
begin
  if 'a8602000-0000-4000-8000-00000000000c'::uuid = any(
       pg_temp.actual_piece_ids(member_id, null)
     )
     or 'a8602000-0000-4000-8000-000000000001'::uuid = any(pg_temp.actual_piece_ids('a8601000-0000-4000-8000-00000000000d')) then
    raise exception 'Direct foreign Piece identifier access was not denied';
  end if;

  select readable.authorization_keys
  into readable_keys
  from private.current_user_readable_pieces() as readable;

  if private.can_read_piece('a8602000-0000-4000-8000-000000000002')
     or private.can_read_piece(null)
     or readable_keys is null
     or exists (
       select 1
       from pg_catalog.unnest(readable_keys) as readable_key(value)
       where readable_key.value is null
          or readable_key.value !~
            '^(manage|piece:[0-9a-f-]{36})$'
     ) then
    raise exception 'Null Piece identifiers were not denied';
  end if;
end;
$$;
select 'PIECES_RLS|PASS|foreign_and_null_identifiers_denied';

do $$
declare
  actor_id constant uuid := 'cd000001-0000-4000-8000-000000000003';
  target_piece_id uuid;
  target_file_id uuid;
begin
  perform pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.json_build_object(
      'sub', actor_id,
      'role', 'authenticated'
    )::text,
    true
  );
  select file.piece_id, file.id
  into target_piece_id, target_file_id
  from public.piece_files as file
  where private.can_read_piece(file.piece_id)
    and not private.can_read_piece_file(file.piece_id, file.id
    )
  order by file.id
  limit 1;

  if target_piece_id is null
     or target_piece_id <> all(pg_temp.actual_piece_ids(
       actor_id, '00000000-0000-0000-0000-000000000001'
     ))
     or target_file_id = any(pg_temp.actual_piece_file_ids(
       actor_id, '00000000-0000-0000-0000-000000000001'
     )) then
    raise exception 'Narrower Piece-file visibility incorrectly narrowed Piece visibility';
  end if;
end;
$$;
select 'PIECES_RLS|PASS|piece_visibility_independent_of_narrower_file_visibility';

select pg_catalog.set_config(
  'request.jwt.claims',
  '{"sub":"a8601000-0000-4000-8000-000000000003","role":"authenticated"}',
  true
);
set local role authenticated;
do $$
declare
  affected integer;
begin
  update public.pieces
  set title = title || ' denied'
  ;
  get diagnostics affected = row_count;
  if affected <> 0 then
    raise exception 'Ordinary member updated Pieces';
  end if;

  delete from public.pieces
  ;
  get diagnostics affected = row_count;
  if affected <> 0 then
    raise exception 'Ordinary member deleted Pieces';
  end if;

  begin
    insert into public.pieces (
      id, title, slug, status, is_visible
    ) values (
      'a8602000-0000-4000-8000-0000000000f1',
      'Denied member insert', 'denied-member-insert', 'ready', true
    );
    raise exception 'Ordinary member inserted a Piece';
  exception when insufficient_privilege then
    null;
  end;
end;
$$;
set local role postgres;
select 'PIECES_RLS|PASS|member_write_behavior_unchanged';

select pg_catalog.set_config(
  'request.jwt.claims',
  '{"sub":"a8601000-0000-4000-8000-000000000001","role":"authenticated"}',
  true
);
set local role authenticated;
do $$
begin
  update public.pieces
  set title = title || ' owner update'
  where id = 'a8602000-0000-4000-8000-000000000001';
  if not found then
    raise exception 'Owner could not update an unbound Piece';
  end if;
  delete from public.pieces
  where id = 'a8602000-0000-4000-8000-000000000001';
  if not found then
    raise exception 'Owner could not delete an unbound Piece';
  end if;
end;
$$;
set local role postgres;

select pg_catalog.set_config(
  'request.jwt.claims',
  '{"sub":"a8601000-0000-4000-8000-000000000002","role":"authenticated"}',
  true
);
set local role authenticated;
do $$
declare
  returned_id uuid;
begin
  insert into public.pieces (
    id, title, slug, status, is_visible
  ) values (
    'a8602000-0000-4000-8000-0000000000f2',
    'Admin write probe', 'admin-write-probe', 'ready', true
  )
  returning id into returned_id;
  if returned_id <> 'a8602000-0000-4000-8000-0000000000f2'::uuid then
    raise exception 'Admin INSERT RETURNING did not expose the inserted Piece';
  end if;
  update public.pieces
  set title = 'Admin write probe updated'
  where id = 'a8602000-0000-4000-8000-0000000000f2';
  if not found then
    raise exception 'Admin could not update an inserted Piece';
  end if;
  delete from public.pieces
  where id = 'a8602000-0000-4000-8000-0000000000f2';
  if not found then
    raise exception 'Admin could not delete an inserted Piece';
  end if;
end;
$$;
set local role postgres;
select 'PIECES_RLS|PASS|owner_and_admin_write_behavior_unchanged';

rollback;
select 'PIECES_RLS|PASS|residue_rollback';
