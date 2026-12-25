-- Bulk Playback Import authorization, semantics, idempotency, and rollback.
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
  ('9b100000-0000-4000-8000-000000000001', 'bulk-owner@example.invalid',
   'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('9b100000-0000-4000-8000-000000000002', 'bulk-member@example.invalid',
   'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('9b100000-0000-4000-8000-000000000003', 'bulk-b-owner@example.invalid',
   'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now());
insert into public.organization_memberships (
  id, user_id, email_normalized, display_name, role, status,
  onboarding_method, account_setup_status, approved_at
) values
  ('9b200000-0000-4000-8000-000000000001', '9b100000-0000-4000-8000-000000000001', 'bulk-owner@example.invalid', 'Owner', 'owner', 'active', 'admin_created', 'ready', now()),
  ('9b200000-0000-4000-8000-000000000002', '9b100000-0000-4000-8000-000000000002', 'bulk-member@example.invalid', 'Member', 'member', 'active', 'admin_created', 'ready', now()),
  ('9b200000-0000-4000-8000-000000000003', '9b100000-0000-4000-8000-000000000003', 'bulk-b-owner@example.invalid', 'B Owner', 'owner', 'active', 'admin_created', 'ready', now());
insert into public.ensembles (id, name, status, sort_order) values
  ('9b300000-0000-4000-8000-000000000001', 'Custom choir', 'active', 10),
  ('9b300000-0000-4000-8000-000000000002', 'Foreign choir', 'active', 10);
insert into public.voice_groups (
  id, ensemble_id, name, short_name, sort_order, is_active
) values
  ('9b400000-0000-4000-8000-000000000001', '9b300000-0000-4000-8000-000000000001', 'Upper Voices', 'UV', 10, true),
  ('9b400000-0000-4000-8000-000000000002', '9b300000-0000-4000-8000-000000000001', 'Lower Voices', 'LV', 20, true),
  ('9b400000-0000-4000-8000-000000000003', '9b300000-0000-4000-8000-000000000002', 'Foreign Voice', 'FV', 10, true);
insert into public.ensemble_memberships (
  id, organization_membership_id, ensemble_id, voice_group_id
) values (
  '9b500000-0000-4000-8000-000000000001',
  '9b200000-0000-4000-8000-000000000002',
  '9b300000-0000-4000-8000-000000000001',
  '9b400000-0000-4000-8000-000000000001'
);
insert into public.pieces (id, title, slug, status, is_visible) values
  ('9b600000-0000-4000-8000-000000000001', 'Bulk piece', 'bulk-piece', 'in_progress', true),
  ('9b600000-0000-4000-8000-000000000002', 'Foreign piece', 'foreign-bulk-piece', 'in_progress', true);
insert into public.ensemble_pieces (
  id, ensemble_id, piece_id, status, sort_order
) values
  ('9b700000-0000-4000-8000-000000000001', '9b300000-0000-4000-8000-000000000001', '9b600000-0000-4000-8000-000000000001', 'active', 10),
  ('9b700000-0000-4000-8000-000000000002', '9b300000-0000-4000-8000-000000000002', '9b600000-0000-4000-8000-000000000002', 'active', 10);

select pg_catalog.set_config('request.jwt.claims', '{"sub":"9b100000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;

select public.reserve_storage_object_upload('choir-files','00000000-0000-0000-0000-000000000001/pieces/9b600000-0000-4000-8000-000000000001/files/9b800000-0000-4000-8000-000000000001/9b900000-0000-4000-8000-000000000001-piece-upper.mp3','piece_file',1000);
select public.reserve_storage_object_upload('choir-files','00000000-0000-0000-0000-000000000001/pieces/9b600000-0000-4000-8000-000000000001/files/9b800000-0000-4000-8000-000000000002/9b900000-0000-4000-8000-000000000002-piece-lower.mp3','piece_file',1000);

select public.import_bulk_playback_set(
  '9b600000-0000-4000-8000-000000000001',
  '9b300000-0000-4000-8000-000000000001',
  'traditional', 'Traditional custom voices',
  '9ba00000-0000-4000-8000-000000000001',
  jsonb_build_array(
    jsonb_build_object('piece_file_id','9b800000-0000-4000-8000-000000000001','role','voice','voice_group_id','9b400000-0000-4000-8000-000000000001','duration_seconds',120.000,'original_filename','piece_upper.mp3','title','Upper Voices','storage_path','00000000-0000-0000-0000-000000000001/pieces/9b600000-0000-4000-8000-000000000001/files/9b800000-0000-4000-8000-000000000001/9b900000-0000-4000-8000-000000000001-piece-upper.mp3'),
    jsonb_build_object('piece_file_id','9b800000-0000-4000-8000-000000000002','role','voice','voice_group_id','9b400000-0000-4000-8000-000000000002','duration_seconds',119.900,'original_filename','piece_lower.mp3','title','Lower Voices','storage_path','00000000-0000-0000-0000-000000000001/pieces/9b600000-0000-4000-8000-000000000001/files/9b800000-0000-4000-8000-000000000002/9b900000-0000-4000-8000-000000000002-piece-lower.mp3')
  ), null,
  jsonb_build_object(
    'playback_order_string','1,2',
    'entries',jsonb_build_array(
      jsonb_build_object('play_index',1,'internal_measure',1,'external_measure','1','occurrence',1,'start_seconds',0,'end_seconds',4,'duration_seconds',4,'needs_review',false),
      jsonb_build_object('play_index',2,'internal_measure',2,'external_measure','2','occurrence',1,'start_seconds',4,'end_seconds',8,'duration_seconds',4,'needs_review',false)
    )
  )
);

do $$ begin
  if (select count(*) from public.playback_sets where idempotency_key = '9ba00000-0000-4000-8000-000000000001') <> 1
     or (select mode from public.playback_sets where idempotency_key = '9ba00000-0000-4000-8000-000000000001') <> 'traditional'
     or (select synchronization_status from public.playback_sets where idempotency_key = '9ba00000-0000-4000-8000-000000000001') <> 'unverified'
     or (select count(*) from public.playback_tracks where playback_set_id = (select id from public.playback_sets where idempotency_key = '9ba00000-0000-4000-8000-000000000001')) <> 2
     or (select count(*) from public.ensemble_piece_file_audiences where piece_file_id in ('9b800000-0000-4000-8000-000000000001','9b800000-0000-4000-8000-000000000002')) <> 2
     or (select count(*) from public.measure_time_maps where id = (select measure_map_id from public.playback_sets where idempotency_key = '9ba00000-0000-4000-8000-000000000001')) <> 1 then
    raise exception 'traditional import semantics failed';
  end if;
end $$;
select 'BULK_PLAYBACK|PASS|traditional_shared_map';

-- A response-lost retry can use fresh upload reservations while the reviewed
-- semantic payload remains identical. It returns the existing canonical set.
select public.reserve_storage_object_upload('choir-files','00000000-0000-0000-0000-000000000001/pieces/9b600000-0000-4000-8000-000000000001/files/9b800000-0000-4000-8000-000000000020/9b900000-0000-4000-8000-000000000020-piece-upper.mp3','piece_file',1000);
select public.reserve_storage_object_upload('choir-files','00000000-0000-0000-0000-000000000001/pieces/9b600000-0000-4000-8000-000000000001/files/9b800000-0000-4000-8000-000000000021/9b900000-0000-4000-8000-000000000021-piece-lower.mp3','piece_file',1000);
select public.import_bulk_playback_set('9b600000-0000-4000-8000-000000000001','9b300000-0000-4000-8000-000000000001','traditional','Traditional custom voices','9ba00000-0000-4000-8000-000000000001',
  jsonb_build_array(
    jsonb_build_object('piece_file_id','9b800000-0000-4000-8000-000000000020','role','voice','voice_group_id','9b400000-0000-4000-8000-000000000001','duration_seconds',120.000,'original_filename','piece_upper.mp3','title','Upper Voices','storage_path','00000000-0000-0000-0000-000000000001/pieces/9b600000-0000-4000-8000-000000000001/files/9b800000-0000-4000-8000-000000000020/9b900000-0000-4000-8000-000000000020-piece-upper.mp3'),
    jsonb_build_object('piece_file_id','9b800000-0000-4000-8000-000000000021','role','voice','voice_group_id','9b400000-0000-4000-8000-000000000002','duration_seconds',119.900,'original_filename','piece_lower.mp3','title','Lower Voices','storage_path','00000000-0000-0000-0000-000000000001/pieces/9b600000-0000-4000-8000-000000000001/files/9b800000-0000-4000-8000-000000000021/9b900000-0000-4000-8000-000000000021-piece-lower.mp3')
  ), null,
  jsonb_build_object(
    'playback_order_string','1,2',
    'entries',jsonb_build_array(
      jsonb_build_object('play_index',1,'internal_measure',1,'external_measure','1','occurrence',1,'start_seconds',0,'end_seconds',4,'duration_seconds',4,'needs_review',false),
      jsonb_build_object('play_index',2,'internal_measure',2,'external_measure','2','occurrence',1,'start_seconds',4,'end_seconds',8,'duration_seconds',4,'needs_review',false)
    )
  )
);
do $$ begin
  if (select count(*) from public.playback_sets where idempotency_key = '9ba00000-0000-4000-8000-000000000001') <> 1
     or (select count(*) from public.piece_files where id in ('9b800000-0000-4000-8000-000000000001','9b800000-0000-4000-8000-000000000002')) <> 2
     or exists (select 1 from public.piece_files where id in ('9b800000-0000-4000-8000-000000000020','9b800000-0000-4000-8000-000000000021')) then
    raise exception 'idempotent retry duplicated canonical records';
  end if;
end $$;
select 'BULK_PLAYBACK|PASS|idempotent_retry';

-- Mixer-ready with an explicit accompaniment.
select public.reserve_storage_object_upload('choir-files','00000000-0000-0000-0000-000000000001/pieces/9b600000-0000-4000-8000-000000000001/files/9b800000-0000-4000-8000-000000000003/9b900000-0000-4000-8000-000000000003-upper.wav','piece_file',1000);
select public.reserve_storage_object_upload('choir-files','00000000-0000-0000-0000-000000000001/pieces/9b600000-0000-4000-8000-000000000001/files/9b800000-0000-4000-8000-000000000004/9b900000-0000-4000-8000-000000000004-lower.wav','piece_file',1000);
select public.reserve_storage_object_upload('choir-files','00000000-0000-0000-0000-000000000001/pieces/9b600000-0000-4000-8000-000000000001/files/9b800000-0000-4000-8000-000000000005/9b900000-0000-4000-8000-000000000005-piano.wav','piece_file',1000);
select public.import_bulk_playback_set('9b600000-0000-4000-8000-000000000001','9b300000-0000-4000-8000-000000000001','mixer_ready','Mixer set','9ba00000-0000-4000-8000-000000000002',
  jsonb_build_array(
    jsonb_build_object('piece_file_id','9b800000-0000-4000-8000-000000000003','role','voice','voice_group_id','9b400000-0000-4000-8000-000000000001','duration_seconds',220.120,'original_filename','upper.wav','title','Upper','storage_path','00000000-0000-0000-0000-000000000001/pieces/9b600000-0000-4000-8000-000000000001/files/9b800000-0000-4000-8000-000000000003/9b900000-0000-4000-8000-000000000003-upper.wav'),
    jsonb_build_object('piece_file_id','9b800000-0000-4000-8000-000000000004','role','voice','voice_group_id','9b400000-0000-4000-8000-000000000002','duration_seconds',220.118,'original_filename','lower.wav','title','Lower','storage_path','00000000-0000-0000-0000-000000000001/pieces/9b600000-0000-4000-8000-000000000001/files/9b800000-0000-4000-8000-000000000004/9b900000-0000-4000-8000-000000000004-lower.wav'),
    jsonb_build_object('piece_file_id','9b800000-0000-4000-8000-000000000005','role','accompaniment','voice_group_id',null,'duration_seconds',220.121,'original_filename','piano.wav','title','Piano','storage_path','00000000-0000-0000-0000-000000000001/pieces/9b600000-0000-4000-8000-000000000001/files/9b800000-0000-4000-8000-000000000005/9b900000-0000-4000-8000-000000000005-piano.wav')
  ), null, null
);
do $$ begin
  if (select synchronization_status from public.playback_sets where idempotency_key = '9ba00000-0000-4000-8000-000000000002') <> 'duration_validated'
     or (select count(*) from public.playback_tracks where role = 'accompaniment' and voice_group_id is null and playback_set_id = (select id from public.playback_sets where idempotency_key = '9ba00000-0000-4000-8000-000000000002')) <> 1
     or (select count(*) from public.ensemble_piece_file_audiences where piece_file_id in ('9b800000-0000-4000-8000-000000000003','9b800000-0000-4000-8000-000000000004','9b800000-0000-4000-8000-000000000005')) <> 3
     or (select count(*) from public.ensemble_piece_file_audiences where piece_file_id in ('9b800000-0000-4000-8000-000000000003','9b800000-0000-4000-8000-000000000004','9b800000-0000-4000-8000-000000000005') and ensemble_id = '9b300000-0000-4000-8000-000000000001' and audience_scope = 'all') <> 3 then
    raise exception 'mixer-ready semantics failed';
  end if;
end $$;
select 'BULK_PLAYBACK|PASS|mixer_ready_roles_and_ensemble_audiences';

-- A-cappella is valid: voices are required but accompaniment is optional.
select public.reserve_storage_object_upload('choir-files','00000000-0000-0000-0000-000000000001/pieces/9b600000-0000-4000-8000-000000000001/files/9b800000-0000-4000-8000-000000000006/9b900000-0000-4000-8000-000000000006-upper.ogg','piece_file',1000);
select public.reserve_storage_object_upload('choir-files','00000000-0000-0000-0000-000000000001/pieces/9b600000-0000-4000-8000-000000000001/files/9b800000-0000-4000-8000-000000000007/9b900000-0000-4000-8000-000000000007-lower.ogg','piece_file',1000);
select public.import_bulk_playback_set('9b600000-0000-4000-8000-000000000001','9b300000-0000-4000-8000-000000000001','mixer_ready','A cappella','9ba00000-0000-4000-8000-000000000003',
  jsonb_build_array(
    jsonb_build_object('piece_file_id','9b800000-0000-4000-8000-000000000006','role','voice','voice_group_id','9b400000-0000-4000-8000-000000000001','duration_seconds',180,'original_filename','upper.ogg','title','Upper','storage_path','00000000-0000-0000-0000-000000000001/pieces/9b600000-0000-4000-8000-000000000001/files/9b800000-0000-4000-8000-000000000006/9b900000-0000-4000-8000-000000000006-upper.ogg'),
    jsonb_build_object('piece_file_id','9b800000-0000-4000-8000-000000000007','role','voice','voice_group_id','9b400000-0000-4000-8000-000000000002','duration_seconds',180.05,'original_filename','lower.ogg','title','Lower','storage_path','00000000-0000-0000-0000-000000000001/pieces/9b600000-0000-4000-8000-000000000001/files/9b800000-0000-4000-8000-000000000007/9b900000-0000-4000-8000-000000000007-lower.ogg')
  ), null, null
);
select 'BULK_PLAYBACK|PASS|a_cappella';

-- Unsafe duration mismatch and incompatible timelines fail atomically.
do $$ begin
  begin
    perform public.import_bulk_playback_set('9b600000-0000-4000-8000-000000000001','9b300000-0000-4000-8000-000000000001','mixer_ready','Mismatch','9ba00000-0000-4000-8000-000000000004',
      jsonb_build_array(
        jsonb_build_object('piece_file_id','9b800000-0000-4000-8000-000000000008','role','voice','voice_group_id','9b400000-0000-4000-8000-000000000001','duration_seconds',220,'original_filename','one.wav','title','One','storage_path','00000000-0000-0000-0000-000000000001/pieces/9b600000-0000-4000-8000-000000000001/files/9b800000-0000-4000-8000-000000000008/9b900000-0000-4000-8000-000000000008-one.wav'),
        jsonb_build_object('piece_file_id','9b800000-0000-4000-8000-000000000009','role','voice','voice_group_id','9b400000-0000-4000-8000-000000000002','duration_seconds',197,'original_filename','two.wav','title','Two','storage_path','00000000-0000-0000-0000-000000000001/pieces/9b600000-0000-4000-8000-000000000001/files/9b800000-0000-4000-8000-000000000009/9b900000-0000-4000-8000-000000000009-two.wav')
      ), null, null
    );
    raise exception using errcode = 'ZX001', message = 'duration mismatch succeeded';
  exception when check_violation then null;
  end;
  begin
    perform public.import_bulk_playback_set('9b600000-0000-4000-8000-000000000001','9b300000-0000-4000-8000-000000000001','traditional','Map too long','9ba00000-0000-4000-8000-000000000008',
      jsonb_build_array(
        jsonb_build_object('piece_file_id','9b800000-0000-4000-8000-000000000022','role','voice','voice_group_id','9b400000-0000-4000-8000-000000000001','duration_seconds',5,'original_filename','short.mp3','title','Short','storage_path','00000000-0000-0000-0000-000000000001/pieces/9b600000-0000-4000-8000-000000000001/files/9b800000-0000-4000-8000-000000000022/9b900000-0000-4000-8000-000000000022-short.mp3')
      ), null,
      jsonb_build_object(
        'entries', jsonb_build_array(
          jsonb_build_object('play_index',1,'internal_measure',1,'external_measure','1','occurrence',1,'start_seconds',0,'end_seconds',8,'duration_seconds',8,'needs_review',false)
        )
      )
    );
    raise exception using errcode = 'ZX005', message = 'incompatible Measure Map succeeded';
  exception when check_violation then null;
  end;
  if exists (select 1 from public.playback_sets where idempotency_key in ('9ba00000-0000-4000-8000-000000000004','9ba00000-0000-4000-8000-000000000008')) then
    raise exception 'failed import left canonical residue';
  end if;
end $$;
select 'BULK_PLAYBACK|PASS|invalid_sets_atomic';

-- Multiple mixer tracks may map to the same Voice Group and remain distinct
-- through their own file/track identities and playback titles.
select public.reserve_storage_object_upload('choir-files','00000000-0000-0000-0000-000000000001/pieces/9b600000-0000-4000-8000-000000000001/files/9b800000-0000-4000-8000-000000000010/9b900000-0000-4000-8000-000000000010-soprano-1.mp3','piece_file',1000);
select public.reserve_storage_object_upload('choir-files','00000000-0000-0000-0000-000000000001/pieces/9b600000-0000-4000-8000-000000000001/files/9b800000-0000-4000-8000-000000000011/9b900000-0000-4000-8000-000000000011-soprano-2.mp3','piece_file',1000);
select public.import_bulk_playback_set('9b600000-0000-4000-8000-000000000001','9b300000-0000-4000-8000-000000000001','mixer_ready','Divided Soprano','9ba00000-0000-4000-8000-000000000005',
  jsonb_build_array(
    jsonb_build_object('piece_file_id','9b800000-0000-4000-8000-000000000010','role','voice','voice_group_id','9b400000-0000-4000-8000-000000000001','duration_seconds',120,'original_filename','soprano-1.mp3','title','Soprano 1','storage_path','00000000-0000-0000-0000-000000000001/pieces/9b600000-0000-4000-8000-000000000001/files/9b800000-0000-4000-8000-000000000010/9b900000-0000-4000-8000-000000000010-soprano-1.mp3'),
    jsonb_build_object('piece_file_id','9b800000-0000-4000-8000-000000000011','role','voice','voice_group_id','9b400000-0000-4000-8000-000000000001','duration_seconds',120,'original_filename','soprano-2.mp3','title','Soprano 2','storage_path','00000000-0000-0000-0000-000000000001/pieces/9b600000-0000-4000-8000-000000000001/files/9b800000-0000-4000-8000-000000000011/9b900000-0000-4000-8000-000000000011-soprano-2.mp3')
  ), null, null
);
do $$ begin
  if (select count(*) from public.playback_tracks
      where playback_set_id = (
        select id from public.playback_sets
        where idempotency_key = '9ba00000-0000-4000-8000-000000000005'
      )
        and voice_group_id = '9b400000-0000-4000-8000-000000000001') <> 2
     or (select count(*) from public.piece_files
         where id in ('9b800000-0000-4000-8000-000000000010','9b800000-0000-4000-8000-000000000011')
           and title in ('Soprano 1','Soprano 2')) <> 2 then
    raise exception 'multiple Voice Group tracks were not preserved individually';
  end if;
end $$;
select 'BULK_PLAYBACK|PASS|multiple_voice_tracks_per_group';

-- Cross-ensemble targets and ordinary members cannot import.
do $$ begin
  begin
    perform public.import_bulk_playback_set('9b600000-0000-4000-8000-000000000002','9b300000-0000-4000-8000-000000000001','traditional','Other ensemble','9ba00000-0000-4000-8000-000000000006',
      jsonb_build_array(jsonb_build_object('piece_file_id','9b800000-0000-4000-8000-000000000012','role','voice','voice_group_id','9b400000-0000-4000-8000-000000000001','duration_seconds',120,'original_filename','cross.mp3','title','Cross','storage_path','00000000-0000-0000-0000-000000000001/pieces/9b600000-0000-4000-8000-000000000001/files/9b800000-0000-4000-8000-000000000012/9b900000-0000-4000-8000-000000000012-cross.mp3')),
      null,null
    );
    raise exception using errcode = 'ZX003', message = 'cross-ensemble import succeeded';
  exception when no_data_found then null;
  end;
end $$;
set local role postgres;
select pg_catalog.set_config('request.jwt.claims', '{"sub":"9b100000-0000-4000-8000-000000000002","role":"authenticated"}', true);
set local role authenticated;
do $$ begin
  begin
    perform public.import_bulk_playback_set('9b600000-0000-4000-8000-000000000001','9b300000-0000-4000-8000-000000000001','traditional','Member','9ba00000-0000-4000-8000-000000000007','[]'::jsonb,null,null);
    raise exception using errcode = 'ZX004', message = 'member import succeeded';
  exception when insufficient_privilege then null;
  end;
end $$;
select 'BULK_PLAYBACK|PASS|ensemble_and_member_denied';

-- The all-voice playback release made both traditional tracks available
-- within this ensemble. Restricted PDFs are covered by member_playback_access.
do $$ begin
  if (select count(*) from public.piece_files where id = '9b800000-0000-4000-8000-000000000001') <> 1
     or not exists (select 1 from public.piece_files where id = '9b800000-0000-4000-8000-000000000002')
     or (select count(*) from public.piece_files where id in ('9b800000-0000-4000-8000-000000000003','9b800000-0000-4000-8000-000000000004','9b800000-0000-4000-8000-000000000005')) <> 3
     or (select count(*) from public.playback_tracks where playback_set_id = (select id from public.playback_sets where idempotency_key = '9ba00000-0000-4000-8000-000000000002')) <> 3 then
    raise exception 'member playback visibility failed';
  end if;
end $$;
select 'BULK_PLAYBACK|PASS|member_playback_compatibility';

-- Authorized rollback removes the canonical set and its new files.
set local role postgres;
select pg_catalog.set_config('request.jwt.claims', '{"sub":"9b100000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select public.rollback_bulk_playback_set(
  (select id from public.playback_sets where idempotency_key = '9ba00000-0000-4000-8000-000000000003')
);
do $$ begin
  if exists (select 1 from public.playback_sets where idempotency_key = '9ba00000-0000-4000-8000-000000000003')
     or exists (select 1 from public.piece_files where id in ('9b800000-0000-4000-8000-000000000006','9b800000-0000-4000-8000-000000000007')) then
    raise exception 'rollback left canonical records';
  end if;
end $$;
select 'BULK_PLAYBACK|PASS|rollback_cleanup';

-- A CSV-backed set owns a Measure Map on its first file. Deleting that file
-- must clear only measure_map_id on any referencing set, never the required
-- piece_id column from the composite foreign key.
select public.rollback_bulk_playback_set(
  (select id from public.playback_sets where idempotency_key = '9ba00000-0000-4000-8000-000000000001')
);
do $$ begin
  if exists (select 1 from public.playback_sets where idempotency_key = '9ba00000-0000-4000-8000-000000000001')
     or exists (select 1 from public.piece_files where id in ('9b800000-0000-4000-8000-000000000001','9b800000-0000-4000-8000-000000000002'))
     or exists (select 1 from public.measure_time_maps where audio_file_id = '9b800000-0000-4000-8000-000000000001') then
    raise exception 'CSV-backed rollback left canonical records';
  end if;
end $$;
select 'BULK_PLAYBACK|PASS|rollback_shared_measure_map';

set local role postgres;
do $$ begin
  if pg_catalog.has_function_privilege('anon','public.import_bulk_playback_set(uuid,uuid,text,text,uuid,jsonb,uuid,jsonb)','EXECUTE')
     or pg_catalog.has_function_privilege('service_role','public.import_bulk_playback_set(uuid,uuid,text,text,uuid,jsonb,uuid,jsonb)','EXECUTE')
     or not pg_catalog.has_function_privilege('authenticated','public.import_bulk_playback_set(uuid,uuid,text,text,uuid,jsonb,uuid,jsonb)','EXECUTE')
     or exists (
       select 1 from pg_catalog.pg_auth_members as membership
       where membership.member = 'postgres'::regrole
         and membership.roleid in ('phase3_control_plane_owner'::regrole,'phase3_storage_owner'::regrole)
         and membership.grantor = 'postgres'::regrole
     ) then
    raise exception 'function or temporary role hardening drift';
  end if;
end $$;
select 'BULK_PLAYBACK|PASS|function_hardening';

rollback;
select 'BULK_PLAYBACK|PASS|residue_rollback';
