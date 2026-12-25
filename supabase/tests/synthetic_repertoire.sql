-- Disposable integration projects only. No passwords, external users or files.
-- The runner verifies its unique Docker project before setting the session marker.
begin;
do $$ begin
  if current_setting('choirspace.disposable', true) is distinct from 'yes'
     or exists (select from auth.users) or exists (select from public.ensembles)
     or exists (select from storage.objects) then
    raise exception 'An empty test project is required';
  end if;
end $$;
-- Deliberately model existing states without sending mail or running live hooks.
set local session_replication_role = replica;
create function pg_temp.sample(kind integer, n integer) returns uuid language sql immutable as $$
  select ('cd'||lpad(kind::text,6,'0')||'-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid
$$;
insert into auth.users(id,email,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,email_confirmed_at)
select pg_temp.sample(1,n), 'singer-'||n||'@example.invalid', '{"password_setup_completed":true}', '{}', now(), now(), now()
from generate_series(1,24) n;
insert into public.organization_memberships
  (id,user_id,email_normalized,display_name,role,status,onboarding_method,account_setup_status,approved_at)
select pg_temp.sample(2,n),pg_temp.sample(1,n),'singer-'||n||'@example.invalid','Singer '||n,
  case n when 1 then 'owner' when 2 then 'admin' else 'member' end,
  case when n=24 then 'pending' else 'active' end, 'admin_created','ready',case when n<>24 then now() end
from generate_series(1,24) n;
insert into public.profiles(id,membership_id,display_name,email_normalized,role,status,onboarding_method,account_setup_status)
select user_id,id,display_name,email_normalized,case role when 'owner' then 'admin' else role end,
  status,onboarding_method,account_setup_status from public.organization_memberships;
insert into public.ensembles(id,name,status) values(pg_temp.sample(3,1),'Test singers','active');
insert into public.voice_groups(id,ensemble_id,name,sort_order,is_active)
select pg_temp.sample(4,n),pg_temp.sample(3,1),'Section '||n,n,true from generate_series(1,3) n;
insert into public.ensemble_memberships(id,organization_membership_id,ensemble_id,voice_group_id)
select pg_temp.sample(5,n),pg_temp.sample(2,n),pg_temp.sample(3,1),
  case when n<>4 then pg_temp.sample(4,1+n%3) end from generate_series(1,23) n;
insert into public.pieces(id,title,slug,status,is_visible,sort_order)
select pg_temp.sample(6,n),'Exercise '||n,'exercise-'||n,
  case when n=25 then 'archived' else 'ready' end,true,n from generate_series(1,25) n;
insert into public.ensemble_pieces(id,ensemble_id,piece_id,status,sort_order)
select pg_temp.sample(7,n),pg_temp.sample(3,1),pg_temp.sample(6,n),
  'active',n from generate_series(1,25) n;
insert into public.piece_files(id,piece_id,file_type,title,storage_path,is_sheet_music,sort_order)
select file,piece,'pdf','Sheet '||n,
 '00000000-0000-0000-0000-000000000001/pieces/'||piece||'/files/'||file||'/'||file||'-sheet.pdf',true,n
from (select n,pg_temp.sample(8,n) file,pg_temp.sample(6,1+(n-1)%25) piece from generate_series(1,77) n) f;
insert into public.ensemble_piece_file_audiences(id,ensemble_id,ensemble_piece_id,piece_id,piece_file_id,audience_scope)
select pg_temp.sample(9,n),pg_temp.sample(3,1),pg_temp.sample(7,1+(n-1)%25),
  pg_temp.sample(6,1+(n-1)%25),pg_temp.sample(8,n),case when n<=25 then 'all' else 'selected' end
from generate_series(1,77) n;
insert into public.ensemble_piece_file_voice_groups(ensemble_id,audience_id,voice_group_id)
select pg_temp.sample(3,1),pg_temp.sample(9,n),pg_temp.sample(4,case when n<=42 then 1 when n<=60 then 2 else 3 end)
from generate_series(26,77) n;
insert into public.projects(id,title,slug,is_published,starts_at)
values(pg_temp.sample(10,1),'Example concert','example-concert',true,now());
insert into public.project_ensembles(id,project_id,ensemble_id)
values(pg_temp.sample(11,1),pg_temp.sample(10,1),pg_temp.sample(3,1));
insert into public.project_pieces(project_id,piece_id,sort_order)
select pg_temp.sample(10,1),pg_temp.sample(6,n),n from generate_series(1,25) n;
insert into public.concert_program_items(id,concert_id,piece_id,item_type,sort_order)
select pg_temp.sample(12,n),pg_temp.sample(10,1),pg_temp.sample(6,n),'piece',n from generate_series(1,25) n;
insert into public.practice_sections(id,piece_id,title,is_active)
select pg_temp.sample(13,n),pg_temp.sample(6,n),'Passage '||n,true from generate_series(1,25) n;
insert into public.rehearsals(id,ensemble_id,starts_at,location,audience_scope)
select pg_temp.sample(14,n),pg_temp.sample(3,1),now()+make_interval(days=>n),'Room '||n,'all' from generate_series(1,25) n;
insert into public.rehearsal_attendance(id,rehearsal_id,user_id,membership_id,attended)
select pg_temp.sample(15,n),pg_temp.sample(14,n),pg_temp.sample(1,3),pg_temp.sample(2,3),true from generate_series(1,25) n;
insert into public.rehearsal_pieces(id,rehearsal_id,piece_id,sort_order)
select pg_temp.sample(16,n),pg_temp.sample(14,n),pg_temp.sample(6,n),1 from generate_series(1,25) n;
insert into public.practice_assignments(id,ensemble_id,piece_id,title,is_active,audience_scope)
select pg_temp.sample(17,n),pg_temp.sample(3,1),pg_temp.sample(6,n),'Study '||n,true,'all' from generate_series(1,25) n;
insert into public.recordings(id,project_id,title,recording_type,storage_path,is_published)
select track,pg_temp.sample(10,1),'Track '||n,'audio',
  '00000000-0000-0000-0000-000000000001/concert-recordings/'||track||'/'||track||'-track.mp3',true
from (select n,pg_temp.sample(18,n) track from generate_series(1,12) n) r;
insert into public.learning_resources(id,title,slug,category,resource_type,file_path,is_visible)
select sheet,'Lesson '||n,'lesson-'||n,'Theory','pdf',
  '00000000-0000-0000-0000-000000000001/learning-resources/'||sheet||'/pdf/'||sheet||'-lesson.pdf',true
from (select n,pg_temp.sample(19,n) sheet from generate_series(1,15) n) r;
insert into private.storage_object_bindings(bucket_id,object_name,resource_kind,resource_id,reservation_token,
  reserved_by,state,expires_at,finalized_at,object_size_bytes)
select bucket,object_name,kind,id,md5('reservation-'||id)::uuid,pg_temp.sample(1,1),
  'finalized',now()+interval '1 day',now(),512
from (
 select 'choir-files' bucket, storage_path object_name, 'piece_file' kind, id from public.piece_files
 union all select 'choir-files',file_path,'learning_resource_pdf',id from public.learning_resources
 union all select 'concert-recordings',storage_path,'concert_recording',id from public.recordings
) resources;
insert into storage.objects(id,bucket_id,name,metadata)
select md5('object-'||resource_id)::uuid,bucket_id,object_name,
  jsonb_build_object('size',512,'mimetype',case when bucket_id='concert-recordings' then 'audio/mpeg' else 'application/pdf' end)
from private.storage_object_bindings;
commit;
-- Ensure plans see the test distribution before the first measurement.
analyze public.organization_memberships, public.profiles, public.ensembles, public.ensemble_memberships, public.voice_groups, public.pieces, public.ensemble_pieces, public.piece_files, public.ensemble_piece_file_audiences, public.ensemble_piece_file_voice_groups, public.projects, public.project_ensembles, public.project_pieces, public.concert_program_items, public.practice_sections, public.rehearsals, public.rehearsal_attendance, public.rehearsal_pieces, public.practice_assignments, public.recordings, public.learning_resources, storage.objects, private.storage_object_bindings;
