-- Expired-guest authorization regression. Synthetic fixtures only; all writes
-- and the self-exit exercise are rolled back.

\set ON_ERROR_STOP on
\pset format unaligned
\pset tuples_only on

begin;
set local lock_timeout = '5s';
set local statement_timeout = '120s';

insert into auth.users (
  id, email, encrypted_password, raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at
) values
  ('8e100000-0000-4000-8000-000000000001',
   'expiry-owner-a@example.invalid', 'fixture-password-hash',
   '{"password_setup_completed":true}', '{}', now(), now()),
  ('8e100000-0000-4000-8000-000000000002',
   'expiry-expired@example.invalid', 'fixture-password-hash',
   '{"password_setup_completed":true}', '{}', now(), now()),
  ('8e100000-0000-4000-8000-000000000003',
   'expiry-future@example.invalid', 'fixture-password-hash',
   '{"password_setup_completed":true}', '{}', now(), now()),
  ('8e100000-0000-4000-8000-000000000004',
   'expiry-unlimited@example.invalid', 'fixture-password-hash',
   '{"password_setup_completed":true}', '{}', now(), now()),
  ('8e100000-0000-4000-8000-000000000005',
   'expiry-member@example.invalid', 'fixture-password-hash',
   '{"password_setup_completed":true}', '{}', now(), now()),
  ('8e100000-0000-4000-8000-000000000006',
   'expiry-setup@example.invalid', '',
   '{"password_setup_completed":false}', '{}', now(), now()),
  ('8e100000-0000-4000-8000-000000000007',
   'expiry-owner-b@example.invalid', 'fixture-password-hash',
   '{"password_setup_completed":true}', '{}', now(), now());

insert into public.organization_memberships (
  id, user_id, email_normalized, display_name, role, status,
  onboarding_method, account_setup_status, guest_can_view_sheet_music,
  guest_access_expires_at, approved_at
) values
  ('8e200000-0000-4000-8000-000000000001',
   '8e100000-0000-4000-8000-000000000001',
   'expiry-owner-a@example.invalid', 'Owner A', 'owner', 'active',
   'admin_created', 'ready', false, null, now()),
  ('8e200000-0000-4000-8000-000000000002',
   '8e100000-0000-4000-8000-000000000002',
   'expiry-expired@example.invalid', 'Expired Guest', 'guest', 'active',
   'admin_created', 'ready', true, now() - interval '1 day', now()),
  ('8e200000-0000-4000-8000-000000000003',
   '8e100000-0000-4000-8000-000000000003',
   'expiry-future@example.invalid', 'Future Guest', 'guest', 'active',
   'admin_created', 'ready', true, now() + interval '1 day', now()),
  ('8e200000-0000-4000-8000-000000000004',
   '8e100000-0000-4000-8000-000000000004',
   'expiry-unlimited@example.invalid', 'Unlimited Guest', 'guest', 'active',
   'admin_created', 'ready', true, null, now()),
  ('8e200000-0000-4000-8000-000000000005',
   '8e100000-0000-4000-8000-000000000005',
   'expiry-member@example.invalid', 'Member', 'member', 'active',
   'self_signup', 'ready', false, null, now()),
  ('8e200000-0000-4000-8000-000000000006',
   '8e100000-0000-4000-8000-000000000006',
   'expiry-setup@example.invalid', 'Setup Admin', 'admin', 'active',
   'admin_created', 'setup_required', false, null, now()),
  ('8e200000-0000-4000-8000-000000000007',
   '8e100000-0000-4000-8000-000000000007',
   'expiry-owner-b@example.invalid', 'Owner B', 'owner', 'active',
   'admin_created', 'ready', false, null, now());

insert into public.ensembles (
  id, name, short_name, status, sort_order
) values
  ('8e300000-0000-4000-8000-000000000001',
   'Assigned Ensemble', 'Assigned', 'active', 10),
  ('8e300000-0000-4000-8000-000000000002',
   'Unassigned Ensemble', 'Unassigned', 'active', 20),
  ('8e300000-0000-4000-8000-000000000003',
   'Foreign Ensemble', 'Foreign', 'active', 10);

insert into public.voice_groups (
  id, ensemble_id, name, short_name, sort_order, is_active
) values
  ('8e400000-0000-4000-8000-000000000001',
   '8e300000-0000-4000-8000-000000000001',
   'Soprano', 'S', 10, true),
  ('8e400000-0000-4000-8000-000000000002',
   '8e300000-0000-4000-8000-000000000001',
   'Alto', 'A', 20, true),
  ('8e400000-0000-4000-8000-000000000003',
   '8e300000-0000-4000-8000-000000000002',
   'Tenor', 'T', 10, true),
  ('8e400000-0000-4000-8000-000000000004',
   '8e300000-0000-4000-8000-000000000003',
   'Bass', 'B', 10, true);

insert into public.ensemble_memberships (
  id, organization_membership_id, ensemble_id,
  voice_group_id
) values
  ('8e500000-0000-4000-8000-000000000002',
   '8e200000-0000-4000-8000-000000000002',
   '8e300000-0000-4000-8000-000000000001',
   '8e400000-0000-4000-8000-000000000001'),
  ('8e500000-0000-4000-8000-000000000003',
   '8e200000-0000-4000-8000-000000000003',
   '8e300000-0000-4000-8000-000000000001',
   '8e400000-0000-4000-8000-000000000001'),
  ('8e500000-0000-4000-8000-000000000004',
   '8e200000-0000-4000-8000-000000000004',
   '8e300000-0000-4000-8000-000000000001',
   '8e400000-0000-4000-8000-000000000001'),
  ('8e500000-0000-4000-8000-000000000005',
   '8e200000-0000-4000-8000-000000000005',
   '8e300000-0000-4000-8000-000000000001',
   '8e400000-0000-4000-8000-000000000001'),
  ('8e500000-0000-4000-8000-000000000006',
   '8e200000-0000-4000-8000-000000000006',
   '8e300000-0000-4000-8000-000000000001',
   '8e400000-0000-4000-8000-000000000001');

insert into public.rehearsals (
  id, ensemble_id, starts_at, type, audience_scope,
  is_cancelled
) values (
  '8e600000-0000-4000-8000-000000000001',
  '8e300000-0000-4000-8000-000000000001',
  now() + interval '1 day', 'regular', 'all', false
);

-- All helpers execute only against the transaction-local fixtures.
create function pg_temp.run_count(actor uuid, statement text)
returns bigint
language plpgsql
as $$
declare
  result bigint;
begin
  perform pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.jsonb_build_object(
      'sub', actor,
      'role', 'authenticated'
    )::text,
    true
  );
  set local role authenticated;
  execute statement into result;
  reset role;
  perform pg_catalog.set_config('request.jwt.claims', '{}', true);
  return result;
end;
$$;

create function pg_temp.expect_count(
  actor uuid,
  statement text,
  expected bigint,
  label text
)
returns void
language plpgsql
as $$
declare
  actual bigint := pg_temp.run_count(actor, statement);
begin
  if actual is distinct from expected then
    raise exception '%: expected %, got %', label, expected, actual;
  end if;
end;
$$;

create function pg_temp.run_text(actor uuid, statement text)
returns text
language plpgsql
as $$
declare
  result text;
begin
  perform pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.jsonb_build_object(
      'sub', actor,
      'role', 'authenticated'
    )::text,
    true
  );
  set local role authenticated;
  execute statement into result;
  reset role;
  perform pg_catalog.set_config('request.jwt.claims', '{}', true);
  return result;
end;
$$;

create function pg_temp.expect_text(
  actor uuid,
  statement text,
  expected text,
  label text
)
returns void
language plpgsql
as $$
declare
  actual text := pg_temp.run_text(actor, statement);
begin
  if actual is distinct from expected then
    raise exception '%: expected %, got %', label, expected, actual;
  end if;
end;
$$;

create function pg_temp.expect_anon_denied(statement text, label text)
returns void
language plpgsql
as $$
declare
  actual bigint;
begin
  perform pg_catalog.set_config('request.jwt.claims', '{}', true);
  set local role anon;
  begin
    execute statement into actual;
  exception when insufficient_privilege then
    reset role;
    return;
  end;
  reset role;

  if actual is distinct from 0 then
    raise exception '%: anonymous caller saw % rows', label, actual;
  end if;
end;
$$;

create function pg_temp.expect_error(
  actor uuid,
  statement text,
  expected_sqlstate text,
  label text
)
returns void
language plpgsql
as $$
declare
  observed_sqlstate text;
begin
  perform pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.jsonb_build_object(
      'sub', actor,
      'role', 'authenticated'
    )::text,
    true
  );
  set local role authenticated;
  begin
    execute statement;
  exception when others then
    observed_sqlstate := sqlstate;
  end;
  reset role;
  perform pg_catalog.set_config('request.jwt.claims', '{}', true);

  if observed_sqlstate is distinct from expected_sqlstate then
    raise exception '%: expected SQLSTATE %, got %',
      label, expected_sqlstate, coalesce(observed_sqlstate, 'success');
  end if;
end;
$$;

-- The boundary is inclusive: a guest expiring at the transaction timestamp is
-- already outside the authorization window.
do $$
begin
  if private.membership_guest_access_is_current('guest', pg_catalog.now()) then
    raise exception 'exact guest-expiry boundary remained authorized';
  end if;
end;
$$;
select 'EXPIRED_GUEST_ACCESS|PASS|exact_expiry_boundary_denied';

-- Expiry is effective at read time even while the durable status remains
-- active. Only the caller-owned relationship stays visible for lifecycle UX.
select pg_temp.expect_count(
  '8e100000-0000-4000-8000-000000000002',
  $$select count(*) from (select 1 where private.has_active_membership()) as allowed$$,
  0, 'expired_has_active_membership_denied'
);
select pg_temp.expect_count(
  '8e100000-0000-4000-8000-000000000002',
  $$select count(*) from (select 1 where private.has_org_role(array['guest'])) as allowed$$,
  0, 'expired_role_denied'
);
select pg_temp.expect_count(
  '8e100000-0000-4000-8000-000000000002',
  $$select count(*) from (select 1 where private.is_active_guest()) as allowed$$,
  0, 'expired_guest_helper_denied'
);
select pg_temp.expect_count(
  '8e100000-0000-4000-8000-000000000002',
  $$select count(*) from (select 1 where private.has_ensemble_membership(
    '8e300000-0000-4000-8000-000000000001')) as allowed$$,
  0, 'expired_ensemble_helper_denied'
);
select pg_temp.expect_count(
  '8e100000-0000-4000-8000-000000000002',
  $$select count(*) from (select 1 where
    private.can_guest_view_sheet_music()
    or private.current_membership_id() is not null
    or private.current_ensemble_voice_group_id(
      '8e300000-0000-4000-8000-000000000001') is not null
    or private.is_voice_audience_member(
      'all', 'rehearsal',
      '8e600000-0000-4000-8000-000000000001')) as allowed$$,
  0, 'expired_identity_and_voice_helpers_denied'
);
select pg_temp.expect_count(
  '8e100000-0000-4000-8000-000000000002',
  $$select count(*) from public.choir
    where id='00000000-0000-0000-0000-000000000001'$$,
  0, 'expired_organization_denied'
);
select pg_temp.expect_count(
  '8e100000-0000-4000-8000-000000000002',
  $$select count(*) from public.organization_settings
    where id='00000000-0000-0000-0000-000000000001'$$,
  0, 'expired_settings_denied'
);
select pg_temp.expect_count(
  '8e100000-0000-4000-8000-000000000002',
  $$select count(*) from public.profiles
    where true$$,
  0, 'expired_profile_projection_denied'
);
select pg_temp.expect_count(
  '8e100000-0000-4000-8000-000000000002',
  $$select count(*) from public.organization_memberships
    where true$$,
  1, 'expired_self_membership_preserved'
);
select pg_temp.expect_count(
  '8e100000-0000-4000-8000-000000000002',
  $$select count(*) from public.ensembles
    where true$$,
  0, 'expired_ensembles_denied'
);
select pg_temp.expect_count(
  '8e100000-0000-4000-8000-000000000002',
  $$select count(*) from public.ensemble_memberships
    where true$$,
  0, 'expired_ensemble_membership_denied'
);
select pg_temp.expect_count(
  '8e100000-0000-4000-8000-000000000002',
  $$select count(*) from public.voice_groups
    where true$$,
  0, 'expired_voice_groups_denied'
);
select pg_temp.expect_count(
  '8e100000-0000-4000-8000-000000000002',
  $$select count(*) from private.current_user_participant_ensembles()$$,
  0, 'expired_participant_relation_denied'
);
select pg_temp.expect_count(
  '8e100000-0000-4000-8000-000000000002',
  $$select count(*) from private.current_user_readable_voice_groups()$$,
  0, 'expired_voice_group_relation_denied'
);
select pg_temp.expect_count(
  '8e100000-0000-4000-8000-000000000002',
  $$select count(*) from private.current_storage_read_scopes() as scope
    where jsonb_array_length(scope.scopes->'memberships') = 0
      and jsonb_array_length(scope.scopes->'participants') = 0$$,
  1, 'expired_storage_scopes_denied'
);
select 'EXPIRED_GUEST_ACCESS|PASS|expired_guest_structural_reads_denied';

-- Future and unlimited guest windows preserve the established assigned-
-- Ensemble structure and guest capabilities.
select pg_temp.expect_count(
  '8e100000-0000-4000-8000-000000000003',
  $$select count(*) from (select 1 where private.has_active_membership()) as allowed$$,
  1, 'future_guest_active'
);
select pg_temp.expect_count(
  '8e100000-0000-4000-8000-000000000003',
  $$select count(*) from (select 1 where private.has_org_role(array['guest'])
    and private.is_active_guest()
    and private.can_guest_view_sheet_music()
    and private.current_membership_id() =
      '8e200000-0000-4000-8000-000000000003'
    and private.has_ensemble_membership(
      '8e300000-0000-4000-8000-000000000001')
    and private.current_ensemble_voice_group_id(
      '8e300000-0000-4000-8000-000000000001') =
      '8e400000-0000-4000-8000-000000000001'
    and private.is_voice_audience_member(
      'all', 'rehearsal',
      '8e600000-0000-4000-8000-000000000001')) as allowed$$,
  1, 'future_guest_role_and_sheet_music'
);
select pg_temp.expect_count(
  '8e100000-0000-4000-8000-000000000003',
  $$select count(*) from public.choir
    where id='00000000-0000-0000-0000-000000000001'$$,
  1, 'future_guest_organization'
);
select pg_temp.expect_count(
  '8e100000-0000-4000-8000-000000000003',
  $$select count(*) from public.organization_settings
    where id='00000000-0000-0000-0000-000000000001'$$,
  1, 'future_guest_settings'
);
select pg_temp.expect_count(
  '8e100000-0000-4000-8000-000000000003',
  $$select count(*) from public.organization_memberships
    where true$$,
  1, 'future_guest_self_membership'
);
select pg_temp.expect_count(
  '8e100000-0000-4000-8000-000000000003',
  $$select count(*) from public.profiles
    where true$$,
  1, 'future_guest_profile_projection'
);
select pg_temp.expect_count(
  '8e100000-0000-4000-8000-000000000003',
  $$select count(*) from public.ensembles
    where true$$,
  1, 'future_guest_assigned_ensemble_only'
);
select pg_temp.expect_count(
  '8e100000-0000-4000-8000-000000000003',
  $$select count(*) from public.ensemble_memberships
    where true$$,
  1, 'future_guest_own_ensemble_membership'
);
select pg_temp.expect_count(
  '8e100000-0000-4000-8000-000000000003',
  $$select count(*) from public.voice_groups
    where true$$,
  2, 'future_guest_assigned_voice_groups'
);
select pg_temp.expect_count(
  '8e100000-0000-4000-8000-000000000003',
  $$select count(*) from private.current_storage_read_scopes() as scope
    where jsonb_array_length(scope.scopes->'memberships') = 1
      and jsonb_array_length(scope.scopes->'participants') = 1$$,
  1, 'future_guest_storage_scope_preserved'
);

select pg_temp.expect_count(
  '8e100000-0000-4000-8000-000000000004',
  $$select count(*) from (select 1 where private.has_active_membership()
    and private.has_org_role(array['guest'])
    and private.is_active_guest()
    and private.can_guest_view_sheet_music()
    and private.current_membership_id() =
      '8e200000-0000-4000-8000-000000000004'
    and private.has_ensemble_membership(
      '8e300000-0000-4000-8000-000000000001')
    and private.current_ensemble_voice_group_id(
      '8e300000-0000-4000-8000-000000000001') =
      '8e400000-0000-4000-8000-000000000001'
    and private.is_voice_audience_member(
      'all', 'rehearsal',
      '8e600000-0000-4000-8000-000000000001')) as allowed$$,
  1, 'unlimited_guest_helpers'
);
select pg_temp.expect_count(
  '8e100000-0000-4000-8000-000000000004',
  $$select count(*) from public.profiles
    where true$$,
  1, 'unlimited_guest_profile_projection'
);
select pg_temp.expect_count(
  '8e100000-0000-4000-8000-000000000004',
  $$select count(*) from public.voice_groups
    where true$$,
  2, 'unlimited_guest_assigned_voice_groups'
);
select pg_temp.expect_count(
  '8e100000-0000-4000-8000-000000000004',
  $$select count(*) from private.current_storage_read_scopes() as scope
    where jsonb_array_length(scope.scopes->'memberships') = 1
      and jsonb_array_length(scope.scopes->'participants') = 1$$,
  1, 'unlimited_guest_storage_scope_preserved'
);
select 'EXPIRED_GUEST_ACCESS|PASS|current_guest_contracts_preserved';

-- Ordinary members are unaffected. Admin-created setup sessions retain only
-- the narrow Organization/self-membership bootstrap context.
select pg_temp.expect_count(
  '8e100000-0000-4000-8000-000000000005',
  $$select count(*) from (select 1 where private.has_active_membership()
    and private.has_org_role(array['member'])
    and private.has_org_capability(
      'content_read')
    and private.has_ensemble_membership(
      '8e300000-0000-4000-8000-000000000001')
    and private.current_membership_id() =
      '8e200000-0000-4000-8000-000000000005'
    and private.current_ensemble_voice_group_id(
      '8e300000-0000-4000-8000-000000000001') =
      '8e400000-0000-4000-8000-000000000001'
    and private.is_voice_audience_member(
      'all', 'rehearsal',
      '8e600000-0000-4000-8000-000000000001')) as allowed$$,
  1, 'member_helpers_preserved'
);
select pg_temp.expect_count(
  '8e100000-0000-4000-8000-000000000005',
  $$select count(*) from public.profiles
    where true$$,
  1, 'member_profile_projection_preserved'
);
select pg_temp.expect_count(
  '8e100000-0000-4000-8000-000000000005',
  $$select count(*) from public.voice_groups
    where true$$,
  2, 'member_voice_groups_preserved'
);
select pg_temp.expect_count(
  '8e100000-0000-4000-8000-000000000006',
  $$select count(*) from (select 1 where private.has_active_membership()) as allowed$$,
  1, 'setup_relationship_context_preserved'
);
select pg_temp.expect_count(
  '8e100000-0000-4000-8000-000000000006',
  $$select count(*) from (select 1 where private.has_org_role(array['admin'])
    or private.has_org_capability(
      'content_management')
    or private.has_ensemble_membership(
      '8e300000-0000-4000-8000-000000000001')
    or private.is_voice_audience_member(
      'all', 'rehearsal',
      '8e600000-0000-4000-8000-000000000001')) as allowed$$,
  0, 'setup_choir_helpers_denied'
);
select pg_temp.expect_count(
  '8e100000-0000-4000-8000-000000000006',
  $$select count(*) from public.choir
    where id='00000000-0000-0000-0000-000000000001'$$,
  1, 'setup_organization_context_preserved'
);
select pg_temp.expect_count(
  '8e100000-0000-4000-8000-000000000006',
  $$select count(*) from public.organization_memberships
    where true$$,
  1, 'setup_self_membership_preserved'
);
select pg_temp.expect_count(
  '8e100000-0000-4000-8000-000000000006',
  $$select count(*) from public.profiles
    where true$$,
  1, 'setup_self_profile_preserved'
);
select pg_temp.expect_count(
  '8e100000-0000-4000-8000-000000000006',
  $$select count(*) from public.organization_settings
    where id='00000000-0000-0000-0000-000000000001'$$,
  0, 'setup_settings_denied'
);
select pg_temp.expect_count(
  '8e100000-0000-4000-8000-000000000006',
  $$select count(*) from public.ensembles
    where true$$,
  0, 'setup_ensemble_structure_denied'
);
select pg_temp.expect_count(
  '8e100000-0000-4000-8000-000000000006',
  $$select count(*) from private.current_storage_read_scopes() as scope
    where jsonb_array_length(scope.scopes->'memberships') = 0
      and jsonb_array_length(scope.scopes->'participants') = 0$$,
  1, 'setup_storage_scopes_denied'
);
select 'EXPIRED_GUEST_ACCESS|PASS|member_and_setup_contracts_preserved';

-- Directly executable helper/RPC paths cannot bypass the centralized row
-- predicate. Current guests and ordinary members keep the presentation write.
select pg_temp.expect_error(
  '8e100000-0000-4000-8000-000000000002',
  $$select * from public.update_profile_display_name(
    '8e200000-0000-4000-8000-000000000002',
    'Expired Guest Updated')$$,
  'P0002', 'expired_profile_write_denied'
);
select pg_temp.expect_error(
  '8e100000-0000-4000-8000-000000000006',
  $$select * from public.update_profile_display_name(
    '8e200000-0000-4000-8000-000000000006',
    'Setup Admin Updated')$$,
  'P0002', 'setup_profile_write_denied'
);
select pg_temp.expect_text(
  '8e100000-0000-4000-8000-000000000003',
  $$select display_name from public.update_profile_display_name(
    '8e200000-0000-4000-8000-000000000003',
    'Future Guest Updated')$$,
  'Future Guest Updated', 'future_guest_profile_write_preserved'
);
select pg_temp.expect_text(
  '8e100000-0000-4000-8000-000000000004',
  $$select display_name from public.update_profile_display_name(
    '8e200000-0000-4000-8000-000000000004',
    'Unlimited Guest Updated')$$,
  'Unlimited Guest Updated', 'unlimited_guest_profile_write_preserved'
);
select pg_temp.expect_text(
  '8e100000-0000-4000-8000-000000000005',
  $$select display_name from public.update_profile_display_name(
    '8e200000-0000-4000-8000-000000000005',
    'Member Updated')$$,
  'Member Updated', 'member_profile_write_preserved'
);
select 'EXPIRED_GUEST_ACCESS|PASS|direct_callable_paths_enforced';

-- Account setup remains a narrow bootstrap/lifecycle path, but it cannot be
-- reused by an expired ready guest to change a member name.
select pg_temp.expect_error(
  '8e100000-0000-4000-8000-000000000002',
  $$select public.complete_account_setup_state(
    '8e200000-0000-4000-8000-000000000002',
    'Expired Guest Setup Bypass')$$,
  '42501', 'expired_ready_setup_display_write_denied'
);
select pg_temp.expect_text(
  '8e100000-0000-4000-8000-000000000002',
  $$select display_name from public.organization_memberships
    where id='8e200000-0000-4000-8000-000000000002'$$,
  'Expired Guest', 'expired_setup_denial_left_display_unchanged'
);

update public.organization_memberships
set account_setup_status = 'setup_required'
where id = '8e200000-0000-4000-8000-000000000003';
select pg_temp.expect_text(
  '8e100000-0000-4000-8000-000000000003',
  $$select public.complete_account_setup_state(
    '8e200000-0000-4000-8000-000000000003',
    'Future Guest Setup Updated')::text$$,
  'true', 'current_guest_setup_bootstrap_preserved'
);
select pg_temp.expect_text(
  '8e100000-0000-4000-8000-000000000005',
  $$select public.complete_account_setup_state(
    '8e200000-0000-4000-8000-000000000005',
    'Member Setup Updated')::text$$,
  'true', 'member_setup_ready_idempotency_preserved'
);

update public.organization_memberships
set account_setup_status = 'setup_required'
where id in (
  '8e200000-0000-4000-8000-000000000002',
  '8e200000-0000-4000-8000-000000000003',
  '8e200000-0000-4000-8000-000000000005'
);
select pg_temp.expect_text(
  '8e100000-0000-4000-8000-000000000002',
  $$select public.complete_recovered_account_setup_state()::text$$,
  '0', 'expired_recovered_setup_skipped'
);
select pg_temp.expect_text(
  '8e100000-0000-4000-8000-000000000002',
  $$select account_setup_status from public.organization_memberships
    where id='8e200000-0000-4000-8000-000000000002'$$,
  'setup_required', 'expired_recovered_setup_left_state_unchanged'
);
select pg_temp.expect_text(
  '8e100000-0000-4000-8000-000000000003',
  $$select public.complete_recovered_account_setup_state()::text$$,
  '1', 'current_guest_recovered_setup_preserved'
);
select pg_temp.expect_text(
  '8e100000-0000-4000-8000-000000000005',
  $$select public.complete_recovered_account_setup_state()::text$$,
  '1', 'member_recovered_setup_preserved'
);
select pg_temp.expect_text(
  '8e100000-0000-4000-8000-000000000003',
  $$select account_setup_status from public.organization_memberships
    where id='8e200000-0000-4000-8000-000000000003'$$,
  'ready', 'current_guest_recovered_setup_completed'
);
select pg_temp.expect_text(
  '8e100000-0000-4000-8000-000000000005',
  $$select account_setup_status from public.organization_memberships
    where id='8e200000-0000-4000-8000-000000000005'$$,
  'ready', 'member_recovered_setup_completed'
);
update public.organization_memberships
set account_setup_status = 'ready'
where id = '8e200000-0000-4000-8000-000000000002';
select 'EXPIRED_GUEST_ACCESS|PASS|setup_rpc_expiry_boundary_enforced';

select pg_temp.expect_count(
  '8e100000-0000-4000-8000-000000000005',
  $$select count(*) from public.choir
    where id='8e000000-0000-4000-8000-000000000002'$$,
  0, 'member_cannot_find_second_choir'
);
select pg_temp.expect_count(
  '8e100000-0000-4000-8000-000000000003',
  $$select count(*) from public.ensembles
    where id='8e300000-0000-4000-8000-000000000002'$$,
  0, 'future_guest_other_ensemble_denied'
);
select 'EXPIRED_GUEST_ACCESS|PASS|other_ensemble_boundary_preserved';

-- Direct table reads remain empty for both unauthenticated callers and an
-- authenticated identity with no membership. A missing anon table grant is an
-- equivalent denial and is accepted by the anonymous helper.
select pg_temp.expect_anon_denied(
  $$select count(*) from public.choir
    where id='00000000-0000-0000-0000-000000000001'$$,
  'anonymous_organization_denied'
);
select pg_temp.expect_anon_denied(
  $$select count(*) from public.organization_settings
    where id='00000000-0000-0000-0000-000000000001'$$,
  'anonymous_settings_denied'
);
select pg_temp.expect_anon_denied(
  $$select count(*) from public.ensembles
    where id='8e300000-0000-4000-8000-000000000001'$$,
  'anonymous_ensemble_denied'
);
select pg_temp.expect_anon_denied(
  $$select count(*) from public.voice_groups
    where id='8e400000-0000-4000-8000-000000000001'$$,
  'anonymous_voice_group_denied'
);

select pg_temp.expect_count(
  '8e100000-0000-4000-8000-000000000099',
  $$select count(*) from public.choir
    where id='00000000-0000-0000-0000-000000000001'$$,
  0, 'nonmember_organization_denied'
);
select pg_temp.expect_count(
  '8e100000-0000-4000-8000-000000000099',
  $$select count(*) from public.organization_settings
    where id='00000000-0000-0000-0000-000000000001'$$,
  0, 'nonmember_settings_denied'
);
select pg_temp.expect_count(
  '8e100000-0000-4000-8000-000000000099',
  $$select count(*) from public.ensembles
    where id='8e300000-0000-4000-8000-000000000001'$$,
  0, 'nonmember_ensemble_denied'
);
select pg_temp.expect_count(
  '8e100000-0000-4000-8000-000000000099',
  $$select count(*) from public.voice_groups
    where id='8e400000-0000-4000-8000-000000000001'$$,
  0, 'nonmember_voice_group_denied'
);
select 'EXPIRED_GUEST_ACCESS|PASS|anonymous_and_nonmember_denied';

-- Even an expired guest can request deletion of their own account.
select pg_temp.expect_count(
  '8e100000-0000-4000-8000-000000000002',
  $$select count(*) from public.request_account_deletion()$$,
  1, 'expired_guest_self_exit_preserved'
);
do $$ begin
  if exists (select from public.organization_memberships where user_id = '8e100000-0000-4000-8000-000000000002') then
    raise exception 'Expired guest identity retained its membership';
  end if;
end $$;
select 'EXPIRED_GUEST_ACCESS|PASS|self_lifecycle_and_exit_preserved';

select 'EXPIRED_GUEST_ACCESS|RESULT|transaction_rolling_back';
rollback;
