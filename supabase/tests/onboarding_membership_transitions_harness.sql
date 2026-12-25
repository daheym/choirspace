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
set local statement_timeout = '60s';

do $$ begin
  if pg_catalog.to_regprocedure('public.ensure_ensemble_onboarding_membership(uuid,uuid,text,text,text,boolean)') is null
     or pg_catalog.to_regprocedure('public.apply_ensemble_onboarding_membership_state(uuid,uuid,text,text,text)') is null
     or pg_catalog.to_regprocedure('public.create_ensemble_aware_organization_invitation(uuid,text,text,text,jsonb,boolean,timestamptz,text,timestamptz)') is null then
    raise exception 'OMT-CATALOG: canonical onboarding signatures are unavailable';
  end if;
end $$;

insert into public.ensembles(id, name, status, sort_order) values
  ('07740000-0000-4000-8000-00000000000a', 'Onboarding A', 'active', 10),
  ('07740000-0000-4000-8000-00000000000b', 'Onboarding B', 'active', 20);

insert into public.voice_groups (id, ensemble_id, name, sort_order) values
  ('07730000-0000-4000-8000-00000000000a', '07740000-0000-4000-8000-00000000000a', 'Soprano A', 1),
  ('07730000-0000-4000-8000-00000000000b', '07740000-0000-4000-8000-00000000000b', 'Soprano B', 1);

insert into auth.users (
  id, email, encrypted_password, raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at
)
select id, email, 'fixture-password-hash',
       '{"password_setup_completed":true}'::jsonb,
       pg_catalog.jsonb_build_object('display_name', display_name), now(), now()
from (values
  ('07710000-0000-4000-8000-000000000001'::uuid, 'omt-admin-a@example.invalid', 'Admin A'),
  ('07710000-0000-4000-8000-000000000002'::uuid, 'omt-admin-b@example.invalid', 'Admin B'),
  ('07710000-0000-4000-8000-000000000003'::uuid, 'omt-invited@example.invalid', 'Invited Member'),
  ('07710000-0000-4000-8000-000000000004'::uuid, 'omt-created@example.invalid', 'Created Member'),
  ('07710000-0000-4000-8000-000000000005'::uuid, 'omt-member-a@example.invalid', 'Plain Member')
) actor(id, email, display_name);
delete from public.organization_memberships where user_id::text like '07710000-%';
insert into public.organization_memberships (
  id, user_id, email_normalized, display_name, role, status,
  onboarding_method, account_setup_status, approved_at
) values
  ('07720000-0000-4000-8000-000000000001', '07710000-0000-4000-8000-000000000001', 'omt-admin-a@example.invalid', 'Admin A', 'owner', 'active', 'admin_created', 'ready', now()),
  ('07720000-0000-4000-8000-000000000002', '07710000-0000-4000-8000-000000000002', 'omt-admin-b@example.invalid', 'Inactive Admin', 'admin', 'inactive', 'admin_created', 'ready', now()),
  ('07720000-0000-4000-8000-000000000005', '07710000-0000-4000-8000-000000000005', 'omt-member-a@example.invalid', 'Plain Member', 'member', 'active', 'self_signup', 'ready', now());
insert into public.ensemble_memberships(id,organization_membership_id,ensemble_id,voice_group_id) values (
  '07750000-0000-4000-8000-000000000005',
  '07720000-0000-4000-8000-000000000005', '07740000-0000-4000-8000-00000000000a',
  '07730000-0000-4000-8000-00000000000a');

-- Create invitation records and exact-Ensemble assignment intent through the canonical control plane.
do $$ begin
  perform pg_catalog.set_config('request.jwt.claim.sub', '07710000-0000-4000-8000-000000000001', true);
  execute 'set local role authenticated';
  perform public.create_ensemble_aware_organization_invitation(
    '07760000-0000-4000-8000-000000000001',
    'omt-invited@example.invalid', 'Invited Member', 'member',
    '[{"ensemble_id":"07740000-0000-4000-8000-00000000000a","voice_group_id":"07730000-0000-4000-8000-00000000000a"}]',
    false, null, 'admin_invite', now() + interval '7 days');
  perform public.create_ensemble_aware_organization_invitation(
    '07760000-0000-4000-8000-000000000002',
    'omt-created@example.invalid', 'Created Member', 'member',
    '[{"ensemble_id":"07740000-0000-4000-8000-00000000000a","voice_group_id":null}]',
    false, null, 'admin_created', now() + interval '7 days');
  execute 'reset role';
exception when others then execute 'reset role'; raise; end $$;
update public.choir_invitations set auth_user_id = case id
  when '07760000-0000-4000-8000-000000000001' then '07710000-0000-4000-8000-000000000003'::uuid
  else '07710000-0000-4000-8000-000000000004'::uuid end
where id in ('07760000-0000-4000-8000-000000000001', '07760000-0000-4000-8000-000000000002');

-- Direct writes and canonical RPC execution remain unavailable to service_role/anon.
do $$ declare granted text; denied boolean; begin
  select pg_catalog.string_agg(privilege_type, ',' order by privilege_type) into granted
  from information_schema.role_table_grants
  where grantee = 'service_role' and table_schema = 'public' and table_name = 'organization_memberships';
  if granted is distinct from 'SELECT' then raise exception 'OMT-GRANT: service_role privileges are %', coalesce(granted, 'none'); end if;
  execute 'set local role service_role';
  perform 1 from public.organization_memberships limit 1;
  denied := false;
  begin
    perform public.ensure_ensemble_onboarding_membership(
      '07760000-0000-4000-8000-000000000001',
      '07710000-0000-4000-8000-000000000003', 'omt-invited@example.invalid', 'Invited Member', 'admin_invite', false);
  exception when insufficient_privilege then denied := true; end;
  if not denied then raise exception 'OMT-GRANT: service_role executed canonical ensure'; end if;
  execute 'reset role';
  execute 'set local role anon'; denied := false;
  begin
    perform public.apply_ensemble_onboarding_membership_state(
      '07760000-0000-4000-8000-000000000001',
      '07710000-0000-4000-8000-000000000003', 'invited', 'Invited Member', null);
  exception when insufficient_privilege then denied := true; end;
  if not denied then raise exception 'OMT-GRANT: anon executed canonical apply'; end if;
  execute 'reset role';
exception when others then execute 'reset role'; raise; end $$;

-- Preserve invitation/create activation, assignment, delivery-failure, and retry semantics.
do $$ declare ensured record; applied record; invited_id uuid; created_id uuid; begin
  perform pg_catalog.set_config('request.jwt.claim.sub', '07710000-0000-4000-8000-000000000001', true);
  execute 'set local role authenticated';
  select * into ensured from public.ensure_ensemble_onboarding_membership(
    '07760000-0000-4000-8000-000000000001',
    '07710000-0000-4000-8000-000000000003', 'omt-invited@example.invalid', 'Invited Member', 'admin_invite', false);
  invited_id := ensured.membership_id;
  if ensured.already_existed or ensured.membership_status <> 'pending' or ensured.membership_account_setup_status <> 'invited' then
    raise exception 'OMT-INVITE: unexpected ensure result'; end if;
  perform public.apply_ensemble_onboarding_membership_state(
    '07760000-0000-4000-8000-000000000001',
    '07710000-0000-4000-8000-000000000003', 'invited', 'Invited Member', null);
  select * into ensured from public.ensure_ensemble_onboarding_membership(
    '07760000-0000-4000-8000-000000000001',
    '07710000-0000-4000-8000-000000000003', 'omt-invited@example.invalid', 'Invited Member', 'admin_invite', true);
  if not ensured.already_existed or ensured.membership_id <> invited_id then raise exception 'OMT-INVITE: retry duplicated membership'; end if;

  select * into ensured from public.ensure_ensemble_onboarding_membership(
    '07760000-0000-4000-8000-000000000002',
    '07710000-0000-4000-8000-000000000004', 'omt-created@example.invalid', 'Created Member', 'admin_created', false);
  created_id := ensured.membership_id;
  select * into applied from public.apply_ensemble_onboarding_membership_state(
    '07760000-0000-4000-8000-000000000002',
    '07710000-0000-4000-8000-000000000004', 'activated', 'Created Member', 'setup_required');
  if applied.membership_status <> 'active' or applied.membership_account_setup_status <> 'setup_required' then raise exception 'OMT-CREATED: activation changed'; end if;
  if not exists (select 1 from public.ensemble_memberships where organization_membership_id = created_id
      and ensemble_id = '07740000-0000-4000-8000-00000000000a' and voice_group_id is null) then
    raise exception 'OMT-CREATED: Ensemble assignment not activated'; end if;
  perform public.apply_ensemble_onboarding_membership_state(
    '07760000-0000-4000-8000-000000000002',
    '07710000-0000-4000-8000-000000000004', 'delivery_failed', null, null);
  select * into applied from public.apply_ensemble_onboarding_membership_state(
    '07760000-0000-4000-8000-000000000002',
    '07710000-0000-4000-8000-000000000004', 'delivery_failed', null, null);
  if applied.membership_account_setup_status <> 'delivery_failed' then raise exception 'OMT-CREATED: failure retry changed'; end if;
  execute 'reset role';
exception when others then execute 'reset role'; raise; end $$;

-- Inactive administrators, foreign assignments, missing invitation context, and invalid roles/states remain denied.
do $$ declare denied boolean; begin
  perform pg_catalog.set_config('request.jwt.claim.sub', '07710000-0000-4000-8000-000000000002', true);
  execute 'set local role authenticated'; denied := false;
  begin
    perform public.ensure_ensemble_onboarding_membership(
      '07760000-0000-4000-8000-000000000001',
      '07710000-0000-4000-8000-000000000003', 'omt-invited@example.invalid', 'Invited Member', 'admin_invite', true);
  exception when sqlstate '42501' then denied := true; end;
  if not denied then raise exception 'OMT-XORG: inactive admin reached canonical ensure'; end if;
  execute 'reset role';

  perform pg_catalog.set_config('request.jwt.claim.sub', '07710000-0000-4000-8000-000000000001', true);
  execute 'set local role authenticated'; denied := false;
  begin
    perform public.create_ensemble_aware_organization_invitation(
      '07760000-0000-4000-8000-00000000000b',
      'wrong-ensemble@example.invalid', 'Wrong Ensemble', 'member',
      '[{"ensemble_id":"07740000-0000-4000-8000-00000000000b","voice_group_id":"07730000-0000-4000-8000-00000000000a"}]',
      false, null, 'admin_invite', now() + interval '7 days');
  exception when sqlstate '23514' or sqlstate '22023' then denied := true; end;
  if not denied then raise exception 'OMT-XORG: foreign assignment intent accepted'; end if;
  denied := false;
  begin
    perform public.ensure_ensemble_onboarding_membership(
      '07760000-0000-4000-8000-0000000000ff',
      '07710000-0000-4000-8000-000000000005', 'omt-member-a@example.invalid', 'Plain Member', 'admin_created', true);
  exception when sqlstate 'P0002' then denied := true; end;
  if not denied then raise exception 'OMT-CONTEXT: missing invitation accepted'; end if;
  denied := false;
  begin
    perform public.apply_ensemble_onboarding_membership_state(
      '07760000-0000-4000-8000-000000000002',
      '07710000-0000-4000-8000-000000000004', 'promote_to_owner', null, null);
  exception when sqlstate '22023' then denied := true; end;
  if not denied then raise exception 'OMT-STATE: unknown transition accepted'; end if;
  execute 'reset role';

  perform pg_catalog.set_config('request.jwt.claim.sub', '07710000-0000-4000-8000-000000000005', true);
  execute 'set local role authenticated'; denied := false;
  begin
    perform public.apply_ensemble_onboarding_membership_state(
      '07760000-0000-4000-8000-000000000002',
      '07710000-0000-4000-8000-000000000004', 'delivery_failed', null, null);
  exception when sqlstate '42501' then denied := true; end;
  if not denied then raise exception 'OMT-ROLE: plain member reached transition'; end if;
  execute 'reset role';
exception when others then execute 'reset role'; raise; end $$;

select 'ONBOARDING_MEMBERSHIP_TRANSITIONS|PASS|service_role remains SELECT-only and anon cannot execute canonical transitions';
select 'ONBOARDING_MEMBERSHIP_TRANSITIONS|PASS|invite/create activation, assignment intent, failure and retry remain idempotent';
select 'ONBOARDING_MEMBERSHIP_TRANSITIONS|PASS|inactive admin, missing-invitation, invalid-state and non-admin targets are rejected';
select 'ONBOARDING_MEMBERSHIP_TRANSITIONS|ROLLBACK|all fixtures are transaction-local';
rollback;
