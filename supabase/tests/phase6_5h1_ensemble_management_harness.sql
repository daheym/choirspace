-- Phase 6.5H1 management and atomic provisioning harness.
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
  ('6b100000-0000-4000-8000-000000000001', 'h1-owner-a@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('6b100000-0000-4000-8000-000000000002', 'h1-admin-a@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('6b100000-0000-4000-8000-000000000003', 'h1-member-a@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('6b100000-0000-4000-8000-000000000004', 'h1-guest-a@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('6b100000-0000-4000-8000-000000000005', 'h1-owner-b@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('6b100000-0000-4000-8000-000000000006', 'h1-platform@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('6b100000-0000-4000-8000-000000000007', 'h1-first-owner@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now());

insert into public.organization_memberships (
  id, user_id, email_normalized, role, status,
  onboarding_method, account_setup_status, approved_at
) values
  ('6b200000-0000-4000-8000-000000000001', '6b100000-0000-4000-8000-000000000001', 'h1-owner-a@example.invalid', 'owner', 'active', 'admin_created', 'ready', now()),
  ('6b200000-0000-4000-8000-000000000002', '6b100000-0000-4000-8000-000000000002', 'h1-admin-a@example.invalid', 'admin', 'active', 'admin_created', 'ready', now()),
  ('6b200000-0000-4000-8000-000000000003', '6b100000-0000-4000-8000-000000000003', 'h1-member-a@example.invalid', 'member', 'active', 'admin_created', 'ready', now()),
  ('6b200000-0000-4000-8000-000000000004', '6b100000-0000-4000-8000-000000000004', 'h1-guest-a@example.invalid', 'guest', 'active', 'admin_created', 'ready', now()),
  ('6b200000-0000-4000-8000-000000000005', '6b100000-0000-4000-8000-000000000005', 'h1-owner-b@example.invalid', 'owner', 'active', 'admin_created', 'ready', now());

insert into public.ensembles (id, name, status, sort_order) values
  ('6b300000-0000-4000-8000-000000000001', 'A1', 'active', 10),
  ('6b300000-0000-4000-8000-000000000002', 'A2', 'active', 20),
  ('6b300000-0000-4000-8000-000000000003', 'B1', 'active', 10);
insert into public.ensemble_memberships (
  id, organization_membership_id, ensemble_id
) values (
  '6b400000-0000-4000-8000-000000000001',
  '6b200000-0000-4000-8000-000000000003',
  '6b300000-0000-4000-8000-000000000001'
);

-- Owner A and Admin A can create empty Ensembles without local membership.
select pg_catalog.set_config('request.jwt.claims', '{"sub":"6b100000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select public.create_ensemble(
  '6b300000-0000-4000-8000-000000000004',
  ' A3 ',
  ' A 3 '
);
set local role postgres;
select pg_catalog.set_config('request.jwt.claims', '{"sub":"6b100000-0000-4000-8000-000000000002","role":"authenticated"}', true);
set local role authenticated;
select public.create_ensemble(
  '6b300000-0000-4000-8000-000000000005',
  'A4',
  null
);
set local role postgres;

do $$
begin
  if (select count(*) from public.ensembles where id::text like '6b300000-%' and id::text not like '%000003') <> 4
     or exists (
       select 1 from public.ensemble_memberships
       where ensemble_id in (
         '6b300000-0000-4000-8000-000000000004',
         '6b300000-0000-4000-8000-000000000005'
       )
     )
     or exists (
       select 1 from public.voice_groups
       where ensemble_id in (
         '6b300000-0000-4000-8000-000000000004',
         '6b300000-0000-4000-8000-000000000005'
       )
     ) then
    raise exception 'H1 create did not preserve empty Ensemble state';
  end if;
end;
$$;
select 'PHASE6_5H1|PASS|owner_admin_create_empty';

-- Only managers can edit ensembles. Unknown IDs fail closed.
do $$
declare actor uuid;
begin
  foreach actor in array array[
    '6b100000-0000-4000-8000-000000000003'::uuid,
    '6b100000-0000-4000-8000-000000000004'::uuid
  ] loop
    perform pg_catalog.set_config(
      'request.jwt.claims',
      pg_catalog.json_build_object('sub', actor, 'role', 'authenticated')::text,
      true
    );
    execute 'set local role authenticated';
    begin
      perform public.create_ensemble(
        pg_catalog.gen_random_uuid(),
        'Denied',
        null
      );
      raise exception 'ordinary participant created an Ensemble';
    exception when insufficient_privilege then null;
    end;
    execute 'set local role postgres';
  end loop;

  foreach actor in array array[
    '6b100000-0000-4000-8000-000000000001'::uuid,
    '6b100000-0000-4000-8000-000000000002'::uuid
  ] loop
    perform pg_catalog.set_config(
      'request.jwt.claims',
      pg_catalog.json_build_object('sub', actor, 'role', 'authenticated')::text,
      true
    );
    execute 'set local role authenticated';
    begin
      perform public.update_ensemble_metadata(
        '6b300000-0000-4000-8000-000000000093',
        'Invalid ID',
        null
      );
      raise exception 'unknown Ensemble mutation succeeded';
    exception when no_data_found then null;
    end;
    execute 'set local role postgres';
  end loop;
end;
$$;
select 'PHASE6_5H1|PASS|participant_and_unknown_ensemble_denials';

-- Rename preserves identity/parent; reorder is presentation-only.
select pg_catalog.set_config('request.jwt.claims', '{"sub":"6b100000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select public.update_ensemble_metadata(
  '6b300000-0000-4000-8000-000000000001',
  'A1 Renamed',
  'A1R'
);
select public.reorder_ensembles(
  'active',
  array[
    '6b300000-0000-4000-8000-000000000005',
    '6b300000-0000-4000-8000-000000000004',
    '6b300000-0000-4000-8000-000000000002',
    '6b300000-0000-4000-8000-000000000001'
  ]::uuid[] || array(select id from public.ensembles where status='active' and id::text not like '6b300000-%' order by id) || '6b300000-0000-4000-8000-000000000003'::uuid
);
set local role postgres;
do $$
begin
  if not exists (
       select 1 from public.ensembles
       where id = '6b300000-0000-4000-8000-000000000001'
         and name = 'A1 Renamed'
         and short_name = 'A1R'
         and sort_order = 40
     )
     or (select count(*) from public.ensemble_memberships where id = '6b400000-0000-4000-8000-000000000001') <> 1 then
    raise exception 'rename/reorder changed identity, authority, or association';
  end if;
end;
$$;
select 'PHASE6_5H1|PASS|rename_and_reorder_identity';

-- Archive retains associations; reactivation makes the same UUID active.
select pg_catalog.set_config('request.jwt.claims', '{"sub":"6b100000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select public.archive_ensemble(
  '6b300000-0000-4000-8000-000000000001'
);
set local role postgres;
do $$ begin
  if (select status from public.ensembles where id = '6b300000-0000-4000-8000-000000000001') <> 'archived'
     or (select count(*) from public.ensemble_memberships where id = '6b400000-0000-4000-8000-000000000001') <> 1 then
    raise exception 'archive deleted or changed retained associations';
  end if;
end $$;
select pg_catalog.set_config('request.jwt.claims', '{"sub":"6b100000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select public.reactivate_ensemble(
  '6b300000-0000-4000-8000-000000000001'
);
set local role postgres;
select 'PHASE6_5H1|PASS|archive_reactivate_retains_data';

-- Isolate the last-active guard inside a savepoint.
savepoint one_active;
update public.ensembles set status='archived' where id <> '6b300000-0000-4000-8000-000000000003';
select pg_catalog.set_config('request.jwt.claims', '{"sub":"6b100000-0000-4000-8000-000000000005","role":"authenticated"}', true);
set local role authenticated;
do $$ begin
  begin
    perform public.archive_ensemble(
      '6b300000-0000-4000-8000-000000000003'
    );
    raise exception 'last active Ensemble archive succeeded';
  exception when check_violation then
    if sqlerrm <> 'ensemble_last_active_archive_denied' then raise; end if;
  end;
end $$;
set local role postgres;
rollback to savepoint one_active;
select 'PHASE6_5H1|PASS|last_active_archive_guard';

do $$ begin
  if not exists (
       select 1 from public.organization_audit_events
       where action = 'ensemble.created'
     )
     or not exists (
       select 1 from public.organization_audit_events
       where action = 'ensemble.renamed'
     )
     or not exists (
       select 1 from public.organization_audit_events
       where action = 'ensemble.archived'
     )
     or not exists (
       select 1 from public.organization_audit_events
       where action = 'ensemble.reactivated'
     )
     or not exists (
       select 1 from public.organization_audit_events
       where action = 'ensemble.reordered'
     ) then
    raise exception 'Ensemble management audit evidence is incomplete';
  end if;
end $$;
select 'PHASE6_5H1|PASS|organization_audit_events';

rollback;
