-- Guided rehearsal wrap-up authorization, idempotency, and audience harness.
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
select public.save_rehearsal_wrap_up(
  '8a300000-0000-4000-8000-000000000001',
  '8a800000-0000-4000-8000-000000000001',
  'We improved both pieces.',
  array['8a600000-0000-4000-8000-000000000001', '8a600000-0000-4000-8000-000000000002']::uuid[],
  jsonb_build_array(
    jsonb_build_object('id','8aa00000-0000-4000-8000-000000000001','title','Everyone task','description','All singers','pieceId','8a600000-0000-4000-8000-000000000001','targetRehearsalId','8a800000-0000-4000-8000-000000000002','dueAt',(now() + interval '6 days')::text,'voiceGroupId',''),
    jsonb_build_object('id','8aa00000-0000-4000-8000-000000000002','title','Soprano task','description','','pieceId','8a600000-0000-4000-8000-000000000002','targetRehearsalId','','dueAt','','voiceGroupId','8a400000-0000-4000-8000-000000000001'),
    jsonb_build_object('id','8aa00000-0000-4000-8000-000000000003','title','Alto task','description','','pieceId','','targetRehearsalId','','dueAt','','voiceGroupId','8a400000-0000-4000-8000-000000000002')
  ),
  jsonb_build_array(
    jsonb_build_object('id','8ab00000-0000-4000-8000-000000000001','pieceId','8a600000-0000-4000-8000-000000000001','title','Everyone passage','description','','startMeasure',12,'endMeasure',16,'voiceGroupId','','audioFileId','','audioStartSeconds',null,'audioEndSeconds',null),
    jsonb_build_object('id','8ab00000-0000-4000-8000-000000000002','pieceId','8a600000-0000-4000-8000-000000000002','title','Soprano passage','description','','startMeasure',24.5,'endMeasure',28,'voiceGroupId','8a400000-0000-4000-8000-000000000001','audioFileId','','audioStartSeconds',null,'audioEndSeconds',null),
    jsonb_build_object('id','8ab00000-0000-4000-8000-000000000003','pieceId','8a600000-0000-4000-8000-000000000002','title','Alto passage','description','','startMeasure',30,'endMeasure',34,'voiceGroupId','8a400000-0000-4000-8000-000000000002','audioFileId','','audioStartSeconds',null,'audioEndSeconds',null)
  )
);

do $$ begin
  if (select archive_summary from public.rehearsals where id = '8a800000-0000-4000-8000-000000000001') <> 'We improved both pieces.'
     or (select planned_notes from public.rehearsals where id = '8a800000-0000-4000-8000-000000000001') <> 'Preloaded rehearsal note'
     or (select count(*) from public.rehearsal_pieces where rehearsal_id = '8a800000-0000-4000-8000-000000000001' and actually_rehearsed) <> 2
     or (select count(*) from public.practice_assignments where source_rehearsal_id = '8a800000-0000-4000-8000-000000000001') <> 3
     or (select count(*) from public.practice_sections where source_rehearsal_id = '8a800000-0000-4000-8000-000000000001') <> 3
     or (select count(*) from public.rehearsal_practice_sections where rehearsal_id = '8a800000-0000-4000-8000-000000000001') <> 3 then
    raise exception 'initial canonical wrap-up persistence failed';
  end if;
end $$;
select 'WRAP_UP|PASS|authorized_canonical_multiple_items';

do $$ begin
  begin
    perform public.save_rehearsal_wrap_up('8a300000-0000-4000-8000-000000000001', '8a800000-0000-4000-8000-000000000001',
      'Invalid target', array['8a600000-0000-4000-8000-000000000001']::uuid[],
      jsonb_build_array(jsonb_build_object('id','8aa00000-0000-4000-8000-000000000010','title','Wrong target','description','','pieceId','8a600000-0000-4000-8000-000000000001','targetRehearsalId','8a800000-0000-4000-8000-000000000004','dueAt','','voiceGroupId','')),
      '[]'::jsonb
    );
    raise exception using errcode = 'ZX001', message = 'cross-Ensemble target Rehearsal succeeded';
  exception when check_violation then null;
  end;
  begin
    perform public.save_rehearsal_wrap_up('8a300000-0000-4000-8000-000000000001', '8a800000-0000-4000-8000-000000000001',
      'Invalid voice', array['8a600000-0000-4000-8000-000000000001']::uuid[],
      jsonb_build_array(jsonb_build_object('id','8aa00000-0000-4000-8000-000000000011','title','Wrong voice','description','','pieceId','8a600000-0000-4000-8000-000000000001','targetRehearsalId','','dueAt','','voiceGroupId','8a400000-0000-4000-8000-000000000003')),
      '[]'::jsonb
    );
    raise exception using errcode = 'ZX002', message = 'cross-Ensemble Voice Group succeeded';
  exception when check_violation then null;
  end;
  begin
    perform public.save_rehearsal_wrap_up('8a300000-0000-4000-8000-000000000001', '8a800000-0000-4000-8000-000000000001',
      'Malformed assignment', array['8a600000-0000-4000-8000-000000000001']::uuid[],
      jsonb_build_array(jsonb_build_object('id','8aa00000-0000-4000-8000-000000000012','title','','description','','pieceId','8a600000-0000-4000-8000-000000000001','targetRehearsalId','','dueAt','','voiceGroupId','')),
      '[]'::jsonb
    );
    raise exception using errcode = 'ZX003', message = 'malformed assignment succeeded';
  exception when check_violation then null;
  end;
end $$;
select 'WRAP_UP|PASS|invalid_payload_and_cross_ensemble_denied';

-- Retry the identical payload: stable client IDs must update, never duplicate.
select public.save_rehearsal_wrap_up('8a300000-0000-4000-8000-000000000001', '8a800000-0000-4000-8000-000000000001',
  'We improved both pieces.', array['8a600000-0000-4000-8000-000000000001', '8a600000-0000-4000-8000-000000000002']::uuid[],
  jsonb_build_array(
    jsonb_build_object('id','8aa00000-0000-4000-8000-000000000001','title','Everyone task','description','All singers','pieceId','8a600000-0000-4000-8000-000000000001','targetRehearsalId','8a800000-0000-4000-8000-000000000002','dueAt','','voiceGroupId',''),
    jsonb_build_object('id','8aa00000-0000-4000-8000-000000000002','title','Soprano task','description','','pieceId','8a600000-0000-4000-8000-000000000002','targetRehearsalId','','dueAt','','voiceGroupId','8a400000-0000-4000-8000-000000000001'),
    jsonb_build_object('id','8aa00000-0000-4000-8000-000000000003','title','Alto task','description','','pieceId','','targetRehearsalId','','dueAt','','voiceGroupId','8a400000-0000-4000-8000-000000000002')
  ),
  jsonb_build_array(
    jsonb_build_object('id','8ab00000-0000-4000-8000-000000000001','pieceId','8a600000-0000-4000-8000-000000000001','title','Everyone passage','description','','startMeasure',12,'endMeasure',16,'voiceGroupId','','audioFileId','','audioStartSeconds',null,'audioEndSeconds',null),
    jsonb_build_object('id','8ab00000-0000-4000-8000-000000000002','pieceId','8a600000-0000-4000-8000-000000000002','title','Soprano passage','description','','startMeasure',24.5,'endMeasure',28,'voiceGroupId','8a400000-0000-4000-8000-000000000001','audioFileId','','audioStartSeconds',null,'audioEndSeconds',null),
    jsonb_build_object('id','8ab00000-0000-4000-8000-000000000003','pieceId','8a600000-0000-4000-8000-000000000002','title','Alto passage','description','','startMeasure',30,'endMeasure',34,'voiceGroupId','8a400000-0000-4000-8000-000000000002','audioFileId','','audioStartSeconds',null,'audioEndSeconds',null)
  )
);
do $$ begin
  if (select count(*) from public.practice_assignments where source_rehearsal_id = '8a800000-0000-4000-8000-000000000001') <> 3
     or (select count(*) from public.practice_sections where source_rehearsal_id = '8a800000-0000-4000-8000-000000000001') <> 3 then
    raise exception 'retry duplicated canonical records';
  end if;
end $$;
select 'WRAP_UP|PASS|idempotent_retry';

set local role postgres;
select pg_catalog.set_config('request.jwt.claims', '{"sub":"8a100000-0000-4000-8000-000000000002","role":"authenticated"}', true);
set local role authenticated;
do $$ begin
  if (select count(*) from public.practice_assignments where source_rehearsal_id = '8a800000-0000-4000-8000-000000000001') <> 2
     or exists (select 1 from public.practice_assignments where id = '8aa00000-0000-4000-8000-000000000003')
     or (select count(*) from public.rehearsal_practice_sections where rehearsal_id = '8a800000-0000-4000-8000-000000000001') <> 2
     or exists (select 1 from public.rehearsal_practice_sections where practice_section_id = '8ab00000-0000-4000-8000-000000000003') then
    raise exception 'Soprano audience visibility leaked';
  end if;
end $$;

set local role postgres;
select pg_catalog.set_config('request.jwt.claims', '{"sub":"8a100000-0000-4000-8000-000000000003","role":"authenticated"}', true);
set local role authenticated;
do $$ begin
  if (select count(*) from public.practice_assignments where source_rehearsal_id = '8a800000-0000-4000-8000-000000000001') <> 2
     or exists (select 1 from public.practice_assignments where id = '8aa00000-0000-4000-8000-000000000002')
     or (select count(*) from public.rehearsal_practice_sections where rehearsal_id = '8a800000-0000-4000-8000-000000000001') <> 2
     or exists (select 1 from public.rehearsal_practice_sections where practice_section_id = '8ab00000-0000-4000-8000-000000000002') then
    raise exception 'Alto audience visibility leaked';
  end if;
end $$;
select 'WRAP_UP|PASS|member_voice_group_visibility';

set local role postgres;
select pg_catalog.set_config('request.jwt.claims', '{"sub":"8a100000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;

-- Legacy saves cannot silently delete omitted assignments.
update public.practice_assignments set is_active = false where id = '8aa00000-0000-4000-8000-000000000001';
select public.save_rehearsal_wrap_up('8a300000-0000-4000-8000-000000000001', '8a800000-0000-4000-8000-000000000001',
  'Updated summary.', array['8a600000-0000-4000-8000-000000000001']::uuid[],
  jsonb_build_array(jsonb_build_object('id','8aa00000-0000-4000-8000-000000000001','title','Updated everyone task','description','','pieceId','8a600000-0000-4000-8000-000000000001','targetRehearsalId','','dueAt','','voiceGroupId','')),
  jsonb_build_array(jsonb_build_object('id','8ab00000-0000-4000-8000-000000000001','pieceId','8a600000-0000-4000-8000-000000000001','title','Updated passage','description','','startMeasure',14,'endMeasure',18,'voiceGroupId','','audioFileId','','audioStartSeconds',null,'audioEndSeconds',null))
);
do $$
declare
  source_id uuid := '8a800000-0000-4000-8000-000000000001';
  ensemble uuid := '8a300000-0000-4000-8000-000000000001';
  tasks jsonb := '[{"id":"8aa00000-0000-4000-8000-000000000001","keepExisting":true,"title":"Updated everyone task"}]';
  passages jsonb := '[{"id":"8ab00000-0000-4000-8000-000000000001","title":"Updated passage","pieceId":"8a600000-0000-4000-8000-000000000001","startMeasure":14,"endMeasure":18}]';
  pieces uuid[] := array['8a600000-0000-4000-8000-000000000001'::uuid];
  notes jsonb := '{"pieceNotes":{},"workedOnNotes":"","correctionNotes":"","homeworkNotes":""}';
begin
  if (select count(*) from public.practice_assignments where source_rehearsal_id = source_id) <> 3 then
    raise exception 'Omission removed assignments without a preview';
  end if;
  notes := notes || jsonb_build_object('revision', jsonb_build_object(
    'rehearsal', (select updated_at from public.rehearsals where id = source_id),
    'tasks', (select jsonb_object_agg(id, updated_at) from public.practice_assignments where source_rehearsal_id = source_id)));
  begin
    perform public.save_rehearsal_wrap_up_details(ensemble,source_id,'Must roll back',pieces,tasks,passages,notes,'[]');
    raise exception 'Unconfirmed task removal succeeded';
  exception when check_violation then null; end;
  notes := notes || '{"confirmedRemovals":["8aa00000-0000-4000-8000-000000000002","8aa00000-0000-4000-8000-000000000003"]}';
  perform public.save_rehearsal_wrap_up_details(ensemble,source_id,'Updated summary.',pieces,tasks,passages,notes,'[]');
  if (select is_active from public.practice_assignments where id = '8aa00000-0000-4000-8000-000000000001') then
    raise exception 'Inactive task was reactivated';
  end if;
  begin
    perform public.save_rehearsal_wrap_up_details(ensemble,source_id,'Stale save',pieces,tasks,passages,notes,'[]');
    raise exception 'Stale assignment revision accepted';
  exception when serialization_failure then null; end;
end $$;
set constraints all immediate;
do $$ begin
  if (select count(*) from public.practice_assignments where source_rehearsal_id = '8a800000-0000-4000-8000-000000000001') <> 1
     or (select title from public.practice_assignments where id = '8aa00000-0000-4000-8000-000000000001') <> 'Updated everyone task'
     or (select count(*) from public.practice_sections where source_rehearsal_id = '8a800000-0000-4000-8000-000000000001') <> 1
     or (select start_measure from public.practice_sections where id = '8ab00000-0000-4000-8000-000000000001') <> 14 then
    raise exception 'reopen/edit did not synchronize canonical records';
  end if;
end $$;
select 'WRAP_UP|PASS|reopen_edit';

set local role postgres;
select pg_catalog.set_config('request.jwt.claims', '{"sub":"8a100000-0000-4000-8000-000000000002","role":"authenticated"}', true);
set local role authenticated;
do $$ begin
  begin
    perform public.save_rehearsal_wrap_up('8a300000-0000-4000-8000-000000000001', '8a800000-0000-4000-8000-000000000001',
      'Member overwrite', array['8a600000-0000-4000-8000-000000000001']::uuid[], '[]'::jsonb, '[]'::jsonb
    );
    raise exception 'ordinary member published a wrap-up';
  exception when insufficient_privilege or no_data_found then null;
  end;
end $$;
select 'WRAP_UP|PASS|member_publish_denied';

set local role postgres;
select pg_catalog.set_config('request.jwt.claims', '{"sub":"8a100000-0000-4000-8000-000000000004","role":"authenticated"}', true);
set local role authenticated;
do $$ begin
  begin
    perform public.save_rehearsal_wrap_up('8a300000-0000-4000-8000-000000000001', '8a800000-0000-4000-8000-000000000001',
      'Foreign overwrite', array['8a600000-0000-4000-8000-000000000001']::uuid[], '[]'::jsonb, '[]'::jsonb
    );
    raise exception 'inactive member published a wrap-up';
  exception when insufficient_privilege or no_data_found then null;
  end;
end $$;
select 'WRAP_UP|PASS|inactive_member_denied';

set local role postgres;
do $$ begin
  if not exists (
    select 1 from pg_catalog.pg_proc as procedure
    where procedure.oid = 'public.save_rehearsal_wrap_up(uuid,uuid,text,uuid[],jsonb,jsonb)'::regprocedure
      and procedure.proowner = 'phase3_control_plane_owner'::regrole
      and procedure.prosecdef
      and 'search_path=""' = any(coalesce(procedure.proconfig, array[]::text[]))
  ) then raise exception 'wrap-up function hardening drift'; end if;
  if has_function_privilege('anon', 'public.save_rehearsal_wrap_up(uuid,uuid,text,uuid[],jsonb,jsonb)', 'execute')
     or has_function_privilege('service_role', 'public.save_rehearsal_wrap_up(uuid,uuid,text,uuid[],jsonb,jsonb)', 'execute') then
    raise exception 'wrap-up function has an over-broad execute grant';
  end if;
  if has_schema_privilege('phase3_control_plane_owner', 'public', 'create') then
    raise exception 'control-plane owner retained public CREATE';
  end if;
end $$;
select 'WRAP_UP|PASS|function_hardening';

rollback;
select 'WRAP_UP|PASS|residue_rollback';
