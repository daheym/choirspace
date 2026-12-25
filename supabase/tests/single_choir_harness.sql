\set ON_ERROR_STOP on
begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

do $$
begin
  if exists (
    select from pg_roles where rolname in ('billing_control_plane_owner','platform_control_plane_owner')
  ) or exists (
    select from pg_attribute a join pg_class c on c.oid = a.attrelid
    where c.relnamespace in ('public'::regnamespace,'private'::regnamespace)
      and not a.attisdropped and a.attname in ('organization_id','tenant_id')
  ) or exists (
    select from pg_proc where pronamespace in ('public'::regnamespace,'private'::regnamespace)
      and ('target_organization_id' = any(proargnames)
        or proname ~ '^(platform_|stripe_|commercial_|provision_|demo_|get_organization_entitlement|assert_organization_capacity)')
  ) or exists (
    select from pg_class where relnamespace in ('public'::regnamespace,'private'::regnamespace)
      and relkind in ('r','v','p') and relname ~ '^(organizations$|platform_|billing_|commercial_|plans$|organization_(plan|subscription|provisioning|limit|billing))'
  ) then raise exception 'Unexpected multi-choir schema'; end if;

  begin
    insert into public.choir (id,slug,name,status)
    values ('6a610000-0000-4000-8000-000000000099','other','Other','active');
    raise exception 'A second choir was accepted';
  exception when check_violation then null; end;

  if has_table_privilege('anon','public.choir','SELECT')
    or has_table_privilege('anon','public.organization_settings','SELECT')
    or has_function_privilege('anon','public.update_organization_metadata(text,text)','EXECUTE')
    or has_table_privilege('authenticated','public.choir','INSERT,UPDATE,DELETE')
    or has_table_privilege('authenticated','private.identity_audit_events','SELECT,INSERT,UPDATE,DELETE')
    then raise exception 'Unexpected direct grants'; end if;
end $$;

insert into public.choir (id, slug, name, status)
values ('00000000-0000-0000-0000-000000000001','choirspace','Choirspace','active')
on conflict (id) do nothing;
insert into public.organization_settings(id, organization_name, is_active)
select id, name, true from public.choir on conflict (id) do nothing;

insert into auth.users(id, email, encrypted_password, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select ('6a610000-0000-4000-8000-00000000000'||i)::uuid, 'one-choir-'||i||'@example.invalid',
  'synthetic-non-login-hash', '{}'::jsonb, '{}'::jsonb, now(), now()
from generate_series(1,4) as i;
insert into public.organization_memberships(id,user_id,email_normalized,display_name,role,
  status,approved_at,onboarding_method,account_setup_status)
select ('6a620000-0000-4000-8000-00000000000'||i)::uuid, ('6a610000-0000-4000-8000-00000000000'||i)::uuid,
  'one-choir-'||i||'@example.invalid', 'Single choir '||i, member_role,
  'active', now(), 'admin_created','ready'
from (values (1,'owner'),(2,'admin'),(3,'member')) as users(i, member_role);

insert into public.ensembles(id,name,status,sort_order) values
  ('6a630000-0000-4000-8000-000000000001','Choir regression A','active',1),
  ('6a630000-0000-4000-8000-000000000002','Choir regression B','active',2);
insert into public.ensemble_memberships(organization_membership_id,ensemble_id)
values ('6a620000-0000-4000-8000-000000000003','6a630000-0000-4000-8000-000000000001');

set local role authenticated;
do $$
declare
  visible int;
  changed int;
  actor uuid;
begin
  for i in reverse 4..1 loop
    actor := ('6a610000-0000-4000-8000-00000000000'||i)::uuid;
    perform set_config('request.jwt.claim.sub', actor::text, true);
    perform set_config('request.jwt.claims', jsonb_build_object('sub',actor,'role','authenticated')::text, true);
    select count(*) into visible from public.choir join public.organization_settings using(id);
    if visible <> (case when i=4 then 0 else 1 end) then
      raise exception 'Unexpected choir visibility for actor %', i;
    end if;
    select count(*) into visible from public.ensembles where id::text like '6a630000-%';
    if visible <> (case i when 4 then 0 when 3 then 1 else 2 end) then
      raise exception 'Wrong ensemble count % for actor %', visible, i;
    end if;
    update public.organization_settings
      set logo_path='organization/00000000-0000-0000-0000-000000000001/logo-12-1234.png';
    get diagnostics changed = row_count;
    if changed <> (case when i<3 then 1 else 0 end) then
      raise exception 'Unexpected logo update by actor %', i;
    end if;
    begin
      perform public.update_organization_metadata('Choir '||i,'CH');
      if i>2 then raise exception 'Member changed choir name'; end if;
      if not exists(select from public.choir join public.organization_settings using(id)
        where name = 'Choir '||i and name=organization_name and organization_short_name='CH') then
        raise exception 'Name and branding differ';
      end if;
    exception when insufficient_privilege then
      if i<3 then raise; end if;
    end;
    begin
      perform public.update_organization_admin_governance(false);
      if i<>1 then raise exception 'Non-owner changed governance'; end if;
    exception when insufficient_privilege then
      if i=1 then raise; end if;
    end;
  end loop;

  begin
    update public.organization_settings
      set logo_path='organization/12345678-0000-4000-8000-000000000001/logo-12-1234.png';
    raise exception 'Wrong logo prefix accepted';
  exception when check_violation then null; end;
end $$;
reset role;
set constraints all immediate;
select 'SINGLE_CHOIR|PASS';
rollback;
