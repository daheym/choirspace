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
  if (select max(version) from supabase_migrations.schema_migrations) < '20260821054826' then
    raise exception '5A-BASELINE: Phase 5A migration is not applied locally';
  end if;
end;
$$;

insert into auth.users (
  id, email, encrypted_password, raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at
) values
  ('5a100000-0000-4000-8000-000000000001', 'phase5a-admin@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('5a100000-0000-4000-8000-000000000002', 'phase5a-manager@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('5a100000-0000-4000-8000-000000000003', 'phase5a-member@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('5a100000-0000-4000-8000-000000000004', 'phase5a-guest@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now());
delete from public.organization_memberships where user_id::text like '5a100000-%';
insert into public.organization_memberships (
  id, user_id, email_normalized, display_name, role, status,
  guest_can_view_sheet_music, guest_access_expires_at,
  approved_at, onboarding_method, account_setup_status
) values
  ('5a110000-0000-4000-8000-00000000000a', '5a100000-0000-4000-8000-000000000001', 'phase5a-admin@example.invalid', 'Admin A', 'admin', 'active', false, null, now(), 'admin_created', 'ready'),

  ('5a110000-0000-4000-8000-00000000001a', '5a100000-0000-4000-8000-000000000002', 'phase5a-manager@example.invalid', 'Choir owner', 'owner', 'active', false, null, now(), 'admin_created', 'ready'),
  ('5a110000-0000-4000-8000-00000000002a', '5a100000-0000-4000-8000-000000000003', 'phase5a-member@example.invalid', 'Member A', 'member', 'active', false, null, now(), 'admin_created', 'ready'),
  ('5a110000-0000-4000-8000-00000000003a', '5a100000-0000-4000-8000-000000000004', 'phase5a-guest@example.invalid', 'Guest A', 'guest', 'active', true, now() + interval '1 day', now(), 'admin_created', 'ready');
insert into public.ensembles (id, name, short_name, status, sort_order) values
  ('5ae00000-0000-4000-8000-00000000000a', 'Phase 5A Ensemble A', 'A', 'active', 10),
  ('5ae00000-0000-4000-8000-00000000000b', 'Phase 5A Ensemble B', 'B', 'active', 10);
insert into public.ensemble_memberships (organization_membership_id, ensemble_id
) values
  ('5a110000-0000-4000-8000-00000000002a', '5ae00000-0000-4000-8000-00000000000a'),
  ('5a110000-0000-4000-8000-00000000003a', '5ae00000-0000-4000-8000-00000000000a');
insert into public.pieces (id, title, slug, category, is_visible) values
  ('5a200000-0000-4000-8000-00000000000a', 'Piece A', 'phase5a-piece-a', 'Canons', true),
  ('5a200000-0000-4000-8000-00000000000b', 'Piece B', 'phase5a-piece-b', 'Canons', true);
insert into public.ensemble_pieces (ensemble_id, piece_id, status, sort_order
) values
  ('5ae00000-0000-4000-8000-00000000000a', '5a200000-0000-4000-8000-00000000000a', 'active', 10),
  ('5ae00000-0000-4000-8000-00000000000b', '5a200000-0000-4000-8000-00000000000b', 'active', 10);
insert into public.projects (id, title, slug, is_published) values
  ('5a210000-0000-4000-8000-00000000000a', 'Project A', 'phase5a-project-a', true);
insert into public.project_ensembles (project_id, ensemble_id) values
  ('5a210000-0000-4000-8000-00000000000a', '5ae00000-0000-4000-8000-00000000000a');
insert into public.project_pieces (project_id, piece_id) values
  ('5a210000-0000-4000-8000-00000000000a', '5a200000-0000-4000-8000-00000000000a');

do $$
declare
  managed_key text := '00000000-0000-0000-0000-000000000001/pieces/5a200000-0000-4000-8000-00000000000a/files/5a300000-0000-4000-8000-00000000000a/5a400000-0000-4000-8000-00000000000a-score.pdf';
  legacy_key text := 'pieces/phase5a-piece-a/pdf/1700000000000-5a400000-0000-4000-8000-00000000001a-legacy.pdf';
  probe record;
begin
  if private.classify_private_storage_object_name('choir-files', managed_key, 'piece_file') <> 'managed'
     or private.storage_object_resource_id('choir-files', managed_key, 'piece_file') <> '5a300000-0000-4000-8000-00000000000a'
     or private.storage_object_parent_resource_id('choir-files', managed_key, 'piece_file') <> '5a200000-0000-4000-8000-00000000000a' then
    raise exception '5A-KEY: managed key parse failed';
  end if;
  if private.classify_private_storage_object_name('choir-files', legacy_key, 'piece_file') <> 'legacy' then
    raise exception '5A-KEY: legacy parse failed';
  end if;
  if private.classify_private_storage_object_name(
       'choir-files',
       '00000000-0000-0000-0000-000000000001/pieces/not-a-uuid/files/nope/file.pdf',
       'piece_file'
     ) <> 'malformed' then
    raise exception '5A-KEY: malformed prefix attempt was accepted';
  end if;

  for probe in
    select * from (values
      ('choir-files', '00000000-0000-0000-0000-000000000001/pieces/5a200000-0000-4000-8000-00000000000a/reference-recordings/5a300000-0000-4000-8000-00000000000a/5a400000-0000-4000-8000-00000000000a-reference.mp3', 'piece_reference_recording'),
      ('choir-files', '00000000-0000-0000-0000-000000000001/learning-resources/5a300000-0000-4000-8000-00000000000a/pdf/5a400000-0000-4000-8000-00000000000a-resource.pdf', 'learning_resource_pdf'),
      ('choir-files', '00000000-0000-0000-0000-000000000001/learning-resources/5a300000-0000-4000-8000-00000000000a/musicxml/5a400000-0000-4000-8000-00000000000a-resource.musicxml', 'learning_resource_musicxml'),
      ('choir-files', '00000000-0000-0000-0000-000000000001/learning-resources/5a300000-0000-4000-8000-00000000000a/audio/5a400000-0000-4000-8000-00000000000a-resource.mp3', 'learning_resource_audio'),
      ('concert-recordings', '00000000-0000-0000-0000-000000000001/concert-recordings/5a300000-0000-4000-8000-00000000000a/5a400000-0000-4000-8000-00000000000a-concert.mp3', 'concert_recording')
    ) as domains(bucket_id, object_name, resource_kind)
  loop
    if private.classify_private_storage_object_name(
      probe.bucket_id,
      probe.object_name,
      probe.resource_kind
    ) <> 'managed' then
      raise exception '5A-KEY: SQL classifier rejected canonical % key', probe.resource_kind;
    end if;
  end loop;
end;
$$;

do $$
begin
  begin
    insert into private.storage_object_bindings (
      bucket_id, object_name, resource_kind,
      reservation_token, reserved_by, state, expires_at
    ) values (
      'choir-files',
      '00000000-0000-0000-0000-000000000777/pieces/5a200000-0000-4000-8000-00000000000b/files/5a300000-0000-4000-8000-000000000098/5a400000-0000-4000-8000-000000000098-mismatch.pdf',
      'piece_file',
      '5a500000-0000-4000-8000-000000000098',
      '5a100000-0000-4000-8000-000000000001',
      'reserved',
      now() + interval '1 hour'
    );
    raise exception '5A-BINDING: a foreign prefix was accepted';
  exception when check_violation then null;
  end;
end;
$$;

select pg_catalog.set_config('request.jwt.claim.sub', '5a100000-0000-4000-8000-000000000001', true);
insert into private.storage_object_bindings (
  bucket_id, object_name, resource_kind,
  reservation_token, reserved_by, state, expires_at
) values
  ('choir-files', '00000000-0000-0000-0000-000000000001/pieces/5a200000-0000-4000-8000-00000000000a/files/5a300000-0000-4000-8000-00000000000a/5a400000-0000-4000-8000-00000000000a-score.pdf', 'piece_file', '5a500000-0000-4000-8000-00000000000a', '5a100000-0000-4000-8000-000000000001', 'reserved', now() + interval '1 hour'),
  ('choir-files', '00000000-0000-0000-0000-000000000001/pieces/5a200000-0000-4000-8000-00000000000b/files/5a300000-0000-4000-8000-00000000000b/5a400000-0000-4000-8000-00000000000b-score.pdf', 'piece_file', '5a500000-0000-4000-8000-00000000000b', '5a100000-0000-4000-8000-000000000001', 'reserved', now() + interval '1 hour'),
  ('choir-files', 'pieces/phase5a-piece-a/pdf/1700000000000-5a400000-0000-4000-8000-00000000001a-legacy.pdf', 'piece_file', '5a500000-0000-4000-8000-00000000001a', '5a100000-0000-4000-8000-000000000001', 'reserved', now() + interval '1 hour');
insert into storage.objects (id, bucket_id, name, metadata) values (
  '5a600000-0000-4000-8000-00000000000a', 'choir-files',
  '00000000-0000-0000-0000-000000000001/pieces/5a200000-0000-4000-8000-00000000000a/files/5a300000-0000-4000-8000-00000000000a/5a400000-0000-4000-8000-00000000000a-score.pdf',
  '{"mimetype":"application/pdf","size":12345}'
);
insert into public.piece_files (
  id, piece_id, file_type, title, storage_path, is_sheet_music
) values (
  '5a300000-0000-4000-8000-00000000000a',
  '5a200000-0000-4000-8000-00000000000a', 'pdf', 'Exact match',
  '00000000-0000-0000-0000-000000000001/pieces/5a200000-0000-4000-8000-00000000000a/files/5a300000-0000-4000-8000-00000000000a/5a400000-0000-4000-8000-00000000000a-score.pdf',
  true
);
select public.finalize_storage_object_upload('choir-files',
  '00000000-0000-0000-0000-000000000001/pieces/5a200000-0000-4000-8000-00000000000a/files/5a300000-0000-4000-8000-00000000000a/5a400000-0000-4000-8000-00000000000a-score.pdf',
  'piece_file', '5a300000-0000-4000-8000-00000000000a', '5a500000-0000-4000-8000-00000000000a'
);

do $$
begin
  begin
    insert into public.piece_files (id, piece_id, file_type, title, storage_path) values (
      '5a300000-0000-4000-8000-000000000099',
      '5a200000-0000-4000-8000-00000000000a', 'pdf', 'Wrong parent',
      '00000000-0000-0000-0000-000000000001/pieces/5a200000-0000-4000-8000-00000000000b/files/5a300000-0000-4000-8000-00000000000b/5a400000-0000-4000-8000-00000000000b-score.pdf'
    );
    raise exception '5A-BINDING: wrong parent row was accepted';
  exception when check_violation then null;
  end;
end;
$$;
insert into public.piece_files (id, piece_id, file_type, title, storage_path) values (
  '5a300000-0000-4000-8000-00000000001a',
  '5a200000-0000-4000-8000-00000000000a', 'pdf', 'Legacy accepted',
  'pieces/phase5a-piece-a/pdf/1700000000000-5a400000-0000-4000-8000-00000000001a-legacy.pdf'
);
do $$
begin
  if not exists (
    select 1 from private.storage_object_bindings
    where resource_id = '5a300000-0000-4000-8000-00000000000a'
      and state = 'finalized' and object_size_bytes = 12345
  ) then raise exception '5A-BINDING: exact binding or byte size missing'; end if;
  if not exists (
    select 1 from private.storage_object_bindings
    where resource_id = '5a300000-0000-4000-8000-00000000001a' and state = 'claimed'
  ) then raise exception '5A-BINDING: legacy row was rejected'; end if;
end;
$$;

-- Emulate the row importer. Finalized bytes are mandatory even when user
-- triggers do not run. Fail on any check other than the intended one.
alter table private.storage_object_bindings disable trigger user;
do $size$
declare failed_constraint text;
begin
  begin
    update private.storage_object_bindings set object_size_bytes = null
    where resource_id = '5a300000-0000-4000-8000-00000000000a' and state = 'finalized';
    raise exception '5A-SIZE: finalized file accepted a missing byte count';
  exception when check_violation then
    get stacked diagnostics failed_constraint = constraint_name;
    if failed_constraint is distinct from 'storage_bindings_finalized_size_check' then raise; end if;
  end;
end;
$size$;
alter table private.storage_object_bindings enable trigger user;

do $$
declare visible_count integer;
begin
  perform pg_catalog.set_config('request.jwt.claim.sub', '5a100000-0000-4000-8000-000000000003', true);
  execute 'set local role authenticated';
  select count(*) into visible_count from storage.objects where id = '5a600000-0000-4000-8000-00000000000a';
  if visible_count <> 1 then raise exception '5A-ROLE: member read changed'; end if;
  if private.has_org_capability('content_management') then
    raise exception '5A-ROLE: member gained management';
  end if;
  execute 'reset role';
  perform pg_catalog.set_config('request.jwt.claim.sub', '5a100000-0000-4000-8000-000000000004', true);
  execute 'set local role authenticated';
  select count(*) into visible_count from storage.objects where id = '5a600000-0000-4000-8000-00000000000a';
  if visible_count <> 1 then raise exception '5A-ROLE: eligible guest read changed'; end if;
  execute 'reset role';
exception when others then execute 'reset role'; raise;
end;
$$;

select 'PHASE5A_STORAGE|PASS|key-classification managed/legacy/malformed';
select 'PHASE5A_STORAGE|PASS|binding-consistency match/mismatch/legacy';
select 'PHASE5A_STORAGE|PASS|finalized byte count required';
select 'PHASE5A_STORAGE|PASS|finalized size and member and guest read checks';
select 'PHASE5A_STORAGE|ROLLBACK|all fixtures are transaction-local';

rollback;
