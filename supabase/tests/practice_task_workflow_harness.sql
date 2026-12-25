-- Unified practice-task authorization, playback, publication and wrap-up harness.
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
  ('8a100000-0000-4000-8000-000000000001', 'wrap-owner@example.invalid',
   'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('8a100000-0000-4000-8000-000000000002', 'wrap-soprano@example.invalid',
   'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('8a100000-0000-4000-8000-000000000003', 'wrap-alto@example.invalid',
   'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('8a100000-0000-4000-8000-000000000004', 'wrap-b-owner@example.invalid',
   'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now());

insert into public.organization_memberships (
  id, user_id, email_normalized, display_name, role, status,
  onboarding_method, account_setup_status, approved_at
) values
  ('8a200000-0000-4000-8000-000000000001', '8a100000-0000-4000-8000-000000000001', 'wrap-owner@example.invalid', 'Owner', 'owner', 'active', 'admin_created', 'ready', now()),
  ('8a200000-0000-4000-8000-000000000002', '8a100000-0000-4000-8000-000000000002', 'wrap-soprano@example.invalid', 'Soprano', 'member', 'active', 'admin_created', 'ready', now()),
  ('8a200000-0000-4000-8000-000000000003', '8a100000-0000-4000-8000-000000000003', 'wrap-alto@example.invalid', 'Alto', 'member', 'active', 'admin_created', 'ready', now()),
  ('8a200000-0000-4000-8000-000000000004', '8a100000-0000-4000-8000-000000000004', 'wrap-b-owner@example.invalid', 'Former singer', 'member', 'inactive', 'admin_created', 'ready', now());

insert into public.ensembles (id, name, status, sort_order) values
  ('8a300000-0000-4000-8000-000000000001', 'Main choir', 'active', 10),
  ('8a300000-0000-4000-8000-000000000003', 'Other ensemble', 'active', 20),
  ('8a300000-0000-4000-8000-000000000002', 'Foreign choir', 'active', 10);
insert into public.voice_groups (id, ensemble_id, name, sort_order, is_active) values
  ('8a400000-0000-4000-8000-000000000001', '8a300000-0000-4000-8000-000000000001', 'Soprano', 10, true),
  ('8a400000-0000-4000-8000-000000000002', '8a300000-0000-4000-8000-000000000001', 'Alto', 20, true),
  ('8a400000-0000-4000-8000-000000000003', '8a300000-0000-4000-8000-000000000003', 'Other Soprano', 10, true);
insert into public.ensemble_memberships (
  id, organization_membership_id, ensemble_id, voice_group_id
) values
  ('8a500000-0000-4000-8000-000000000001', '8a200000-0000-4000-8000-000000000002', '8a300000-0000-4000-8000-000000000001', '8a400000-0000-4000-8000-000000000001'),
  ('8a500000-0000-4000-8000-000000000002', '8a200000-0000-4000-8000-000000000003', '8a300000-0000-4000-8000-000000000001', '8a400000-0000-4000-8000-000000000002');

insert into public.pieces (id, title, slug, status, is_visible) values
  ('8a600000-0000-4000-8000-000000000001', 'First piece', 'first-piece', 'in_progress', true),
  ('8a600000-0000-4000-8000-000000000002', 'Second piece', 'second-piece', 'in_progress', true),
  ('8a600000-0000-4000-8000-000000000003', 'Foreign piece', 'foreign-piece', 'in_progress', true);
insert into public.ensemble_pieces (id, ensemble_id, piece_id, status, sort_order) values
  ('8a700000-0000-4000-8000-000000000001', '8a300000-0000-4000-8000-000000000001', '8a600000-0000-4000-8000-000000000001', 'active', 10),
  ('8a700000-0000-4000-8000-000000000002', '8a300000-0000-4000-8000-000000000001', '8a600000-0000-4000-8000-000000000002', 'active', 20),
  ('8a700000-0000-4000-8000-000000000003', '8a300000-0000-4000-8000-000000000002', '8a600000-0000-4000-8000-000000000003', 'active', 10);

insert into public.rehearsals (
  id, ensemble_id, starts_at, ends_at, type, planned_notes
) values
  ('8a800000-0000-4000-8000-000000000001', '8a300000-0000-4000-8000-000000000001', now() - interval '3 hours', now() - interval '1 hour', 'regular', 'Preloaded rehearsal note'),
  ('8a800000-0000-4000-8000-000000000002', '8a300000-0000-4000-8000-000000000001', now() + interval '7 days', now() + interval '7 days 2 hours', 'regular', null),
  ('8a800000-0000-4000-8000-000000000004', '8a300000-0000-4000-8000-000000000003', now() + interval '8 days', now() + interval '8 days 2 hours', 'regular', null),
  ('8a800000-0000-4000-8000-000000000003', '8a300000-0000-4000-8000-000000000002', now() - interval '3 hours', now() - interval '1 hour', 'regular', null);
insert into public.rehearsal_pieces (rehearsal_id, piece_id, planned, actually_rehearsed, sort_order
) values
  ('8a800000-0000-4000-8000-000000000001', '8a600000-0000-4000-8000-000000000001', true, false, 10);

select pg_catalog.set_config('request.jwt.claims', '{"sub":"8a100000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
reset role;
-- The same Piece belongs to two Ensembles; Assignment ranges stay exact.
insert into public.ensemble_pieces(id,ensemble_id,piece_id,status)
values ('8a700000-0000-4000-8000-000000000099',
 '8a300000-0000-4000-8000-000000000003','8a600000-0000-4000-8000-000000000001','active');
-- Storage is outside this metadata authorization harness.
set local session_replication_role = replica;
insert into public.piece_files(id,piece_id,file_type,title,storage_path)
select ('8ab00000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid,'8a600000-0000-4000-8000-000000000001',
  'audio','Recording ' || n,'practice-task-fixture-' || n || '.mp3'  from generate_series(1,2) n;
set local session_replication_role = origin;
insert into public.ensemble_piece_file_audiences(ensemble_id,ensemble_piece_id,piece_id,piece_file_id,audience_scope)
select '8a300000-0000-4000-8000-000000000001',
 '8a700000-0000-4000-8000-000000000001','8a600000-0000-4000-8000-000000000001',
 ('8ab00000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid,'all'  from generate_series(1,2) n;
insert into public.measure_time_maps(id,piece_id,audio_file_id)
select ('8ac00000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid,'8a600000-0000-4000-8000-000000000001',
  ('8ab00000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid  from generate_series(1,2) n;
insert into public.measure_time_map_entries(map_id,play_index,internal_measure,occurrence,start_seconds,end_seconds,duration_seconds)
select ('8ac00000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid,
  bar,bar,1,(bar-1)*n*2,bar*n*2,n*2  from generate_series(1,2) n cross join generate_series(1,8) bar;
insert into public.playback_sets(id,piece_id,ensemble_id,mode,name,synchronization_status,idempotency_key,import_fingerprint)
values ('8ad00000-0000-4000-8000-000000000001',
  '8a600000-0000-4000-8000-000000000001','8a300000-0000-4000-8000-000000000001','traditional','Traditional set','unverified',gen_random_uuid(),repeat('a',64));
insert into public.playback_tracks(piece_id,ensemble_id,playback_set_id,piece_file_id,role,voice_group_id,duration_seconds,original_filename,position)
select '8a600000-0000-4000-8000-000000000001',
  '8a300000-0000-4000-8000-000000000001','8ad00000-0000-4000-8000-000000000001',
  ('8ab00000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid,'voice',
  ('8a400000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid,60,'track-' || n || '.mp3',n  from generate_series(1,2) n;
set local role authenticated;
do $$ declare task jsonb; task_id uuid; section_id uuid; begin
  task := '{"title":"All recordings","pieceId":"8a600000-0000-4000-8000-000000000001","audienceScope":"selected","voiceGroupIds":["8a400000-0000-4000-8000-000000000001"],"rangeMode":"new","range":{"startMeasure":2,"endMeasure":4,"playbackSetId":"8ad00000-0000-4000-8000-000000000001"}}';
  task_id := public.save_practice_task('8a300000-0000-4000-8000-000000000001',task);
  select practice_section_id into section_id from public.practice_assignments where id=task_id;
  if not exists(select 1 from public.practice_sections s where s.id=section_id and s.audio_file_id is null and s.playback_set_id='8ad00000-0000-4000-8000-000000000001') then raise exception 'Traditional set not attached'; end if;
  perform set_config('practice_task_test.section',section_id::text,true);
  begin
    perform public.save_practice_task('8a300000-0000-4000-8000-000000000001',jsonb_set(task,'{range,endMeasure}','90'));
    raise exception 'Unmapped playback range accepted';
  exception when check_violation then null; end;
  task := jsonb_set(task,'{range}', '{"startMeasure":2,"endMeasure":4,"audioFileId":"8ab00000-0000-4000-8000-000000000002"}');
  perform public.save_practice_task('8a300000-0000-4000-8000-000000000001',task);
  task := task || jsonb_build_object('id',task_id,'pieceId','8a600000-0000-4000-8000-000000000002','range',jsonb_build_object('startMeasure',1,'endMeasure',2));
  perform public.save_practice_task('8a300000-0000-4000-8000-000000000001',task);
  if exists(select 1 from public.practice_sections where id=section_id) then raise exception 'Old Piece internal range retained'; end if;
end $$;
reset role;
update public.ensemble_pieces set status='archived' where id='8a700000-0000-4000-8000-000000000099';
update public.ensemble_pieces set status='active' where id='8a700000-0000-4000-8000-000000000099';
do $$ begin
 if exists(select 1 from public.ensemble_practice_section_audiences a join public.practice_sections s on s.id=a.practice_section_id
   where s.created_for_assignment_id is not null and a.ensemble_id='8a300000-0000-4000-8000-000000000003') then
   raise exception 'Repertoire activation spread an assignment range'; end if;
end $$;
select set_config('request.jwt.claims','{"sub":"8a100000-0000-4000-8000-000000000002","role":"authenticated"}',true);
set local role authenticated;
do $$ begin
  if not exists(select 1 from public.practice_sections where created_for_assignment_id is not null) then raise exception 'Recipient cannot read internal range'; end if;
end $$;
reset role;
select set_config('request.jwt.claims','{"sub":"8a100000-0000-4000-8000-000000000003","role":"authenticated"}',true);
set local role authenticated;
do $$ begin
  if exists(select 1 from public.practice_sections where created_for_assignment_id is not null) then raise exception 'Wrong voice can read internal range'; end if;
end $$;
reset role;
select set_config('request.jwt.claims','{"sub":"8a100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
set local role authenticated;
do $$
declare task_id uuid; range_id uuid; second_id uuid; task jsonb;
begin
  task := '{"title":"Task only","audienceScope":"all","voiceGroupIds":[],"rangeMode":"none"}';
  task_id := public.save_practice_task('8a300000-0000-4000-8000-000000000001',task);
  if (select practice_section_id is not null from public.practice_assignments where id=task_id) then raise exception 'Unexpected range'; end if;
  task := task || jsonb_build_object('id',task_id,'pieceId','8a600000-0000-4000-8000-000000000001','rangeMode','new',
    'range', jsonb_build_object('startMeasure',2,'endMeasure',4,'publishPassage',false));
  perform public.save_practice_task('8a300000-0000-4000-8000-000000000001',task);
  select practice_section_id into range_id from public.practice_assignments where id=task_id;
  if exists(select 1 from public.ensemble_practice_section_audiences where practice_section_id=range_id and ensemble_id <> '8a300000-0000-4000-8000-000000000001') then raise exception 'Range spread to another Ensemble'; end if;
  if range_id is null or not exists(select 1 from public.practice_sections where id=range_id and not is_standalone and created_for_assignment_id=task_id) then raise exception 'Missing internal range'; end if;
  perform public.save_practice_task('8a300000-0000-4000-8000-000000000001',task);
  if (select count(*) from public.practice_sections where created_for_assignment_id=task_id) <> 1 then raise exception 'Retry duplicated range'; end if;
  begin
    perform public.save_practice_task('8a300000-0000-4000-8000-000000000001',task || '{"range":{"startMeasure":5,"endMeasure":2}}');
    raise exception 'Invalid range accepted';
  exception when check_violation then null; end;
  if (select start_measure from public.practice_sections where id=range_id) <> 2 then raise exception 'Failed transaction changed range'; end if;
  begin
    perform public.save_practice_task('8a300000-0000-4000-8000-000000000001',task || '{"range":{"startMeasure":"NaN","endMeasure":"NaN"}}');
    raise exception 'Nonfinite range accepted';
  exception when check_violation then null; end;
  begin
    perform public.save_practice_task('8a300000-0000-4000-8000-000000000001',task || '{"pieceId":"8a600000-0000-4000-8000-000000000003"}');
    raise exception 'Unassigned piece accepted';
  exception when check_violation then null; end;
  begin
    perform public.save_practice_task('8a300000-0000-4000-8000-000000000003',task);
    raise exception 'Cross-Ensemble assignment accepted';
  exception when insufficient_privilege then null; end;
  begin
    perform public.save_practice_task('8a300000-0000-4000-8000-000000000001',jsonb_build_object('title','Other','audienceScope','all','voiceGroupIds','[]'::jsonb,'pieceId','8a600000-0000-4000-8000-000000000001','rangeMode','existing','practiceSectionId',range_id));
    raise exception 'Unpublished range reused';
  exception when check_violation then null; end;
  task := jsonb_set(task,'{range,publishPassage}','true');
  perform public.save_practice_task('8a300000-0000-4000-8000-000000000001',task);
  second_id := public.save_practice_task('8a300000-0000-4000-8000-000000000001',jsonb_build_object('title','Reuse','audienceScope','all','voiceGroupIds','[]'::jsonb,'pieceId','8a600000-0000-4000-8000-000000000001','rangeMode','existing','practiceSectionId',range_id));
  perform public.save_practice_task('8a300000-0000-4000-8000-000000000001',jsonb_set(task,'{range,startMeasure}','3'));
  if (select practice_section_id from public.practice_assignments where id=second_id) <> range_id
     or (select start_measure from public.practice_sections where id=range_id) <> 2
     or (select practice_section_id from public.practice_assignments where id=task_id) = range_id then
    raise exception 'Editing an inline range changed a reused published passage';
  end if;
  begin
    perform set_config('request.jwt.claims', '{"sub":"8a100000-0000-4000-8000-000000000004","role":"authenticated"}',true);
    perform public.save_practice_task('8a300000-0000-4000-8000-000000000002','{"title":"Inactive member","audienceScope":"all","voiceGroupIds":[],"rangeMode":"none"}');
    raise exception 'Inactive member created task';
  exception when insufficient_privilege then null; end;
  delete from public.practice_assignments where id=task_id;
  if not exists(select 1 from public.practice_sections where id=range_id and is_standalone and created_for_assignment_id is null) then raise exception 'Published passage lost on delete'; end if;
  task := task - 'id';
  task := jsonb_set(task,'{range,publishPassage}','false');
  task_id := public.save_practice_task('8a300000-0000-4000-8000-000000000001',task);
  select practice_section_id into range_id from public.practice_assignments where id=task_id;
  delete from public.practice_assignments where id=task_id;
  if exists(select 1 from public.practice_sections where id=range_id) then raise exception 'Internal range leaked on delete'; end if;
end $$;

select public.save_rehearsal_wrap_up_details('8a300000-0000-4000-8000-000000000001',
 '8a800000-0000-4000-8000-000000000001','Unified wrap-up',array['8a600000-0000-4000-8000-000000000001']::uuid[],
 '[{"id":"8ae00000-0000-4000-8000-000000000001","pieceId":"8a600000-0000-4000-8000-000000000001","title":"Wrap-up task","description":"Practise entrances","dueAt":"","targetRehearsalId":"","voiceGroupId":"","taskRange":{"rangeMode":"new","range":{"startMeasure":2,"endMeasure":4,"publishPassage":false,"playbackSetId":"8ad00000-0000-4000-8000-000000000001"}}}]',
 '[]','{"workedOnNotes":"","correctionNotes":"","homeworkNotes":"","pieceNotes":{}}','[]');
do $$ begin
 if not exists(select 1 from public.practice_assignments a join public.practice_sections s on s.id=a.practice_section_id
   where a.id='8ae00000-0000-4000-8000-000000000001' and a.source_rehearsal_id='8a800000-0000-4000-8000-000000000001' and not s.is_standalone)
 then raise exception 'Wrap-up task range not linked'; end if;
end $$;
select public.save_rehearsal_wrap_up_details('8a300000-0000-4000-8000-000000000001',
 '8a800000-0000-4000-8000-000000000001','Changed task Piece',array['8a600000-0000-4000-8000-000000000002']::uuid[],
 '[{"id":"8ae00000-0000-4000-8000-000000000001","pieceId":"8a600000-0000-4000-8000-000000000002","title":"Wrap-up task","description":"Changed Piece","dueAt":"","targetRehearsalId":"","voiceGroupId":"","taskRange":{"rangeMode":"none","range":{}}}]',
 '[]','{"workedOnNotes":"","correctionNotes":"","homeworkNotes":"","pieceNotes":{}}','[]');
do $$ begin
 if not exists(select 1 from public.practice_assignments where id='8ae00000-0000-4000-8000-000000000001'
   and piece_id='8a600000-0000-4000-8000-000000000002' and practice_section_id is null)
   or exists(select 1 from public.practice_sections where created_for_assignment_id='8ae00000-0000-4000-8000-000000000001')
 then raise exception 'Wrap-up Piece change retained or failed to detach its internal range'; end if;
end $$;
reset role;
update public.ensemble_pieces set status='archived' where id='8a700000-0000-4000-8000-000000000099';
update public.ensemble_pieces set status='active' where id='8a700000-0000-4000-8000-000000000099';
do $$ begin
 if exists(select 1 from public.ensemble_practice_section_audiences a join public.practice_sections s on s.id=a.practice_section_id
   where s.created_for_assignment_id is not null and a.ensemble_id='8a300000-0000-4000-8000-000000000003') then
   raise exception 'Repertoire activation spread an assignment range'; end if;
end $$;
select set_config('request.jwt.claims','{"sub":"8a100000-0000-4000-8000-000000000002","role":"authenticated"}',true);
set local role authenticated;
do $$ begin
  begin
    perform public.save_practice_task('8a300000-0000-4000-8000-000000000001','{"title":"Forbidden","rangeMode":"none","audienceScope":"all","voiceGroupIds":[]}');
    raise exception 'Member created task';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role anon;
do $$ begin
  begin
    perform public.save_practice_task('8a300000-0000-4000-8000-000000000001','{}');
    raise exception 'Anonymous created task';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
set constraints all immediate;

-- These synthetic paths have no storage objects. Isolate only storage binding
-- checks in this rollback-only fixture. Keep timing invalidation enabled.
alter table public.piece_files disable trigger piece_files_claim_storage_binding;
alter table public.piece_files disable trigger piece_files_release_storage_binding;
do $$
declare
  audio uuid := '8ab00000-0000-4000-8000-000000000001';
  other uuid := '8ab00000-0000-4000-8000-000000000002';
  target_set uuid := '8ad00000-0000-4000-8000-000000000001';
begin
  update public.playback_sets set synchronization_status = 'duration_validated',
    measure_map_id = (select id from public.measure_time_maps where audio_file_id = audio and is_active)
    where id = target_set;
  update public.piece_files set storage_path = storage_path where id = audio;
  if not exists (select from public.measure_time_maps where audio_file_id = audio and is_active)
    then raise exception 'Unchanged audio lost its timing'; end if;
  update public.piece_files set storage_path = 'replaced.mp3' where id = audio;
  if exists (select from public.measure_time_maps where audio_file_id = audio and is_active)
     or not exists (select from public.measure_time_maps where audio_file_id = other and is_active)
     or not exists (select from public.playback_sets where id = target_set
       and synchronization_status = 'unverified' and measure_map_id is null)
    then raise exception 'Playback replacement left stale timing or disabled unrelated maps'; end if;
end $$;
rollback;
select 'PRACTICE_TASK|PASS|atomic_ranges_publication_scope_and_cleanup';
