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
set local statement_timeout = '90s';
select pg_catalog.set_config('request.jwt.claim.sub', '', true);

do $$
begin
  if (select max(version) from supabase_migrations.schema_migrations)
       < '20260821192008' then
    raise exception '6D-BASELINE: expected the Phase 6D governance migration';
  end if;
end;
$$;

create function pg_temp.expect_denied(
  actor_id uuid,
  statement text,
  expected_token text default 'admin_management_restricted_to_owner'
)
returns void
language plpgsql
as $$
begin
  perform pg_catalog.set_config('request.jwt.claim.sub', actor_id::text, true);
  execute 'set local role authenticated';
  begin
    execute statement;
    raise exception '6D-EXPECTED-DENIAL: statement unexpectedly succeeded: %', statement;
  exception when insufficient_privilege then
    if expected_token is not null and position(expected_token in sqlerrm) = 0 then
      raise exception '6D-WRONG-DENIAL: expected %, got %', expected_token, sqlerrm;
    end if;
  end;
  execute 'reset role';
exception when others then
  execute 'reset role';
  raise;
end;
$$;

create function pg_temp.run_as(actor_id uuid, statement text)
returns void
language plpgsql
as $$
begin
  perform pg_catalog.set_config('request.jwt.claim.sub', actor_id::text, true);
  execute 'set local role authenticated';
  execute statement;
  execute 'reset role';
exception when others then
  execute 'reset role';
  raise;
end;
$$;

insert into public.ensembles (id, name, status, sort_order) values
  ('6d300000-0000-4000-8000-00000000000a', 'Phase 6D A Ensemble', 'active', 10),
  ('6d300000-0000-4000-8000-00000000000b', 'Phase 6D B Ensemble', 'active', 10),
  ('6d300000-0000-4000-8000-00000000000c', 'Phase 6D C Ensemble', 'active', 10);

insert into auth.users (
  id, email, encrypted_password, raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at
) values
  ('6d100000-0000-4000-8000-000000000001', 'phase6d-owner-a@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}'::jsonb, '{}'::jsonb, now(), now()),
  ('6d100000-0000-4000-8000-000000000002', 'phase6d-admin@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}'::jsonb, '{}'::jsonb, now(), now()),
  ('6d100000-0000-4000-8000-000000000003', 'phase6d-owner-b@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}'::jsonb, '{}'::jsonb, now(), now()),
  ('6d100000-0000-4000-8000-000000000004', 'phase6d-default-target@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}'::jsonb, '{}'::jsonb, now(), now()),
  ('6d100000-0000-4000-8000-000000000005', 'phase6d-guest-a@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}'::jsonb, '{}'::jsonb, now(), now()),
  ('6d100000-0000-4000-8000-000000000006', 'phase6d-admin-target-a@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}'::jsonb, '{}'::jsonb, now(), now()),
  ('6d100000-0000-4000-8000-000000000007', 'phase6d-inactive-admin-a@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}'::jsonb, '{}'::jsonb, now(), now()),
  ('6d100000-0000-4000-8000-000000000008', 'phase6d-pending-a@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}'::jsonb, '{}'::jsonb, now(), now()),
  ('6d100000-0000-4000-8000-000000000009', 'phase6d-historical-invitee@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}'::jsonb, '{}'::jsonb, now(), now()),
  ('6d100000-0000-4000-8000-00000000000a', 'phase6d-direct-target@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}'::jsonb, '{}'::jsonb, now(), now()),
  ('6d100000-0000-4000-8000-00000000000b', 'phase6d-self-exit@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}'::jsonb, '{}'::jsonb, now(), now()),
  ('6d100000-0000-4000-8000-00000000000c', 'phase6d-member-b@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}'::jsonb, '{}'::jsonb, now(), now()),
  ('6d100000-0000-4000-8000-00000000000d', 'phase6d-admin-target-b@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}'::jsonb, '{}'::jsonb, now(), now()),
  ('6d100000-0000-4000-8000-00000000000e', 'phase6d-admin-a-member-b@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}'::jsonb, '{}'::jsonb, now(), now()),
  ('6d100000-0000-4000-8000-00000000000f', 'phase6d-owner-c@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}'::jsonb, '{}'::jsonb, now(), now()),
  ('6d100000-0000-4000-8000-000000000010', 'phase6d-resend-target@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}'::jsonb, '{}'::jsonb, now(), now()),
  ('6d100000-0000-4000-8000-000000000011', 'phase6d-promotion-target@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}'::jsonb, '{}'::jsonb, now(), now()),
  ('6d100000-0000-4000-8000-000000000012', 'phase6d-ordinary-member@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}'::jsonb, '{}'::jsonb, now(), now()),
  ('6d100000-0000-4000-8000-000000000013', 'phase6d-owner-direct@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}'::jsonb, '{}'::jsonb, now(), now());

insert into public.organization_memberships (
  id, user_id, email_normalized, display_name, role, status,
  onboarding_method, account_setup_status, approved_at
) values
  ('6d200000-0000-4000-8000-000000000001', '6d100000-0000-4000-8000-000000000001', 'phase6d-owner-a@example.invalid', 'Owner A', 'owner', 'active', 'admin_created', 'ready', now()),
  ('6d200000-0000-4000-8000-000000000002', '6d100000-0000-4000-8000-000000000002', 'phase6d-admin@example.invalid', 'Admin A', 'admin', 'active', 'admin_created', 'ready', now()),

  ('6d200000-0000-4000-8000-000000000004', '6d100000-0000-4000-8000-000000000003', 'phase6d-owner-b@example.invalid', 'Owner B', 'owner', 'active', 'admin_created', 'ready', now()),
  ('6d200000-0000-4000-8000-000000000005', '6d100000-0000-4000-8000-000000000004', 'phase6d-default-target@example.invalid', 'Default Target', 'member', 'active', 'admin_created', 'ready', now()),
  ('6d200000-0000-4000-8000-000000000006', '6d100000-0000-4000-8000-000000000005', 'phase6d-guest-a@example.invalid', 'Guest A', 'guest', 'active', 'admin_created', 'ready', now()),
  ('6d200000-0000-4000-8000-000000000007', '6d100000-0000-4000-8000-000000000006', 'phase6d-admin-target-a@example.invalid', 'Admin Target A', 'admin', 'active', 'admin_created', 'ready', now()),
  ('6d200000-0000-4000-8000-000000000008', '6d100000-0000-4000-8000-000000000007', 'phase6d-inactive-admin-a@example.invalid', 'Inactive Admin A', 'admin', 'inactive', 'admin_created', 'ready', now()),
  ('6d200000-0000-4000-8000-000000000009', '6d100000-0000-4000-8000-000000000008', 'phase6d-pending-a@example.invalid', 'Pending A', 'member', 'pending', 'self_signup', 'ready', null),
  ('6d200000-0000-4000-8000-00000000000a', '6d100000-0000-4000-8000-00000000000b', 'phase6d-self-exit@example.invalid', 'Self Exit A', 'admin', 'active', 'admin_created', 'ready', now()),

  ('6d200000-0000-4000-8000-00000000000c', '6d100000-0000-4000-8000-00000000000c', 'phase6d-member-b@example.invalid', 'Member B', 'member', 'active', 'admin_created', 'ready', now()),
  ('6d200000-0000-4000-8000-00000000000d', '6d100000-0000-4000-8000-00000000000d', 'phase6d-admin-target-b@example.invalid', 'Admin Target B', 'admin', 'active', 'admin_created', 'ready', now()),
  ('6d200000-0000-4000-8000-00000000000e', '6d100000-0000-4000-8000-00000000000e', 'phase6d-admin-a-member-b@example.invalid', 'Admin A Member B', 'admin', 'active', 'admin_created', 'ready', now()),

  ('6d200000-0000-4000-8000-000000000010', '6d100000-0000-4000-8000-00000000000f', 'phase6d-owner-c@example.invalid', 'Owner C', 'owner', 'inactive', 'admin_created', 'ready', now()),
  ('6d200000-0000-4000-8000-000000000011', '6d100000-0000-4000-8000-000000000011', 'phase6d-promotion-target@example.invalid', 'Promotion Target', 'member', 'active', 'admin_created', 'ready', now()),
  ('6d200000-0000-4000-8000-000000000012', '6d100000-0000-4000-8000-000000000012', 'phase6d-ordinary-member@example.invalid', 'Ordinary Member', 'member', 'active', 'admin_created', 'ready', now());

-- Governance-only Owners/Admins intentionally have no Ensemble memberships.
-- Active Member/Guest fixtures are explicit participants in their exact Ensemble.
insert into public.ensemble_memberships (
  id, organization_membership_id, ensemble_id
) values
  ('6d310000-0000-4000-8000-000000000005', '6d200000-0000-4000-8000-000000000005', '6d300000-0000-4000-8000-00000000000a'),
  ('6d310000-0000-4000-8000-000000000006', '6d200000-0000-4000-8000-000000000006', '6d300000-0000-4000-8000-00000000000a'),
  ('6d310000-0000-4000-8000-00000000000c', '6d200000-0000-4000-8000-00000000000c', '6d300000-0000-4000-8000-00000000000b'),
  ('6d310000-0000-4000-8000-000000000011', '6d200000-0000-4000-8000-000000000011', '6d300000-0000-4000-8000-00000000000a'),
  ('6d310000-0000-4000-8000-000000000012', '6d200000-0000-4000-8000-000000000012', '6d300000-0000-4000-8000-00000000000a');

-- Delegated administration defaults to true until the owner opts out.
-- working without an Owner opt-in.
do $$
begin
  if exists (
    select 1 from public.choir
    where admins_can_manage_admins is distinct from true
  ) then
    raise exception '6D-DEFAULT: admin governance did not default to true';
  end if;
end;
$$;

select pg_temp.run_as(
  '6d100000-0000-4000-8000-000000000002',
  $$select public.create_ensemble_aware_organization_invitation(
    '6d400000-0000-4000-8000-000000000001',
    'phase6d-historical-invitee@example.invalid', 'Historical Invitee',
    'admin', '[]'::jsonb, false, null, 'admin_invite', now() + interval '24 hours'
  )$$
);
update public.choir_invitations
set auth_user_id = '6d100000-0000-4000-8000-000000000009'
where id = '6d400000-0000-4000-8000-000000000001';
select pg_temp.run_as(
  '6d100000-0000-4000-8000-000000000002',
  $$select public.ensure_ensemble_onboarding_membership(
    '6d400000-0000-4000-8000-000000000001',
    '6d100000-0000-4000-8000-000000000009',
    'phase6d-historical-invitee@example.invalid', 'Historical Invitee',
    'admin_invite', false
  )$$
);
select pg_temp.run_as(
  '6d100000-0000-4000-8000-000000000002',
  $$select public.create_ensemble_aware_organization_invitation(
    '6d400000-0000-4000-8000-000000000002',
    'phase6d-direct-target@example.invalid', 'Direct Target',
    'admin', '[]'::jsonb, false, null, 'admin_created', now() + interval '24 hours'
  )$$
);
-- Model the validated server-side Auth binding before testing the separate
-- delegated-Admin governance denial in ensure_ensemble_onboarding_membership.
update public.choir_invitations
set auth_user_id = '6d100000-0000-4000-8000-00000000000a'
where id = '6d400000-0000-4000-8000-000000000002';
select pg_temp.run_as(
  '6d100000-0000-4000-8000-000000000002',
  $$select public.create_ensemble_aware_organization_invitation(
    '6d400000-0000-4000-8000-000000000003',
    'phase6d-withdraw@example.invalid', 'Withdraw Target',
    'admin', '[]'::jsonb, false, null, 'admin_invite', now() + interval '24 hours'
  )$$
);
select pg_temp.run_as(
  '6d100000-0000-4000-8000-000000000002',
  $$select public.create_ensemble_aware_organization_invitation(
    '6d400000-0000-4000-8000-000000000004',
    'phase6d-resend-target@example.invalid', 'Resend Target',
    'admin', '[]'::jsonb, false, null, 'admin_invite', now() + interval '24 hours'
  )$$
);
update public.choir_invitations
set auth_user_id = '6d100000-0000-4000-8000-000000000010'
where id = '6d400000-0000-4000-8000-000000000004';
select pg_temp.run_as(
  '6d100000-0000-4000-8000-000000000002',
  $$select public.ensure_ensemble_onboarding_membership(
    '6d400000-0000-4000-8000-000000000004',
    '6d100000-0000-4000-8000-000000000010',
    'phase6d-resend-target@example.invalid', 'Resend Target',
    'admin_invite', false
  )$$
);
select pg_temp.run_as(
  '6d100000-0000-4000-8000-000000000002',
  $$select public.apply_ensemble_onboarding_membership_state(
    '6d400000-0000-4000-8000-000000000004',
    '6d100000-0000-4000-8000-000000000010',
    'delivery_failed', null, null
  )$$
);
select pg_temp.run_as(
  '6d100000-0000-4000-8000-000000000002',
  $$select public.set_member_role(
    '6d200000-0000-4000-8000-000000000005',
    'admin', false, null
  )$$
);

select 'PHASE6D_GOVERNANCE|PASS|default true preserves delegated Admin management';

select pg_temp.expect_denied(
  '6d100000-0000-4000-8000-000000000002',
  $$select public.update_organization_admin_governance(false
  )$$,
  'not authorized'
);
select pg_temp.expect_denied(
  '6d100000-0000-4000-8000-00000000000f',
  $$select public.update_organization_admin_governance(false
  )$$,
  'not authorized'
);
select pg_temp.expect_denied(
  '6d100000-0000-4000-8000-000000000002',
  $$update public.choir
    set admins_can_manage_admins = false$$,
  null
);
select pg_temp.run_as(
  '6d100000-0000-4000-8000-000000000001',
  $$select public.update_organization_admin_governance(false
  )$$
);

do $$
begin
  if not exists (
    select 1
    from public.organization_audit_events
    where actor_user_id = '6d100000-0000-4000-8000-000000000001'
      and action = 'organization.admin_governance_updated'
      and metadata @> '{"previous_admins_can_manage_admins":true,"admins_can_manage_admins":false}'::jsonb
  ) then
    raise exception '6D-AUDIT: Owner policy change lacks previous/new evidence';
  end if;
end;
$$;

select 'PHASE6D_GOVERNANCE|PASS|Owner-only setting and audit evidence';

-- Disabled Admin matrix: every route that creates, restores, changes, removes,
-- or withdraws Admin authority fails at the database boundary.
select pg_temp.expect_denied(
  '6d100000-0000-4000-8000-000000000002',
  $$select public.create_ensemble_aware_organization_invitation(
    '6d400000-0000-4000-8000-00000000000a',
    'phase6d-denied-invite@example.invalid', 'Denied Invite',
    'admin', '[]'::jsonb, false, null, 'admin_invite', now() + interval '24 hours'
  )$$
);
select pg_temp.expect_denied(
  '6d100000-0000-4000-8000-000000000002',
  $$select public.ensure_ensemble_onboarding_membership(
    '6d400000-0000-4000-8000-000000000002',
    '6d100000-0000-4000-8000-00000000000a',
    'phase6d-direct-target@example.invalid', 'Direct Target',
    'admin_created', false
  )$$
);
select pg_temp.expect_denied(
  '6d100000-0000-4000-8000-000000000002',
  $$select public.set_member_role(
    '6d200000-0000-4000-8000-000000000012', 'admin', false, null
  )$$
);
select pg_temp.expect_denied(
  '6d100000-0000-4000-8000-000000000002',
  $$select public.set_member_role(
    '6d200000-0000-4000-8000-000000000007', 'member', false, null
  )$$
);
select pg_temp.expect_denied(
  '6d100000-0000-4000-8000-000000000002',
  $$select public.update_member_status(
    '6d200000-0000-4000-8000-000000000007', 'deactivate', null
  )$$
);
select pg_temp.expect_denied(
  '6d100000-0000-4000-8000-000000000002',
  $$select public.update_member_status(
    '6d200000-0000-4000-8000-000000000008', 'reactivate', null
  )$$
);
select pg_temp.expect_denied(
  '6d100000-0000-4000-8000-000000000002',
  $$select public.remove_organization_member(
    '6d200000-0000-4000-8000-000000000007'
  )$$
);
select pg_temp.expect_denied(
  '6d100000-0000-4000-8000-000000000002',
  $$select public.cancel_member_invitation(
    '6d400000-0000-4000-8000-000000000003', false
  )$$
);
select pg_temp.expect_denied(
  '6d100000-0000-4000-8000-000000000002',
  $$select public.approve_member_with_ensemble_assignments(
    '6d200000-0000-4000-8000-000000000009',
    'admin', '[]'::jsonb, false, null, 'Pending A'
  )$$
);
select pg_temp.expect_denied(
  '6d100000-0000-4000-8000-000000000002',
  $$select public.apply_ensemble_onboarding_membership_state(
    '6d400000-0000-4000-8000-000000000004',
    '6d100000-0000-4000-8000-000000000010',
    'invited', 'Resend Target', null
  )$$
);

select 'PHASE6D_GOVERNANCE|PASS|disabled Admin authority mutation matrix';

-- With delegation disabled, administrators can still manage members and guests.
select pg_temp.run_as(
  '6d100000-0000-4000-8000-000000000002',
  $$select public.update_member_status(
    '6d200000-0000-4000-8000-000000000012', 'deactivate', null
  )$$
);
select pg_temp.run_as(
  '6d100000-0000-4000-8000-000000000002',
  $$select public.update_member_status(
    '6d200000-0000-4000-8000-000000000012', 'reactivate', null
  )$$
);
select pg_temp.run_as(
  '6d100000-0000-4000-8000-000000000002',
  $$select public.update_member_status(
    '6d200000-0000-4000-8000-000000000006', 'deactivate', null
  )$$
);
select pg_temp.run_as(
  '6d100000-0000-4000-8000-000000000002',
  $$select public.update_member_status(
    '6d200000-0000-4000-8000-000000000006', 'reactivate', null
  )$$
);

select 'PHASE6D_GOVERNANCE|PASS|ordinary member and guest management stays delegated';

-- The owner can still manage administrators.
select pg_temp.run_as(
  '6d100000-0000-4000-8000-000000000001',
  $$select public.set_member_role(
    '6d200000-0000-4000-8000-000000000012', 'admin', false, null
  )$$
);
select pg_temp.run_as(
  '6d100000-0000-4000-8000-000000000001',
  $$select public.set_member_role(
    '6d200000-0000-4000-8000-000000000012', 'member', false, null
  )$$
);
select pg_temp.run_as(
  '6d100000-0000-4000-8000-000000000001',
  $$select public.update_member_status(
    '6d200000-0000-4000-8000-000000000007', 'deactivate', null
  )$$
);
select pg_temp.run_as(
  '6d100000-0000-4000-8000-000000000001',
  $$select public.update_member_status(
    '6d200000-0000-4000-8000-000000000007', 'reactivate', null
  )$$
);
select pg_temp.run_as(
  '6d100000-0000-4000-8000-000000000001',
  $$select public.create_ensemble_aware_organization_invitation(
    '6d400000-0000-4000-8000-000000000005',
    'phase6d-owner-invite@example.invalid', 'Owner Invite',
    'admin', '[]'::jsonb, false, null, 'admin_invite', now() + interval '24 hours'
  )$$
);
select pg_temp.run_as(
  '6d100000-0000-4000-8000-000000000001',
  $$select public.cancel_member_invitation(
    '6d400000-0000-4000-8000-000000000005', false
  )$$
);
select pg_temp.run_as(
  '6d100000-0000-4000-8000-000000000001',
  $$select public.create_ensemble_aware_organization_invitation(
    '6d400000-0000-4000-8000-000000000006',
    'phase6d-owner-direct@example.invalid', 'Owner Direct',
    'admin', '[]'::jsonb, false, null, 'admin_created', now() + interval '24 hours'
  )$$
);
update public.choir_invitations
set auth_user_id = '6d100000-0000-4000-8000-000000000013'
where id = '6d400000-0000-4000-8000-000000000006';
select pg_temp.run_as(
  '6d100000-0000-4000-8000-000000000001',
  $$select public.ensure_ensemble_onboarding_membership(
    '6d400000-0000-4000-8000-000000000006',
    '6d100000-0000-4000-8000-000000000013',
    'phase6d-owner-direct@example.invalid', 'Owner Direct',
    'admin_created', false
  )$$
);
select pg_temp.run_as(
  '6d100000-0000-4000-8000-000000000001',
  $$select public.remove_organization_member(
    (select id from public.organization_memberships
      where user_id = '6d100000-0000-4000-8000-000000000013')
  )$$
);

select 'PHASE6D_GOVERNANCE|PASS|Owner remains authoritative with setting disabled';

-- Creation-authorized model: current policy is false, but the recipient may
-- still accept the Admin invitation that was validly created while true.
select pg_catalog.set_config('request.jwt.claim.sub', '', true);
update public.choir_invitations
set auth_user_id = '6d100000-0000-4000-8000-000000000009',
    delivery_status = 'sent',
    last_sent_at = now()
where id = '6d400000-0000-4000-8000-000000000001';
select pg_temp.run_as(
  '6d100000-0000-4000-8000-000000000009',
  $$select public.accept_member_invitation(
    '6d400000-0000-4000-8000-000000000001'
  )$$
);

do $$
begin
  if not exists (
    select 1 from public.organization_memberships
    where user_id = '6d100000-0000-4000-8000-000000000009'
      and role = 'admin'
      and status = 'active'
  ) then
    raise exception '6D-INVITE: historical Admin invitation was invalidated';
  end if;
end;
$$;

select 'PHASE6D_GOVERNANCE|PASS|historical Admin invitation remains acceptable';

-- Admin self-exit stays self-service even when the target row has Admin role.
select pg_temp.run_as(
  '6d100000-0000-4000-8000-00000000000b',
  $$select public.request_account_deletion()$$
);

do $$
begin
  if exists (
       select 1 from public.organization_memberships
       where user_id = '6d100000-0000-4000-8000-00000000000b'
     ) then
    raise exception '6D-SELF: Admin self-exit boundary changed';
  end if;

  if exists (
    select 1 from public.organization_memberships
    where user_id in (
        '6d100000-0000-4000-8000-000000000002',
        '6d100000-0000-4000-8000-000000000006'
      )
      and role <> 'admin'
  ) then
    raise exception '6D-EXISTING: disabling governance changed existing Admins';
  end if;
end;
$$;

select 'PHASE6D_GOVERNANCE|PASS|Admin self-service and existing Admin roles are unchanged';
select 'PHASE6D_GOVERNANCE|ROLLBACK|all fixtures are transaction-local';

rollback;
