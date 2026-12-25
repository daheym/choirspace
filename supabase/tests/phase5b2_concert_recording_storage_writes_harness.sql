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
select pg_catalog.set_config(
  'storage.operation', 'storage.object.sign', true
) \gset

do $$
begin
  if (select max(version) from supabase_migrations.schema_migrations) < '20260821071653' then
    raise exception '5B2-BASELINE: Phase 5B2 reservation guard is not applied locally';
  end if;
end;
$$;

insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('5b210000-0000-4000-8000-000000000001', 'phase5b2-admin-a@example.invalid', '{}', '{}', now(), now()),
  ('5b210000-0000-4000-8000-000000000002', 'phase5b2-admin-2@example.invalid', '{}', '{}', now(), now()),
  ('5b210000-0000-4000-8000-000000000003', 'phase5b2-owner-a@example.invalid', '{}', '{}', now(), now()),
  ('5b210000-0000-4000-8000-000000000004', 'phase5b2-member-a@example.invalid', '{}', '{}', now(), now()),
  ('5b210000-0000-4000-8000-000000000005', 'phase5b2-guest-a@example.invalid', '{}', '{}', now(), now()),
  ('5b210000-0000-4000-8000-000000000006', 'phase5b2-inactive@example.invalid', '{}', '{}', now(), now());
delete from public.organization_memberships where user_id::text like '5b210000-%';
set local session_replication_role = replica;
insert into public.organization_memberships (
  id, user_id, email_normalized, display_name, role, status,
  guest_can_view_sheet_music, guest_access_expires_at,
  approved_at, onboarding_method, account_setup_status
) values
  ('5b211000-0000-4000-8000-00000000001a', '5b210000-0000-4000-8000-000000000001', 'phase5b2-admin-a@example.invalid', 'Admin A', 'admin', 'active', false, null, now(), 'admin_created', 'ready'),
  ('5b211000-0000-4000-8000-00000000002a', '5b210000-0000-4000-8000-000000000002', 'phase5b2-admin-2@example.invalid', 'Other Admin', 'admin', 'active', false, null, now(), 'admin_created', 'ready'),

  ('5b211000-0000-4000-8000-00000000003a', '5b210000-0000-4000-8000-000000000003', 'phase5b2-owner-a@example.invalid', 'Owner A', 'owner', 'active', false, null, now(), 'admin_created', 'ready'),
  ('5b211000-0000-4000-8000-00000000004a', '5b210000-0000-4000-8000-000000000004', 'phase5b2-member-a@example.invalid', 'Member A', 'member', 'active', false, null, now(), 'admin_created', 'ready'),
  ('5b211000-0000-4000-8000-00000000005a', '5b210000-0000-4000-8000-000000000005', 'phase5b2-guest-a@example.invalid', 'Guest A', 'guest', 'active', true, now() + interval '1 day', now(), 'admin_created', 'ready'),
  ('5b211000-0000-4000-8000-00000000006b', '5b210000-0000-4000-8000-000000000006', 'phase5b2-inactive@example.invalid', 'Inactive Admin', 'admin', 'inactive', false, null, now(), 'admin_created', 'ready');
set local session_replication_role = origin;
insert into public.projects (id, title, slug, starts_at, is_published) values
  ('5b220000-0000-4000-8000-00000000000a', 'Concert A', 'phase5b2-concert-a', now(), true),
  ('5b220000-0000-4000-8000-00000000000d', 'Concert A2', 'phase5b2-concert-a2', now(), true),
  ('5b220000-0000-4000-8000-00000000000b', 'Concert B', 'phase5b2-concert-b', now(), true),
  ('5b220000-0000-4000-8000-00000000000c', 'Concert C', 'phase5b2-concert-c', now(), true);
insert into public.recordings (
  id, project_id, title, recording_type, external_url, is_published
) values (
  '5b230000-0000-4000-8000-00000000000b',
  '5b220000-0000-4000-8000-00000000000b',
  'Existing B', 'external_link', 'https://example.invalid/b', true
);

create temp table phase5b2_tokens (
  label text primary key,
  reservation_token uuid not null
);

select pg_catalog.set_config('request.jwt.claim.sub', '5b210000-0000-4000-8000-000000000001', true);
insert into phase5b2_tokens values (
  'success',
  public.reserve_concert_recording_storage_upload(
    '5b220000-0000-4000-8000-00000000000a',
    '5b230000-0000-4000-8000-00000000000a',
    '00000000-0000-0000-0000-000000000001/concert-recordings/5b230000-0000-4000-8000-00000000000a/5b240000-0000-4000-8000-00000000000a-concert-night.mp3', 10000000::bigint
  )
);
do $$
begin
  if not private.can_insert_storage_object(
    'concert-recordings',
    '00000000-0000-0000-0000-000000000001/concert-recordings/5b230000-0000-4000-8000-00000000000a/5b240000-0000-4000-8000-00000000000a-concert-night.mp3'
  ) then
    raise exception '5B2-RLS: exact JWT reservation cannot accept bytes';
  end if;
end;
$$;
insert into storage.objects (id, bucket_id, name, metadata) values (
  '5b260000-0000-4000-8000-00000000000a',
  'concert-recordings',
  '00000000-0000-0000-0000-000000000001/concert-recordings/5b230000-0000-4000-8000-00000000000a/5b240000-0000-4000-8000-00000000000a-concert-night.mp3',
  '{"mimetype":"audio/mpeg","size":777}'
);
insert into public.recordings (
  id, project_id, title, recording_type, storage_path, is_published
) values (
  '5b230000-0000-4000-8000-00000000000a',
  '5b220000-0000-4000-8000-00000000000a',
  'Preallocated recording', 'audio',
  '00000000-0000-0000-0000-000000000001/concert-recordings/5b230000-0000-4000-8000-00000000000a/5b240000-0000-4000-8000-00000000000a-concert-night.mp3',
  true
);
select public.finalize_storage_object_upload(
  'concert-recordings',
  '00000000-0000-0000-0000-000000000001/concert-recordings/5b230000-0000-4000-8000-00000000000a/5b240000-0000-4000-8000-00000000000a-concert-night.mp3',
  'concert_recording',
  '5b230000-0000-4000-8000-00000000000a',
  (select reservation_token from phase5b2_tokens where label = 'success')
);

do $$
begin
  if not exists (
    select 1 from private.storage_object_bindings
    where resource_kind = 'concert_recording'
      and resource_id = '5b230000-0000-4000-8000-00000000000a'
      and state = 'finalized'
      and object_size_bytes = 777
  ) then
    raise exception '5B2-SUCCESS: binding identity or size missing';
  end if;
  if not private.has_finalized_storage_binding(
    'concert-recordings',
    '00000000-0000-0000-0000-000000000001/concert-recordings/5b230000-0000-4000-8000-00000000000a/5b240000-0000-4000-8000-00000000000a-concert-night.mp3'
  ) then
    raise exception '5B2-READ: finalized persisted path is not readable';
  end if;
end;
$$;
set local role authenticated;
do $$
begin
  if not exists (
    select 1
    from storage.objects
    where bucket_id = 'concert-recordings'
      and name = '00000000-0000-0000-0000-000000000001/concert-recordings/5b230000-0000-4000-8000-00000000000a/5b240000-0000-4000-8000-00000000000a-concert-night.mp3'
  ) then
    raise exception '5B2-READ: authenticated finalized recording is not selectable';
  end if;
end;
$$;
reset role;

-- Generic callers cannot fall back to the legacy recording path builder.
do $$
begin
  begin
    perform public.reserve_storage_object_upload(
      'concert-recordings',
      '00000000-0000-0000-0000-000000000001/concert-recordings/5b230000-0000-4000-8000-000000000098/5b240000-0000-4000-8000-000000000098-generic.mp3',
      'concert_recording', 10000000::bigint
    );
    raise exception '5B2-GENERIC: generic recording reservation succeeded';
  exception when invalid_parameter_value then null;
  end;
end;
$$;

-- Reject reservations by outsiders and mismatches between the resource and the object key.
do $$
begin
  perform pg_catalog.set_config('request.jwt.claim.sub','5b210000-0000-4000-8000-000000000098',true);
  begin
    perform public.reserve_concert_recording_storage_upload(
      '5b220000-0000-4000-8000-00000000000b',
      '5b230000-0000-4000-8000-000000000091',
      '00000000-0000-0000-0000-000000000001/concert-recordings/5b230000-0000-4000-8000-000000000091/5b240000-0000-4000-8000-000000000091-manager.mp3', 10000000::bigint
    );
    raise exception '5B2-AUTH: outsider reserved object';
  exception when insufficient_privilege then null;
  end;

  perform pg_catalog.set_config('request.jwt.claim.sub', '5b210000-0000-4000-8000-000000000002', true);
  begin
    perform public.reserve_concert_recording_storage_upload(
      '5b220000-0000-4000-8000-00000000009b',
      '5b230000-0000-4000-8000-000000000092',
      '00000000-0000-0000-0000-000000000001/concert-recordings/5b230000-0000-4000-8000-000000000092/5b240000-0000-4000-8000-000000000092-parent.mp3', 10000000::bigint
    );
    raise exception '5B2-AUTH: unknown project accepted';
  exception when check_violation or invalid_parameter_value then null;
  end;
  begin
    perform public.reserve_concert_recording_storage_upload(
      '5b220000-0000-4000-8000-00000000000a',
      '5b230000-0000-4000-8000-000000000093',
      '00000000-0000-0000-0000-000000000777/concert-recordings/5b230000-0000-4000-8000-000000000093/5b240000-0000-4000-8000-000000000093-key.mp3', 10000000::bigint
    );
    raise exception '5B2-AUTH: foreign key prefix was accepted';
  exception when check_violation or invalid_parameter_value then null;
  end;
  begin
    perform public.reserve_concert_recording_storage_upload(
      '5b220000-0000-4000-8000-00000000000a',
      '5b230000-0000-4000-8000-00000000000b',
      '00000000-0000-0000-0000-000000000001/concert-recordings/5b230000-0000-4000-8000-00000000008b/5b240000-0000-4000-8000-000000000094-resource.mp3', 10000000::bigint
    );
    raise exception '5B2-AUTH: mismatched recording accepted';
  exception when check_violation or invalid_parameter_value then null;
  end;

  if exists (
    select 1 from private.storage_object_bindings
    where object_name like '%-manager.mp3'
       or object_name like '%-parent.mp3'
       or object_name like '%-key.mp3'
       or object_name like '%-resource.mp3'
  ) then
    raise exception '5B2-AUTH: mismatch created a reservation';
  end if;
end;
$$;

-- The owner can reserve. Members, guests and inactive administrators cannot.
do $$
declare
  allowed_token uuid;
begin
  perform pg_catalog.set_config('request.jwt.claim.sub', '5b210000-0000-4000-8000-000000000003', true);
  allowed_token := public.reserve_concert_recording_storage_upload(
    '5b220000-0000-4000-8000-00000000000a',
    '5b230000-0000-4000-8000-000000000095',
    '00000000-0000-0000-0000-000000000001/concert-recordings/5b230000-0000-4000-8000-000000000095/5b240000-0000-4000-8000-000000000095-owner.mp3', 10000000::bigint
  );
  perform public.begin_storage_object_upload_cleanup('concert-recordings',
    '00000000-0000-0000-0000-000000000001/concert-recordings/5b230000-0000-4000-8000-000000000095/5b240000-0000-4000-8000-000000000095-owner.mp3',
    allowed_token
  );
  perform public.release_storage_object_upload('concert-recordings',
    '00000000-0000-0000-0000-000000000001/concert-recordings/5b230000-0000-4000-8000-000000000095/5b240000-0000-4000-8000-000000000095-owner.mp3',
    allowed_token
  );

  perform pg_catalog.set_config('request.jwt.claim.sub', '5b210000-0000-4000-8000-000000000004', true);
  begin
    perform public.reserve_concert_recording_storage_upload('5b220000-0000-4000-8000-00000000000a',
      '5b230000-0000-4000-8000-000000000096',
      '00000000-0000-0000-0000-000000000001/concert-recordings/5b230000-0000-4000-8000-000000000096/5b240000-0000-4000-8000-000000000096-member.mp3', 10000000::bigint
    );
    raise exception '5B2-ROLE: member reserved an upload';
  exception when insufficient_privilege then null;
  end;

  perform pg_catalog.set_config('request.jwt.claim.sub', '5b210000-0000-4000-8000-000000000005', true);
  begin
    perform public.reserve_concert_recording_storage_upload('5b220000-0000-4000-8000-00000000000a',
      '5b230000-0000-4000-8000-000000000097',
      '00000000-0000-0000-0000-000000000001/concert-recordings/5b230000-0000-4000-8000-000000000097/5b240000-0000-4000-8000-000000000097-guest.mp3', 10000000::bigint
    );
    raise exception '5B2-ROLE: guest reserved an upload';
  exception when insufficient_privilege then null;
  end;

  perform pg_catalog.set_config('request.jwt.claim.sub', '5b210000-0000-4000-8000-000000000006', true);
  begin
    perform public.reserve_concert_recording_storage_upload('5b220000-0000-4000-8000-00000000000c',
      '5b230000-0000-4000-8000-000000000098',
      '00000000-0000-0000-0000-000000000001/concert-recordings/5b230000-0000-4000-8000-000000000098/5b240000-0000-4000-8000-000000000098-inactive.mp3', 10000000::bigint
    );
    raise exception '5B2-AUTH: inactive administrator reserved an upload';
  exception when insufficient_privilege then null;
  end;
end;
$$;

-- Replacement retains the authoritative recording ID but allocates a fresh
-- object generation, finalizes it, then transitions the previous exact object.
select pg_catalog.set_config('request.jwt.claim.sub', '5b210000-0000-4000-8000-000000000001', true);
insert into phase5b2_tokens values (
  'replacement',
  public.reserve_concert_recording_storage_upload(
    '5b220000-0000-4000-8000-00000000000d',
    '5b230000-0000-4000-8000-00000000000a',
    '00000000-0000-0000-0000-000000000001/concert-recordings/5b230000-0000-4000-8000-00000000000a/5b240000-0000-4000-8000-00000000000b-concert-replacement.mp3', 10000000::bigint
  )
);
insert into storage.objects (id, bucket_id, name, metadata) values (
  '5b260000-0000-4000-8000-00000000000b', 'concert-recordings',
  '00000000-0000-0000-0000-000000000001/concert-recordings/5b230000-0000-4000-8000-00000000000a/5b240000-0000-4000-8000-00000000000b-concert-replacement.mp3',
  '{"mimetype":"audio/mpeg","size":888}'
);
select public.finalize_storage_object_upload('concert-recordings',
  '00000000-0000-0000-0000-000000000001/concert-recordings/5b230000-0000-4000-8000-00000000000a/5b240000-0000-4000-8000-00000000000b-concert-replacement.mp3',
  'concert_recording', '5b230000-0000-4000-8000-00000000000a',
  (select reservation_token from phase5b2_tokens where label = 'replacement')
);
update public.recordings
set project_id = '5b220000-0000-4000-8000-00000000000d',
    storage_path = '00000000-0000-0000-0000-000000000001/concert-recordings/5b230000-0000-4000-8000-00000000000a/5b240000-0000-4000-8000-00000000000b-concert-replacement.mp3'
where id = '5b230000-0000-4000-8000-00000000000a';

-- Reservation-only upload failure is exactly releasable.
insert into phase5b2_tokens values (
  'upload-failure',
  public.reserve_concert_recording_storage_upload('5b220000-0000-4000-8000-00000000000a',
    '5b230000-0000-4000-8000-000000000081',
    '00000000-0000-0000-0000-000000000001/concert-recordings/5b230000-0000-4000-8000-000000000081/5b240000-0000-4000-8000-000000000081-upload-failure.mp3', 10000000::bigint
  )
);
select public.begin_storage_object_upload_cleanup('concert-recordings',
  '00000000-0000-0000-0000-000000000001/concert-recordings/5b230000-0000-4000-8000-000000000081/5b240000-0000-4000-8000-000000000081-upload-failure.mp3',
  (select reservation_token from phase5b2_tokens where label = 'upload-failure')
);
select public.release_storage_object_upload('concert-recordings',
  '00000000-0000-0000-0000-000000000001/concert-recordings/5b230000-0000-4000-8000-000000000081/5b240000-0000-4000-8000-000000000081-upload-failure.mp3',
  (select reservation_token from phase5b2_tokens where label = 'upload-failure')
);

-- Uploaded bytes cannot attach to a different DB identity and remain pending
-- until exact object cleanup and release.
insert into phase5b2_tokens values (
  'db-failure',
  public.reserve_concert_recording_storage_upload('5b220000-0000-4000-8000-00000000000a',
    '5b230000-0000-4000-8000-000000000082',
    '00000000-0000-0000-0000-000000000001/concert-recordings/5b230000-0000-4000-8000-000000000082/5b240000-0000-4000-8000-000000000082-db-failure.mp3', 10000000::bigint
  )
);
insert into storage.objects (id, bucket_id, name, metadata) values (
  '5b260000-0000-4000-8000-000000000082', 'concert-recordings',
  '00000000-0000-0000-0000-000000000001/concert-recordings/5b230000-0000-4000-8000-000000000082/5b240000-0000-4000-8000-000000000082-db-failure.mp3',
  '{"mimetype":"audio/mpeg","size":82}'
);
do $$
begin
  begin
    insert into public.recordings (
      id, project_id, title, recording_type, storage_path
    ) values (
      '5b230000-0000-4000-8000-000000000083',
      '5b220000-0000-4000-8000-00000000000a',
      'Wrong ID', 'audio',
      '00000000-0000-0000-0000-000000000001/concert-recordings/5b230000-0000-4000-8000-000000000082/5b240000-0000-4000-8000-000000000082-db-failure.mp3'
    );
    raise exception '5B2-FAILURE: mismatched DB resource ID was accepted';
  exception when check_violation or invalid_parameter_value then null;
  end;
end;
$$;
select public.begin_storage_object_upload_cleanup('concert-recordings',
  '00000000-0000-0000-0000-000000000001/concert-recordings/5b230000-0000-4000-8000-000000000082/5b240000-0000-4000-8000-000000000082-db-failure.mp3',
  (select reservation_token from phase5b2_tokens where label = 'db-failure')
);
set local session_replication_role = replica;
delete from storage.objects where id = '5b260000-0000-4000-8000-000000000082';
set local session_replication_role = origin;
select public.release_storage_object_upload('concert-recordings',
  '00000000-0000-0000-0000-000000000001/concert-recordings/5b230000-0000-4000-8000-000000000082/5b240000-0000-4000-8000-000000000082-db-failure.mp3',
  (select reservation_token from phase5b2_tokens where label = 'db-failure')
);

-- Finalization failure removes the preallocated row and exact bytes, leaving
-- a retired, non-readable binding rather than a valid recording.
insert into phase5b2_tokens values (
  'finalize-failure',
  public.reserve_concert_recording_storage_upload('5b220000-0000-4000-8000-00000000000a',
    '5b230000-0000-4000-8000-000000000084',
    '00000000-0000-0000-0000-000000000001/concert-recordings/5b230000-0000-4000-8000-000000000084/5b240000-0000-4000-8000-000000000084-finalize-failure.mp3', 10000000::bigint
  )
);
insert into storage.objects (id, bucket_id, name, metadata) values (
  '5b260000-0000-4000-8000-000000000084', 'concert-recordings',
  '00000000-0000-0000-0000-000000000001/concert-recordings/5b230000-0000-4000-8000-000000000084/5b240000-0000-4000-8000-000000000084-finalize-failure.mp3',
  '{"mimetype":"audio/mpeg","size":84}'
);
insert into public.recordings (
  id, project_id, title, recording_type, storage_path
) values (
  '5b230000-0000-4000-8000-000000000084',
  '5b220000-0000-4000-8000-00000000000a',
  'Finalize failure', 'audio',
  '00000000-0000-0000-0000-000000000001/concert-recordings/5b230000-0000-4000-8000-000000000084/5b240000-0000-4000-8000-000000000084-finalize-failure.mp3'
);
do $$
begin
  begin
    perform public.finalize_storage_object_upload('concert-recordings',
      '00000000-0000-0000-0000-000000000001/concert-recordings/5b230000-0000-4000-8000-000000000084/5b240000-0000-4000-8000-000000000084-finalize-failure.mp3',
      'concert_recording', '5b230000-0000-4000-8000-000000000084',
      '5b290000-0000-4000-8000-000000000084'
    );
    raise exception '5B2-FAILURE: wrong reservation finalized';
  exception when insufficient_privilege then null;
  end;
end;
$$;
delete from public.recordings
where id = '5b230000-0000-4000-8000-000000000084';
select public.begin_storage_object_upload_cleanup('concert-recordings',
  '00000000-0000-0000-0000-000000000001/concert-recordings/5b230000-0000-4000-8000-000000000084/5b240000-0000-4000-8000-000000000084-finalize-failure.mp3',
  (select reservation_token from phase5b2_tokens where label = 'finalize-failure')
);
set local session_replication_role = replica;
delete from storage.objects where id = '5b260000-0000-4000-8000-000000000084';
set local session_replication_role = origin;
select public.release_storage_object_upload('concert-recordings',
  '00000000-0000-0000-0000-000000000001/concert-recordings/5b230000-0000-4000-8000-000000000084/5b240000-0000-4000-8000-000000000084-finalize-failure.mp3',
  (select reservation_token from phase5b2_tokens where label = 'finalize-failure')
);

do $$
begin
  begin
    perform public.reserve_concert_recording_storage_upload(
      '5b220000-0000-4000-8000-00000000000d',
      '5b230000-0000-4000-8000-00000000000a',
      '00000000-0000-0000-0000-000000000001/concert-recordings/5b230000-0000-4000-8000-00000000000a/5b240000-0000-4000-8000-00000000000b-concert-replacement.mp3', 10000000::bigint
    );
    raise exception '5B2-RETRY: finalized object key was reservable again';
  exception when unique_violation then null;
  end;

  if not exists (
    select 1 from private.storage_object_bindings
    where object_name like '%concert-night.mp3' and state = 'cleanup'
  ) or not exists (
    select 1 from private.storage_object_bindings
    where object_name like '%concert-replacement.mp3'
      and state = 'finalized' and object_size_bytes = 888
  ) then
    raise exception '5B2-REPLACEMENT: fresh object transition is incomplete';
  end if;
  if not exists (
    select 1 from public.recordings
    where id = '5b230000-0000-4000-8000-00000000000a'
      and project_id = '5b220000-0000-4000-8000-00000000000d'
  ) then
    raise exception '5B2-REPLACEMENT: concert move was not preserved';
  end if;
  if exists (
    select 1 from private.storage_object_bindings
    where reserved_by::text like '5b210000-%'
      and object_name like 'recordings/%'
  ) then
    raise exception '5B2-LEGACY: a new fixture emitted a legacy key';
  end if;
  if exists (
    select 1 from public.recordings
    where id in (
      '5b230000-0000-4000-8000-000000000083',
      '5b230000-0000-4000-8000-000000000084'
    )
  ) then
    raise exception '5B2-CLEANUP: failed preallocated recording survived';
  end if;
  if not exists (
    select 1 from private.storage_object_bindings
    where object_name like '%upload-failure.mp3' and state = 'released'
  ) or not exists (
    select 1 from private.storage_object_bindings
    where object_name like '%db-failure.mp3' and state = 'released'
  ) or not exists (
    select 1 from private.storage_object_bindings
    where object_name like '%finalize-failure.mp3' and state = 'retired'
  ) then
    raise exception '5B2-CLEANUP: failure bindings are not safely closed';
  end if;
end;
$$;

select 'PHASE5B2_STORAGE|PASS|managed key/preallocated recording ID/finalized size';
select 'PHASE5B2_STORAGE|PASS|outsider and unknown parent denied';
select 'PHASE5B2_STORAGE|PASS|parent, resource, and key mismatches denied';
select 'PHASE5B2_STORAGE|PASS|inactive/member/guest denied; owner/admin preserved';
select 'PHASE5B2_STORAGE|PASS|replacement uses a fresh finalized object';
select 'PHASE5B2_STORAGE|PASS|upload, DB, and finalization failure cleanup is exact';
select 'PHASE5B2_STORAGE|PASS|retry does not overwrite finalized bytes';
select 'PHASE5B2_STORAGE|PASS|persisted managed key remains readable';

rollback;
