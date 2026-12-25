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
  if (select max(version) from supabase_migrations.schema_migrations) < '20260821073933' then
    raise exception '5B3-BASELINE: Phase 5B3 reservation guard is not applied locally';
  end if;
end;
$$;

insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('5b310000-0000-4000-8000-000000000001', 'phase5b3-admin-a@example.invalid', '{}', '{}', now(), now()),
  ('5b310000-0000-4000-8000-000000000002', 'phase5b3-admin-2@example.invalid', '{}', '{}', now(), now()),
  ('5b310000-0000-4000-8000-000000000003', 'phase5b3-owner-a@example.invalid', '{}', '{}', now(), now()),
  ('5b310000-0000-4000-8000-000000000004', 'phase5b3-member-a@example.invalid', '{}', '{}', now(), now()),
  ('5b310000-0000-4000-8000-000000000005', 'phase5b3-guest-a@example.invalid', '{}', '{}', now(), now()),
  ('5b310000-0000-4000-8000-000000000006', 'phase5b3-inactive@example.invalid', '{}', '{}', now(), now());
delete from public.organization_memberships where user_id::text like '5b310000-%';
set local session_replication_role = replica;
insert into public.organization_memberships (
  id, user_id, email_normalized, display_name, role, status,
  guest_can_view_sheet_music, guest_access_expires_at,
  approved_at, onboarding_method, account_setup_status
) values
  ('5b311000-0000-4000-8000-00000000001a', '5b310000-0000-4000-8000-000000000001', 'phase5b3-admin-a@example.invalid', 'Admin A', 'admin', 'active', false, null, now(), 'admin_created', 'ready'),
  ('5b311000-0000-4000-8000-00000000002a', '5b310000-0000-4000-8000-000000000002', 'phase5b3-admin-2@example.invalid', 'Other Admin', 'admin', 'active', false, null, now(), 'admin_created', 'ready'),

  ('5b311000-0000-4000-8000-00000000003a', '5b310000-0000-4000-8000-000000000003', 'phase5b3-owner-a@example.invalid', 'Owner A', 'owner', 'active', false, null, now(), 'admin_created', 'ready'),
  ('5b311000-0000-4000-8000-00000000004a', '5b310000-0000-4000-8000-000000000004', 'phase5b3-member-a@example.invalid', 'Member A', 'member', 'active', false, null, now(), 'admin_created', 'ready'),
  ('5b311000-0000-4000-8000-00000000005a', '5b310000-0000-4000-8000-000000000005', 'phase5b3-guest-a@example.invalid', 'Guest A', 'guest', 'active', true, now() + interval '1 day', now(), 'admin_created', 'ready'),
  ('5b311000-0000-4000-8000-00000000006b', '5b310000-0000-4000-8000-000000000006', 'phase5b3-inactive@example.invalid', 'Inactive Admin', 'admin', 'inactive', false, null, now(), 'admin_created', 'ready');
set local session_replication_role = origin;

insert into public.learning_resources (
  id, title, slug, category, resource_type
) values (
  '5b330000-0000-4000-8000-00000000000b',
  'Existing B', 'phase5b3-existing-b', 'Exercises', 'article'
);

create temp table phase5b3_tokens (
  label text primary key,
  reservation_token uuid not null
);

select pg_catalog.set_config('request.jwt.claim.sub', '5b310000-0000-4000-8000-000000000001', true);

-- One preallocated row identity owns three independent object generations.
insert into phase5b3_tokens values
  ('pdf', public.reserve_learning_resource_storage_upload(
    '5b330000-0000-4000-8000-00000000000a',
    'learning_resource_pdf',
    '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-00000000000a/pdf/5b340000-0000-4000-8000-000000000001-score.pdf', 10000000::bigint
  )),
  ('musicxml', public.reserve_learning_resource_storage_upload(
    '5b330000-0000-4000-8000-00000000000a',
    'learning_resource_musicxml',
    '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-00000000000a/musicxml/5b340000-0000-4000-8000-000000000002-score.musicxml', 10000000::bigint
  )),
  ('audio', public.reserve_learning_resource_storage_upload(
    '5b330000-0000-4000-8000-00000000000a',
    'learning_resource_audio',
    '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-00000000000a/audio/5b340000-0000-4000-8000-000000000003-alto.mp3', 10000000::bigint
  ));

do $$
begin
  if not private.can_insert_storage_object(
    'choir-files',
    '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-00000000000a/pdf/5b340000-0000-4000-8000-000000000001-score.pdf'
  ) then
    raise exception '5B3-RLS: exact JWT reservation cannot accept PDF bytes';
  end if;
end;
$$;

insert into storage.objects (id, bucket_id, name, metadata) values
  ('5b360000-0000-4000-8000-000000000001', 'choir-files', '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-00000000000a/pdf/5b340000-0000-4000-8000-000000000001-score.pdf', '{"mimetype":"application/pdf","size":101}'),
  ('5b360000-0000-4000-8000-000000000002', 'choir-files', '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-00000000000a/musicxml/5b340000-0000-4000-8000-000000000002-score.musicxml', '{"mimetype":"application/xml","size":202}'),
  ('5b360000-0000-4000-8000-000000000003', 'choir-files', '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-00000000000a/audio/5b340000-0000-4000-8000-000000000003-alto.mp3', '{"mimetype":"audio/mpeg","size":303}');

insert into public.learning_resources (
  id, title, slug, category, resource_type,
  file_path, musicxml_file_path, audio_file_path
) values (
  '5b330000-0000-4000-8000-00000000000a',
  'Preallocated exercise', 'phase5b3-exercise', 'Exercises', 'musicxml_exercise',
  '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-00000000000a/pdf/5b340000-0000-4000-8000-000000000001-score.pdf',
  '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-00000000000a/musicxml/5b340000-0000-4000-8000-000000000002-score.musicxml',
  '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-00000000000a/audio/5b340000-0000-4000-8000-000000000003-alto.mp3'
);

select public.finalize_storage_object_upload('choir-files',
  '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-00000000000a/pdf/5b340000-0000-4000-8000-000000000001-score.pdf',
  'learning_resource_pdf', '5b330000-0000-4000-8000-00000000000a',
  (select reservation_token from phase5b3_tokens where label = 'pdf')
);
select public.finalize_storage_object_upload('choir-files',
  '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-00000000000a/musicxml/5b340000-0000-4000-8000-000000000002-score.musicxml',
  'learning_resource_musicxml', '5b330000-0000-4000-8000-00000000000a',
  (select reservation_token from phase5b3_tokens where label = 'musicxml')
);
select public.finalize_storage_object_upload('choir-files',
  '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-00000000000a/audio/5b340000-0000-4000-8000-000000000003-alto.mp3',
  'learning_resource_audio', '5b330000-0000-4000-8000-00000000000a',
  (select reservation_token from phase5b3_tokens where label = 'audio')
);

do $$
begin
  if (select count(*) from private.storage_object_bindings
      where resource_id = '5b330000-0000-4000-8000-00000000000a'
        and state = 'finalized'
        and object_size_bytes in (101, 202, 303)) <> 3 then
    raise exception '5B3-SUCCESS: per-slot identity or finalized byte evidence is incomplete';
  end if;
  if not private.has_finalized_storage_binding(
    'choir-files',
    '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-00000000000a/audio/5b340000-0000-4000-8000-000000000003-alto.mp3'
  ) then
    raise exception '5B3-READ: finalized learning audio is not readable';
  end if;
end;
$$;

set local role authenticated;
do $$
begin
  if (select count(*) from storage.objects
      where bucket_id = 'choir-files'
        and name like '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-00000000000a/%') <> 3 then
    raise exception '5B3-READ: authenticated PDF/MusicXML/audio are not all selectable';
  end if;
end;
$$;
reset role;

-- Generic and specialized direct calls cannot create legacy learning keys.
do $$
begin
  begin
    perform public.reserve_storage_object_upload('choir-files',
      'learning/phase5b3-exercise/1700000000000-5b340000-0000-4000-8000-000000000099-pdf-legacy.pdf',
      'learning_resource_pdf', 10000000::bigint
    );
    raise exception '5B3-GENERIC: generic legacy learning reservation succeeded';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.reserve_learning_resource_storage_upload(
      '5b330000-0000-4000-8000-000000000099',
      'learning_resource_pdf',
      'learning/phase5b3-exercise/1700000000000-5b340000-0000-4000-8000-000000000098-pdf-legacy.pdf', 10000000::bigint
    );
    raise exception '5B3-GENERIC: specialized legacy learning reservation succeeded';
  exception when invalid_parameter_value then null;
  end;
end;
$$;

-- Outsider, key, resource and declared slot mismatches.
do $$
begin
  perform pg_catalog.set_config('request.jwt.claim.sub','5b310000-0000-4000-8000-000000000098',true);
  begin
    perform public.reserve_learning_resource_storage_upload(
      '5b330000-0000-4000-8000-000000000091',
      'learning_resource_pdf',
      '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-000000000091/pdf/5b340000-0000-4000-8000-000000000091-manager.pdf', 10000000::bigint
    );
    raise exception '5B3-AUTH: outsider reserved object';
  exception when insufficient_privilege then null;
  end;

  perform pg_catalog.set_config('request.jwt.claim.sub', '5b310000-0000-4000-8000-000000000002', true);
  begin
    perform public.reserve_learning_resource_storage_upload(
      '5b330000-0000-4000-8000-00000000000b',
      'learning_resource_pdf',
      '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-00000000009b/pdf/5b340000-0000-4000-8000-000000000092-resource.pdf', 10000000::bigint
    );
    raise exception '5B3-AUTH: mismatched resource accepted';
  exception when check_violation or invalid_parameter_value then null;
  end;
  begin
    perform public.reserve_learning_resource_storage_upload(
      '5b330000-0000-4000-8000-000000000093',
      'learning_resource_pdf',
      '00000000-0000-0000-0000-000000000777/learning-resources/5b330000-0000-4000-8000-000000000093/pdf/5b340000-0000-4000-8000-000000000093-key.pdf', 10000000::bigint
    );
    raise exception '5B3-AUTH: foreign prefix was accepted';
  exception when check_violation or invalid_parameter_value then null;
  end;
  begin
    perform public.reserve_learning_resource_storage_upload(
      '5b330000-0000-4000-8000-000000000094',
      'learning_resource_audio',
      '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-000000000094/pdf/5b340000-0000-4000-8000-000000000094-slot.mp3', 10000000::bigint
    );
    raise exception '5B3-AUTH: audio declaration accepted a PDF namespace';
  exception when invalid_parameter_value then null;
  end;

  if exists (
    select 1 from private.storage_object_bindings
    where object_name like '%-manager.pdf'
       or object_name like '%-resource.pdf'
       or object_name like '%-key.pdf'
       or object_name like '%-slot.mp3'
  ) then
    raise exception '5B3-AUTH: mismatch created a reservation';
  end if;
end;
$$;

-- The owner can reserve. Members, guests and inactive administrators cannot.
do $$
declare
  allowed_token uuid;
begin
  perform pg_catalog.set_config('request.jwt.claim.sub', '5b310000-0000-4000-8000-000000000003', true);
  allowed_token := public.reserve_learning_resource_storage_upload(
    '5b330000-0000-4000-8000-000000000095',
    'learning_resource_pdf',
    '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-000000000095/pdf/5b340000-0000-4000-8000-000000000095-owner.pdf', 10000000::bigint
  );
  perform public.begin_storage_object_upload_cleanup('choir-files',
    '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-000000000095/pdf/5b340000-0000-4000-8000-000000000095-owner.pdf', allowed_token
  );
  perform public.release_storage_object_upload('choir-files',
    '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-000000000095/pdf/5b340000-0000-4000-8000-000000000095-owner.pdf', allowed_token
  );

  perform pg_catalog.set_config('request.jwt.claim.sub', '5b310000-0000-4000-8000-000000000004', true);
  begin
    perform public.reserve_learning_resource_storage_upload('5b330000-0000-4000-8000-000000000096',
      'learning_resource_pdf',
      '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-000000000096/pdf/5b340000-0000-4000-8000-000000000096-member.pdf', 10000000::bigint
    );
    raise exception '5B3-ROLE: member reserved an upload';
  exception when insufficient_privilege then null;
  end;

  perform pg_catalog.set_config('request.jwt.claim.sub', '5b310000-0000-4000-8000-000000000005', true);
  begin
    perform public.reserve_learning_resource_storage_upload('5b330000-0000-4000-8000-000000000097',
      'learning_resource_pdf',
      '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-000000000097/pdf/5b340000-0000-4000-8000-000000000097-guest.pdf', 10000000::bigint
    );
    raise exception '5B3-ROLE: guest reserved an upload';
  exception when insufficient_privilege then null;
  end;

  perform pg_catalog.set_config('request.jwt.claim.sub', '5b310000-0000-4000-8000-000000000006', true);
  begin
    perform public.reserve_learning_resource_storage_upload('5b330000-0000-4000-8000-000000000098',
      'learning_resource_pdf',
      '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-000000000098/pdf/5b340000-0000-4000-8000-000000000098-inactive.pdf', 10000000::bigint
    );
    raise exception '5B3-AUTH: inactive administrator reserved an upload';
  exception when insufficient_privilege then null;
  end;
end;
$$;

-- Replace PDF and audio together: MusicXML remains authoritative and every
-- changed slot gets a fresh object generation under the same resource UUID.
select pg_catalog.set_config('request.jwt.claim.sub', '5b310000-0000-4000-8000-000000000001', true);
insert into phase5b3_tokens values
  ('pdf-replacement', public.reserve_learning_resource_storage_upload('5b330000-0000-4000-8000-00000000000a',
    'learning_resource_pdf',
    '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-00000000000a/pdf/5b340000-0000-4000-8000-000000000011-score-v2.pdf', 10000000::bigint
  )),
  ('audio-replacement', public.reserve_learning_resource_storage_upload('5b330000-0000-4000-8000-00000000000a',
    'learning_resource_audio',
    '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-00000000000a/audio/5b340000-0000-4000-8000-000000000013-alto-v2.mp3', 10000000::bigint
  ));
insert into storage.objects (id, bucket_id, name, metadata) values
  ('5b360000-0000-4000-8000-000000000011', 'choir-files', '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-00000000000a/pdf/5b340000-0000-4000-8000-000000000011-score-v2.pdf', '{"size":111}'),
  ('5b360000-0000-4000-8000-000000000013', 'choir-files', '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-00000000000a/audio/5b340000-0000-4000-8000-000000000013-alto-v2.mp3', '{"size":313}');
select public.finalize_storage_object_upload('choir-files',
  '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-00000000000a/pdf/5b340000-0000-4000-8000-000000000011-score-v2.pdf',
  'learning_resource_pdf', '5b330000-0000-4000-8000-00000000000a',
  (select reservation_token from phase5b3_tokens where label = 'pdf-replacement')
);
select public.finalize_storage_object_upload('choir-files',
  '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-00000000000a/audio/5b340000-0000-4000-8000-000000000013-alto-v2.mp3',
  'learning_resource_audio', '5b330000-0000-4000-8000-00000000000a',
  (select reservation_token from phase5b3_tokens where label = 'audio-replacement')
);
update public.learning_resources
set file_path = '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-00000000000a/pdf/5b340000-0000-4000-8000-000000000011-score-v2.pdf',
    audio_file_path = '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-00000000000a/audio/5b340000-0000-4000-8000-000000000013-alto-v2.mp3'
where id = '5b330000-0000-4000-8000-00000000000a';

-- Replace MusicXML independently, then remove only that slot.
insert into phase5b3_tokens values (
  'musicxml-replacement', public.reserve_learning_resource_storage_upload('5b330000-0000-4000-8000-00000000000a',
    'learning_resource_musicxml',
    '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-00000000000a/musicxml/5b340000-0000-4000-8000-000000000012-score-v2.musicxml', 10000000::bigint
  )
);
insert into storage.objects (id, bucket_id, name, metadata) values (
  '5b360000-0000-4000-8000-000000000012', 'choir-files',
  '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-00000000000a/musicxml/5b340000-0000-4000-8000-000000000012-score-v2.musicxml', '{"size":212}'
);
select public.finalize_storage_object_upload('choir-files',
  '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-00000000000a/musicxml/5b340000-0000-4000-8000-000000000012-score-v2.musicxml',
  'learning_resource_musicxml', '5b330000-0000-4000-8000-00000000000a',
  (select reservation_token from phase5b3_tokens where label = 'musicxml-replacement')
);
update public.learning_resources
set musicxml_file_path = '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-00000000000a/musicxml/5b340000-0000-4000-8000-000000000012-score-v2.musicxml'
where id = '5b330000-0000-4000-8000-00000000000a';
update public.learning_resources
set musicxml_file_path = null
where id = '5b330000-0000-4000-8000-00000000000a';

-- Historical compatibility is per column: a legacy MusicXML binding can
-- coexist with managed PDF/audio on the same authoritative row.
insert into private.storage_object_bindings (
  bucket_id, object_name, resource_kind, resource_id,
  state, finalized_at, is_legacy, object_size_bytes
) values (
  'choir-files',
  'learning/phase5b3-exercise/1700000000000-5b340000-0000-4000-8000-000000000021-musicxml-legacy.musicxml',
  'learning_resource_musicxml',
  '5b330000-0000-4000-8000-00000000000a',
  'finalized', pg_catalog.clock_timestamp(), true, 221
);
insert into storage.objects (id, bucket_id, name, metadata) values (
  '5b360000-0000-4000-8000-000000000021', 'choir-files',
  'learning/phase5b3-exercise/1700000000000-5b340000-0000-4000-8000-000000000021-musicxml-legacy.musicxml',
  '{"size":221}'
);
update public.learning_resources
set musicxml_file_path = 'learning/phase5b3-exercise/1700000000000-5b340000-0000-4000-8000-000000000021-musicxml-legacy.musicxml'
where id = '5b330000-0000-4000-8000-00000000000a';
do $$
begin
  if not exists (
    select 1 from public.learning_resources
    where id = '5b330000-0000-4000-8000-00000000000a'
      and file_path like '00000000-0000-0000-0000-000000000001/learning-resources/%/pdf/%'
      and musicxml_file_path like 'learning/%'
      and audio_file_path like '00000000-0000-0000-0000-000000000001/learning-resources/%/audio/%'
  ) then
    raise exception '5B3-LEGACY: mixed per-slot row is not supported';
  end if;
end;
$$;
update public.learning_resources
set musicxml_file_path = null
where id = '5b330000-0000-4000-8000-00000000000a';

-- Partial creation failure: PDF bytes arrive, MusicXML fails, and no row is
-- persisted. Both exact reservations close independently.
insert into phase5b3_tokens values
  ('partial-pdf', public.reserve_learning_resource_storage_upload('5b330000-0000-4000-8000-000000000081',
    'learning_resource_pdf',
    '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-000000000081/pdf/5b340000-0000-4000-8000-000000000081-partial.pdf', 10000000::bigint
  )),
  ('partial-musicxml', public.reserve_learning_resource_storage_upload('5b330000-0000-4000-8000-000000000081',
    'learning_resource_musicxml',
    '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-000000000081/musicxml/5b340000-0000-4000-8000-000000000082-partial.musicxml', 10000000::bigint
  ));
insert into storage.objects (id, bucket_id, name, metadata) values (
  '5b360000-0000-4000-8000-000000000081', 'choir-files',
  '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-000000000081/pdf/5b340000-0000-4000-8000-000000000081-partial.pdf', '{"size":81}'
);
select public.begin_storage_object_upload_cleanup('choir-files',
  '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-000000000081/pdf/5b340000-0000-4000-8000-000000000081-partial.pdf',
  (select reservation_token from phase5b3_tokens where label = 'partial-pdf')
);
set local session_replication_role = replica;
delete from storage.objects where id = '5b360000-0000-4000-8000-000000000081';
set local session_replication_role = origin;
select public.release_storage_object_upload('choir-files',
  '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-000000000081/pdf/5b340000-0000-4000-8000-000000000081-partial.pdf',
  (select reservation_token from phase5b3_tokens where label = 'partial-pdf')
);
select public.begin_storage_object_upload_cleanup('choir-files',
  '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-000000000081/musicxml/5b340000-0000-4000-8000-000000000082-partial.musicxml',
  (select reservation_token from phase5b3_tokens where label = 'partial-musicxml')
);
select public.release_storage_object_upload('choir-files',
  '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-000000000081/musicxml/5b340000-0000-4000-8000-000000000082-partial.musicxml',
  (select reservation_token from phase5b3_tokens where label = 'partial-musicxml')
);

-- A DB row cannot attach a reserved slot to a different resource ID.
insert into phase5b3_tokens values (
  'db-mismatch', public.reserve_learning_resource_storage_upload('5b330000-0000-4000-8000-000000000082',
    'learning_resource_pdf',
    '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-000000000082/pdf/5b340000-0000-4000-8000-000000000083-db-mismatch.pdf', 10000000::bigint
  )
);
do $$
begin
  begin
    insert into public.learning_resources (
      id, title, slug, category, resource_type, file_path
    ) values (
      '5b330000-0000-4000-8000-000000000083',
      'Wrong identity', 'phase5b3-wrong-identity', 'Exercises', 'pdf',
      '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-000000000082/pdf/5b340000-0000-4000-8000-000000000083-db-mismatch.pdf'
    );
    raise exception '5B3-FAILURE: mismatched DB resource ID was accepted';
  exception when check_violation or invalid_parameter_value then null;
  end;
end;
$$;
select public.begin_storage_object_upload_cleanup('choir-files',
  '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-000000000082/pdf/5b340000-0000-4000-8000-000000000083-db-mismatch.pdf',
  (select reservation_token from phase5b3_tokens where label = 'db-mismatch')
);
select public.release_storage_object_upload('choir-files',
  '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-000000000082/pdf/5b340000-0000-4000-8000-000000000083-db-mismatch.pdf',
  (select reservation_token from phase5b3_tokens where label = 'db-mismatch')
);

-- One finalized slot plus a failed sibling finalization is compensatable: the
-- row is removed and neither slot remains authoritative.
insert into phase5b3_tokens values
  ('finalize-pdf', public.reserve_learning_resource_storage_upload('5b330000-0000-4000-8000-000000000084',
    'learning_resource_pdf',
    '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-000000000084/pdf/5b340000-0000-4000-8000-000000000084-finalize.pdf', 10000000::bigint
  )),
  ('finalize-audio', public.reserve_learning_resource_storage_upload('5b330000-0000-4000-8000-000000000084',
    'learning_resource_audio',
    '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-000000000084/audio/5b340000-0000-4000-8000-000000000085-finalize.mp3', 10000000::bigint
  ));
insert into storage.objects (id, bucket_id, name, metadata) values (
  '5b360000-0000-4000-8000-000000000084', 'choir-files',
  '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-000000000084/pdf/5b340000-0000-4000-8000-000000000084-finalize.pdf', '{"size":84}'
);
insert into public.learning_resources (
  id, title, slug, category, resource_type, file_path, audio_file_path
) values (
  '5b330000-0000-4000-8000-000000000084',
  'Finalize failure', 'phase5b3-finalize-failure', 'Exercises', 'musicxml_exercise',
  '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-000000000084/pdf/5b340000-0000-4000-8000-000000000084-finalize.pdf',
  '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-000000000084/audio/5b340000-0000-4000-8000-000000000085-finalize.mp3'
);
select public.finalize_storage_object_upload('choir-files',
  '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-000000000084/pdf/5b340000-0000-4000-8000-000000000084-finalize.pdf',
  'learning_resource_pdf', '5b330000-0000-4000-8000-000000000084',
  (select reservation_token from phase5b3_tokens where label = 'finalize-pdf')
);
do $$
begin
  begin
    perform public.finalize_storage_object_upload('choir-files',
      '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-000000000084/audio/5b340000-0000-4000-8000-000000000085-finalize.mp3',
      'learning_resource_audio', '5b330000-0000-4000-8000-000000000084',
      (select reservation_token from phase5b3_tokens where label = 'finalize-audio')
    );
    raise exception '5B3-FAILURE: missing audio bytes finalized';
  exception when check_violation or invalid_parameter_value then null;
  end;
end;
$$;
delete from public.learning_resources
where id = '5b330000-0000-4000-8000-000000000084';
set local session_replication_role = replica;
delete from storage.objects where id = '5b360000-0000-4000-8000-000000000084';
set local session_replication_role = origin;

do $$
begin
  begin
    perform public.reserve_learning_resource_storage_upload('5b330000-0000-4000-8000-00000000000a',
      'learning_resource_pdf',
      '00000000-0000-0000-0000-000000000001/learning-resources/5b330000-0000-4000-8000-00000000000a/pdf/5b340000-0000-4000-8000-000000000011-score-v2.pdf', 10000000::bigint
    );
    raise exception '5B3-RETRY: finalized object key was reservable again';
  exception when unique_violation then null;
  end;

  if not exists (
    select 1 from public.learning_resources
    where id = '5b330000-0000-4000-8000-00000000000a'
      and file_path like '%score-v2.pdf'
      and musicxml_file_path is null
      and audio_file_path like '%alto-v2.mp3'
  ) then
    raise exception '5B3-REPLACEMENT: changed and removed slots are not independent';
  end if;
  if not exists (
    select 1 from private.storage_object_bindings
    where object_name like '%score.pdf' and resource_kind = 'learning_resource_pdf' and state = 'cleanup'
  ) or not exists (
    select 1 from private.storage_object_bindings
    where object_name like '%score-v2.pdf' and resource_kind = 'learning_resource_pdf'
      and state = 'finalized' and object_size_bytes = 111
  ) or not exists (
    select 1 from private.storage_object_bindings
    where object_name like '%score-v2.musicxml' and resource_kind = 'learning_resource_musicxml' and state = 'cleanup'
  ) then
    raise exception '5B3-REPLACEMENT: exact per-slot binding transitions are incomplete';
  end if;
  if exists (
    select 1 from private.storage_object_bindings
    where reserved_by::text like '5b310000-%'
      and object_name like 'learning/%'
      and not is_legacy
  ) then
    raise exception '5B3-LEGACY: a new fixture emitted a legacy key';
  end if;
  if exists (
    select 1 from public.learning_resources
    where id in (
      '5b330000-0000-4000-8000-000000000081',
      '5b330000-0000-4000-8000-000000000083',
      '5b330000-0000-4000-8000-000000000084'
    )
  ) then
    raise exception '5B3-CLEANUP: failed preallocated Learning Resource survived';
  end if;
  if not exists (
    select 1 from private.storage_object_bindings
    where object_name like '%partial.pdf' and state = 'released'
  ) or not exists (
    select 1 from private.storage_object_bindings
    where object_name like '%partial.musicxml' and state = 'released'
  ) or not exists (
    select 1 from private.storage_object_bindings
    where object_name like '%db-mismatch.pdf' and state = 'released'
  ) or not exists (
    select 1 from private.storage_object_bindings
    where object_name like '%finalize.pdf' and state in ('cleanup', 'retired')
  ) or not exists (
    select 1 from private.storage_object_bindings
    where object_name like '%finalize.mp3' and state = 'retired'
  ) then
    raise exception '5B3-CLEANUP: failure bindings are not safely closed or detectable';
  end if;
end;
$$;

select 'PHASE5B3_STORAGE|PASS|PDF MusicXML audio share preallocated resource ID and capture sizes';
select 'PHASE5B3_STORAGE|PASS|generic and specialized legacy learning writes denied';
select 'PHASE5B3_STORAGE|PASS|outsider key resource and slot mismatches denied';
select 'PHASE5B3_STORAGE|PASS|inactive member guest denied; owner admin preserved';
select 'PHASE5B3_STORAGE|PASS|single and multi-slot replacement removal remain independent';
select 'PHASE5B3_STORAGE|PASS|mixed legacy and managed slots remain compatible';
select 'PHASE5B3_STORAGE|PASS|partial upload DB and finalization failures remain exact or detectable';
select 'PHASE5B3_STORAGE|PASS|retry does not overwrite finalized bytes';
select 'PHASE5B3_STORAGE|PASS|persisted PDF MusicXML audio paths remain readable';

rollback;
