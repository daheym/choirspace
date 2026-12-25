-- Phase 6.5C Ensemble memberships and Ensemble-scoped Voice Groups harness.
-- Local test infrastructure only: all fixtures and mutations roll back.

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
  ('69610000-0000-4000-8000-000000000001', 'phase65c-owner-a@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('69610000-0000-4000-8000-000000000002', 'phase65c-admin-a@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('69610000-0000-4000-8000-000000000003', 'phase65c-member-a@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('69610000-0000-4000-8000-000000000004', 'phase65c-guest-a@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('69610000-0000-4000-8000-000000000005', 'phase65c-owner-b@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('69610000-0000-4000-8000-000000000006', 'phase65c-member-b@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('69610000-0000-4000-8000-000000000007', 'phase65c-owner-s@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('69610000-0000-4000-8000-000000000008', 'phase65c-disposable@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now());

insert into public.organization_memberships (
  id, user_id, email_normalized, display_name, role, status,
  onboarding_method, account_setup_status, guest_can_view_sheet_music,
  guest_access_expires_at, approved_at
) values
  ('69620000-0000-4000-8000-000000000001', '69610000-0000-4000-8000-000000000001', 'phase65c-owner-a@example.invalid', 'Owner A', 'owner', 'active', 'admin_created', 'ready', false, null, now()),
  ('69620000-0000-4000-8000-000000000002', '69610000-0000-4000-8000-000000000002', 'phase65c-admin-a@example.invalid', 'Admin A', 'admin', 'active', 'admin_created', 'ready', false, null, now()),
  ('69620000-0000-4000-8000-000000000003', '69610000-0000-4000-8000-000000000003', 'phase65c-member-a@example.invalid', 'Member A', 'member', 'active', 'admin_created', 'ready', false, null, now()),
  ('69620000-0000-4000-8000-000000000004', '69610000-0000-4000-8000-000000000004', 'phase65c-guest-a@example.invalid', 'Guest A', 'guest', 'active', 'admin_created', 'ready', true, now() + interval '30 days', now()),
  ('69620000-0000-4000-8000-000000000005', '69610000-0000-4000-8000-000000000005', 'phase65c-owner-b@example.invalid', 'Owner B', 'owner', 'active', 'admin_created', 'ready', false, null, now()),
  ('69620000-0000-4000-8000-000000000006', '69610000-0000-4000-8000-000000000006', 'phase65c-member-b@example.invalid', 'Member B', 'member', 'active', 'admin_created', 'ready', false, null, now()),
  ('69620000-0000-4000-8000-000000000007', '69610000-0000-4000-8000-000000000007', 'phase65c-owner-s@example.invalid', 'Inactive Owner', 'owner', 'inactive', 'admin_created', 'ready', false, null, now()),
  ('69620000-0000-4000-8000-000000000008', '69610000-0000-4000-8000-000000000008', 'phase65c-disposable@example.invalid', 'Disposable', 'member', 'inactive', 'admin_created', 'ready', false, null, now());

insert into public.ensembles (
  id, name, short_name, status, sort_order
) values
  ('69630000-0000-4000-8000-000000000001', 'A1', 'A1', 'active', 10),
  ('69630000-0000-4000-8000-000000000002', 'A2', 'A2', 'active', 20),
  ('69630000-0000-4000-8000-000000000003', 'A3 archived', 'A3', 'archived', 30),
  ('69630000-0000-4000-8000-000000000004', 'B1', 'B1', 'active', 10),
  ('69630000-0000-4000-8000-000000000005', 'S1', 'S1', 'active', 10);

insert into public.voice_groups (
  id, ensemble_id, name, short_name, sort_order, is_active
) values
  ('69640000-0000-4000-8000-000000000011', '69630000-0000-4000-8000-000000000001', 'Soprano', 'S', 10, true),
  ('69640000-0000-4000-8000-000000000012', '69630000-0000-4000-8000-000000000001', 'Alto', 'A', 20, true),
  ('69640000-0000-4000-8000-000000000021', '69630000-0000-4000-8000-000000000002', 'Soprano', 'S', 10, true),
  ('69640000-0000-4000-8000-000000000022', '69630000-0000-4000-8000-000000000002', 'Alto', 'A', 20, true),
  ('69640000-0000-4000-8000-000000000031', '69630000-0000-4000-8000-000000000003', 'Soprano', 'S', 10, true),
  ('69640000-0000-4000-8000-000000000041', '69630000-0000-4000-8000-000000000004', 'Soprano', 'S', 10, true),
  ('69640000-0000-4000-8000-000000000051', '69630000-0000-4000-8000-000000000005', 'Soprano', 'S', 10, true);

insert into public.ensemble_memberships (
  id, organization_membership_id, ensemble_id, voice_group_id
) values
  ('69650000-0000-4000-8000-000000000001', '69620000-0000-4000-8000-000000000003', '69630000-0000-4000-8000-000000000001', '69640000-0000-4000-8000-000000000011'),
  ('69650000-0000-4000-8000-000000000002', '69620000-0000-4000-8000-000000000003', '69630000-0000-4000-8000-000000000002', '69640000-0000-4000-8000-000000000022'),
  ('69650000-0000-4000-8000-000000000003', '69620000-0000-4000-8000-000000000003', '69630000-0000-4000-8000-000000000003', '69640000-0000-4000-8000-000000000031'),
  ('69650000-0000-4000-8000-000000000004', '69620000-0000-4000-8000-000000000004', '69630000-0000-4000-8000-000000000001', '69640000-0000-4000-8000-000000000012'),
  ('69650000-0000-4000-8000-000000000005', '69620000-0000-4000-8000-000000000006', '69630000-0000-4000-8000-000000000004', '69640000-0000-4000-8000-000000000041'),
  ('69650000-0000-4000-8000-000000000006', '69620000-0000-4000-8000-000000000007', '69630000-0000-4000-8000-000000000005', '69640000-0000-4000-8000-000000000051'),
  ('69650000-0000-4000-8000-000000000008', '69620000-0000-4000-8000-000000000008', '69630000-0000-4000-8000-000000000001', null);

do $$
begin
  if not exists (
       select 1 from pg_catalog.pg_constraint
       where conrelid = 'public.ensemble_memberships'::regclass
         and conname = 'ensemble_memberships_organization_ensemble_membership_key'
         and contype = 'u'
     )
     or not exists (
       select 1 from pg_catalog.pg_constraint
       where conrelid = 'public.ensemble_memberships'::regclass
         and conname = 'ensemble_memberships_organization_membership_fkey'
         and pg_catalog.pg_get_constraintdef(oid) like '%ON DELETE CASCADE%'
     )
     or not exists (
       select 1 from pg_catalog.pg_constraint
       where conrelid = 'public.ensemble_memberships'::regclass
         and conname = 'ensemble_memberships_organization_ensemble_voice_group_fkey'
         and pg_catalog.pg_get_constraintdef(oid) like
           '%(ensemble_id, voice_group_id)%'
     ) then
    raise exception '6.5C-SCHEMA: composite schema contract is incomplete';
  end if;
end;
$$;
select 'PHASE6_5C|PASS|schema_contract';

do $$
begin
  begin
    insert into public.ensemble_memberships (organization_membership_id, ensemble_id
    ) values (
      '69620000-0000-4000-8000-000000000003',
      '69630000-0000-4000-8000-000000000094'
    );
    raise exception 'unknown Ensemble association succeeded';
  exception when foreign_key_violation then null;
  end;

  begin
    insert into public.ensemble_memberships (organization_membership_id, ensemble_id
    ) values (
      '69620000-0000-4000-8000-000000000096',
      '69630000-0000-4000-8000-000000000001'
    );
    raise exception 'unknown parent membership succeeded';
  exception when foreign_key_violation then null;
  end;

  begin
    insert into public.ensemble_memberships (organization_membership_id, ensemble_id, voice_group_id
    ) values (
      '69620000-0000-4000-8000-000000000004',
      '69630000-0000-4000-8000-000000000002',
      '69640000-0000-4000-8000-000000000011'
    );
    raise exception 'cross-Ensemble Voice Group succeeded';
  exception when foreign_key_violation then null;
  end;

  begin
    insert into public.ensemble_memberships (organization_membership_id, ensemble_id
    ) values (
      '69620000-0000-4000-8000-000000000003',
      '69630000-0000-4000-8000-000000000001'
    );
    raise exception 'duplicate Ensemble membership succeeded';
  exception when unique_violation then null;
  end;

  begin
    insert into public.voice_groups (ensemble_id, name
    ) values (
      '69630000-0000-4000-8000-000000000001',
      'soprano'
    );
    raise exception 'same-Ensemble case-insensitive duplicate name succeeded';
  exception when unique_violation then null;
  end;
end;
$$;
select 'PHASE6_5C|PASS|unknown_parent_and_duplicate_rejection';

do $$
begin
  if (select count(*)
      from public.voice_groups
    where ensemble_id::text like '69630000-%'
        and name = 'Soprano') <> 5
     or (select voice_group_id from public.ensemble_memberships
         where id = '69650000-0000-4000-8000-000000000001') <>
        '69640000-0000-4000-8000-000000000011'
     or (select voice_group_id from public.ensemble_memberships
         where id = '69650000-0000-4000-8000-000000000002') <>
        '69640000-0000-4000-8000-000000000022' then
    raise exception 'per-Ensemble Voice Group isolation failed';
  end if;
end;
$$;
select 'PHASE6_5C|PASS|multi_ensemble_voice_group_identity';

select pg_catalog.set_config(
  'request.jwt.claims',
  '{"sub":"69610000-0000-4000-8000-000000000001","role":"authenticated"}',
  true
);
set local role authenticated;
do $$
begin
  if (select count(*) from public.ensembles where id::text like '69630000-%') <> 5
     or (select count(*) from public.ensemble_memberships where id::text like '69650000-%') <> 7 then
    raise exception 'Owner without associations lacks choir-wide scope';
  end if;
end;
$$;
select 'PHASE6_5C|PASS|owner_without_ensemble_membership';

set local role postgres;
select pg_catalog.set_config(
  'request.jwt.claims',
  '{"sub":"69610000-0000-4000-8000-000000000002","role":"authenticated"}',
  true
);
set local role authenticated;
do $$
begin
  if (select count(*) from public.ensembles where id::text like '69630000-%') <> 5
     or (select count(*) from public.ensemble_memberships where id::text like '69650000-%') <> 7 then
    raise exception 'Admin without associations lacks choir-wide scope';
  end if;
end;
$$;
select 'PHASE6_5C|PASS|admin_without_ensemble_membership';

set local role postgres;
select pg_catalog.set_config(
  'request.jwt.claims',
  '{"sub":"69610000-0000-4000-8000-000000000003","role":"authenticated"}',
  true
);
set local role authenticated;
do $$
begin
  if (select count(*) from public.ensembles) <> 2
     or exists (select 1 from public.ensembles where id in (
       '69630000-0000-4000-8000-000000000003',
       '69630000-0000-4000-8000-000000000004'
     ))
     or (select count(*) from public.ensemble_memberships) <> 2
     or exists (
       select 1 from public.ensemble_memberships
       where organization_membership_id <> '69620000-0000-4000-8000-000000000003'
     )
     or (select count(*) from public.voice_groups where ensemble_id is not null) <> 4
     or exists (
       select 1 from public.voice_groups
       where ensemble_id in (
         '69630000-0000-4000-8000-000000000003',
         '69630000-0000-4000-8000-000000000004'
       )
     ) then
    raise exception 'Member exact visibility failed';
  end if;
end;
$$;
select 'PHASE6_5C|PASS|member_multi_ensemble_exact_visibility';

set local role postgres;
select pg_catalog.set_config(
  'request.jwt.claims',
  '{"sub":"69610000-0000-4000-8000-000000000004","role":"authenticated"}',
  true
);
set local role authenticated;
do $$
begin
  if (select count(*) from public.ensembles) <> 1
     or (select count(*) from public.ensemble_memberships) <> 1
     or exists (
       select 1 from public.ensemble_memberships
       where organization_membership_id <> '69620000-0000-4000-8000-000000000004'
     ) then
    raise exception 'Guest exact visibility failed';
  end if;
end;
$$;
select 'PHASE6_5C|PASS|guest_exact_visibility';

set local role postgres;
select pg_catalog.set_config(
  'request.jwt.claims',
  '{"sub":"69610000-0000-4000-8000-000000000007","role":"authenticated"}',
  true
);
set local role authenticated;
do $$
begin
  if exists (select 1 from public.ensembles)
     or exists (select 1 from public.ensemble_memberships) then
    raise exception 'Inactive owner leaked Ensemble state';
  end if;

  begin
    perform public.create_ensemble_voice_group(
      '69630000-0000-4000-8000-000000000005',
      'Tenor',
      null
    );
    raise exception 'Inactive owner mutation succeeded';
  exception when insufficient_privilege then null;
  end;
end;
$$;
select 'PHASE6_5C|PASS|inactive_owner_denied';

set local role postgres;
select pg_catalog.set_config(
  'request.jwt.claims',
  '{"sub":"69610000-0000-4000-8000-000000000001","role":"authenticated"}',
  true
);
set local role authenticated;
do $$
declare
  created_group_id uuid;
  before_usage bigint;
  after_usage bigint;
begin
  select count(*) into before_usage
  from public.organization_memberships
  where status = 'active';

  created_group_id := public.create_ensemble_voice_group(
    '69630000-0000-4000-8000-000000000001',
    '  Tenor  ',
    ' T '
  );

  perform public.update_ensemble_voice_group(
    '69630000-0000-4000-8000-000000000001',
    created_group_id,
    'Tenor 1',
    'T1'
  );

  perform public.assign_organization_membership_to_ensemble(
    '69630000-0000-4000-8000-000000000002',
    '69620000-0000-4000-8000-000000000004',
    '69640000-0000-4000-8000-000000000021'
  );

  select count(*) into after_usage
  from public.organization_memberships
  where status = 'active';

  if before_usage <> after_usage
     or (select count(*) from public.ensemble_memberships
        where ensemble_id::text like '69630000-%') <> 8
     or not exists (
       select 1 from public.voice_groups
       where id = created_group_id
         and ensemble_id = '69630000-0000-4000-8000-000000000001'
         and name = 'Tenor 1'
     ) then
    raise exception 'Voice group assignment failed';
  end if;

  begin
    perform public.assign_organization_membership_to_ensemble(
      '69630000-0000-4000-8000-000000000094',
      '69620000-0000-4000-8000-000000000003',
      null
    );
    raise exception 'invalid Ensemble RPC inputs succeeded';
  exception when check_violation then null;
  end;

  begin
    perform public.set_ensemble_membership_voice_group(
      '69630000-0000-4000-8000-000000000001',
      '69620000-0000-4000-8000-000000000003',
      '69640000-0000-4000-8000-000000000022'
    );
    raise exception 'cross-Ensemble RPC Voice Group succeeded';
  exception when check_violation then null;
  end;

  begin
    perform public.assign_organization_membership_to_ensemble(
      '69630000-0000-4000-8000-000000000003',
      '69620000-0000-4000-8000-000000000002',
      null
    );
    raise exception 'archived Ensemble mutation succeeded';
  exception when check_violation then null;
  end;

  perform public.set_ensemble_voice_group_active(
    '69630000-0000-4000-8000-000000000001',
    '69640000-0000-4000-8000-000000000011',
    false
  );

  begin
    perform public.set_ensemble_membership_voice_group(
      '69630000-0000-4000-8000-000000000001',
      '69620000-0000-4000-8000-000000000004',
      '69640000-0000-4000-8000-000000000011'
    );
    raise exception 'inactive Voice Group assignment succeeded';
  exception when check_violation then null;
  end;
end;
$$;
select 'PHASE6_5C|PASS|voice_group_assignment_and_invalid_inputs';

set local role postgres;
do $$
begin
  begin
    delete from public.voice_groups
    where id = '69640000-0000-4000-8000-000000000011';
    raise exception 'referenced Ensemble Voice Group deletion succeeded';
  exception when foreign_key_violation then null;
  end;

  delete from public.organization_memberships
  where id = '69620000-0000-4000-8000-000000000008';

  if exists (
    select 1 from public.ensemble_memberships
    where id = '69650000-0000-4000-8000-000000000008'
  ) then
    raise exception 'hard-deleted Organization membership left an Ensemble association';
  end if;
end;
$$;
select 'PHASE6_5C|PASS|voice_group_restrict_and_membership_cleanup';

select pg_catalog.set_config(
  'request.jwt.claims',
  '{"sub":"69610000-0000-4000-8000-000000000003","role":"authenticated"}',
  true
);
set local role authenticated;
do $$
begin
  begin
    insert into public.ensemble_memberships (organization_membership_id, ensemble_id
    ) values (
      '69620000-0000-4000-8000-000000000003',
      '69630000-0000-4000-8000-000000000001'
    );
    raise exception 'direct authenticated Ensemble-membership insert succeeded';
  exception when insufficient_privilege then null;
  end;

  begin
    perform public.create_ensemble_voice_group(
      '69630000-0000-4000-8000-000000000001',
      'Member-created',
      null
    );
    raise exception 'Member control-plane mutation succeeded';
  exception when insufficient_privilege then null;
  end;
end;
$$;
select 'PHASE6_5C|PASS|direct_writes_closed_and_member_denied';

set local role postgres;
do $$
declare
  function_name text;
begin
  foreach function_name in array array[
    'private.has_ensemble_membership(uuid)',
    'private.can_read_ensemble_voice_group(uuid,uuid)'
  ] loop
    if not exists (
      select 1 from pg_catalog.pg_proc
      where oid = function_name::regprocedure
        and proowner = 'phase3_authorization_owner'::regrole
        and prosecdef
        and 'search_path=""' = any(coalesce(proconfig, array[]::text[]))
    ) then
      raise exception '% helper hardening drift', function_name;
    end if;
  end loop;

  if pg_catalog.has_schema_privilege(
       'phase3_authorization_owner', 'private', 'CREATE'
     )
     or pg_catalog.has_schema_privilege(
       'phase3_control_plane_owner', 'public', 'CREATE'
     )
     or exists (
       select 1 from pg_catalog.pg_auth_members
       where member = 'postgres'::regrole
         and roleid in (
           'phase3_authorization_owner'::regrole,
           'phase3_control_plane_owner'::regrole
         )
         and grantor = 'postgres'::regrole
     ) then
    raise exception 'hosted-role cleanup drift';
  end if;
end;
$$;
select 'PHASE6_5C|PASS|privileged_catalog_and_hosted_role_cleanup';

rollback;
