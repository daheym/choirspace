-- Personal calendar subscription authority and visibility harness.
-- Local test infrastructure only: every fixture and mutation rolls back.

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
  ('6ca10000-0000-4000-8000-000000000001', 'calendar-a@example.invalid',
   'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('6ca10000-0000-4000-8000-000000000002', 'calendar-b@example.invalid',
   'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('6ca10000-0000-4000-8000-000000000003', 'calendar-guest@example.invalid',
   'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now());

insert into public.organization_memberships (
  id, user_id, email_normalized, display_name, role, status,
  onboarding_method, account_setup_status, guest_can_view_sheet_music,
  guest_access_expires_at, approved_at
) values
  ('6ca20000-0000-4000-8000-000000000001', '6ca10000-0000-4000-8000-000000000001', 'calendar-a@example.invalid', 'Calendar member A', 'member', 'active', 'admin_created', 'ready', false, null, now()),
  ('6ca20000-0000-4000-8000-000000000002', '6ca10000-0000-4000-8000-000000000002', 'calendar-b@example.invalid', 'Calendar member B', 'member', 'active', 'admin_created', 'ready', false, null, now()),
  ('6ca20000-0000-4000-8000-000000000003', '6ca10000-0000-4000-8000-000000000003', 'calendar-guest@example.invalid', 'Calendar guest', 'guest', 'active', 'admin_created', 'ready', true, now() + interval '7 days', now());

insert into public.ensembles (
  id, name, short_name, status, sort_order
) values
  ('6ca30000-0000-4000-8000-000000000001', 'A One', 'A1', 'active', 10),
  ('6ca30000-0000-4000-8000-000000000002', 'A Two', 'A2', 'active', 20),
  ('6ca30000-0000-4000-8000-000000000003', 'B One', 'B1', 'active', 10);

insert into public.voice_groups (
  id, ensemble_id, name, short_name, sort_order, is_active
) values
  ('6ca40000-0000-4000-8000-000000000001', '6ca30000-0000-4000-8000-000000000001', 'Sopran', 'S', 10, true),
  ('6ca40000-0000-4000-8000-000000000002', '6ca30000-0000-4000-8000-000000000001', 'Alt', 'A', 20, true),
  ('6ca40000-0000-4000-8000-000000000003', '6ca30000-0000-4000-8000-000000000003', 'Soprano', 'S', 10, true);

insert into public.ensemble_memberships (
  id, organization_membership_id, ensemble_id, voice_group_id
) values
  ('6ca50000-0000-4000-8000-000000000001', '6ca20000-0000-4000-8000-000000000001', '6ca30000-0000-4000-8000-000000000001', '6ca40000-0000-4000-8000-000000000001'),
  ('6ca50000-0000-4000-8000-000000000002', '6ca20000-0000-4000-8000-000000000002', '6ca30000-0000-4000-8000-000000000003', '6ca40000-0000-4000-8000-000000000003');

insert into public.rehearsals (
  id, ensemble_id, starts_at, ends_at, type,
  audience_scope, location, description, planned_notes, archive_summary,
  homework_notes, correction_notes, worked_on_notes, is_cancelled,
  member_hidden_at
) values
  ('6ca60000-0000-4000-8000-000000000001', '6ca30000-0000-4000-8000-000000000001', now() + interval '7 days', now() + interval '7 days 2 hours', 'regular', 'all', 'Hall A', 'PRIVATE REHEARSAL DESCRIPTION', 'PRIVATE PLANNED NOTES', 'PRIVATE ARCHIVE NOTES', 'PRIVATE HOMEWORK', 'PRIVATE CORRECTIONS', 'PRIVATE WORKED NOTES', false, null),
  ('6ca60000-0000-4000-8000-000000000002', '6ca30000-0000-4000-8000-000000000001', now() + interval '8 days', now() + interval '8 days 2 hours', 'sectional', 'selected', 'Hall S', null, null, null, null, null, null, true, null),
  ('6ca60000-0000-4000-8000-000000000003', '6ca30000-0000-4000-8000-000000000001', now() + interval '9 days', now() + interval '9 days 2 hours', 'sectional', 'selected', 'Hall A', null, null, null, null, null, null, false, null),
  ('6ca60000-0000-4000-8000-000000000004', '6ca30000-0000-4000-8000-000000000002', now() + interval '10 days', now() + interval '10 days 2 hours', 'regular', 'all', 'Wrong Ensemble', null, null, null, null, null, null, false, null),
  ('6ca60000-0000-4000-8000-000000000005', '6ca30000-0000-4000-8000-000000000003', now() + interval '11 days', now() + interval '11 days 2 hours', 'regular', 'all', 'Additional', null, null, null, null, null, null, false, null),
  ('6ca60000-0000-4000-8000-000000000006', '6ca30000-0000-4000-8000-000000000001', now() + interval '12 days', now() + interval '12 days 2 hours', 'regular', 'all', 'Hidden', null, null, null, null, null, null, false, now());

insert into public.rehearsal_voice_groups (ensemble_id, rehearsal_id, voice_group_id
) values
  ('6ca30000-0000-4000-8000-000000000001', '6ca60000-0000-4000-8000-000000000002', '6ca40000-0000-4000-8000-000000000001'),
  ('6ca30000-0000-4000-8000-000000000001', '6ca60000-0000-4000-8000-000000000003', '6ca40000-0000-4000-8000-000000000002');

insert into public.projects (
  id, title, slug, description, starts_at, location, is_published
) values
  ('6ca70000-0000-4000-8000-000000000001', 'Konzert Ä', 'calendar-a-published', 'Safe concert description', now() + interval '20 days', 'Concert hall', true),
  ('6ca70000-0000-4000-8000-000000000002', 'Draft concert', 'calendar-a-draft', 'Draft secret', now() + interval '21 days', null, false),
  ('6ca70000-0000-4000-8000-000000000003', 'Additional concert', 'calendar-b-published', null, now() + interval '22 days', null, true);

insert into public.projects (title, slug, starts_at, is_published, description)
values ('Unassigned', 'calendar-no-ensemble', now() + interval '25 days', true, 'PRIVATE unassigned');

insert into public.project_ensembles (project_id, ensemble_id) values
  ('6ca70000-0000-4000-8000-000000000001', '6ca30000-0000-4000-8000-000000000001'),
  ('6ca70000-0000-4000-8000-000000000002', '6ca30000-0000-4000-8000-000000000001'),
  ('6ca70000-0000-4000-8000-000000000003', '6ca30000-0000-4000-8000-000000000003');

insert into public.calendar_events (
  id, title, event_type, starts_at, ends_at, location,
  description, visibility, is_cancelled, member_hidden_at
) values
  ('6ca80000-0000-4000-8000-000000000001', 'Workshop, Übung', 'workshop', now() + interval '30 days', now() + interval '30 days 3 hours', 'Room; 1', 'Safe event description', 'members', false, null),
  ('6ca80000-0000-4000-8000-000000000002', 'Admin only', 'admin', now() + interval '31 days', null, null, 'PRIVATE ADMIN NOTE', 'admins', false, null),
  ('6ca80000-0000-4000-8000-000000000003', 'Hidden member event', 'other', now() + interval '32 days', null, null, 'Hidden note', 'members', false, now()),
  ('6ca80000-0000-4000-8000-000000000004', 'Additional event', 'other', now() + interval '33 days', null, null, null, 'members', false, null);

select pg_catalog.set_config(
  'request.jwt.claims',
  '{"sub":"6ca10000-0000-4000-8000-000000000001","role":"authenticated"}',
  true
);
set local role authenticated;

do $$
begin
  begin
    insert into public.calendar_subscription_tokens (organization_membership_id, token_hash, token_ciphertext
    ) values (
      '6ca20000-0000-4000-8000-000000000001', repeat('f', 64), repeat('x', 90)
    );
    raise exception 'direct browser token insert succeeded';
  exception when insufficient_privilege then null;
  end;
end;
$$;

do $$
begin
  begin
    perform * from public.save_calendar_subscription_token(
      '6ca20000-0000-4000-8000-000000000001',
      '6ca10000-0000-4000-8000-000000000001',
      repeat('a', 64),
      repeat('x', 90)
    );
    raise exception 'authenticated role selected its own token material';
  exception when insufficient_privilege then null;
  end;
end;
$$;

set local role service_role;
select * from public.save_calendar_subscription_token(
  '6ca20000-0000-4000-8000-000000000001',
  '6ca10000-0000-4000-8000-000000000001',
  repeat('a', 64),
  repeat('x', 90)
);

set local role postgres;
select pg_catalog.set_config(
  'request.jwt.claims',
  '{"sub":"6ca10000-0000-4000-8000-000000000001","role":"authenticated"}',
  true
);
set local role authenticated;
do $$
begin
  if array(select id from public.projects where slug like 'calendar-%' and is_published)
     <> array['6ca70000-0000-4000-8000-000000000001'::uuid] then
    raise exception 'Unexpected member project audience';
  end if;

  if (select count(*) from public.get_calendar_subscription_token(
       '6ca20000-0000-4000-8000-000000000001'
     )) <> 1 then
    raise exception 'created token cannot be read by its owner';
  end if;

  begin
    perform * from public.read_calendar_subscription_feed(repeat('a', 64));
    raise exception 'authenticated role executed service feed RPC';
  exception when insufficient_privilege then null;
  end;
end;
$$;
select 'CALENDAR_SUBSCRIPTION|PASS|create_hash_storage_and_acl';

set local role service_role;
do $$
begin
  if exists (select 1 from public.read_calendar_subscription_feed(repeat('f', 64))) then
    raise exception 'invalid token returned feed data';
  end if;

  if (select count(*) from public.read_calendar_subscription_feed(repeat('a', 64))
      where event_kind = 'rehearsal') <> 2
     or not exists (
       select 1 from public.read_calendar_subscription_feed(repeat('a', 64))
       where event_id = '6ca60000-0000-4000-8000-000000000001'
         and description is null
     )
     or not exists (
       select 1 from public.read_calendar_subscription_feed(repeat('a', 64))
       where event_id = '6ca60000-0000-4000-8000-000000000002'
         and is_cancelled = true
     )
     or exists (
       select 1 from public.read_calendar_subscription_feed(repeat('a', 64))
       where event_id in (
         '6ca60000-0000-4000-8000-000000000003',
         '6ca60000-0000-4000-8000-000000000004',
         '6ca60000-0000-4000-8000-000000000005',
         '6ca60000-0000-4000-8000-000000000006'
       )
     ) then
    raise exception 'exact Ensemble or Voice Group rehearsal visibility failed';
  end if;

  if (select count(*) from public.read_calendar_subscription_feed(repeat('a', 64))
      where event_kind = 'concert' and event_id::text like '6ca70000-%') <> 1
     or not exists (select 1 from public.read_calendar_subscription_feed(repeat('a', 64))
       where event_id = '6ca70000-0000-4000-8000-000000000001')
     or exists (select 1 from public.read_calendar_subscription_feed(repeat('a', 64))
       where description = 'PRIVATE unassigned')
     or (select count(*) from public.read_calendar_subscription_feed(repeat('a', 64))
      where event_kind = 'calendar_event' and event_id::text like '6ca80000-%') <> 2
     or exists (
       select 1 from public.read_calendar_subscription_feed(repeat('a', 64))
       where event_id in (
         '6ca70000-0000-4000-8000-000000000002',
         '6ca80000-0000-4000-8000-000000000002',
         '6ca80000-0000-4000-8000-000000000003'
       )
     ) then
    raise exception 'concert or member calendar-event visibility failed';
  end if;

  if exists (
    select 1 from public.read_calendar_subscription_feed(repeat('a', 64))
    where event_id::text like '6ca%' and coalesce(description, '') ~ 'PRIVATE|secret|Hidden note'
  ) then
    raise exception 'sensitive description entered feed projection';
  end if;
end;
$$;
select 'CALENDAR_SUBSCRIPTION|PASS|authorized_feed_projection';

set local role postgres;
select pg_catalog.set_config(
  'request.jwt.claims',
  '{"sub":"6ca10000-0000-4000-8000-000000000001","role":"authenticated"}',
  true
);
set local role authenticated;
select public.revoke_calendar_subscription_token(
  '6ca20000-0000-4000-8000-000000000001'
);
set local role service_role;
do $$
begin
  if exists (select 1 from public.read_calendar_subscription_feed(repeat('a', 64))) then
    raise exception 'revoked token retained feed access';
  end if;
end;
$$;

set local role service_role;
select * from public.save_calendar_subscription_token(
  '6ca20000-0000-4000-8000-000000000001',
  '6ca10000-0000-4000-8000-000000000001',
  repeat('b', 64),
  repeat('y', 90)
);
do $$
begin
  if exists (select 1 from public.read_calendar_subscription_feed(repeat('a', 64)))
     or not exists (select 1 from public.read_calendar_subscription_feed(repeat('b', 64))) then
    raise exception 'regeneration did not invalidate the old token';
  end if;
end;
$$;
select 'CALENDAR_SUBSCRIPTION|PASS|revoke_and_regenerate';

set local role postgres;
update public.ensembles set status = 'archived' where id = '6ca30000-0000-4000-8000-000000000001';
do $$
begin
  if exists (select 1 from public.read_calendar_subscription_feed(repeat('b', 64))
    where event_id = '6ca70000-0000-4000-8000-000000000001') then
    raise exception 'Archived ensemble retained concert access';
  end if;
end;
$$;
update public.ensembles set status = 'active' where id = '6ca30000-0000-4000-8000-000000000001';
delete from public.ensemble_memberships
where id = '6ca50000-0000-4000-8000-000000000001';
set local role service_role;
do $$
begin
  if exists (
       select 1 from public.read_calendar_subscription_feed(repeat('b', 64))
       where event_kind = 'rehearsal'
     )
     or (select count(*) from public.read_calendar_subscription_feed(repeat('b', 64))
         where event_kind in ('concert', 'calendar_event') and event_id::text like '6ca%') <> 2 then
    raise exception 'Ensemble membership change was not reflected immediately';
  end if;
end;
$$;

set local role postgres;
update public.organization_memberships
set status = 'inactive', deactivated_at = now()
where id = '6ca20000-0000-4000-8000-000000000001';
set local role service_role;
do $$
begin
  if exists (select 1 from public.read_calendar_subscription_feed(repeat('b', 64))) then
    raise exception 'inactive membership retained feed access';
  end if;
end;
$$;
select 'CALENDAR_SUBSCRIPTION|PASS|membership_changes_rechecked';

set local role postgres;
delete from public.organization_memberships
where id = '6ca20000-0000-4000-8000-000000000001';
do $$
begin
  if exists (
    select 1 from public.calendar_subscription_tokens
    where organization_membership_id = '6ca20000-0000-4000-8000-000000000001'
  ) then
    raise exception 'deleted membership retained token material';
  end if;
end;
$$;
select 'CALENDAR_SUBSCRIPTION|PASS|membership_delete_cascades_token';

set local role postgres;
set local role service_role;
do $$
begin
  begin
    perform * from public.save_calendar_subscription_token(
      '6ca20000-0000-4000-8000-000000000003',
      '6ca10000-0000-4000-8000-000000000003',
      repeat('c', 64),
      repeat('z', 90)
    );
    raise exception 'guest created a calendar subscription';
  exception when insufficient_privilege then null;
  end;
end;
$$;
select 'CALENDAR_SUBSCRIPTION|PASS|guest_denied';

set local role postgres;
set local session_replication_role = replica;
update public.rehearsals
set updated_at = '2000-01-01T00:00:00Z'
where id = '6ca60000-0000-4000-8000-000000000001';
set local session_replication_role = origin;
update public.rehearsals
set location = 'Updated hall'
where id = '6ca60000-0000-4000-8000-000000000001';
do $$
begin
  if (select updated_at from public.rehearsals
      where id = '6ca60000-0000-4000-8000-000000000001') <= '2000-01-01T00:00:00Z' then
    raise exception 'rehearsal updated_at trigger did not advance';
  end if;
end;
$$;
select 'CALENDAR_SUBSCRIPTION|PASS|rehearsal_update_metadata';

rollback;

do $$
begin
  if exists (
    select 1 from public.organization_memberships where id::text like '6ca20000-%'
  ) then
    raise exception 'Calendar subscription fixture residue survived rollback';
  end if;
end;
$$;
select 'CALENDAR_SUBSCRIPTION|PASS|residue_rollback';
