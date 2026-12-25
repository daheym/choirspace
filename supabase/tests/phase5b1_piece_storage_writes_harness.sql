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

do $$
begin
  if (select max(version) from supabase_migrations.schema_migrations) < '20260821065941' then
    raise exception '5B1-BASELINE: Phase 5B1 reservation guard is not applied locally';
  end if;
end;
$$;

insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('5b110000-0000-4000-8000-000000000001', 'phase5b1-admin@example.invalid', '{}', '{}', now(), now()),
  ('5b110000-0000-4000-8000-000000000002', 'phase5b1-owner@example.invalid', '{}', '{}', now(), now()),
  ('5b110000-0000-4000-8000-000000000003', 'phase5b1-member@example.invalid', '{}', '{}', now(), now()),
  ('5b110000-0000-4000-8000-000000000004', 'phase5b1-guest@example.invalid', '{}', '{}', now(), now()),
  ('5b110000-0000-4000-8000-000000000005', 'phase5b1-inactive@example.invalid', '{}', '{}', now(), now());
delete from public.organization_memberships where user_id::text like '5b110000-%';
set local session_replication_role = replica;
insert into public.organization_memberships (
  id, user_id, email_normalized, display_name, role, status,
  guest_can_view_sheet_music, guest_access_expires_at,
  approved_at, onboarding_method, account_setup_status
) values
  ('5b111000-0000-4000-8000-00000000000a', '5b110000-0000-4000-8000-000000000001', 'phase5b1-admin@example.invalid', 'Admin A', 'admin', 'active', false, null, now(), 'admin_created', 'ready'),

  ('5b111000-0000-4000-8000-00000000001a', '5b110000-0000-4000-8000-000000000002', 'phase5b1-owner@example.invalid', 'Owner A', 'owner', 'active', false, null, now(), 'admin_created', 'ready'),
  ('5b111000-0000-4000-8000-00000000002a', '5b110000-0000-4000-8000-000000000003', 'phase5b1-member@example.invalid', 'Member A', 'member', 'active', false, null, now(), 'admin_created', 'ready'),
  ('5b111000-0000-4000-8000-00000000003a', '5b110000-0000-4000-8000-000000000004', 'phase5b1-guest@example.invalid', 'Guest A', 'guest', 'active', true, now() + interval '1 day', now(), 'admin_created', 'ready'),
  ('5b111000-0000-4000-8000-00000000004c', '5b110000-0000-4000-8000-000000000005', 'phase5b1-inactive@example.invalid', 'Admin C', 'admin', 'inactive', false, null, now(), 'admin_created', 'ready');
set local session_replication_role = origin;
insert into public.pieces (id, title, slug, category, is_visible) values
  ('5b120000-0000-4000-8000-00000000000a', 'Piece A', 'phase5b1-piece-a', 'Canons', true),
  ('5b120000-0000-4000-8000-00000000000b', 'Piece B', 'phase5b1-piece-b', 'Canons', true),
  ('5b120000-0000-4000-8000-00000000000c', 'Piece C', 'phase5b1-piece-c', 'Canons', true);

create temp table phase5b1_tokens (
  label text primary key,
  reservation_token uuid not null
);

select pg_catalog.set_config('request.jwt.claim.sub', '5b110000-0000-4000-8000-000000000001', true);

insert into phase5b1_tokens values (
  'piece-file',
  public.reserve_storage_object_upload(
    'choir-files',
    '00000000-0000-0000-0000-000000000001/pieces/5b120000-0000-4000-8000-00000000000a/files/5b130000-0000-4000-8000-00000000000a/5b140000-0000-4000-8000-00000000000a-escape.pdf',
    'piece_file', 10000000::bigint
  )
);
insert into storage.objects (id, bucket_id, name, metadata) values (
  '5b160000-0000-4000-8000-00000000000a',
  'choir-files',
  '00000000-0000-0000-0000-000000000001/pieces/5b120000-0000-4000-8000-00000000000a/files/5b130000-0000-4000-8000-00000000000a/5b140000-0000-4000-8000-00000000000a-escape.pdf',
  '{"mimetype":"application/pdf","size":321}'
);
insert into public.piece_files (
  id, piece_id, file_type, title, storage_path, is_sheet_music
) values (
  '5b130000-0000-4000-8000-00000000000a',
  '5b120000-0000-4000-8000-00000000000a',
  'pdf', 'Preallocated piece file',
  '00000000-0000-0000-0000-000000000001/pieces/5b120000-0000-4000-8000-00000000000a/files/5b130000-0000-4000-8000-00000000000a/5b140000-0000-4000-8000-00000000000a-escape.pdf',
  true
);
select public.finalize_storage_object_upload(
  'choir-files',
  '00000000-0000-0000-0000-000000000001/pieces/5b120000-0000-4000-8000-00000000000a/files/5b130000-0000-4000-8000-00000000000a/5b140000-0000-4000-8000-00000000000a-escape.pdf',
  'piece_file',
  '5b130000-0000-4000-8000-00000000000a',
  (select reservation_token from phase5b1_tokens where label = 'piece-file')
);

insert into phase5b1_tokens values (
  'reference',
  public.reserve_storage_object_upload(
    'choir-files',
    '00000000-0000-0000-0000-000000000001/pieces/5b120000-0000-4000-8000-00000000000a/reference-recordings/5b130000-0000-4000-8000-00000000000b/5b140000-0000-4000-8000-00000000000b-reference.mp3',
    'piece_reference_recording', 10000000::bigint
  )
);
insert into storage.objects (id, bucket_id, name, metadata) values (
  '5b160000-0000-4000-8000-00000000000b',
  'choir-files',
  '00000000-0000-0000-0000-000000000001/pieces/5b120000-0000-4000-8000-00000000000a/reference-recordings/5b130000-0000-4000-8000-00000000000b/5b140000-0000-4000-8000-00000000000b-reference.mp3',
  '{"mimetype":"audio/mpeg","size":654}'
);
insert into public.piece_reference_recordings (
  id, piece_id, title, recording_type, storage_path, sort_order, is_published
) values (
  '5b130000-0000-4000-8000-00000000000b',
  '5b120000-0000-4000-8000-00000000000a',
  'Preallocated reference', 'audio',
  '00000000-0000-0000-0000-000000000001/pieces/5b120000-0000-4000-8000-00000000000a/reference-recordings/5b130000-0000-4000-8000-00000000000b/5b140000-0000-4000-8000-00000000000b-reference.mp3',
  0, true
);
select public.finalize_storage_object_upload(
  'choir-files',
  '00000000-0000-0000-0000-000000000001/pieces/5b120000-0000-4000-8000-00000000000a/reference-recordings/5b130000-0000-4000-8000-00000000000b/5b140000-0000-4000-8000-00000000000b-reference.mp3',
  'piece_reference_recording',
  '5b130000-0000-4000-8000-00000000000b',
  (select reservation_token from phase5b1_tokens where label = 'reference')
);

do $$
begin
  if not exists (
    select 1 from private.storage_object_bindings
    where resource_kind = 'piece_file'
      and resource_id = '5b130000-0000-4000-8000-00000000000a'
      and state = 'finalized'
      and object_size_bytes = 321
  ) then
    raise exception '5B1-SUCCESS: piece-file binding identity or size missing';
  end if;
  if not exists (
    select 1 from private.storage_object_bindings
    where resource_kind = 'piece_reference_recording'
      and resource_id = '5b130000-0000-4000-8000-00000000000b'
      and state = 'finalized'
      and object_size_bytes = 654
  ) then
    raise exception '5B1-SUCCESS: reference binding identity or size missing';
  end if;
  if not private.has_finalized_storage_binding(
    'choir-files',
    '00000000-0000-0000-0000-000000000001/pieces/5b120000-0000-4000-8000-00000000000a/files/5b130000-0000-4000-8000-00000000000a/5b140000-0000-4000-8000-00000000000a-escape.pdf'
  ) then
    raise exception '5B1-READ: finalized persisted path is not readable';
  end if;
end;
$$;

-- Reject unknown parents and foreign path prefixes.
do $$
begin
  begin
    perform public.reserve_storage_object_upload(
      'choir-files',
      '00000000-0000-0000-0000-000000000001/pieces/5b120000-0000-4000-8000-00000000009b/files/5b130000-0000-4000-8000-000000000098/5b140000-0000-4000-8000-000000000098-cross-parent.pdf',
      'piece_file', 10000000::bigint
    );
    raise exception '5B1-AUTH: unknown piece accepted';
  exception when check_violation or invalid_parameter_value then null;
  end;

  begin
    perform public.reserve_storage_object_upload(
      'choir-files',
      '5b100000-0000-4000-8000-00000000000b/pieces/5b120000-0000-4000-8000-00000000000b/files/5b130000-0000-4000-8000-000000000099/5b140000-0000-4000-8000-000000000099-cross.pdf',
      'piece_file', 10000000::bigint
    );
    raise exception '5B1-AUTH: foreign prefix accepted';
  exception when check_violation or invalid_parameter_value then null;
  end;

  if exists (
    select 1 from private.storage_object_bindings
    where object_name like '%cross-parent.pdf'
  ) then
    raise exception '5B1-AUTH: unknown parent created a reservation';
  end if;
  if private.can_insert_storage_object(
    'choir-files',
    '00000000-0000-0000-0000-000000000001/pieces/5b120000-0000-4000-8000-00000000009b/files/5b130000-0000-4000-8000-000000000098/5b140000-0000-4000-8000-000000000098-cross-parent.pdf'
  ) then
    raise exception '5B1-AUTH: Storage RLS accepted bytes after parent mismatch';
  end if;
end;
$$;

-- Inactive administrators and the existing member/guest roles retain their
-- Phase 5A refusal semantics.
do $$
begin
  perform pg_catalog.set_config('request.jwt.claim.sub', '5b110000-0000-4000-8000-000000000005', true);
  begin
    perform public.reserve_storage_object_upload('choir-files',
      '00000000-0000-0000-0000-000000000001/pieces/5b120000-0000-4000-8000-00000000000c/files/5b130000-0000-4000-8000-000000000090/5b140000-0000-4000-8000-000000000090-inactive.pdf',
      'piece_file', 10000000::bigint
    );
    raise exception '5B1-AUTH: inactive administrator reserved an upload';
  exception when insufficient_privilege then null;
  end;

  perform pg_catalog.set_config('request.jwt.claim.sub', '5b110000-0000-4000-8000-000000000003', true);
  begin
    perform public.reserve_storage_object_upload('choir-files',
      '00000000-0000-0000-0000-000000000001/pieces/5b120000-0000-4000-8000-00000000000a/files/5b130000-0000-4000-8000-000000000091/5b140000-0000-4000-8000-000000000091-member.pdf',
      'piece_file', 10000000::bigint
    );
    raise exception '5B1-ROLE: member reserved an upload';
  exception when insufficient_privilege then null;
  end;

  perform pg_catalog.set_config('request.jwt.claim.sub', '5b110000-0000-4000-8000-000000000004', true);
  begin
    perform public.reserve_storage_object_upload('choir-files',
      '00000000-0000-0000-0000-000000000001/pieces/5b120000-0000-4000-8000-00000000000a/files/5b130000-0000-4000-8000-000000000092/5b140000-0000-4000-8000-000000000092-guest.pdf',
      'piece_file', 10000000::bigint
    );
    raise exception '5B1-ROLE: guest reserved an upload';
  exception when insufficient_privilege then null;
  end;
end;
$$;

-- Upload failure after reservation: the exact pending reservation can enter
-- cleanup and be released without any resource row or Storage object.
select pg_catalog.set_config('request.jwt.claim.sub', '5b110000-0000-4000-8000-000000000002', true);
insert into phase5b1_tokens values (
  'upload-failure',
  public.reserve_storage_object_upload('choir-files',
    '00000000-0000-0000-0000-000000000001/pieces/5b120000-0000-4000-8000-00000000000a/files/5b130000-0000-4000-8000-000000000093/5b140000-0000-4000-8000-000000000093-upload-failure.pdf',
    'piece_file', 10000000::bigint
  )
);
do $$
declare
  first_token uuid;
  retry_token uuid;
begin
  select reservation_token into first_token from phase5b1_tokens where label = 'upload-failure';
  retry_token := public.reserve_storage_object_upload('choir-files',
    '00000000-0000-0000-0000-000000000001/pieces/5b120000-0000-4000-8000-00000000000a/files/5b130000-0000-4000-8000-000000000093/5b140000-0000-4000-8000-000000000093-upload-failure.pdf',
    'piece_file', 10000000::bigint
  );
  if retry_token <> first_token then
    raise exception '5B1-RETRY: exact pending retry changed reservation identity';
  end if;
end;
$$;
select public.begin_storage_object_upload_cleanup('choir-files',
  '00000000-0000-0000-0000-000000000001/pieces/5b120000-0000-4000-8000-00000000000a/files/5b130000-0000-4000-8000-000000000093/5b140000-0000-4000-8000-000000000093-upload-failure.pdf',
  (select reservation_token from phase5b1_tokens where label = 'upload-failure')
);
select public.release_storage_object_upload('choir-files',
  '00000000-0000-0000-0000-000000000001/pieces/5b120000-0000-4000-8000-00000000000a/files/5b130000-0000-4000-8000-000000000093/5b140000-0000-4000-8000-000000000093-upload-failure.pdf',
  (select reservation_token from phase5b1_tokens where label = 'upload-failure')
);

-- Uploaded bytes followed by a DB identity failure remain non-finalized and
-- can be removed and released with their exact reservation.
select pg_catalog.set_config('request.jwt.claim.sub', '5b110000-0000-4000-8000-000000000001', true);
insert into phase5b1_tokens values (
  'db-failure',
  public.reserve_storage_object_upload('choir-files',
    '00000000-0000-0000-0000-000000000001/pieces/5b120000-0000-4000-8000-00000000000a/files/5b130000-0000-4000-8000-000000000094/5b140000-0000-4000-8000-000000000094-db-failure.pdf',
    'piece_file', 10000000::bigint
  )
);
insert into storage.objects (id, bucket_id, name, metadata) values (
  '5b160000-0000-4000-8000-000000000094', 'choir-files',
  '00000000-0000-0000-0000-000000000001/pieces/5b120000-0000-4000-8000-00000000000a/files/5b130000-0000-4000-8000-000000000094/5b140000-0000-4000-8000-000000000094-db-failure.pdf',
  '{"mimetype":"application/pdf","size":94}'
);
do $$
begin
  begin
    insert into public.piece_files (
      id, piece_id, file_type, title, storage_path
    ) values (
      '5b130000-0000-4000-8000-000000000095',
      '5b120000-0000-4000-8000-00000000000a',
      'pdf', 'Wrong preallocated ID',
      '00000000-0000-0000-0000-000000000001/pieces/5b120000-0000-4000-8000-00000000000a/files/5b130000-0000-4000-8000-000000000094/5b140000-0000-4000-8000-000000000094-db-failure.pdf'
    );
    raise exception '5B1-FAILURE: mismatched DB resource ID was accepted';
  exception when check_violation or invalid_parameter_value then null;
  end;
end;
$$;
select public.begin_storage_object_upload_cleanup('choir-files',
  '00000000-0000-0000-0000-000000000001/pieces/5b120000-0000-4000-8000-00000000000a/files/5b130000-0000-4000-8000-000000000094/5b140000-0000-4000-8000-000000000094-db-failure.pdf',
  (select reservation_token from phase5b1_tokens where label = 'db-failure')
);
-- The disposable harness removes metadata under replica mode because the local
-- Storage schema correctly requires real clients to delete through the Storage
-- API. Runtime cleanup uses that API; this transaction only proves the binding
-- state transitions around a confirmed-absent object.
set local session_replication_role = replica;
delete from storage.objects
where bucket_id = 'choir-files'
  and name = '00000000-0000-0000-0000-000000000001/pieces/5b120000-0000-4000-8000-00000000000a/files/5b130000-0000-4000-8000-000000000094/5b140000-0000-4000-8000-000000000094-db-failure.pdf';
set local session_replication_role = origin;
select public.release_storage_object_upload('choir-files',
  '00000000-0000-0000-0000-000000000001/pieces/5b120000-0000-4000-8000-00000000000a/files/5b130000-0000-4000-8000-000000000094/5b140000-0000-4000-8000-000000000094-db-failure.pdf',
  (select reservation_token from phase5b1_tokens where label = 'db-failure')
);

do $$
begin
  begin
    perform public.reserve_storage_object_upload('choir-files',
      '00000000-0000-0000-0000-000000000001/pieces/5b120000-0000-4000-8000-00000000000a/files/5b130000-0000-4000-8000-00000000000a/5b140000-0000-4000-8000-00000000000a-escape.pdf',
      'piece_file', 10000000::bigint
    );
    raise exception '5B1-RETRY: finalized object key was reservable again';
  exception when unique_violation then null;
  end;

  if exists (
    select 1 from storage.objects
    where bucket_id = 'choir-files'
      and name like 'pieces/%'
      and name like '%phase5b1%'
  ) then
    raise exception '5B1-LEGACY: new fixture emitted a legacy object';
  end if;
  if exists (
    select 1 from private.storage_object_bindings
    where object_name like 'pieces/%' and (reserved_by::text like '5b110000-%' or resource_id::text like '5b130000-%')
  ) then
    raise exception '5B1-LEGACY: new fixture emitted a legacy binding';
  end if;
  if exists (
    select 1 from storage.objects
    where bucket_id = 'choir-files'
      and name like '%db-failure.pdf'
  ) then
    raise exception '5B1-CLEANUP: uploaded bytes survived failed DB attachment';
  end if;
  if not exists (
    select 1 from private.storage_object_bindings
    where object_name like '%upload-failure.pdf' and state = 'released' and resource_id is null
  ) or not exists (
    select 1 from private.storage_object_bindings
    where object_name like '%db-failure.pdf' and state = 'released' and resource_id is null
  ) then
    raise exception '5B1-CLEANUP: failed uploads are not detectably released';
  end if;
end;
$$;

select 'PHASE5B1_STORAGE|PASS|piece-file managed key/preallocated ID/finalized size';
select 'PHASE5B1_STORAGE|PASS|reference-recording managed key/preallocated ID/finalized size';
select 'PHASE5B1_STORAGE|PASS|parent or path mismatch denied';
select 'PHASE5B1_STORAGE|PASS|inactive/member/guest denied; owner/admin preserved';
select 'PHASE5B1_STORAGE|PASS|upload and DB failure cleanup remains exact/detectable';
select 'PHASE5B1_STORAGE|PASS|retry does not overwrite finalized bytes';
select 'PHASE5B1_STORAGE|PASS|persisted managed key remains readable';

rollback;
