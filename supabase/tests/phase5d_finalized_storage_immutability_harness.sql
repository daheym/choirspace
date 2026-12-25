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

insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('5d100000-0000-4000-8000-000000000001', 'phase5d-owner-a@example.invalid', '{}', '{}', now(), now()),
  ('5d100000-0000-4000-8000-000000000002', 'phase5d-admin-a@example.invalid', '{}', '{}', now(), now()),
  ('5d100000-0000-4000-8000-000000000003', 'phase5d-admin-2@example.invalid', '{}', '{}', now(), now()),
  ('5d100000-0000-4000-8000-000000000004', 'phase5d-inactive@example.invalid', '{}', '{}', now(), now()),
  ('5d100000-0000-4000-8000-000000000005', 'phase5d-member-a@example.invalid', '{}', '{}', now(), now());
delete from public.organization_memberships where user_id::text like '5d100000-%';
set local session_replication_role = replica;
insert into public.organization_memberships (
  id, user_id, email_normalized, display_name, role, status,
  guest_can_view_sheet_music, guest_access_expires_at,
  approved_at, onboarding_method, account_setup_status
) values
  ('5d110000-0000-4000-8000-00000000001a', '5d100000-0000-4000-8000-000000000001', 'phase5d-owner-a@example.invalid', 'Owner A', 'owner', 'active', false, null, now(), 'admin_created', 'ready'),
  ('5d110000-0000-4000-8000-00000000002a', '5d100000-0000-4000-8000-000000000002', 'phase5d-admin-a@example.invalid', 'Admin A', 'admin', 'active', false, null, now(), 'admin_created', 'ready'),
  ('5d110000-0000-4000-8000-00000000003a', '5d100000-0000-4000-8000-000000000003', 'phase5d-admin-2@example.invalid', 'Other Admin', 'admin', 'active', false, null, now(), 'admin_created', 'ready'),

  ('5d110000-0000-4000-8000-00000000004b', '5d100000-0000-4000-8000-000000000004', 'phase5d-inactive@example.invalid', 'Inactive Admin', 'admin', 'inactive', false, null, now(), 'admin_created', 'ready'),

  ('5d110000-0000-4000-8000-00000000005a', '5d100000-0000-4000-8000-000000000005', 'phase5d-member-a@example.invalid', 'Member A', 'member', 'active', false, null, now(), 'admin_created', 'ready');
set local session_replication_role = origin;

insert into public.pieces (id, title, slug, category, is_visible) values
  ('5d200000-0000-4000-8000-00000000000a', 'Piece A', 'phase5d-piece-a', 'Canons', true),
  ('5d200000-0000-4000-8000-00000000000b', 'Piece B', 'phase5d-piece-b', 'Canons', true),
  ('5d200000-0000-4000-8000-00000000000c', 'Piece C', 'phase5d-piece-c', 'Canons', true);
insert into public.projects (id, title, slug, is_published) values
  ('5d210000-0000-4000-8000-00000000000a', 'Concert A', 'phase5d-concert-a', true);

set local session_replication_role = replica;
insert into public.piece_files (
  id, piece_id, file_type, title, storage_path,
  is_sheet_music
) values
  ('5d300000-0000-4000-8000-00000000000a', '5d200000-0000-4000-8000-00000000000a', 'pdf', 'Piece A', '00000000-0000-0000-0000-000000000001/pieces/5d200000-0000-4000-8000-00000000000a/files/5d300000-0000-4000-8000-00000000000a/5d400000-0000-4000-8000-00000000000a-a.pdf', true),
  ('5d300000-0000-4000-8000-00000000000b', '5d200000-0000-4000-8000-00000000000b', 'pdf', 'Piece B', '00000000-0000-0000-0000-000000000001/pieces/5d200000-0000-4000-8000-00000000000b/files/5d300000-0000-4000-8000-00000000000b/5d400000-0000-4000-8000-00000000000b-b.pdf', true),
  ('5d300000-0000-4000-8000-00000000000c', '5d200000-0000-4000-8000-00000000000c', 'pdf', 'Inactive C', '00000000-0000-0000-0000-000000000001/pieces/5d200000-0000-4000-8000-00000000000c/files/5d300000-0000-4000-8000-00000000000c/5d400000-0000-4000-8000-00000000000c-c.pdf', true),
  ('5d300000-0000-4000-8000-00000000001a', '5d200000-0000-4000-8000-00000000000a', 'pdf', 'Legacy A', 'pieces/phase5d-piece-a/pdf/legacy-finalized.pdf', true);
insert into public.recordings (
  id, project_id, title, recording_type, storage_path,
  is_published
) values (
  '5d310000-0000-4000-8000-00000000000a',
  '5d210000-0000-4000-8000-00000000000a',
  'Concert A recording', 'audio',
  '00000000-0000-0000-0000-000000000001/concert-recordings/5d310000-0000-4000-8000-00000000000a/5d410000-0000-4000-8000-00000000000a-concert.mp3',
  true
);
set local session_replication_role = origin;

insert into private.storage_object_bindings (
  bucket_id, object_name, resource_kind, resource_id,
  reservation_token, reserved_by, state, expires_at, finalized_at,
  object_size_bytes, is_legacy
) values
  ('choir-files', '00000000-0000-0000-0000-000000000001/pieces/5d200000-0000-4000-8000-00000000000a/files/5d300000-0000-4000-8000-00000000000a/5d400000-0000-4000-8000-00000000000a-a.pdf', 'piece_file', '5d300000-0000-4000-8000-00000000000a', '5d500000-0000-4000-8000-00000000000a', '5d100000-0000-4000-8000-000000000003', 'finalized', now() + interval '1 hour', now(), 101, false),
  ('choir-files', '00000000-0000-0000-0000-000000000001/pieces/5d200000-0000-4000-8000-00000000000b/files/5d300000-0000-4000-8000-00000000000b/5d400000-0000-4000-8000-00000000000b-b.pdf', 'piece_file', '5d300000-0000-4000-8000-00000000000b', '5d500000-0000-4000-8000-00000000000b', '5d100000-0000-4000-8000-000000000003', 'finalized', now() + interval '1 hour', now(), 102, false),
  ('choir-files', '00000000-0000-0000-0000-000000000001/pieces/5d200000-0000-4000-8000-00000000000c/files/5d300000-0000-4000-8000-00000000000c/5d400000-0000-4000-8000-00000000000c-c.pdf', 'piece_file', '5d300000-0000-4000-8000-00000000000c', '5d500000-0000-4000-8000-00000000000c', '5d100000-0000-4000-8000-000000000004', 'finalized', now() + interval '1 hour', now(), 103, false),
  ('choir-files', 'pieces/phase5d-piece-a/pdf/legacy-finalized.pdf', 'piece_file', '5d300000-0000-4000-8000-00000000001a', null, null, 'finalized', null, now(), 104, true),
  ('concert-recordings', '00000000-0000-0000-0000-000000000001/concert-recordings/5d310000-0000-4000-8000-00000000000a/5d410000-0000-4000-8000-00000000000a-concert.mp3', 'concert_recording', '5d310000-0000-4000-8000-00000000000a', '5d510000-0000-4000-8000-00000000000a', '5d100000-0000-4000-8000-000000000002', 'finalized', now() + interval '1 hour', now(), 105, false);

insert into private.storage_object_bindings (
  bucket_id, object_name, resource_kind,
  reservation_token, reserved_by, state, expires_at
) values
  ('choir-files', '00000000-0000-0000-0000-000000000001/pieces/5d200000-0000-4000-8000-00000000000a/files/5d300000-0000-4000-8000-00000000002a/5d400000-0000-4000-8000-00000000002a-pending.pdf', 'piece_file', '5d520000-0000-4000-8000-00000000000a', '5d100000-0000-4000-8000-000000000003', 'reserved', now() + interval '1 hour'),
  ('choir-files', '00000000-0000-0000-0000-000000000001/pieces/5d200000-0000-4000-8000-00000000000a/files/5d300000-0000-4000-8000-00000000002b/5d400000-0000-4000-8000-00000000002b-expired.pdf', 'piece_file', '5d520000-0000-4000-8000-00000000000b', '5d100000-0000-4000-8000-000000000003', 'expired', now() - interval '1 hour');

insert into private.storage_object_bindings (
  bucket_id, object_name, resource_kind, resource_id,
  reservation_token, reserved_by, state, expires_at, cleanup_token,
  cleanup_generation, cleanup_requested_at, cleanup_authorized_by,
  cleanup_authorized_generation, cleanup_authorized_at,
  cleanup_authorization_expires_at
) values (
  'choir-files',
  '00000000-0000-0000-0000-000000000001/pieces/5d200000-0000-4000-8000-00000000000a/files/5d300000-0000-4000-8000-00000000003a/5d400000-0000-4000-8000-00000000003a-cleanup.pdf', 'piece_file', null,
  '5d530000-0000-4000-8000-00000000000a',
  '5d100000-0000-4000-8000-000000000003', 'cleanup',
  now() + interval '1 hour', '5d540000-0000-4000-8000-00000000000a',
  1, now() - interval '1 minute',
  '5d100000-0000-4000-8000-000000000003', 1, now(),
  now() + interval '15 minutes'
);

insert into storage.objects (id, bucket_id, name, metadata) values
  ('5d600000-0000-4000-8000-00000000000a', 'choir-files', '00000000-0000-0000-0000-000000000001/pieces/5d200000-0000-4000-8000-00000000000a/files/5d300000-0000-4000-8000-00000000000a/5d400000-0000-4000-8000-00000000000a-a.pdf', '{"mimetype":"application/pdf","size":101}'),
  ('5d600000-0000-4000-8000-00000000000b', 'choir-files', '00000000-0000-0000-0000-000000000001/pieces/5d200000-0000-4000-8000-00000000000b/files/5d300000-0000-4000-8000-00000000000b/5d400000-0000-4000-8000-00000000000b-b.pdf', '{"mimetype":"application/pdf","size":102}'),
  ('5d600000-0000-4000-8000-00000000000c', 'choir-files', '00000000-0000-0000-0000-000000000001/pieces/5d200000-0000-4000-8000-00000000000c/files/5d300000-0000-4000-8000-00000000000c/5d400000-0000-4000-8000-00000000000c-c.pdf', '{"mimetype":"application/pdf","size":103}'),
  ('5d600000-0000-4000-8000-00000000001a', 'choir-files', 'pieces/phase5d-piece-a/pdf/legacy-finalized.pdf', '{"mimetype":"application/pdf","size":104}'),
  ('5d610000-0000-4000-8000-00000000000a', 'concert-recordings', '00000000-0000-0000-0000-000000000001/concert-recordings/5d310000-0000-4000-8000-00000000000a/5d410000-0000-4000-8000-00000000000a-concert.mp3', '{"mimetype":"audio/mpeg","size":105}'),
  ('5d600000-0000-4000-8000-00000000002a', 'choir-files', '00000000-0000-0000-0000-000000000001/pieces/5d200000-0000-4000-8000-00000000000a/files/5d300000-0000-4000-8000-00000000002a/5d400000-0000-4000-8000-00000000002a-pending.pdf', '{"mimetype":"application/pdf","size":106}'),
  ('5d600000-0000-4000-8000-00000000002b', 'choir-files', '00000000-0000-0000-0000-000000000001/pieces/5d200000-0000-4000-8000-00000000000a/files/5d300000-0000-4000-8000-00000000002b/5d400000-0000-4000-8000-00000000002b-expired.pdf', '{"mimetype":"application/pdf","size":107}'),
  ('5d600000-0000-4000-8000-00000000002c', 'choir-files', '00000000-0000-0000-0000-000000000001/pieces/5d200000-0000-4000-8000-00000000000a/files/5d300000-0000-4000-8000-00000000002c/5d400000-0000-4000-8000-00000000002c-unbound.pdf', '{"mimetype":"application/pdf","size":108}'),
  ('5d600000-0000-4000-8000-00000000003a', 'choir-files', '00000000-0000-0000-0000-000000000001/pieces/5d200000-0000-4000-8000-00000000000a/files/5d300000-0000-4000-8000-00000000003a/5d400000-0000-4000-8000-00000000003a-cleanup.pdf', '{"mimetype":"application/pdf","size":109}');

do $$
declare
  affected integer;
  target_id uuid;
begin
  foreach target_id in array array[
    '5d100000-0000-4000-8000-000000000001'::uuid,
    '5d100000-0000-4000-8000-000000000002'::uuid,
    '5d100000-0000-4000-8000-000000000003'::uuid,
    '5d100000-0000-4000-8000-000000000004'::uuid,
    '5d100000-0000-4000-8000-000000000005'::uuid
  ] loop
    perform pg_catalog.set_config('request.jwt.claim.sub', target_id::text, true);
    execute 'set local role authenticated';
    update storage.objects
    set metadata = metadata || '{"phase5d_overwrite":true}'::jsonb
    where name in (
      '00000000-0000-0000-0000-000000000001/pieces/5d200000-0000-4000-8000-00000000000a/files/5d300000-0000-4000-8000-00000000000a/5d400000-0000-4000-8000-00000000000a-a.pdf',
      '00000000-0000-0000-0000-000000000001/pieces/5d200000-0000-4000-8000-00000000000b/files/5d300000-0000-4000-8000-00000000000b/5d400000-0000-4000-8000-00000000000b-b.pdf',
      '00000000-0000-0000-0000-000000000001/pieces/5d200000-0000-4000-8000-00000000000c/files/5d300000-0000-4000-8000-00000000000c/5d400000-0000-4000-8000-00000000000c-c.pdf',
      'pieces/phase5d-piece-a/pdf/legacy-finalized.pdf',
      '00000000-0000-0000-0000-000000000001/concert-recordings/5d310000-0000-4000-8000-00000000000a/5d410000-0000-4000-8000-00000000000a-concert.mp3',
      '00000000-0000-0000-0000-000000000001/pieces/5d200000-0000-4000-8000-00000000000a/files/5d300000-0000-4000-8000-00000000002a/5d400000-0000-4000-8000-00000000002a-pending.pdf',
      '00000000-0000-0000-0000-000000000001/pieces/5d200000-0000-4000-8000-00000000000a/files/5d300000-0000-4000-8000-00000000002b/5d400000-0000-4000-8000-00000000002b-expired.pdf',
      '00000000-0000-0000-0000-000000000001/pieces/5d200000-0000-4000-8000-00000000000a/files/5d300000-0000-4000-8000-00000000002c/5d400000-0000-4000-8000-00000000002c-unbound.pdf'
    );
    get diagnostics affected = row_count;
    if affected <> 0 then
      raise exception '5D-UPDATE: role % updated % managed objects', target_id, affected;
    end if;
    execute 'reset role';
  end loop;
exception when others then execute 'reset role'; raise;
end;
$$;

do $$
declare
  visible_count integer;
begin
  perform pg_catalog.set_config('storage.operation', 'storage.object.sign', true);
  perform pg_catalog.set_config('request.jwt.claim.sub', '5d100000-0000-4000-8000-000000000003', true);
  execute 'set local role authenticated';
  select count(*) into visible_count
  from storage.objects
  where name in (
    '00000000-0000-0000-0000-000000000001/pieces/5d200000-0000-4000-8000-00000000000a/files/5d300000-0000-4000-8000-00000000000a/5d400000-0000-4000-8000-00000000000a-a.pdf',
    '00000000-0000-0000-0000-000000000001/pieces/5d200000-0000-4000-8000-00000000000b/files/5d300000-0000-4000-8000-00000000000b/5d400000-0000-4000-8000-00000000000b-b.pdf'
  );
  if visible_count <> 2 then raise exception '5D-READ: manager read regression'; end if;
  if not private.can_insert_storage_object(
       'choir-files',
       '00000000-0000-0000-0000-000000000001/pieces/5d200000-0000-4000-8000-00000000000a/files/5d300000-0000-4000-8000-00000000002a/5d400000-0000-4000-8000-00000000002a-pending.pdf'
     )
     or private.can_insert_storage_object(
       'choir-files',
       '00000000-0000-0000-0000-000000000001/pieces/5d200000-0000-4000-8000-00000000000a/files/5d300000-0000-4000-8000-00000000002b/5d400000-0000-4000-8000-00000000002b-expired.pdf'
     )
     or private.can_insert_storage_object(
       'choir-files',
       '00000000-0000-0000-0000-000000000001/pieces/5d200000-0000-4000-8000-00000000000a/files/5d300000-0000-4000-8000-00000000002c/5d400000-0000-4000-8000-00000000002c-unbound.pdf'
     ) then
    raise exception '5D-PENDING: INSERT reservation predicate mismatch';
  end if;
  if not private.can_delete_storage_object(
       'choir-files',
       '00000000-0000-0000-0000-000000000001/pieces/5d200000-0000-4000-8000-00000000000a/files/5d300000-0000-4000-8000-00000000003a/5d400000-0000-4000-8000-00000000003a-cleanup.pdf'
     ) then
    raise exception '5D-DELETE: exact cleanup predicate regressed';
  end if;
  execute 'reset role';
exception when others then execute 'reset role'; raise;
end;
$$;

do $$
begin
  if private.can_update_storage_object('choir-files', 'anything') then
    raise exception '5D-HELPER: UPDATE helper did not fail closed';
  end if;
end;
$$;

do $$
declare
  update_policies text[];
begin
  select coalesce(array_agg(policyname order by policyname), '{}'::text[])
  into update_policies
  from pg_catalog.pg_policies
  where schemaname = 'storage'
    and tablename = 'objects'
    and cmd in ('UPDATE', 'ALL');

  if update_policies <> array['Batch 8 manage organization branding objects']::text[] then
    raise exception '5D-POLICY: unexpected effective UPDATE policies %', update_policies;
  end if;
  if exists (
    select 1
    from pg_catalog.pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and cmd in ('UPDATE', 'ALL')
      and policyname <> 'Batch 8 manage organization branding objects'
  ) then
    raise exception '5D-POLICY: permissive managed UPDATE overlap remains';
  end if;
  if pg_catalog.has_function_privilege(
       'authenticated',
       'private.can_update_storage_object(text,text)',
       'EXECUTE'
     ) then
    raise exception '5D-GRANT: authenticated can directly execute UPDATE helper';
  end if;
  if not pg_catalog.has_function_privilege(
       'authenticated',
       'private.can_read_managed_storage_object(text,text)',
       'EXECUTE'
     ) then
    raise exception '5D-GRANT: manager read policy helper is not executable';
  end if;
  if exists (
    select 1
    from pg_catalog.pg_proc as procedure
    join pg_catalog.pg_namespace as namespace on namespace.oid = procedure.pronamespace
    where namespace.nspname = 'public'
      and procedure.proname ~* '(update|move|copy).*(storage|object)|(storage|object).*(update|move|copy)'
      and pg_catalog.has_function_privilege('authenticated', procedure.oid, 'EXECUTE')
  ) then
    raise exception '5D-GRANT: alternate authenticated Storage mutation RPC found';
  end if;
end;
$$;

do $$
begin
  if exists (
    select 1 from storage.objects
    where id::text like '5d600000-%'
      and metadata ? 'phase5d_overwrite'
  ) then
    raise exception '5D-SIZE: metadata changed despite denied overwrite';
  end if;
  if exists (
    select 1
    from private.storage_object_bindings
    where state = 'finalized'
      and resource_id::text in (select id::text from public.piece_files where id::text like '5d300000-%' union all select id::text from public.recordings where id::text like '5d310000-%')
      and object_size_bytes not in (101, 102, 103, 104, 105)
  ) then
    raise exception '5D-SIZE: finalized byte-size evidence changed';
  end if;
end;
$$;

select 'PHASE5D_STORAGE|PASS|finalized owner/admin UPDATE denied';
select 'PHASE5D_STORAGE|PASS|legacy and concert finalized UPDATE denied';
select 'PHASE5D_STORAGE|PASS|inactive administrator UPDATE denied';
select 'PHASE5D_STORAGE|PASS|pending expired unbound fail closed';
select 'PHASE5D_STORAGE|PASS|manager read and exact cleanup preserved';
select 'PHASE5D_STORAGE|PASS|UPDATE policy and grant inventory';
select 'PHASE5D_STORAGE|PASS|object size and metadata integrity';
select 'PHASE5D_STORAGE|ROLLBACK|all SQL fixtures are transaction-local';

rollback;
