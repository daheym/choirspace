-- Included inside the guided wrap-up harness transaction; all fixtures roll back.
set local role postgres;
select set_config('request.jwt.claims', '{"sub":"8a100000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;

do $$
declare
  notes jsonb := '{"workedOnNotes":"","correctionNotes":"","homeworkNotes":"","pieceNotes":{},"privateNotes":" Leadership only "}';
begin
  for attempt in 1..2 loop
    perform public.save_rehearsal_wrap_up_details('8a300000-0000-4000-8000-000000000001', '8a800000-0000-4000-8000-000000000001',
      'Member recap', array[]::uuid[], '[]', '[]', notes, '[]');
  end loop;
  if (select private_note.notes from public.rehearsal_private_notes as private_note where rehearsal_id = '8a800000-0000-4000-8000-000000000001') is distinct from 'Leadership only' then
    raise exception 'Private wrap-up notes did not persist safely';
  end if;
  -- Later validation errors must roll back both public and private writes.
  begin
    perform public.save_rehearsal_wrap_up_details('8a300000-0000-4000-8000-000000000001', '8a800000-0000-4000-8000-000000000001',
      'Must roll back', array[]::uuid[], '[]', '[]', notes || '{"privateNotes":"Must roll back"}', '[{}]');
    raise exception 'Invalid attendance accepted';
  exception when check_violation then null; end;
  for invalid in 1..3 loop
    begin
      perform public.save_rehearsal_wrap_up_details('8a300000-0000-4000-8000-000000000001', '8a800000-0000-4000-8000-000000000001',
        'Must roll back', array[]::uuid[], '[]', '[]',
        notes || jsonb_build_object('privateNotes', case invalid when 1 then to_jsonb(repeat('x',4001)) when 2 then 'null'::jsonb else '42'::jsonb end), '[]');
      raise exception 'Invalid private note accepted';
    exception when check_violation then null; end;
  end loop;
  if (select private_note.notes from public.rehearsal_private_notes as private_note where rehearsal_id = '8a800000-0000-4000-8000-000000000001') is distinct from 'Leadership only'
    or (select archive_summary from public.rehearsals where id = '8a800000-0000-4000-8000-000000000001') is distinct from 'Member recap' then
    raise exception 'Failed save left partial private/public changes';
  end if;
  -- Older clients must preserve the private field when the key is omitted.
  perform public.save_rehearsal_wrap_up_details('8a300000-0000-4000-8000-000000000001', '8a800000-0000-4000-8000-000000000001',
    'Member recap', array[]::uuid[], '[]', '[]', notes - 'privateNotes', '[]');
  if (select private_note.notes from public.rehearsal_private_notes as private_note where rehearsal_id = '8a800000-0000-4000-8000-000000000001') is distinct from 'Leadership only' then
    raise exception 'Older client erased private notes';
  end if;
end $$;

-- A second admin can read/edit the shared leadership note, without authorship.
set local role postgres;
update public.organization_memberships set role = 'admin' where id = '8a200000-0000-4000-8000-000000000003';
select set_config('request.jwt.claims', '{"sub":"8a100000-0000-4000-8000-000000000003","role":"authenticated"}', true);
set local role authenticated;
do $$ begin
  if (select private_note.notes from public.rehearsal_private_notes as private_note where rehearsal_id = '8a800000-0000-4000-8000-000000000001') is distinct from 'Leadership only' then
    raise exception 'Other admin cannot read shared leadership notes';
  end if;
  update public.rehearsal_private_notes set notes = 'Edited by another admin';
  if not found then raise exception 'Other admin cannot edit private notes'; end if;
  begin
    update public.rehearsal_private_notes set ensemble_id = '8a300000-0000-4000-8000-000000000003';
    raise exception 'Mismatched exact Ensemble accepted';
  exception when foreign_key_violation or insufficient_privilege then null; end;
  begin
    update public.rehearsal_private_notes set rehearsal_id = gen_random_uuid();
    raise exception 'Rehearsal key reassignment accepted';
  exception when insufficient_privilege or foreign_key_violation then null; end;
end $$;

-- Revoking the role immediately removes access, even though this user edited it.
set local role postgres;
update public.organization_memberships set role = 'member' where id = '8a200000-0000-4000-8000-000000000003';
set local role authenticated;
do $$ begin
  if exists(select 1 from public.rehearsal_private_notes) then raise exception 'Former admin retained private notes'; end if;
end $$;

-- Active and inactive members: SELECT returns no private rows;
-- INSERT/RPC fail and UPDATE cannot target any row.
set local role postgres;
do $$
declare actor uuid;
begin
  foreach actor in array array['8a100000-0000-4000-8000-000000000002'::uuid, '8a100000-0000-4000-8000-000000000004'::uuid] loop
    perform set_config('request.jwt.claims', jsonb_build_object('sub', actor, 'role', 'authenticated')::text, true);
    set local role authenticated;
    if exists(select 1 from public.rehearsal_private_notes) then raise exception 'Unauthorized private note read'; end if;
    update public.rehearsal_private_notes set notes = 'Unauthorized';
    if found then raise exception 'Unauthorized private note update'; end if;
    begin
      insert into public.rehearsal_private_notes values ('8a300000-0000-4000-8000-000000000001', '8a800000-0000-4000-8000-000000000001', 'Unauthorized');
      raise exception 'Unauthorized private note insert';
    exception when insufficient_privilege then null; end;
    begin
      perform public.save_rehearsal_wrap_up_details('8a300000-0000-4000-8000-000000000001', '8a800000-0000-4000-8000-000000000001',
        'Unauthorized', array[]::uuid[], '[]', '[]', '{"workedOnNotes":"","correctionNotes":"","homeworkNotes":"","pieceNotes":{},"privateNotes":"Unauthorized"}', '[]');
      raise exception 'Unauthorized private note RPC';
    exception when insufficient_privilege then null; end;
    set local role postgres;
  end loop;
end $$;

set local role anon;
do $$ begin
  begin
    perform notes from public.rehearsal_private_notes;
    raise exception 'Anonymous private note read';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.rehearsal_private_notes values ('8a300000-0000-4000-8000-000000000001', '8a800000-0000-4000-8000-000000000001', 'Anonymous');
    raise exception 'Anonymous private note write';
  exception when insufficient_privilege or foreign_key_violation then null; end;
end $$;
set local role postgres;
select set_config('request.jwt.claims', '{"sub":"8a100000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
do $$ begin
  perform public.save_rehearsal_wrap_up_details('8a300000-0000-4000-8000-000000000001', '8a800000-0000-4000-8000-000000000001',
    'Member recap', array[]::uuid[], '[]', '[]', '{"workedOnNotes":"","correctionNotes":"","homeworkNotes":"","pieceNotes":{},"privateNotes":""}', '[]');
  if (select private_note.notes from public.rehearsal_private_notes as private_note where rehearsal_id = '8a800000-0000-4000-8000-000000000001') is distinct from '' then
    raise exception 'Private note could not be cleared';
  end if;
end $$;
set local role postgres;
select 'WRAP_UP|PASS|private_notes_authorization_and_atomic_save';
