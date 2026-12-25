-- Phase 6.5E exact-Ensemble Rehearsal and Attendance authority harness.
-- Local test infrastructure only: every fixture and mutation rolls back.

\set ON_ERROR_STOP on
\pset format unaligned
\pset tuples_only on

begin;
insert into public.choir (id, slug, name, status)
values ('00000000-0000-0000-0000-000000000001', 'choirspace', 'Choirspace', 'active')
on conflict (id) do nothing;
insert into public.organization_settings(id, organization_name, is_active)
select id, name, true from public.choir on conflict (id) do nothing;

set local lock_timeout = '5s';
set local statement_timeout = '120s';

insert into auth.users (
  id, email, encrypted_password, raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at
) values
  ('69810000-0000-4000-8000-000000000001', '65e-owner-a@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('69810000-0000-4000-8000-000000000002', '65e-admin-a@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('69810000-0000-4000-8000-000000000003', '65e-partial@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('69810000-0000-4000-8000-000000000004', '65e-multi@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('69810000-0000-4000-8000-000000000005', '65e-a2-only@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('69810000-0000-4000-8000-000000000006', '65e-guest@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('69810000-0000-4000-8000-000000000007', '65e-member-b@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('69810000-0000-4000-8000-000000000008', '65e-owner-s@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('69810000-0000-4000-8000-000000000009', '65e-inactive@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now());

insert into public.organization_memberships (
  id, user_id, email_normalized, display_name, role, status,
  onboarding_method, account_setup_status, guest_can_view_sheet_music,
  guest_access_expires_at, approved_at
) values
  ('69820000-0000-4000-8000-000000000001', '69810000-0000-4000-8000-000000000001', '65e-owner-a@example.invalid', 'Owner A', 'owner', 'active', 'admin_created', 'ready', false, null, now()),
  ('69820000-0000-4000-8000-000000000002', '69810000-0000-4000-8000-000000000002', '65e-admin-a@example.invalid', 'Admin A', 'admin', 'active', 'admin_created', 'ready', false, null, now()),
  ('69820000-0000-4000-8000-000000000003', '69810000-0000-4000-8000-000000000003', '65e-partial@example.invalid', 'Partial A1', 'member', 'active', 'admin_created', 'ready', false, null, now()),
  ('69820000-0000-4000-8000-000000000004', '69810000-0000-4000-8000-000000000004', '65e-multi@example.invalid', 'Multi A1 A2', 'member', 'active', 'admin_created', 'ready', false, null, now()),
  ('69820000-0000-4000-8000-000000000005', '69810000-0000-4000-8000-000000000005', '65e-a2-only@example.invalid', 'A2 only', 'member', 'active', 'admin_created', 'ready', false, null, now()),
  ('69820000-0000-4000-8000-000000000006', '69810000-0000-4000-8000-000000000006', '65e-guest@example.invalid', 'Guest A1', 'guest', 'active', 'admin_created', 'ready', true, now() + interval '30 days', now()),
  ('69820000-0000-4000-8000-000000000007', '69810000-0000-4000-8000-000000000007', '65e-member-b@example.invalid', 'Member B', 'member', 'active', 'admin_created', 'ready', false, null, now()),
  ('69820000-0000-4000-8000-000000000008', '69810000-0000-4000-8000-000000000008', '65e-owner-s@example.invalid', 'Owner S', 'owner', 'inactive', 'admin_created', 'ready', false, null, now()),
  ('69820000-0000-4000-8000-000000000009', '69810000-0000-4000-8000-000000000009', '65e-inactive@example.invalid', 'Inactive A1', 'member', 'inactive', 'admin_created', 'ready', false, null, now());

insert into public.ensembles (id, name, short_name, status, sort_order) values
  ('69830000-0000-4000-8000-000000000001', 'A1', 'A1', 'active', 10),
  ('69830000-0000-4000-8000-000000000002', 'A2', 'A2', 'active', 20),
  ('69830000-0000-4000-8000-000000000003', 'A archived', 'AX', 'archived', 30),
  ('69830000-0000-4000-8000-000000000004', 'B1', 'B1', 'active', 10),
  ('69830000-0000-4000-8000-000000000005', 'S1', 'S1', 'active', 10);

insert into public.voice_groups (
  id, ensemble_id, name, short_name, sort_order, is_active
) values
  ('69840000-0000-4000-8000-000000000011', '69830000-0000-4000-8000-000000000001', 'Soprano A1', 'S1', 10, true),
  ('69840000-0000-4000-8000-000000000012', '69830000-0000-4000-8000-000000000001', 'Alto A1', 'A1', 20, true),
  ('69840000-0000-4000-8000-000000000021', '69830000-0000-4000-8000-000000000002', 'Alto A2', 'A2', 10, true),
  ('69840000-0000-4000-8000-000000000031', '69830000-0000-4000-8000-000000000003', 'Archived voice', 'AX', 10, true),
  ('69840000-0000-4000-8000-000000000041', '69830000-0000-4000-8000-000000000004', 'Soprano B1', 'SB', 10, true),
  ('69840000-0000-4000-8000-000000000051', '69830000-0000-4000-8000-000000000005', 'Soprano S1', 'SS', 10, true);

insert into public.ensemble_memberships (
  id, organization_membership_id, ensemble_id, voice_group_id
) values
  ('69850000-0000-4000-8000-000000000001', '69820000-0000-4000-8000-000000000003', '69830000-0000-4000-8000-000000000001', '69840000-0000-4000-8000-000000000011'),
  ('69850000-0000-4000-8000-000000000002', '69820000-0000-4000-8000-000000000004', '69830000-0000-4000-8000-000000000001', '69840000-0000-4000-8000-000000000011'),
  ('69850000-0000-4000-8000-000000000003', '69820000-0000-4000-8000-000000000004', '69830000-0000-4000-8000-000000000002', '69840000-0000-4000-8000-000000000021'),
  ('69850000-0000-4000-8000-000000000004', '69820000-0000-4000-8000-000000000005', '69830000-0000-4000-8000-000000000002', '69840000-0000-4000-8000-000000000021'),
  ('69850000-0000-4000-8000-000000000005', '69820000-0000-4000-8000-000000000006', '69830000-0000-4000-8000-000000000001', '69840000-0000-4000-8000-000000000012'),
  ('69850000-0000-4000-8000-000000000006', '69820000-0000-4000-8000-000000000007', '69830000-0000-4000-8000-000000000004', '69840000-0000-4000-8000-000000000041'),
  ('69850000-0000-4000-8000-000000000007', '69820000-0000-4000-8000-000000000009', '69830000-0000-4000-8000-000000000001', '69840000-0000-4000-8000-000000000011');

insert into public.rehearsals (
  id, ensemble_id, starts_at, ends_at, type,
  audience_scope, planned_notes, archive_summary, archived_at
) values
  ('69860000-0000-4000-8000-000000000001', '69830000-0000-4000-8000-000000000001', now() + interval '7 days', now() + interval '7 days 2 hours', 'sectional', 'selected', 'A1 plan', null, null),
  ('69860000-0000-4000-8000-000000000002', '69830000-0000-4000-8000-000000000002', now() + interval '8 days', now() + interval '8 days 2 hours', 'sectional', 'selected', 'A2 plan', null, null),
  ('69860000-0000-4000-8000-000000000003', '69830000-0000-4000-8000-000000000003', now() - interval '30 days', now() - interval '30 days' + interval '2 hours', 'regular', 'all', null, 'Archived Ensemble history', now() - interval '29 days'),
  ('69860000-0000-4000-8000-000000000004', '69830000-0000-4000-8000-000000000004', now() + interval '7 days', now() + interval '7 days 2 hours', 'sectional', 'selected', 'B plan', null, null),
  ('69860000-0000-4000-8000-000000000005', '69830000-0000-4000-8000-000000000005', now() + interval '7 days', now() + interval '7 days 2 hours', 'regular', 'all', 'Suspended plan', null, null),
  ('69860000-0000-4000-8000-000000000006', '69830000-0000-4000-8000-000000000003', now() - interval '90 days', now() - interval '90 days' + interval '2 hours', 'regular', 'all', null, 'Former legacy history', now() - interval '89 days');

insert into public.rehearsal_voice_groups (ensemble_id, rehearsal_id, voice_group_id
) values
  ('69830000-0000-4000-8000-000000000001', '69860000-0000-4000-8000-000000000001', '69840000-0000-4000-8000-000000000011'),
  ('69830000-0000-4000-8000-000000000002', '69860000-0000-4000-8000-000000000002', '69840000-0000-4000-8000-000000000021'),
  ('69830000-0000-4000-8000-000000000004', '69860000-0000-4000-8000-000000000004', '69840000-0000-4000-8000-000000000041');

insert into public.rehearsal_attendance (
  id, rehearsal_id, user_id, attended, note
) values
  ('69870000-0000-4000-8000-000000000001', '69860000-0000-4000-8000-000000000001', '69810000-0000-4000-8000-000000000003', true, 'historical partial'),
  ('69870000-0000-4000-8000-000000000002', '69860000-0000-4000-8000-000000000001', '69810000-0000-4000-8000-000000000009', false, 'historical inactive'),
  ('69870000-0000-4000-8000-000000000003', '69860000-0000-4000-8000-000000000003', '69810000-0000-4000-8000-000000000004', true, 'archived ensemble history'),
  ('69870000-0000-4000-8000-000000000004', '69860000-0000-4000-8000-000000000006', '69810000-0000-4000-8000-000000000003', true, 'legacy history');

do $$
begin
  if not (select attnotnull from pg_catalog.pg_attribute
      where attrelid = 'public.rehearsals'::regclass and attname = 'ensemble_id')
     or exists (select 1 from pg_catalog.pg_attribute
       where attrelid = 'public.rehearsal_attendance'::regclass
         and attname = 'ensemble_id' and not attisdropped)
     or not exists (select 1 from pg_catalog.pg_constraint
       where conrelid = 'public.rehearsals'::regclass
         and conname = 'rehearsals_organization_ensemble_fkey') then
    raise exception 'Phase 6.5E schema contract drift';
  end if;
end;
$$;
select 'PHASE6_5E|PASS|schema_and_derived_attendance_contract';

do $$
begin
  begin
    insert into public.rehearsals (ensemble_id, starts_at)
    values ('69830000-0000-4000-8000-000000000094', now());
    raise exception 'unknown Rehearsal parent succeeded';
  exception when foreign_key_violation then null;
  end;

  begin
    insert into public.rehearsal_voice_groups (ensemble_id, rehearsal_id, voice_group_id
    ) values (
      '69830000-0000-4000-8000-000000000002',
      '69860000-0000-4000-8000-000000000001',
      '69840000-0000-4000-8000-000000000021'
    );
    raise exception 'cross-Ensemble audience succeeded';
  exception when foreign_key_violation then null;
  end;

  begin
    insert into public.rehearsal_voice_groups (ensemble_id, rehearsal_id, voice_group_id
    ) values (
      '69830000-0000-4000-8000-000000000001',
      '69860000-0000-4000-8000-000000000001',
      '69840000-0000-4000-8000-000000000041'
    );
    raise exception 'other Ensemble voice group audience succeeded';
  exception when foreign_key_violation or check_violation then null;
  end;
end;
$$;
select 'PHASE6_5E|PASS|composite_and_audience_integrity';

select pg_catalog.set_config('request.jwt.claims', '{"sub":"69810000-0000-4000-8000-000000000003","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  if (select count(*) from public.rehearsals) <> 1
     or not exists (select 1 from public.rehearsals where id = '69860000-0000-4000-8000-000000000001')
     or exists (select 1 from public.rehearsals where id in ('69860000-0000-4000-8000-000000000002', '69860000-0000-4000-8000-000000000006')) then
    raise exception 'partial member exact Rehearsal visibility failed';
  end if;
end;
$$;
select 'PHASE6_5E|PASS|member_partial_exact_visibility';

set local role postgres;
select pg_catalog.set_config('request.jwt.claims', '{"sub":"69810000-0000-4000-8000-000000000004","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  if (select count(*) from public.rehearsals) <> 2
     or not exists (select 1 from public.rehearsals where id = '69860000-0000-4000-8000-000000000001')
     or not exists (select 1 from public.rehearsals where id = '69860000-0000-4000-8000-000000000002') then
    raise exception 'multi-Ensemble member visibility failed';
  end if;
end;
$$;
select 'PHASE6_5E|PASS|member_multi_ensemble_voice_assignments';

set local role postgres;
select pg_catalog.set_config('request.jwt.claims', '{"sub":"69810000-0000-4000-8000-000000000006","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  if exists (select 1 from public.rehearsals) then
    raise exception 'Guest content restriction was bypassed by Ensemble membership';
  end if;
end;
$$;
select 'PHASE6_5E|PASS|guest_existing_content_limit';

set local role postgres;
select pg_catalog.set_config('request.jwt.claims', '{"sub":"69810000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
do $$
declare
  created_a1 uuid;
  created_a2 uuid;
begin
  if exists (select 1 from public.ensemble_memberships
      where organization_membership_id = '69820000-0000-4000-8000-000000000001')
     or (select count(*) from public.rehearsals where id::text like '69860000-%') <> 4
     or not private.can_manage_active_rehearsal_ensemble(
       '69830000-0000-4000-8000-000000000001'
     ) then
    raise exception 'Owner zero-membership active-Ensemble scope failed';
  end if;

  created_a1 := public.save_rehearsal_with_audience('69830000-0000-4000-8000-000000000001', null,
    now() + interval '10 days', now() + interval '10 days 2 hours', 'regular', null, 'created A1', false, 'all', array[]::uuid[]
  );
  created_a2 := public.save_rehearsal_with_audience('69830000-0000-4000-8000-000000000002', null,
    now() + interval '11 days', now() + interval '11 days 2 hours', 'regular', null, 'created A2', false, 'all', array[]::uuid[]
  );
  if created_a1 is null or created_a2 is null then
    raise exception 'Owner exact-Ensemble creation failed';
  end if;

  begin
    perform public.save_rehearsal_with_audience('69830000-0000-4000-8000-000000000001', null,
      now() + interval '12 days', now() + interval '12 days 2 hours', 'sectional', null, null, false, 'selected',
      array['69840000-0000-4000-8000-000000000021'::uuid]
    );
    raise exception 'cross-Ensemble RPC Voice Group succeeded';
  exception when check_violation then null;
  end;

  begin
    perform public.save_rehearsal_with_audience('69830000-0000-4000-8000-000000000003', null,
      now() + interval '12 days', now() + interval '12 days 2 hours', 'regular', null, null, false, 'all', array[]::uuid[]
    );
    raise exception 'archived Ensemble Rehearsal creation succeeded';
  exception when insufficient_privilege then null;
  end;

  begin
    perform public.save_rehearsal_with_audience('69830000-0000-4000-8000-000000000094', null,
      now() + interval '12 days', now() + interval '12 days 2 hours', 'regular', null, null, false, 'all', array[]::uuid[]
    );
    raise exception 'unknown Ensemble Rehearsal RPC succeeded';
  exception when insufficient_privilege then null;
  end;

  begin
    insert into public.rehearsals (ensemble_id, starts_at)
    values (null, now());
    raise exception 'authenticated NULL-parent Rehearsal insert succeeded';
  exception when insufficient_privilege then null;
  end;
end;
$$;
select 'PHASE6_5E|PASS|owner_zero_membership_management_and_creation';

set local role postgres;
select pg_catalog.set_config('request.jwt.claims', '{"sub":"69810000-0000-4000-8000-000000000002","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  if exists (select 1 from public.ensemble_memberships
      where organization_membership_id = '69820000-0000-4000-8000-000000000002')
     or not private.can_manage_rehearsal(
       '69860000-0000-4000-8000-000000000002'
     ) then
    raise exception 'Admin zero-membership management failed';
  end if;
end;
$$;
select 'PHASE6_5E|PASS|admin_zero_membership_management';

set local role postgres;
select pg_catalog.set_config('request.jwt.claims', '{"sub":"69810000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  if not private.can_upsert_rehearsal_attendance_target(
       '69860000-0000-4000-8000-000000000001',
       '69810000-0000-4000-8000-000000000003'
     )
     or private.can_upsert_rehearsal_attendance_target(
       '69860000-0000-4000-8000-000000000001',
       '69810000-0000-4000-8000-000000000005'
     )
     or private.can_upsert_rehearsal_attendance_target(
       '69860000-0000-4000-8000-000000000001',
       '69810000-0000-4000-8000-000000000001'
     )
     or private.can_upsert_rehearsal_attendance_target(
       '69860000-0000-4000-8000-000000000001',
       '69810000-0000-4000-8000-000000000007'
     ) then
    raise exception 'exact-Ensemble attendance eligibility failed';
  end if;
end;
$$;
select 'PHASE6_5E|PASS|attendance_exact_ensemble_targets';

set local role postgres;
delete from public.ensemble_memberships
where id = '69850000-0000-4000-8000-000000000001';

do $$
begin
  if not exists (select 1 from public.rehearsal_attendance
       where id = '69870000-0000-4000-8000-000000000001') then
    raise exception 'Ensemble-membership removal erased historical attendance';
  end if;
end;
$$;

select pg_catalog.set_config('request.jwt.claims', '{"sub":"69810000-0000-4000-8000-000000000003","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  if exists (select 1 from public.rehearsals
      where id = '69860000-0000-4000-8000-000000000001') then
    raise exception 'removed Ensemble association retained workspace access';
  end if;
end;
$$;
select 'PHASE6_5E|PASS|association_removal_preserves_history_revokes_access';

set local role postgres;
select pg_catalog.set_config('request.jwt.claims', '{"sub":"69810000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  if exists (select 1 from public.rehearsals where id in (
       '69860000-0000-4000-8000-000000000003',
       '69860000-0000-4000-8000-000000000006'
     ))
     or private.can_manage_rehearsal(
       '69860000-0000-4000-8000-000000000003'
     ) then
    raise exception 'archived Ensemble runtime state leaked';
  end if;
end;
$$;
select 'PHASE6_5E|PASS|archived_and_legacy_runtime_denied';

set local role postgres;
select pg_catalog.set_config('request.jwt.claims', '{"sub":"69810000-0000-4000-8000-000000000008","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  if exists (select 1 from public.rehearsals)
     or private.can_manage_active_rehearsal_ensemble(
       '69830000-0000-4000-8000-000000000005'
     ) then
    raise exception 'inactive owner exposed Rehearsal authority';
  end if;
end;
$$;
select 'PHASE6_5E|PASS|inactive_owner_denied';

set local role postgres;
do $$
declare
  function_name text;
begin
  foreach function_name in array array[
    'private.can_manage_active_rehearsal_ensemble(uuid)',
    'private.can_manage_rehearsal(uuid)',
    'private.can_read_rehearsal(uuid)',
    'private.is_voice_audience_member(text,text,uuid)',
    'private.can_read_rehearsal_practice_section(uuid,uuid)',
    'private.can_upsert_rehearsal_attendance_target(uuid,uuid)'
  ] loop
    if not exists (select 1 from pg_catalog.pg_proc
      where oid = function_name::regprocedure
        and proowner = 'phase3_authorization_owner'::regrole
        and prosecdef
        and 'search_path=""' = any(coalesce(proconfig, array[]::text[])))
      or has_function_privilege('service_role', function_name, 'EXECUTE') then
      raise exception '% hardening or ACL drift', function_name;
    end if;
  end loop;

  if exists (select 1 from pg_catalog.pg_auth_members
    where member = 'postgres'::regrole
      and roleid = 'phase3_authorization_owner'::regrole
      and grantor = 'postgres'::regrole)
    or has_schema_privilege('phase3_authorization_owner', 'private', 'CREATE') then
    raise exception 'Hosted-role privilege residue detected';
  end if;
end;
$$;
select 'PHASE6_5E|PASS|function_owner_grants_search_path_and_hosted_roles';

rollback;
