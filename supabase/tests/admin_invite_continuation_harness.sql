-- Admin-invite continuation harness.
--
-- Test infrastructure only: this file changes no schema and no authorization
-- behaviour. It runs inside one transaction and rolls everything back.
--
-- It covers the invitation half of onboarding at the boundary the application
-- actually depends on: an authenticated recipient resuming their own
-- invitation, the recipient-scoped lookup the post-auth redirect ordering uses
-- to keep an invited member away from the generic approval page, and the
-- states that must fail without consuming anything.
--
-- Execute through scripts/admin-invite-continuation-check.mjs.

\set ON_ERROR_STOP on
\pset format unaligned
\pset tuples_only on

begin;
set local lock_timeout = '5s';
set local statement_timeout = '120s';

do $$
begin
  if pg_catalog.to_regprocedure('public.accept_member_invitation(uuid)') is null then
    raise exception 'AIC-CATALOG: accept_member_invitation is unavailable';
  end if;
  if not exists (
    select 1
    from pg_catalog.pg_policy
    where polrelid = 'public.choir_invitations'::regclass
      and polname = 'Managers and matching recipients read invitations'
  ) then
    raise exception
      'AIC-CATALOG: the recipient invitation read policy the continuation lookup relies on is missing';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Two Ensembles share the same identity and invitation boundary.
insert into public.ensembles (id, name, status, sort_order) values
  ('0aa40000-0000-4000-8000-00000000000a', 'Continuation Ensemble A', 'active', 10),
  ('0aa40000-0000-4000-8000-00000000000b', 'Continuation Ensemble B', 'active', 10);

insert into auth.users (
  id, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select id, email, '{}'::jsonb,
       pg_catalog.jsonb_build_object('display_name', display_name), now(), now()
from (values
  ('0aa10000-0000-4000-8000-000000000001'::uuid, 'aic-owner-a@example.invalid', 'Owner A'),
  ('0aa10000-0000-4000-8000-000000000002'::uuid, 'aic-owner-b@example.invalid', 'Owner B'),
  ('0aa10000-0000-4000-8000-000000000003'::uuid, 'aic-new-invitee@example.invalid', 'New Invitee'),
  ('0aa10000-0000-4000-8000-000000000004'::uuid, 'aic-returning@example.invalid', 'Returning'),
  ('0aa10000-0000-4000-8000-000000000005'::uuid, 'aic-bystander@example.invalid', 'Bystander'),
  ('0aa10000-0000-4000-8000-000000000006'::uuid, 'aic-expired@example.invalid', 'Expired Invitee'),
  ('0aa10000-0000-4000-8000-000000000007'::uuid, 'aic-cancelled@example.invalid', 'Cancelled Invitee')
) actor(id, email, display_name);

insert into public.organization_memberships (
  id, user_id, email_normalized, display_name, role, status,
  onboarding_method, account_setup_status, approved_at
) values
  ('0aa20000-0000-4000-8000-000000000001', '0aa10000-0000-4000-8000-000000000001', 'aic-owner-a@example.invalid', 'Owner A', 'owner', 'active', 'admin_created', 'ready', now()),
  ('0aa20000-0000-4000-8000-000000000002', '0aa10000-0000-4000-8000-000000000002', 'aic-owner-b@example.invalid', 'Owner B', 'owner', 'active', 'admin_created', 'ready', now()),
  -- The invited memberships: pending / invited, exactly what the admin
  -- onboarding transitions leave behind before the link is opened.
  ('0aa20000-0000-4000-8000-000000000003', '0aa10000-0000-4000-8000-000000000003', 'aic-new-invitee@example.invalid', 'New Invitee', 'member', 'pending', 'admin_invite', 'invited', null),
  ('0aa20000-0000-4000-8000-000000000004', '0aa10000-0000-4000-8000-000000000004', 'aic-returning@example.invalid', 'Returning', 'member', 'pending', 'admin_invite', 'invited', null),
  ('0aa20000-0000-4000-8000-000000000006', '0aa10000-0000-4000-8000-000000000006', 'aic-expired@example.invalid', 'Expired Invitee', 'member', 'pending', 'admin_invite', 'invited', null),
  ('0aa20000-0000-4000-8000-000000000007', '0aa10000-0000-4000-8000-000000000007', 'aic-cancelled@example.invalid', 'Cancelled Invitee', 'member', 'pending', 'admin_invite', 'invited', null);

insert into public.choir_invitations (
  id, email_normalized, display_name, intended_role,
  onboarding_method, delivery_kind, delivery_status, requires_password_setup,
  auth_user_id, invited_by, expires_at, cancelled_at
) values
  ('0aa30000-0000-4000-8000-000000000003', 'aic-new-invitee@example.invalid', 'New Invitee', 'member', 'admin_invite', 'invite', 'sent', true, '0aa10000-0000-4000-8000-000000000003', '0aa10000-0000-4000-8000-000000000001', now() + interval '24 hours', null),
  ('0aa30000-0000-4000-8000-000000000004', 'aic-returning@example.invalid', 'Returning', 'member', 'admin_invite', 'magiclink', 'sent', false, '0aa10000-0000-4000-8000-000000000004', '0aa10000-0000-4000-8000-000000000001', now() + interval '24 hours', null),
  ('0aa30000-0000-4000-8000-000000000006', 'aic-expired@example.invalid', 'Expired Invitee', 'member', 'admin_invite', 'invite', 'sent', true, '0aa10000-0000-4000-8000-000000000006', '0aa10000-0000-4000-8000-000000000001', now() - interval '1 hour', null),
  ('0aa30000-0000-4000-8000-000000000007', 'aic-cancelled@example.invalid', 'Cancelled Invitee', 'member', 'admin_invite', 'invite', 'sent', true, '0aa10000-0000-4000-8000-000000000007', '0aa10000-0000-4000-8000-000000000001', now() + interval '24 hours', now() - interval '1 minute');

insert into public.choir_invitation_ensemble_assignments (
  invitation_id, ensemble_id
) values
  ('0aa30000-0000-4000-8000-000000000003', '0aa40000-0000-4000-8000-00000000000a'),
  ('0aa30000-0000-4000-8000-000000000004', '0aa40000-0000-4000-8000-00000000000a'),
  ('0aa30000-0000-4000-8000-000000000006', '0aa40000-0000-4000-8000-00000000000a'),
  ('0aa30000-0000-4000-8000-000000000007', '0aa40000-0000-4000-8000-00000000000a');

-- ---------------------------------------------------------------------------
-- The exact lookup lib/onboarding/invitation-continuation.ts performs, run
-- under the recipient's own JWT so RLS decides what it can see.
-- ---------------------------------------------------------------------------
create or replace function pg_temp.continuation_invitation_id(
  actor_id uuid,
  actor_email text
)
returns uuid
language plpgsql
as $fn$
declare
  found_id uuid;
begin
  perform pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.jsonb_build_object(
      'sub', actor_id::text, 'email', actor_email, 'role', 'authenticated'
    )::text,
    true
  );
  execute 'set local role authenticated';
  select invitation.id
  into found_id
  from public.choir_invitations as invitation
  where invitation.auth_user_id = actor_id
    and invitation.onboarding_method = 'admin_invite'
    and invitation.delivery_status = 'sent'
    and invitation.accepted_at is null
    and invitation.cancelled_at is null
    and (invitation.expires_at is null or invitation.expires_at > now())
  order by invitation.invited_at desc
  limit 1;
  execute 'reset role';
  return found_id;
end;
$fn$;

create or replace function pg_temp.accept_as(
  actor_id uuid,
  actor_email text,
  target_invitation_id uuid
)
returns text
language plpgsql
as $fn$
begin
  perform pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.jsonb_build_object(
      'sub', actor_id::text, 'email', actor_email, 'role', 'authenticated'
    )::text,
    true
  );
  begin
    execute 'set local role authenticated';
    perform * from public.accept_member_invitation(target_invitation_id);
    execute 'reset role';
    return 'accepted';
  exception when others then
    execute 'reset role';
    return 'refused:' || sqlerrm;
  end;
end;
$fn$;

-- ---------------------------------------------------------------------------
-- 1. New-user admin invite: accepted, active in the invited organization only.
-- ---------------------------------------------------------------------------
do $$
declare
  auth_identity_count_before bigint;
  auth_identity_count_after bigint;
  outcome text;
begin
  if pg_temp.continuation_invitation_id(
       '0aa10000-0000-4000-8000-000000000003', 'aic-new-invitee@example.invalid'
     ) <> '0aa30000-0000-4000-8000-000000000003' then
    raise exception
      'AIC-NEW-USER: the recipient cannot resolve their own open invitation';
  end if;

  select count(*) into auth_identity_count_before from auth.users;
  outcome := pg_temp.accept_as(
    '0aa10000-0000-4000-8000-000000000003',
    'aic-new-invitee@example.invalid',
    '0aa30000-0000-4000-8000-000000000003'
  );
  select count(*) into auth_identity_count_after from auth.users;

  if outcome <> 'accepted' then
    raise exception 'AIC-NEW-USER: acceptance failed: %', outcome;
  end if;
  if auth_identity_count_after <> auth_identity_count_before then
    raise exception 'AIC-NEW-USER: acceptance created a second Auth identity';
  end if;
  if not exists (
    select 1 from public.organization_memberships
    where id = '0aa20000-0000-4000-8000-000000000003'
      and status = 'active'
      and role = 'member'
      and onboarding_method = 'admin_invite'
  ) then
    raise exception 'AIC-NEW-USER: the invited membership is not active in the choir';
  end if;
  if not exists (
    select 1 from public.choir_invitations
    where id = '0aa30000-0000-4000-8000-000000000003' and accepted_at is not null
  ) then
    raise exception 'AIC-NEW-USER: the invitation was not consumed';
  end if;
  -- No default-organization assignment: the invitee belongs to the inviting
  -- organization and to nothing else.
  if (
    select count(*) from public.organization_memberships
    where user_id = '0aa10000-0000-4000-8000-000000000003'
  ) <> 1 then
    raise exception 'AIC-NEW-USER: a second membership was created for the invitee';
  end if;
  -- And the continuation is spent, so the post-auth ordering cannot loop.
  if pg_temp.continuation_invitation_id(
       '0aa10000-0000-4000-8000-000000000003', 'aic-new-invitee@example.invalid'
     ) is not null then
    raise exception 'AIC-NEW-USER: an accepted invitation is still offered as a continuation';
  end if;
end;
$$;
select 'ADMIN_INVITE_CONTINUATION|PASS|new_user_invite';

-- ---------------------------------------------------------------------------
-- 2. Re-accepting is idempotent -- the already signed-in recipient case.
-- ---------------------------------------------------------------------------
do $$
declare
  outcome text;
begin
  outcome := pg_temp.accept_as(
    '0aa10000-0000-4000-8000-000000000003',
    'aic-new-invitee@example.invalid',
    '0aa30000-0000-4000-8000-000000000003'
  );
  if outcome <> 'accepted' then
    raise exception 'AIC-IDEMPOTENT: re-acceptance failed: %', outcome;
  end if;
  if not exists (
    select 1 from public.organization_memberships
    where id = '0aa20000-0000-4000-8000-000000000003' and status = 'active'
  ) then
    raise exception 'AIC-IDEMPOTENT: re-acceptance disturbed the membership';
  end if;
end;
$$;
select 'ADMIN_INVITE_CONTINUATION|PASS|already_signed_in_invitee';

-- ---------------------------------------------------------------------------
-- 3. A returning invitee activates exactly their existing membership.
do $$
begin
  if pg_temp.accept_as('0aa10000-0000-4000-8000-000000000004',
      'aic-returning@example.invalid', '0aa30000-0000-4000-8000-000000000004') <> 'accepted' then
    raise exception 'Returning invitee acceptance failed';
  end if;
  if (select count(*) from public.organization_memberships
       where user_id = '0aa10000-0000-4000-8000-000000000004' and status='active') <> 1 then
    raise exception 'Returning invitee membership mismatch';
  end if;
end;
$$;
select 'ADMIN_INVITE_CONTINUATION|PASS|returning_invitee';

-- ---------------------------------------------------------------------------
-- 4. Wrong signed-in user: refused, and nothing is consumed or disclosed.
-- ---------------------------------------------------------------------------
do $$
declare
  outcome text;
begin
  outcome := pg_temp.accept_as(
    '0aa10000-0000-4000-8000-000000000005',
    'aic-bystander@example.invalid',
    '0aa30000-0000-4000-8000-000000000006'
  );
  if outcome not like 'refused:%' then
    raise exception 'AIC-WRONG-USER: a foreign invitation was accepted';
  end if;
  -- The message the accept route maps to "open the link as the invited
  -- address". It must stay the not-found wording, and must not name the
  -- invited identity or organization.
  if outcome not like '%Invitation was not found%' then
    raise exception 'AIC-WRONG-USER: unexpected refusal wording: %', outcome;
  end if;
  if exists (
    select 1 from public.organization_memberships
    where user_id = '0aa10000-0000-4000-8000-000000000005'
  ) then
    raise exception 'AIC-WRONG-USER: the bystander gained a membership';
  end if;
  if exists (
    select 1 from public.choir_invitations
    where id = '0aa30000-0000-4000-8000-000000000006' and accepted_at is not null
  ) then
    raise exception 'AIC-WRONG-USER: the invitation was consumed by the wrong account';
  end if;
  -- The bystander cannot even see the invitation, so no continuation can offer
  -- it to them.
  if pg_temp.continuation_invitation_id(
       '0aa10000-0000-4000-8000-000000000005', 'aic-bystander@example.invalid'
     ) is not null then
    raise exception 'AIC-WRONG-USER: a foreign invitation is visible as a continuation';
  end if;
end;
$$;
select 'ADMIN_INVITE_CONTINUATION|PASS|wrong_user_protection';

-- ---------------------------------------------------------------------------
-- 5. Expired and cancelled invitations fail safely and offer no continuation.
-- ---------------------------------------------------------------------------
do $$
declare
  outcome text;
  probe record;
begin
  for probe in
    select *
    from (values
      ('0aa10000-0000-4000-8000-000000000006'::uuid, 'aic-expired@example.invalid', '0aa30000-0000-4000-8000-000000000006'::uuid, '0aa20000-0000-4000-8000-000000000006'::uuid),
      ('0aa10000-0000-4000-8000-000000000007'::uuid, 'aic-cancelled@example.invalid', '0aa30000-0000-4000-8000-000000000007'::uuid, '0aa20000-0000-4000-8000-000000000007'::uuid)
    ) as t(actor_id, actor_email, invitation_id, membership_id)
  loop
    outcome := pg_temp.accept_as(
      probe.actor_id, probe.actor_email, probe.invitation_id
    );
    if outcome not like 'refused:%' then
      raise exception 'AIC-INELIGIBLE: an ineligible invitation was accepted';
    end if;
    if not exists (
      select 1 from public.organization_memberships
      where id = probe.membership_id and status = 'pending'
    ) then
      raise exception 'AIC-INELIGIBLE: an ineligible invitation changed the membership';
    end if;
    if pg_temp.continuation_invitation_id(probe.actor_id, probe.actor_email)
       is not null then
      raise exception
        'AIC-INELIGIBLE: an ineligible invitation is offered as a continuation';
    end if;
  end loop;
end;
$$;
select 'ADMIN_INVITE_CONTINUATION|PASS|ineligible_invite_safe_failure';

-- ---------------------------------------------------------------------------
-- 6. Auth creation grants no membership (migration 96 must not be undone).
-- ---------------------------------------------------------------------------
do $$
declare
  trigger_definition text;
begin
  insert into auth.users (
    id, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) values (
    '0aa10000-0000-4000-8000-0000000000ff', 'aic-bare-identity@example.invalid',
    '{}'::jsonb, '{}'::jsonb, now(), now()
  );

  if exists (
    select 1 from public.organization_memberships
    where user_id = '0aa10000-0000-4000-8000-0000000000ff'
  ) then
    raise exception
      'AIC-NO-MEMBERSHIP: creating an Auth identity created a membership';
  end if;

  select pg_catalog.pg_get_functiondef(
    pg_catalog.to_regprocedure('public.handle_new_user()')
  ) into trigger_definition;
  if trigger_definition is null
     or trigger_definition ~* '00000000-0000-0000-0000-000000000001'
     or trigger_definition ~* 'insert\s+into\s+public\.organization_memberships' then
    raise exception 'AIC-NO-MEMBERSHIP: handle_new_user creates choir data';
  end if;
end;
$$;
select 'ADMIN_INVITE_CONTINUATION|PASS|no_default_org_assignment';

rollback;
