-- Security audit regression: independent ensemble and membership fixtures.
-- Local fixtures only; every insert and mutation is rolled back.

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
  ('6a610000-0000-4000-8000-000000000001', 'i3a6-owner@example.invalid',
   'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('6a610000-0000-4000-8000-000000000002', 'i3a6-admin@example.invalid',
   'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('6a610000-0000-4000-8000-000000000003', 'i3a6-m@example.invalid',
   'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('6a610000-0000-4000-8000-000000000004', 'i3a6-n@example.invalid',
   'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('6a610000-0000-4000-8000-000000000005', 'i3a6-guest@example.invalid',
   'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('6a610000-0000-4000-8000-000000000006', 'i3a6-b-owner@example.invalid',
   'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now());

insert into public.organization_memberships (
  id, user_id, email_normalized, display_name, role, status,
  onboarding_method, account_setup_status, approved_at
) values
  ('6a620000-0000-4000-8000-000000000001', '6a610000-0000-4000-8000-000000000001', 'i3a6-owner@example.invalid', 'Owner', 'owner', 'active', 'admin_created', 'ready', now()),
  ('6a620000-0000-4000-8000-000000000002', '6a610000-0000-4000-8000-000000000002', 'i3a6-admin@example.invalid', 'Participating Admin', 'admin', 'active', 'admin_created', 'ready', now()),
  ('6a620000-0000-4000-8000-000000000003', '6a610000-0000-4000-8000-000000000003', 'i3a6-m@example.invalid', 'Member M', 'member', 'active', 'admin_created', 'ready', now()),
  ('6a620000-0000-4000-8000-000000000004', '6a610000-0000-4000-8000-000000000004', 'i3a6-n@example.invalid', 'Member N', 'member', 'active', 'admin_created', 'ready', now()),
  ('6a620000-0000-4000-8000-000000000005', '6a610000-0000-4000-8000-000000000005', 'i3a6-guest@example.invalid', 'Guest', 'guest', 'active', 'admin_created', 'ready', now());

insert into public.ensembles (
  id, name, status, sort_order
) values
  ('6a630000-0000-4000-8000-000000000001', 'A1', 'active', 10),
  ('6a630000-0000-4000-8000-000000000002', 'A2', 'active', 20),
  ('6a630000-0000-4000-8000-000000000003', 'B1', 'active', 10);

insert into public.voice_groups (
  id, ensemble_id, name, short_name, sort_order, is_active
) values
  ('6a640000-0000-4000-8000-000000000011', '6a630000-0000-4000-8000-000000000001', 'Alto', 'A', 10, true),
  ('6a640000-0000-4000-8000-000000000012', '6a630000-0000-4000-8000-000000000001', 'Tenor', 'T', 20, true),
  ('6a640000-0000-4000-8000-000000000021', '6a630000-0000-4000-8000-000000000002', 'Soprano', 'S', 10, true),
  ('6a640000-0000-4000-8000-000000000022', '6a630000-0000-4000-8000-000000000002', 'Tenor', 'T', 20, true),
  ('6a640000-0000-4000-8000-000000000023', '6a630000-0000-4000-8000-000000000002', 'Alto', 'A', 30, true),
  ('6a640000-0000-4000-8000-000000000031', '6a630000-0000-4000-8000-000000000003', 'Alto', 'A', 10, true);

insert into public.ensemble_memberships (
  id, organization_membership_id, ensemble_id, voice_group_id
) values
  ('6a650000-0000-4000-8000-000000000001', '6a620000-0000-4000-8000-000000000002', '6a630000-0000-4000-8000-000000000001', '6a640000-0000-4000-8000-000000000011'),
  ('6a650000-0000-4000-8000-000000000002', '6a620000-0000-4000-8000-000000000003', '6a630000-0000-4000-8000-000000000001', '6a640000-0000-4000-8000-000000000011'),
  ('6a650000-0000-4000-8000-000000000003', '6a620000-0000-4000-8000-000000000003', '6a630000-0000-4000-8000-000000000002', '6a640000-0000-4000-8000-000000000021'),
  ('6a650000-0000-4000-8000-000000000004', '6a620000-0000-4000-8000-000000000004', '6a630000-0000-4000-8000-000000000001', '6a640000-0000-4000-8000-000000000011'),
  ('6a650000-0000-4000-8000-000000000005', '6a620000-0000-4000-8000-000000000004', '6a630000-0000-4000-8000-000000000002', '6a640000-0000-4000-8000-000000000022');

-- All helpers are transaction-local. No production connection is supported.
create function pg_temp.run_count(actor uuid, statement text)
returns bigint language plpgsql as $$
declare result bigint;
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub',actor,'role','authenticated',
    'user_metadata',jsonb_build_object('role','owner','is_platform_admin',true))::text, true);
  set local role authenticated;
  execute statement into result;
  reset role;
  perform set_config('request.jwt.claims','{}',true);
  return result;
end $$;
create function pg_temp.expect_count(actor uuid, statement text, expected bigint, label text)
returns void language plpgsql as $$
declare actual bigint := pg_temp.run_count(actor,statement);
begin
  if actual is distinct from expected then
    raise exception '%: expected %, got %', label, expected, actual;
  end if;
  raise notice 'SECURITY_AUDIT|PASS|%', label;
end $$;
create function pg_temp.expect_error(actor uuid, statement text, expected_state text, label text)
returns void language plpgsql as $$
declare observed_state text;
begin
  perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated',
    'user_metadata',jsonb_build_object('role','owner','is_platform_admin',true))::text,true);
  set local role authenticated;
  begin
    execute statement;
  exception when others then
    observed_state := sqlstate;
  end;
  reset role;
  perform set_config('request.jwt.claims','{}',true);
  if observed_state is distinct from expected_state then
    raise exception '%: expected SQLSTATE %, got %', label, expected_state, observed_state;
  end if;
  raise notice 'SECURITY_AUDIT|PASS|%', label;
end $$;

select pg_temp.expect_error('6a610000-0000-4000-8000-000000000003',
  $$select public.set_member_role(
    '6a620000-0000-4000-8000-000000000003','admin',false,null)$$,
  '42501','member_cannot_grant_self_admin');
select pg_temp.expect_error('6a610000-0000-4000-8000-000000000002',
  $$select public.transfer_organization_ownership(
    '6a620000-0000-4000-8000-000000000002')$$,
  '42501','admin_cannot_take_ownership');
select pg_temp.expect_error('6a610000-0000-4000-8000-000000000003',
  $$select public.update_organization_admin_governance(false)$$,
  '42501','admin_cannot_change_owner_governance');
select pg_temp.expect_error('6a610000-0000-4000-8000-000000000001',
  $$select public.set_member_role(
    '6a620000-0000-4000-8000-000000000007','member',false,null)$$,
  'P0002','owner_cannot_manage_unknown_membership');
select pg_temp.expect_error('6a610000-0000-4000-8000-000000000003',
  $$update public.organization_memberships set role='owner'
    where id='6a620000-0000-4000-8000-000000000003'$$,
  '42501','membership_direct_role_write_denied');
select pg_temp.expect_error('6a610000-0000-4000-8000-000000000002',
  $$select public.update_organization_admin_governance(false)$$,
  '42501','admin_cannot_grant_owner_authority');
select pg_temp.expect_count('6a610000-0000-4000-8000-000000000006',
  $$select count(*) from public.organization_memberships
    where true$$,
  0,'nonmember_memberships_hidden');
select pg_temp.expect_count('6a610000-0000-4000-8000-000000000003',
  $$select count(*) from public.get_visible_ensemble_voice_group_members('6a630000-0000-4000-8000-000000000001',
    '6a640000-0000-4000-8000-000000000011')$$,
  3,'active_member_directory_preserved');
select pg_temp.expect_count('6a610000-0000-4000-8000-000000000003',
  $$select count(*) from public.get_visible_ensemble_voice_group_members('6a630000-0000-4000-8000-000000000002',
    '6a640000-0000-4000-8000-000000000022')$$,
  0,'different_voice_group_hidden');
select pg_temp.expect_count('6a610000-0000-4000-8000-000000000006',
  $$select count(*) from public.get_visible_ensemble_voice_group_members('6a630000-0000-4000-8000-000000000001',
    '6a640000-0000-4000-8000-000000000011')$$,
  0,'nonmember_directory_hidden');

insert into public.ensemble_memberships(organization_membership_id,ensemble_id,voice_group_id
) values ('6a620000-0000-4000-8000-000000000005',
  '6a630000-0000-4000-8000-000000000001','6a640000-0000-4000-8000-000000000011'
);
select pg_temp.expect_count('6a610000-0000-4000-8000-000000000005',
  $$select count(*) from public.get_visible_ensemble_voice_group_members('6a630000-0000-4000-8000-000000000001',
    '6a640000-0000-4000-8000-000000000011')$$,
  4,'unexpired_guest_directory_preserved');
update public.organization_memberships set guest_access_expires_at=now()-interval '1 second'
where id='6a620000-0000-4000-8000-000000000005';
select pg_temp.expect_count('6a610000-0000-4000-8000-000000000005',
  $$select count(*) from public.get_visible_ensemble_voice_group_members('6a630000-0000-4000-8000-000000000001',
    '6a640000-0000-4000-8000-000000000011')$$,
  0,'expired_guest_directory_denied');
select pg_temp.expect_count('6a610000-0000-4000-8000-000000000003',
  $$select count(*) from public.get_visible_ensemble_voice_group_members('6a630000-0000-4000-8000-000000000001',
    '6a640000-0000-4000-8000-000000000011')$$,
  3,'expired_guests_excluded_from_peer_results');
update public.organization_memberships set status='pending'
where id='6a620000-0000-4000-8000-000000000004';
select pg_temp.expect_count('6a610000-0000-4000-8000-000000000004',
  $$select count(*) from public.get_visible_ensemble_voice_group_members('6a630000-0000-4000-8000-000000000001',
    '6a640000-0000-4000-8000-000000000011')$$,
  0,'pending_directory_denied');
update public.organization_memberships set status='inactive'
where id='6a620000-0000-4000-8000-000000000004';
select pg_temp.expect_count('6a610000-0000-4000-8000-000000000004',
  $$select count(*) from public.get_visible_ensemble_voice_group_members('6a630000-0000-4000-8000-000000000001',
    '6a640000-0000-4000-8000-000000000011')$$,
  0,'inactive_directory_denied');

insert into public.choir_invitations(
  id,email_normalized,intended_role,onboarding_method
) values (
  '6a660000-0000-4000-8000-000000000001',
  'i3a6-b-owner@example.invalid','member','admin_invite'
);
select pg_temp.expect_error('6a610000-0000-4000-8000-000000000002',
  $$select * from public.ensure_ensemble_onboarding_membership(
    '6a660000-0000-4000-8000-000000000001',
    '6a610000-0000-4000-8000-000000000006','i3a6-b-owner@example.invalid',
    'Unverified','admin_invite',false)$$,
  'P0002','unlinked_global_identity_denied');
update public.choir_invitations set auth_user_id='6a610000-0000-4000-8000-000000000003'
where id='6a660000-0000-4000-8000-000000000001';
select pg_temp.expect_error('6a610000-0000-4000-8000-000000000002',
  $$select * from public.ensure_ensemble_onboarding_membership(
    '6a660000-0000-4000-8000-000000000001',
    '6a610000-0000-4000-8000-000000000006','i3a6-b-owner@example.invalid',
    'Substituted','admin_invite',false)$$,
  'P0002','different_linked_global_identity_denied');
update public.choir_invitations set auth_user_id='6a610000-0000-4000-8000-000000000006'
where id='6a660000-0000-4000-8000-000000000001';
select pg_temp.expect_count('6a610000-0000-4000-8000-000000000002',
  $$select count(*) from public.ensure_ensemble_onboarding_membership(
    '6a660000-0000-4000-8000-000000000001',
    '6a610000-0000-4000-8000-000000000006','i3a6-b-owner@example.invalid',
    'Verified','admin_invite',false)$$,
  1,'verified_invitation_identity_preserved');
select pg_temp.expect_count('6a610000-0000-4000-8000-000000000006',
  $$select count(*) from public.organization_memberships
    where role='owner'$$,
  0,'onboarding_cannot_escalate_to_owner');
rollback;
