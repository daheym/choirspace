-- Runs inside the existing wrap-up harness transaction and fixtures.
set local role postgres;
select pg_catalog.set_config('request.jwt.claims', '{"sub":"8a100000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
do $$
declare
  notes jsonb := '{"workedOnNotes":" Blend ","correctionNotes":" Watch vowels ","homeworkNotes":" Read text ","pieceNotes":{"8a600000-0000-4000-8000-000000000001":" Bars 4–8 "}}';
  attendance jsonb := '[{"userId":"8a100000-0000-4000-8000-000000000002","attended":true,"note":" Late "},{"userId":"8a100000-0000-4000-8000-000000000003","attended":null,"note":""}]';
begin
  for attempt in 1..2 loop
    perform public.save_rehearsal_wrap_up_details('8a300000-0000-4000-8000-000000000001', '8a800000-0000-4000-8000-000000000001',
      'Complete recap', array['8a600000-0000-4000-8000-000000000001']::uuid[], '[]', '[]', notes, attendance
    );
  end loop;
  if not exists (select 1 from public.rehearsals where id = '8a800000-0000-4000-8000-000000000001'
    and archive_summary = 'Complete recap' and worked_on_notes = 'Blend'
    and correction_notes = 'Watch vowels' and homework_notes = 'Read text')
    or not exists (select 1 from public.rehearsal_pieces where rehearsal_id = '8a800000-0000-4000-8000-000000000001' and worked_on_note = 'Bars 4–8')
    or (select count(*) from public.rehearsal_attendance where rehearsal_id = '8a800000-0000-4000-8000-000000000001' and attended and note = 'Late') <> 1
    or exists (select 1 from public.rehearsal_attendance where rehearsal_id = '8a800000-0000-4000-8000-000000000001' and user_id = '8a100000-0000-4000-8000-000000000003') then
    raise exception 'Details did not persist or retry safely';
  end if;

  -- Malformed notes, foreign members, same-organization non-Ensemble members,
  -- duplicate attendance, and notes without a recorded state must roll back
  -- the original RPC's summary and piece/Practice writes too.
  for invalid in 1..5 loop
    begin
      perform public.save_rehearsal_wrap_up_details('8a300000-0000-4000-8000-000000000001', '8a800000-0000-4000-8000-000000000001',
        'Must roll back', array[]::uuid[], '[]', '[]',
        case when invalid = 1 then notes else '{"workedOnNotes":"","correctionNotes":"","homeworkNotes":"","pieceNotes":{}}'::jsonb end,
        case invalid
          when 2 then '[{"userId":"8a100000-0000-4000-8000-000000000004","attended":true,"note":""}]'::jsonb
          when 3 then '[{"userId":"8a100000-0000-4000-8000-000000000001","attended":true,"note":""}]'::jsonb
          when 4 then attendance || attendance
          when 5 then '[{"userId":"8a100000-0000-4000-8000-000000000003","attended":null,"note":"Missing status"}]'::jsonb
          else attendance end
      );
      raise exception 'Invalid details succeeded';
    exception when check_violation then null;
    end;
    if (select archive_summary from public.rehearsals where id = '8a800000-0000-4000-8000-000000000001') <> 'Complete recap'
       or not exists (select 1 from public.rehearsal_pieces where rehearsal_id = '8a800000-0000-4000-8000-000000000001' and worked_on_note = 'Bars 4–8') then
      raise exception 'Failed details left partial changes';
    end if;
  end loop;

  perform public.save_rehearsal_wrap_up_details('8a300000-0000-4000-8000-000000000001', '8a800000-0000-4000-8000-000000000001',
    'Edited recap', array['8a600000-0000-4000-8000-000000000001']::uuid[], '[]', '[]',
    '{"workedOnNotes":"","correctionNotes":"","homeworkNotes":"","pieceNotes":{}}',
    '[{"userId":"8a100000-0000-4000-8000-000000000002","attended":false,"note":"Excused"}]'
  );
  if exists (select 1 from public.rehearsals where id = '8a800000-0000-4000-8000-000000000001'
    and (worked_on_notes is not null or correction_notes is not null or homework_notes is not null))
    or exists (select 1 from public.rehearsal_pieces where rehearsal_id = '8a800000-0000-4000-8000-000000000001' and worked_on_note is not null)
    or not exists (select 1 from public.rehearsal_attendance where rehearsal_id = '8a800000-0000-4000-8000-000000000001' and not attended and note = 'Excused') then
    raise exception 'Reopened details did not clear notes and update attendance';
  end if;
end $$;
set local role postgres;
do $$ begin
  if (select prosecdef from pg_catalog.pg_proc where oid = 'public.save_rehearsal_wrap_up_details(uuid,uuid,text,uuid[],jsonb,jsonb,jsonb,jsonb)'::regprocedure)
    or has_function_privilege('anon', 'public.save_rehearsal_wrap_up_details(uuid,uuid,text,uuid[],jsonb,jsonb,jsonb,jsonb)', 'execute')
    or has_function_privilege('service_role', 'public.save_rehearsal_wrap_up_details(uuid,uuid,text,uuid[],jsonb,jsonb,jsonb,jsonb)', 'execute') then
    raise exception 'Details function hardening drift';
  end if;
end $$;
select 'WRAP_UP|PASS|details_atomic_save';
