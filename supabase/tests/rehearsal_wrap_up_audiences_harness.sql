-- Runs inside guided_rehearsal_wrap_up_harness.sql's rollback-only fixtures.
set local role postgres;
-- The parent harness flushed its earlier assertions with ALL IMMEDIATE.
-- Each RPC transaction normally starts with these audience triggers deferred.
set constraints all deferred;
insert into public.voice_groups (id, ensemble_id, name, sort_order, is_active) values
  ('8a400000-0000-4000-8000-000000000004', '8a300000-0000-4000-8000-000000000002', 'Foreign Alto', 20, true),
  ('8a400000-0000-4000-8000-000000000005', '8a300000-0000-4000-8000-000000000001', 'Inactive Alto', 30, false);
select pg_catalog.set_config('request.jwt.claims', '{"sub":"8a100000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
do $$
declare
  assignment jsonb := '{"id":"8aa00000-0000-4000-8000-000000000020","title":"Shared task","description":"","pieceId":"8a600000-0000-4000-8000-000000000001","dueAt":"","targetRehearsalId":"","audienceScope":"selected","voiceGroupIds":["8a400000-0000-4000-8000-000000000001","8a400000-0000-4000-8000-000000000002"]}';
  notes jsonb := '{"workedOnNotes":"","correctionNotes":"","homeworkNotes":"","pieceNotes":{}}';
  invalid jsonb;
  section_id uuid;
begin
  -- General tasks, range tasks and identical retries all keep both groups.
  for attempt in 1..3 loop
    if attempt > 1 then
      assignment := assignment || '{"taskRange":{"rangeMode":"new","practiceSectionId":"","range":{"startMeasure":2,"endMeasure":4,"defaultTempoPercent":100,"publishPassage":false}}}'::jsonb;
    end if;
    perform public.save_rehearsal_wrap_up_details('8a300000-0000-4000-8000-000000000001', '8a800000-0000-4000-8000-000000000001',
      'Multi-group recap', array['8a600000-0000-4000-8000-000000000001']::uuid[], jsonb_build_array(assignment), '[]', notes, '[]');
    if (select audience_scope from public.practice_assignments where id = '8aa00000-0000-4000-8000-000000000020') <> 'selected'
       or (select count(*) from public.practice_assignment_voice_groups where practice_assignment_id = '8aa00000-0000-4000-8000-000000000020') <> 2 then
      raise exception 'Multi-group audience did not persist';
    end if;
  end loop;
  for actor in 2..3 loop
    perform pg_catalog.set_config('request.jwt.claims', jsonb_build_object(
      'sub', '8a100000-0000-4000-8000-' || lpad(actor::text, 12, '0'), 'role', 'authenticated')::text, true);
    if not exists (select 1 from public.practice_assignments where id = '8aa00000-0000-4000-8000-000000000020') then
      raise exception 'A selected group member cannot read the shared task';
    end if;
  end loop;
  perform pg_catalog.set_config('request.jwt.claims', '{"sub":"8a100000-0000-4000-8000-000000000001","role":"authenticated"}', true);
  select practice_section_id into section_id from public.practice_assignments where id = '8aa00000-0000-4000-8000-000000000020';
  if section_id is null then raise exception 'Range task did not persist'; end if;
  if (select count(*) from public.ensemble_practice_section_voice_groups g
      join public.ensemble_practice_section_audiences a on a.id = g.audience_id
      where a.practice_section_id = section_id) <> 2 then
    raise exception 'Supporting range lost its multi-group audience';
  end if;

  -- Every failure must roll back notes, Assignment changes and range writes.
  for invalid in select value from jsonb_array_elements('[
    {"audienceScope":"selected","voiceGroupIds":[]},
    {"audienceScope":"all","voiceGroupIds":["8a400000-0000-4000-8000-000000000001"]},
    {"audienceScope":"selected","voiceGroupIds":["8a400000-0000-4000-8000-000000000001","8a400000-0000-4000-8000-000000000001"]},
    {"audienceScope":"selected","voiceGroupIds":["8a400000-0000-4000-8000-000000000003"]},
    {"audienceScope":"selected","voiceGroupIds":["8a400000-0000-4000-8000-000000000004"]},
    {"audienceScope":"selected","voiceGroupIds":["8a400000-0000-4000-8000-000000000005"]},
    {"audienceScope":"wrong","voiceGroupIds":[]},
    {"audienceScope":null,"voiceGroupIds":[]},
    {"audienceScope":"all","voiceGroupIds":null},
    {"audienceScope":"selected","voiceGroupIds":[null]}
  ]'::jsonb) loop
    begin
      perform public.save_rehearsal_wrap_up_details('8a300000-0000-4000-8000-000000000001', '8a800000-0000-4000-8000-000000000001',
        'Must roll back', array['8a600000-0000-4000-8000-000000000001']::uuid[],
        jsonb_build_array(assignment || invalid || '{"title":"Must roll back"}'::jsonb), '[]', notes, '[]');
      raise exception 'Invalid audience succeeded: %', invalid;
    exception when check_violation then null;
    end;
    if (select archive_summary from public.rehearsals where id = '8a800000-0000-4000-8000-000000000001') <> 'Multi-group recap'
       or (select title from public.practice_assignments where id = '8aa00000-0000-4000-8000-000000000020') <> 'Shared task'
       or (select practice_section_id from public.practice_assignments where id = '8aa00000-0000-4000-8000-000000000020') is distinct from section_id
       or (select count(*) from public.practice_assignment_voice_groups where practice_assignment_id = '8aa00000-0000-4000-8000-000000000020') <> 2 then
      raise exception 'Invalid audience left partial changes';
    end if;
  end loop;

  -- Omitting the range preserves it; changing to all/single/multiple replaces
  -- Assignment audience links. Legacy payloads still select their single group.
  assignment := assignment - 'taskRange';
  for attempt in 1..4 loop
    assignment := assignment || case attempt
      when 1 then '{"audienceScope":"all","voiceGroupIds":[]}'::jsonb
      when 2 then '{"audienceScope":"selected","voiceGroupIds":["8a400000-0000-4000-8000-000000000001"]}'::jsonb
      else '{"audienceScope":"selected","voiceGroupIds":["8a400000-0000-4000-8000-000000000001","8a400000-0000-4000-8000-000000000002"]}'::jsonb end;
    if attempt = 4 then
      assignment := (assignment - 'audienceScope' - 'voiceGroupIds') || '{"voiceGroupId":"8a400000-0000-4000-8000-000000000001"}'::jsonb;
    end if;
    perform public.save_rehearsal_wrap_up_details('8a300000-0000-4000-8000-000000000001', '8a800000-0000-4000-8000-000000000001',
      'Multi-group recap', array['8a600000-0000-4000-8000-000000000001']::uuid[], jsonb_build_array(assignment), '[]', notes, '[]');
    if (select practice_section_id from public.practice_assignments where id = '8aa00000-0000-4000-8000-000000000020') is distinct from section_id
       or (select count(*) from public.practice_assignment_voice_groups where practice_assignment_id = '8aa00000-0000-4000-8000-000000000020') <>
         (case attempt when 1 then 0 when 3 then 2 else 1 end) then
      raise exception 'Audience edit or legacy save lost state';
    end if;
  end loop;
  perform pg_catalog.set_config('wrap_up.audience_payload', jsonb_build_array(assignment)::text, true);
end $$;

-- The selected Soprano can read; the unselected Alto cannot. Neither member,
-- anonymous caller nor an inactive member may publish through the wrapper.
select pg_catalog.set_config('request.jwt.claims', '{"sub":"8a100000-0000-4000-8000-000000000002","role":"authenticated"}', true);
do $$ begin
  if not exists (select 1 from public.practice_assignments where id = '8aa00000-0000-4000-8000-000000000020') then
    raise exception 'Selected member cannot read';
  end if;
end $$;
select pg_catalog.set_config('request.jwt.claims', '{"sub":"8a100000-0000-4000-8000-000000000003","role":"authenticated"}', true);
do $$ begin
  if exists (select 1 from public.practice_assignments where id = '8aa00000-0000-4000-8000-000000000020') then
    raise exception 'Unselected member can read';
  end if;
end $$;
do $$ begin
  for actor in 1..2 loop
    perform pg_catalog.set_config('request.jwt.claims', case actor
      when 1 then '{"sub":"8a100000-0000-4000-8000-000000000003","role":"authenticated"}'
      else '{"sub":"8a100000-0000-4000-8000-000000000004","role":"authenticated"}' end, true);
    begin
      perform public.save_rehearsal_wrap_up_details('8a300000-0000-4000-8000-000000000001', '8a800000-0000-4000-8000-000000000001',
        'Forbidden', array[]::uuid[], current_setting('wrap_up.audience_payload')::jsonb, '[]', '{}', '[]');
      raise exception 'Unauthorized audience save succeeded';
    exception when insufficient_privilege or no_data_found then null;
    end;
  end loop;
end $$;
set local role anon;
do $$ begin
  begin
    perform public.save_rehearsal_wrap_up_details('8a300000-0000-4000-8000-000000000001', '8a800000-0000-4000-8000-000000000001',
      'Forbidden', array[]::uuid[], '[]', '[]', '{}', '[]');
    raise exception 'Anonymous audience save succeeded';
  exception when insufficient_privilege then null;
  end;
end $$;
set local role postgres;
set constraints all immediate;
select 'WRAP_UP|PASS|multi_group_audiences_and_authorization';
