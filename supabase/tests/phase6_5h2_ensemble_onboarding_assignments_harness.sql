-- Phase 6.5H2 Ensemble-aware onboarding and member assignment harness.
-- Local disposable fixtures only; the complete transaction rolls back.

\set ON_ERROR_STOP on
\pset format unaligned
\pset tuples_only on

begin;
set local lock_timeout = '5s';
set local statement_timeout = '120s';

-- Phase 7C strict quota mode requires explicit entitlement before seats.

insert into auth.users (
  id, email, encrypted_password, raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at
) values
  ('72100000-0000-4000-8000-000000000001', 'h2-owner@example.invalid',
   'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('72100000-0000-4000-8000-000000000002', 'h2-single-owner@example.invalid',
   'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('72100000-0000-4000-8000-000000000003', 'h2-invitee@example.invalid',
   null, '{}', '{}', now(), now()),
  ('72100000-0000-4000-8000-000000000004', 'h2-direct@example.invalid',
   null, '{}', '{}', now(), now()),
  ('72100000-0000-4000-8000-000000000005', 'h2-admin@example.invalid',
   'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('72100000-0000-4000-8000-000000000006', 'h2-pending@example.invalid',
   null, '{}', '{}', now(), now()),
  ('72100000-0000-4000-8000-000000000007', 'h2-existing@example.invalid',
   'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('72100000-0000-4000-8000-000000000008', 'h2-inactive@example.invalid',
   null, '{}', '{}', now(), now()),
  ('72100000-0000-4000-8000-000000000009', 'h2-archived@example.invalid',
   null, '{}', '{}', now(), now()),
  ('72100000-0000-4000-8000-000000000010', 'h2-open-invite@example.invalid',
   null, '{}', '{}', now(), now());

insert into public.organization_memberships (
  id, user_id, email_normalized, display_name, role, status,
  onboarding_method, account_setup_status, approved_at
) values
  ('72200000-0000-4000-8000-000000000001', '72100000-0000-4000-8000-000000000001', 'h2-owner@example.invalid', 'Owner', 'owner', 'active', 'admin_created', 'ready', now()),
  ('72200000-0000-4000-8000-000000000002', '72100000-0000-4000-8000-000000000002', 'h2-single-owner@example.invalid', 'Owner 2', 'owner', 'active', 'admin_created', 'ready', now()),
  ('72200000-0000-4000-8000-000000000005', '72100000-0000-4000-8000-000000000005', 'h2-admin@example.invalid', 'Admin', 'admin', 'active', 'admin_created', 'ready', now()),
  ('72200000-0000-4000-8000-000000000006', '72100000-0000-4000-8000-000000000006', 'h2-pending@example.invalid', 'Pending', 'member', 'pending', 'self_signup', 'ready', null),
  ('72200000-0000-4000-8000-000000000007', '72100000-0000-4000-8000-000000000007', 'h2-existing@example.invalid', 'Existing', 'member', 'active', 'admin_created', 'ready', now()),
  ('72200000-0000-4000-8000-000000000008', '72100000-0000-4000-8000-000000000008', 'h2-inactive@example.invalid', 'Inactive', 'member', 'inactive', 'admin_created', 'ready', now()),
  ('72200000-0000-4000-8000-000000000010', '72100000-0000-4000-8000-000000000010', 'h2-open-invite@example.invalid', 'Open Invite', 'member', 'pending', 'admin_invite', 'invited', null);

insert into public.choir_invitations (
  id, email_normalized, display_name, intended_role,
  onboarding_method, delivery_kind, delivery_status, requires_password_setup,
  auth_user_id, invited_by, expires_at
) values (
  '72600000-0000-4000-8000-000000000010',
  'h2-open-invite@example.invalid',
  'Open Invite',
  'member',
  'admin_invite',
  'invite',
  'sent',
  true,
  '72100000-0000-4000-8000-000000000010',
  '72100000-0000-4000-8000-000000000001',
  now() + interval '1 day'
);

insert into public.ensembles (id, name, status, sort_order) values
  ('72300000-0000-4000-8000-000000000001', 'A1', 'active', 10),
  ('72300000-0000-4000-8000-000000000002', 'A2', 'active', 20),
  ('72300000-0000-4000-8000-000000000003', 'B1', 'active', 10);
insert into public.voice_groups (id, ensemble_id, name, short_name, sort_order, is_active) values
  ('72400000-0000-4000-8000-000000000001', '72300000-0000-4000-8000-000000000001', 'Soprano', 'S', 10, true),
  ('72400000-0000-4000-8000-000000000002', '72300000-0000-4000-8000-000000000002', 'Alto', 'A', 10, true),
  ('72400000-0000-4000-8000-000000000003', '72300000-0000-4000-8000-000000000003', 'Tenor', 'T', 10, true);
insert into public.ensemble_memberships (
  id, organization_membership_id, ensemble_id, voice_group_id
) values (
  '72500000-0000-4000-8000-000000000001',
  '72200000-0000-4000-8000-000000000007',
  '72300000-0000-4000-8000-000000000001',
  '72400000-0000-4000-8000-000000000001'
);

-- Isolate the single-Ensemble default, then restore the wider topology.
create temporary table onboarding_previous as select id from public.ensembles where status='active'
  and id <> '72300000-0000-4000-8000-000000000003';
update public.ensembles set status='archived' where id in (select id from onboarding_previous);

-- Single-Ensemble Member intent is filled deterministically; Admin remains empty.
select pg_catalog.set_config('request.jwt.claims', '{"sub":"72100000-0000-4000-8000-000000000002","role":"authenticated"}', true);
set local role authenticated;
select public.create_ensemble_aware_organization_invitation(
  '72600000-0000-4000-8000-000000000001',
  'h2-invitee@example.invalid', 'Invitee', 'member', '[]'::jsonb,
  false, null, 'admin_invite', now() + interval '1 day'
);
set local role postgres;
do $$ begin
  if not exists (
    select 1 from public.choir_invitation_ensemble_assignments
    where invitation_id = '72600000-0000-4000-8000-000000000001'
      and ensemble_id = '72300000-0000-4000-8000-000000000003'
      and voice_group_id is null
  ) then
    raise exception 'single Ensemble intent failed';
  end if;
end $$;
select 'PHASE6_5H2|PASS|single_ensemble_member_automatic';

-- Guest uses the same single-Ensemble convenience while retaining exact
-- Guest expiry/sheet-music metadata and no legacy Voice Group authority.
select pg_catalog.set_config('request.jwt.claims', '{"sub":"72100000-0000-4000-8000-000000000002","role":"authenticated"}', true);
set local role authenticated;
select public.create_ensemble_aware_organization_invitation(
  '72600000-0000-4000-8000-000000000005',
  'h2-guest-new@example.invalid', 'Guest', 'guest', '[]'::jsonb,
  true, now() + interval '12 hours', 'admin_created', now() + interval '1 day'
);
set local role postgres;
do $$ begin
  if not exists (
    select 1 from public.choir_invitation_ensemble_assignments
    where invitation_id = '72600000-0000-4000-8000-000000000005'
      and ensemble_id = '72300000-0000-4000-8000-000000000003'
  ) or not exists (
    select 1 from public.choir_invitations
    where id = '72600000-0000-4000-8000-000000000005'
      and intended_role = 'guest'
      and guest_can_view_sheet_music
      and guest_access_expires_at is not null
  ) then raise exception 'single Ensemble Guest intent failed'; end if;
end $$;
select 'PHASE6_5H2|PASS|single_ensemble_guest_automatic';
set local role supabase_admin;
update public.ensembles set status='active' where id in (select id from onboarding_previous);

select pg_catalog.set_config('request.jwt.claims', '{"sub":"72100000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select public.create_ensemble_aware_organization_invitation(
  '72600000-0000-4000-8000-000000000002',
  'h2-admin-new@example.invalid', 'Governance Admin', 'admin', '[]'::jsonb,
  false, null, 'admin_invite', now() + interval '1 day'
);
do $$ begin
  begin
    perform public.create_ensemble_aware_organization_invitation(
      '72600000-0000-4000-8000-000000000003',
      'h2-missing@example.invalid', 'Missing', 'member', '[]'::jsonb,
      false, null, 'admin_invite', now() + interval '1 day'
    );
    raise exception 'multi-Ensemble Member accepted empty intent';
  exception when check_violation then null;
  end;
end $$;
set local role postgres;
do $$ begin
  if exists (
    select 1 from public.choir_invitation_ensemble_assignments
    where invitation_id = '72600000-0000-4000-8000-000000000002'
  ) then raise exception 'governance-only Admin was assigned'; end if;
end $$;
select 'PHASE6_5H2|PASS|multi_required_admin_zero';

-- Composite foreign keys reject unknown Ensemble and cross-Ensemble pairs.
do $$ begin
  begin
    insert into public.choir_invitation_ensemble_assignments (invitation_id, ensemble_id
    ) values (
      '72600000-0000-4000-8000-000000000002',
      '72300000-0000-4000-8000-000000000099'
    );
    raise exception 'unknown Ensemble invitation assignment succeeded';
  exception when foreign_key_violation then null;
  end;
  begin
    insert into public.choir_invitation_ensemble_assignments (invitation_id, ensemble_id, voice_group_id
    ) values (
      '72600000-0000-4000-8000-000000000002',
      '72300000-0000-4000-8000-000000000001',
      '72400000-0000-4000-8000-000000000002'
    );
    raise exception 'cross-Ensemble Voice Group assignment succeeded';
  exception when foreign_key_violation then null;
  end;
end $$;
select 'PHASE6_5H2|PASS|assignment_integrity_negatives';

-- Link and accept the single-Ensemble invitation. Membership and exact
-- Ensemble association must commit together and retries must stay singular.
update public.choir_invitations
set auth_user_id = '72100000-0000-4000-8000-000000000003',
    delivery_status = 'sent'
where id = '72600000-0000-4000-8000-000000000001';
select pg_catalog.set_config('request.jwt.claims', '{"sub":"72100000-0000-4000-8000-000000000002","role":"authenticated"}', true);
set local role authenticated;
select * from public.ensure_ensemble_onboarding_membership(
  '72600000-0000-4000-8000-000000000001',
  '72100000-0000-4000-8000-000000000003',
  'h2-invitee@example.invalid', 'Invitee', 'admin_invite', false
);
set local role postgres;
select pg_catalog.set_config('request.jwt.claims', '{"sub":"72100000-0000-4000-8000-000000000003","role":"authenticated"}', true);
set local role authenticated;
select * from public.accept_member_invitation('72600000-0000-4000-8000-000000000001');
select * from public.accept_member_invitation('72600000-0000-4000-8000-000000000001');
set local role postgres;
do $$ begin
  if (select count(*) from public.organization_memberships where user_id = '72100000-0000-4000-8000-000000000003') <> 1
     or (select count(*) from public.ensemble_memberships where ensemble_id = '72300000-0000-4000-8000-000000000003') <> 1 then
    raise exception 'acceptance was partial or non-idempotent';
  end if;
end $$;
select 'PHASE6_5H2|PASS|acceptance_atomic_idempotent';

-- Direct creation uses the same intent and applies two assignments atomically.
select pg_catalog.set_config('request.jwt.claims', '{"sub":"72100000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select public.create_ensemble_aware_organization_invitation(
  '72600000-0000-4000-8000-000000000004',
  'h2-direct@example.invalid', 'Direct', 'member',
  '[{"ensemble_id":"72300000-0000-4000-8000-000000000001","voice_group_id":"72400000-0000-4000-8000-000000000001"},{"ensemble_id":"72300000-0000-4000-8000-000000000002","voice_group_id":"72400000-0000-4000-8000-000000000002"}]'::jsonb,
  false, null, 'admin_created', now() + interval '1 day'
);
set local role postgres;
update public.choir_invitations
set auth_user_id = '72100000-0000-4000-8000-000000000004'
where id = '72600000-0000-4000-8000-000000000004';
select pg_catalog.set_config('request.jwt.claims', '{"sub":"72100000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select * from public.ensure_ensemble_onboarding_membership(
  '72600000-0000-4000-8000-000000000004',
  '72100000-0000-4000-8000-000000000004',
  'h2-direct@example.invalid', 'Direct', 'admin_created', false
);
select * from public.apply_ensemble_onboarding_membership_state(
  '72600000-0000-4000-8000-000000000004',
  '72100000-0000-4000-8000-000000000004',
  'activated', 'Direct', 'ready'
);
set local role postgres;
do $$ begin
  if (select count(*) from public.ensemble_memberships em join public.organization_memberships om on om.id = em.organization_membership_id where om.user_id = '72100000-0000-4000-8000-000000000004') <> 2 then
    raise exception 'direct-create assignments were not atomic';
  end if;
end $$;
select 'PHASE6_5H2|PASS|direct_create_multiple_assignments';

-- Approval and member editing materialize exact intent and enforce the final
-- assignment plus Admin-to-Member invariant.
select pg_catalog.set_config('request.jwt.claims', '{"sub":"72100000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
do $$ begin
  begin
    perform public.approve_member_with_ensemble_assignments(
      '72200000-0000-4000-8000-000000000010', 'admin', '[]'::jsonb,
      false, null, 'Open Invite'
    );
    raise exception 'open invitation membership was approved';
  exception when sqlstate '22023' then null;
  end;
end $$;
set local role postgres;
do $$ begin
  if not exists (
    select 1
    from public.organization_memberships
    where id = '72200000-0000-4000-8000-000000000010'
      and status = 'pending'
      and onboarding_method = 'admin_invite'
      and account_setup_status = 'invited'
  ) or not exists (
    select 1
    from public.choir_invitations
    where id = '72600000-0000-4000-8000-000000000010'
      and accepted_at is null
  ) then
    raise exception 'rejected invitation approval changed lifecycle state';
  end if;
end $$;
select 'PHASE6_5H2|PASS|approval_rejects_invitation_membership';
select pg_catalog.set_config('request.jwt.claims', '{"sub":"72100000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select public.approve_member_with_ensemble_assignments(
  '72200000-0000-4000-8000-000000000006', 'member',
  '[{"ensemble_id":"72300000-0000-4000-8000-000000000002","voice_group_id":"72400000-0000-4000-8000-000000000002"}]'::jsonb,
  false, null, 'Pending'
);
select public.update_member_ensemble_participation(
  '72200000-0000-4000-8000-000000000007', 'member',
  '[{"ensemble_id":"72300000-0000-4000-8000-000000000001","voice_group_id":"72400000-0000-4000-8000-000000000001"},{"ensemble_id":"72300000-0000-4000-8000-000000000002","voice_group_id":null}]'::jsonb,
  false, null
);
do $$ begin
  begin
    perform public.update_member_ensemble_participation(
      '72200000-0000-4000-8000-000000000007', 'member', '[]'::jsonb,
      false, null
    );
    raise exception 'final participant assignment removal succeeded';
  exception when check_violation then null;
  end;
  perform public.update_member_ensemble_participation(
    '72200000-0000-4000-8000-000000000007', 'admin', '[]'::jsonb,
    false, null
  );
  begin
    perform public.update_member_ensemble_participation(
      '72200000-0000-4000-8000-000000000007', 'member', '[]'::jsonb,
      false, null
    );
    raise exception 'zero-assignment Admin changed to Member';
  exception when check_violation then null;
  end;
end $$;
set local role postgres;
select 'PHASE6_5H2|PASS|approval_edit_role_invariants';

-- Multi-Ensemble reactivation requires explicit intent; no arbitrary choice.
select pg_catalog.set_config('request.jwt.claims', '{"sub":"72100000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
do $$ begin
  begin
    perform public.reactivate_member_with_ensemble_assignments(
      '72200000-0000-4000-8000-000000000008', '[]'::jsonb
    );
    raise exception 'multi-Ensemble empty reactivation succeeded';
  exception when check_violation then null;
  end;
end $$;
select public.reactivate_member_with_ensemble_assignments(
  '72200000-0000-4000-8000-000000000008',
  '[{"ensemble_id":"72300000-0000-4000-8000-000000000001","voice_group_id":null}]'::jsonb
);
set local role postgres;
select 'PHASE6_5H2|PASS|reactivation_explicit';

-- Assignment intent remains stable when the Organization topology changes.
insert into public.ensembles (id, name, status, sort_order) values
  ('72300000-0000-4000-8000-000000000004', 'B2', 'active', 20);
do $$ begin
  if (select count(*) from public.choir_invitation_ensemble_assignments where invitation_id = '72600000-0000-4000-8000-000000000001') <> 1
     or not exists (select 1 from public.choir_invitation_ensemble_assignments where invitation_id = '72600000-0000-4000-8000-000000000001' and ensemble_id = '72300000-0000-4000-8000-000000000003') then
    raise exception 'existing invitation intent changed with topology';
  end if;
end $$;
select 'PHASE6_5H2|PASS|resend_intent_stable';

-- Acceptance revalidates stable intent. Archiving the intended Ensemble does
-- not choose the remaining active Ensemble and leaves membership + invitation
-- recoverable for an operator to withdraw and recreate.
select pg_catalog.set_config('request.jwt.claims', '{"sub":"72100000-0000-4000-8000-000000000002","role":"authenticated"}', true);
set local role authenticated;
select public.create_ensemble_aware_organization_invitation(
  '72600000-0000-4000-8000-000000000006',
  'h2-archived@example.invalid', 'Archived conflict', 'member',
  '[{"ensemble_id":"72300000-0000-4000-8000-000000000003","voice_group_id":null}]'::jsonb,
  false, null, 'admin_invite', now() + interval '1 day'
);
set local role postgres;
update public.choir_invitations
set auth_user_id = '72100000-0000-4000-8000-000000000009',
    delivery_status = 'sent'
where id = '72600000-0000-4000-8000-000000000006';
select pg_catalog.set_config('request.jwt.claims', '{"sub":"72100000-0000-4000-8000-000000000002","role":"authenticated"}', true);
set local role authenticated;
select * from public.ensure_ensemble_onboarding_membership(
  '72600000-0000-4000-8000-000000000006',
  '72100000-0000-4000-8000-000000000009',
  'h2-archived@example.invalid', 'Archived conflict', 'admin_invite', false
);
select public.archive_ensemble(
  '72300000-0000-4000-8000-000000000003'
);
set local role postgres;
select pg_catalog.set_config('request.jwt.claims', '{"sub":"72100000-0000-4000-8000-000000000009","role":"authenticated"}', true);
set local role authenticated;
do $$ begin
  begin
    perform public.accept_member_invitation('72600000-0000-4000-8000-000000000006');
    raise exception 'archived Ensemble invitation was accepted';
  exception when check_violation then null;
  end;
end $$;
set local role postgres;
do $$ begin
  if exists (
    select 1 from public.choir_invitations
    where id = '72600000-0000-4000-8000-000000000006'
      and accepted_at is not null
  ) or not exists (
    select 1 from public.organization_memberships
    where user_id = '72100000-0000-4000-8000-000000000009'
      and status = 'pending'
  ) or exists (
    select 1 from public.ensemble_memberships as association
    join public.organization_memberships as membership
      on membership.id = association.organization_membership_id
    where membership.user_id = '72100000-0000-4000-8000-000000000009'
  ) then raise exception 'archived conflict left partial authority'; end if;
end $$;
select 'PHASE6_5H2|PASS|archived_ensemble_acceptance_conflict';

-- No unrelated participant can inspect invitation assignment metadata.
select pg_catalog.set_config('request.jwt.claims', '{"sub":"72100000-0000-4000-8000-000000000003","role":"authenticated"}', true);
set local role authenticated;
do $$ begin
  if (select count(*) from public.choir_invitation_ensemble_assignments) <> 0 then
    raise exception 'participant read invitation assignment metadata';
  end if;
end $$;
set local role postgres;
select 'PHASE6_5H2|PASS|invitation_assignment_rls';

rollback;

do $$ begin
  if exists (select 1 from public.choir where slug like 'h2-%') then
    raise exception 'H2 fixture residue remains';
  end if;
end $$;
select 'PHASE6_5H2|PASS|residue_rollback';
