grant phase3_control_plane_owner to postgres with inherit true, set true;

CREATE OR REPLACE FUNCTION public.save_rehearsal_wrap_up(target_ensemble_id uuid, target_rehearsal_id uuid, target_archive_summary text, target_piece_ids uuid[], target_assignments jsonb, target_sections jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  rehearsal_row public.rehearsals%rowtype;
  normalized_piece_ids uuid[] := coalesce(target_piece_ids, array[]::uuid[]);
  normalized_assignments jsonb := coalesce(target_assignments, '[]'::jsonb);
  normalized_sections jsonb := coalesce(target_sections, '[]'::jsonb);
  saved_assignment_ids uuid[] := array[]::uuid[];
  saved_section_ids uuid[] := array[]::uuid[];
  removed_section_ids uuid[] := array[]::uuid[];
  item jsonb;
  item_id uuid;
  item_piece_id uuid;
  item_target_rehearsal_id uuid;
  item_voice_group_id uuid;
  item_audio_file_id uuid;
  item_title text;
  item_description text;
  item_due_at timestamptz;
  item_start_measure numeric;
  item_end_measure numeric;
  item_audio_start numeric;
  item_audio_end numeric;
  now_at timestamptz := pg_catalog.now();
begin
  if target_ensemble_id is null
     or target_rehearsal_id is null
     or jsonb_typeof(normalized_assignments) <> 'array'
     or jsonb_typeof(normalized_sections) <> 'array'
     or pg_catalog.char_length(coalesce(target_archive_summary, '')) > 4000
     or cardinality(normalized_piece_ids) > 50
     or jsonb_array_length(normalized_assignments) > 50
     or jsonb_array_length(normalized_sections) > 50
     or cardinality(normalized_piece_ids) <> (
       select count(distinct piece_id)
       from pg_catalog.unnest(normalized_piece_ids) as selected(piece_id)
     ) then
    raise exception 'Wrap-up input is invalid' using errcode = '23514';
  end if;

  select rehearsal.* into rehearsal_row
  from public.rehearsals as rehearsal
  where rehearsal.ensemble_id = target_ensemble_id
    and rehearsal.id = target_rehearsal_id for update;

  if rehearsal_row.id is null then
    raise exception 'Rehearsal was not found in the exact Ensemble'
      using errcode = 'P0002';
  end if;

  if not private.can_manage_rehearsal(
    target_rehearsal_id
  ) then
    raise exception 'Rehearsal wrap-up is not authorized'
      using errcode = '42501';
  end if;

  if rehearsal_row.is_cancelled or coalesce(rehearsal_row.ends_at, rehearsal_row.starts_at) > now_at then
    raise exception 'Rehearsal wrap-up is available after the rehearsal ends'
      using errcode = '23514';
  end if;

  if exists (
    select selected.piece_id
    from pg_catalog.unnest(normalized_piece_ids) as selected(piece_id)
    left join public.ensemble_pieces as association
      on association.ensemble_id = target_ensemble_id
     and association.piece_id = selected.piece_id
    where selected.piece_id is null or association.piece_id is null
  ) then
    raise exception 'Worked-on Pieces must belong to the exact Ensemble'
      using errcode = '23514';
  end if;

  update public.rehearsals
  set archive_summary = nullif(
        pg_catalog.btrim(coalesce(target_archive_summary, '')),
        ''
      ),
      archived_at = coalesce(archived_at, now_at),
      archive_updated_at = now_at
  where ensemble_id = target_ensemble_id
    and id = target_rehearsal_id;

  insert into public.rehearsal_pieces (
    rehearsal_id,
    piece_id,
    planned,
    actually_rehearsed,
    sort_order
  )
  select
    target_rehearsal_id,
    selected.piece_id,
    false,
    true,
    selected.ordinality * 10
  from pg_catalog.unnest(normalized_piece_ids)
    with ordinality as selected(piece_id, ordinality)
  on conflict (rehearsal_id, piece_id) do update
  set actually_rehearsed = true,
      sort_order = excluded.sort_order;

  update public.rehearsal_pieces as link
  set actually_rehearsed = false,
      worked_on_note = null
  where link.rehearsal_id = target_rehearsal_id
    and link.planned = true
    and not (link.piece_id = any(normalized_piece_ids));

  delete from public.rehearsal_pieces as link
  where link.rehearsal_id = target_rehearsal_id
    and link.planned = false
    and not (link.piece_id = any(normalized_piece_ids));

  for item in select value from jsonb_array_elements(normalized_assignments)
  loop
    item_id := nullif(item ->> 'id', '')::uuid;
    item_title := nullif(pg_catalog.btrim(item ->> 'title'), '');
    item_description := nullif(
      pg_catalog.btrim(coalesce(item ->> 'description', '')),
      ''
    );
    item_piece_id := nullif(item ->> 'pieceId', '')::uuid;
    item_target_rehearsal_id := nullif(item ->> 'targetRehearsalId', '')::uuid;
    item_due_at := nullif(item ->> 'dueAt', '')::timestamptz;
    item_voice_group_id := nullif(item ->> 'voiceGroupId', '')::uuid;

    if item_id is null
       or item_title is null
       or pg_catalog.char_length(item_title) > 2000
       or pg_catalog.char_length(coalesce(item_description, '')) > 2000
       or item_id = any(saved_assignment_ids)
       or (item_piece_id is not null and not (item_piece_id = any(normalized_piece_ids))) then
      raise exception 'Practice Assignment input is invalid'
        using errcode = '23514';
    end if;

    if exists (
      select 1
      from public.practice_assignments as assignment
      where assignment.id = item_id
        and (
          assignment.ensemble_id is distinct from target_ensemble_id
          or assignment.source_rehearsal_id is distinct from target_rehearsal_id
        )
    ) then
      raise exception 'Practice Assignment ID belongs to another source'
        using errcode = '23514';
    end if;

    if item_piece_id is not null and not exists (
      select 1
      from public.ensemble_pieces as association
      where association.ensemble_id = target_ensemble_id
        and association.piece_id = item_piece_id
    ) then
      raise exception 'Practice Assignment Piece is outside the exact Ensemble'
        using errcode = '23514';
    end if;

    if item_target_rehearsal_id is not null and not exists (
      select 1
      from public.rehearsals as target_rehearsal
      where target_rehearsal.ensemble_id = target_ensemble_id
        and target_rehearsal.id = item_target_rehearsal_id
        and target_rehearsal.id <> target_rehearsal_id
    ) then
      raise exception 'Practice Assignment target Rehearsal is invalid'
        using errcode = '23514';
    end if;

    if item_voice_group_id is not null and not exists (
      select 1
      from public.voice_groups as voice_group
      where voice_group.ensemble_id = target_ensemble_id
        and voice_group.id = item_voice_group_id
        and voice_group.is_active = true
    ) then
      raise exception 'Practice Assignment Voice Group is invalid'
        using errcode = '23514';
    end if;

    if item -> 'keepExisting' = 'true'::jsonb then
      perform 1 from public.practice_assignments a
        where a.id = item_id and a.source_rehearsal_id = target_rehearsal_id
          and a.ensemble_id = target_ensemble_id;
      if not found then
        raise exception 'Assignment no longer exists' using errcode = '40001';
      end if;
      saved_assignment_ids := array_append(saved_assignment_ids, item_id);
      continue;
    end if;

    insert into public.practice_assignments (
      id,
      ensemble_id,
      source_rehearsal_id,
      piece_id,
      rehearsal_id,
      title,
      description,
      due_at,
      audience_scope,
      sort_order,
      is_active
    ) values (
      item_id,
      target_ensemble_id,
      target_rehearsal_id,
      item_piece_id,
      item_target_rehearsal_id,
      item_title,
      item_description,
      item_due_at,
      case when item_voice_group_id is null then 'all' else 'selected' end,
      (cardinality(saved_assignment_ids) + 1) * 10,
      true
    )
    on conflict (id) do update
    set piece_id = excluded.piece_id,
        rehearsal_id = excluded.rehearsal_id,
        title = excluded.title,
        description = excluded.description,
        due_at = excluded.due_at,
        audience_scope = excluded.audience_scope,
        sort_order = excluded.sort_order
    where practice_assignments.ensemble_id = target_ensemble_id
      and practice_assignments.source_rehearsal_id = target_rehearsal_id;
    if not found then
      raise exception 'Assignment source changed' using errcode = '40001';
    end if;

    delete from public.practice_assignment_voice_groups as audience
    where audience.ensemble_id = target_ensemble_id
      and audience.practice_assignment_id = item_id;

    if item_voice_group_id is not null then
      insert into public.practice_assignment_voice_groups (
        ensemble_id,
        practice_assignment_id,
        voice_group_id
      ) values (
        target_ensemble_id,
        item_id,
        item_voice_group_id
      );
    end if;

    saved_assignment_ids := array_append(saved_assignment_ids, item_id);
  end loop;

  -- Absence is never consent. Only the version-checked details RPC removes tasks.
  for item in select value from jsonb_array_elements(normalized_sections)
  loop
    item_id := nullif(item ->> 'id', '')::uuid;
    item_piece_id := nullif(item ->> 'pieceId', '')::uuid;
    item_title := nullif(pg_catalog.btrim(item ->> 'title'), '');
    item_description := nullif(
      pg_catalog.btrim(coalesce(item ->> 'description', '')),
      ''
    );
    item_start_measure := nullif(item ->> 'startMeasure', '')::numeric;
    item_end_measure := nullif(item ->> 'endMeasure', '')::numeric;
    item_voice_group_id := nullif(item ->> 'voiceGroupId', '')::uuid;
    item_audio_file_id := nullif(item ->> 'audioFileId', '')::uuid;
    item_audio_start := nullif(item ->> 'audioStartSeconds', '')::numeric;
    item_audio_end := nullif(item ->> 'audioEndSeconds', '')::numeric;

    if item_id is null
       or item_piece_id is null
       or item_title is null
       or pg_catalog.char_length(item_title) > 2000
       or pg_catalog.char_length(coalesce(item_description, '')) > 2000
       or item_start_measure is null
       or item_end_measure is null
       or item_start_measure <= 0
       or item_end_measure < item_start_measure
       or item_start_measure * 2 <> trunc(item_start_measure * 2)
       or item_end_measure * 2 <> trunc(item_end_measure * 2)
       or item_id = any(saved_section_ids)
       or not (item_piece_id = any(normalized_piece_ids))
       or ((item_audio_start is null) <> (item_audio_end is null))
       or (item_audio_start is not null and item_audio_start < 0)
       or (item_audio_start is not null and item_audio_end <= item_audio_start)
       or (item_audio_file_id is null and item_audio_start is not null) then
      raise exception 'Difficult Passage input is invalid'
        using errcode = '23514';
    end if;

    if exists (
      select 1
      from public.practice_sections as section
      where section.id = item_id
        and (
          not (
            section.source_rehearsal_id = target_rehearsal_id
            and section.source_ensemble_id = target_ensemble_id
          )
        )
        and not exists (
          select 1
          from public.rehearsal_practice_sections as existing_link
          where existing_link.ensemble_id = target_ensemble_id
            and existing_link.rehearsal_id = target_rehearsal_id
            and existing_link.practice_section_id = section.id
        )
    ) then
      raise exception 'Difficult Passage ID belongs to another source'
        using errcode = '23514';
    end if;

    if not exists (
      select 1
      from public.ensemble_pieces as association
      where association.ensemble_id = target_ensemble_id
        and association.piece_id = item_piece_id
    ) then
      raise exception 'Difficult Passage Piece is outside the exact Ensemble'
        using errcode = '23514';
    end if;

    if item_voice_group_id is not null and not exists (
      select 1
      from public.voice_groups as voice_group
      where voice_group.ensemble_id = target_ensemble_id
        and voice_group.id = item_voice_group_id
        and voice_group.is_active = true
    ) then
      raise exception 'Difficult Passage Voice Group is invalid'
        using errcode = '23514';
    end if;

    if item_audio_file_id is not null and not exists (
      select 1
      from public.piece_files as audio_file
      where audio_file.piece_id = item_piece_id
        and audio_file.id = item_audio_file_id
        and audio_file.file_type = 'audio'
    ) then
      raise exception 'Difficult Passage Playback is invalid'
        using errcode = '23514';
    end if;

    insert into public.practice_sections (
      id,
      source_ensemble_id,
      source_rehearsal_id,
      piece_id,
      title,
      description,
      start_measure,
      end_measure,
      audio_file_id,
      audio_start_seconds,
      audio_end_seconds,
      default_tempo_percent,
      sort_order,
      is_active
    ) values (
      item_id,
      target_ensemble_id,
      target_rehearsal_id,
      item_piece_id,
      item_title,
      item_description,
      item_start_measure,
      item_end_measure,
      item_audio_file_id,
      item_audio_start,
      item_audio_end,
      100,
      (cardinality(saved_section_ids) + 1) * 10,
      true
    )
    on conflict (id) do update
    set piece_id = excluded.piece_id,
        title = excluded.title,
        description = excluded.description,
        start_measure = excluded.start_measure,
        end_measure = excluded.end_measure,
        audio_file_id = excluded.audio_file_id,
        audio_start_seconds = excluded.audio_start_seconds,
        audio_end_seconds = excluded.audio_end_seconds,
        sort_order = excluded.sort_order,
        is_active = true;

    insert into public.rehearsal_practice_sections (
      ensemble_id,
      rehearsal_id,
      practice_section_id,
      target_voice_group_id,
      sort_order
    ) values (
      target_ensemble_id,
      target_rehearsal_id,
      item_id,
      item_voice_group_id,
      (cardinality(saved_section_ids) + 1) * 10
    )
    on conflict (rehearsal_id, practice_section_id) do update
    set ensemble_id = excluded.ensemble_id,
        target_voice_group_id = excluded.target_voice_group_id,
        sort_order = excluded.sort_order;

    saved_section_ids := array_append(saved_section_ids, item_id);
  end loop;

  select coalesce(
    array_agg(link.practice_section_id),
    array[]::uuid[]
  ) into removed_section_ids
  from public.rehearsal_practice_sections as link
  where link.ensemble_id = target_ensemble_id
    and link.rehearsal_id = target_rehearsal_id
    and not (link.practice_section_id = any(saved_section_ids));

  delete from public.rehearsal_practice_sections as link
  where link.ensemble_id = target_ensemble_id
    and link.rehearsal_id = target_rehearsal_id
    and not (link.practice_section_id = any(saved_section_ids));

  delete from public.practice_sections as section
  where section.source_ensemble_id = target_ensemble_id
    and section.source_rehearsal_id = target_rehearsal_id
    and section.id = any(removed_section_ids)
    and not exists (
      select 1
      from public.rehearsal_practice_sections as remaining_link
      where remaining_link.practice_section_id = section.id
    );

  return pg_catalog.jsonb_build_object(
    'assignmentIds', to_jsonb(saved_assignment_ids),
    'sectionIds', to_jsonb(saved_section_ids),
    'publishedAt', to_jsonb(now_at)
  );
end;
$$;

revoke phase3_control_plane_owner from postgres granted by postgres;

CREATE OR REPLACE FUNCTION public.save_rehearsal_wrap_up_details(target_ensemble_id uuid, target_rehearsal_id uuid, target_archive_summary text, target_piece_ids uuid[], target_assignments jsonb, target_sections jsonb, target_notes jsonb, target_attendance jsonb) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  result jsonb;
  item jsonb;
  note_key text;
  seen_users uuid[] := array[]::uuid[];
  member_user_id uuid;
  selected_groups uuid[];
  revision jsonb := target_notes -> 'revision';
  rehearsal_version timestamptz;
  existing_versions jsonb;
  removed_ids uuid[];
  confirmed_ids uuid[];
  task_active boolean;
begin
  -- New clients reset their range when changing Piece. Detach that link before
  -- the canonical upsert changes Piece so its composite FK remains valid.
  -- The canonical save below still validates timing, cancellation and payload;
  -- any failure rolls this preliminary write back in the same transaction.
  if not private.can_manage_rehearsal(target_rehearsal_id) then
    raise exception 'Rehearsal cannot be managed by this caller' using errcode = '42501';
  end if;
  -- Lock before comparing the draft. Hold the parent lock through all child
  -- writes, then lock existing tasks in a stable order against separate edits.
  select updated_at into rehearsal_version from public.rehearsals
    where ensemble_id = target_ensemble_id and id = target_rehearsal_id for update;
  if not found then
    raise exception 'Rehearsal unavailable' using errcode = '42501';
  end if;
  if revision is not null then
    perform 1 from public.practice_assignments a
      where a.ensemble_id = target_ensemble_id and a.source_rehearsal_id = target_rehearsal_id
      order by a.id for update;
    select coalesce(jsonb_object_agg(a.id, a.updated_at), '{}'::jsonb),
           coalesce(array_agg(a.id order by a.id) filter (where not exists (
             select 1 from jsonb_array_elements(target_assignments) t
             where (t ->> 'id')::uuid = a.id
           )), '{}'::uuid[])
    into existing_versions, removed_ids
    from public.practice_assignments a
    where a.ensemble_id = target_ensemble_id and a.source_rehearsal_id = target_rehearsal_id;
    if rehearsal_version is distinct from (revision ->> 'rehearsal')::timestamptz
       or existing_versions is distinct from (
         select coalesce(jsonb_object_agg(k, v::timestamptz), '{}'::jsonb)
         from jsonb_each_text(revision -> 'tasks') as e(k,v)
       ) then
      raise exception 'Wrap-up changed since preview' using errcode = '40001';
    end if;
    select coalesce(array_agg(value::uuid order by value::uuid), '{}'::uuid[])
      into confirmed_ids from jsonb_array_elements_text(target_notes -> 'confirmedRemovals');
    if confirmed_ids is distinct from removed_ids then
      raise exception 'Confirm exact assignment removals' using errcode = '23514';
    end if;
    delete from public.practice_assignments
      where ensemble_id = target_ensemble_id and source_rehearsal_id = target_rehearsal_id
        and id = any(confirmed_ids);
  end if;

  update public.practice_assignments a set practice_section_id = null
  where a.ensemble_id = target_ensemble_id
    and a.source_rehearsal_id = target_rehearsal_id
    and exists (
      select 1 from pg_catalog.jsonb_array_elements(target_assignments) input(item)
      where input.item ? 'taskRange' and a.id = nullif(input.item ->> 'id', '')::uuid
        and a.piece_id is distinct from nullif(input.item ->> 'pieceId', '')::uuid
    );
  -- The canonical function checks the actor, exact Ensemble and rehearsal end
  -- before any write. Any later failure rolls these writes back as well.
  result := public.save_rehearsal_wrap_up(target_ensemble_id, target_rehearsal_id,
    target_archive_summary, target_piece_ids, target_assignments, target_sections
  );

  if pg_catalog.jsonb_typeof(target_notes) is distinct from 'object'
     or pg_catalog.jsonb_typeof(target_notes -> 'pieceNotes') is distinct from 'object'
     or pg_catalog.jsonb_typeof(target_attendance) is distinct from 'array' then
    raise exception 'Wrap-up details are invalid' using errcode = '23514';
  end if;
  foreach note_key in array array['workedOnNotes', 'correctionNotes', 'homeworkNotes'] loop
    if pg_catalog.jsonb_typeof(target_notes -> note_key) is distinct from 'string'
       or pg_catalog.char_length(target_notes ->> note_key) > 4000 then
      raise exception 'Archive note is invalid' using errcode = '23514';
    end if;
  end loop;
  for note_key, item in select key, value from pg_catalog.jsonb_each(target_notes -> 'pieceNotes') loop
    if not (note_key::uuid = any(coalesce(target_piece_ids, array[]::uuid[])))
       or pg_catalog.jsonb_typeof(item) is distinct from 'string'
       or pg_catalog.char_length(item #>> '{}') > 4000 then
      raise exception 'Piece note is invalid' using errcode = '23514';
    end if;
  end loop;

  -- Optional key preserves private notes when an older client publishes a wrap-up.
  if target_notes ? 'privateNotes' then
    if pg_catalog.jsonb_typeof(target_notes -> 'privateNotes') is distinct from 'string'
       or pg_catalog.char_length(target_notes ->> 'privateNotes') > 4000 then
      raise exception 'Private rehearsal note is invalid' using errcode = '23514';
    end if;
    insert into public.rehearsal_private_notes (ensemble_id, rehearsal_id, notes)
    values (target_ensemble_id, target_rehearsal_id,
      pg_catalog.btrim(target_notes ->> 'privateNotes'))
    on conflict (ensemble_id, rehearsal_id) do update set notes = excluded.notes;
  end if;

  update public.rehearsals
  set worked_on_notes = nullif(pg_catalog.btrim(target_notes ->> 'workedOnNotes'), ''),
      correction_notes = nullif(pg_catalog.btrim(target_notes ->> 'correctionNotes'), ''),
      homework_notes = nullif(pg_catalog.btrim(target_notes ->> 'homeworkNotes'), '')
  where ensemble_id = target_ensemble_id and id = target_rehearsal_id;
  if not found then
    raise exception 'Archive notes are not writable' using errcode = '42501';
  end if;

  update public.rehearsal_pieces
  set worked_on_note = nullif(pg_catalog.btrim(target_notes -> 'pieceNotes' ->> piece_id::text), '')
  where rehearsal_id = target_rehearsal_id and piece_id = any(target_piece_ids);

  for item in select value from pg_catalog.jsonb_array_elements(target_attendance) loop
    if pg_catalog.jsonb_typeof(item) is distinct from 'object'
       or pg_catalog.jsonb_typeof(item -> 'userId') is distinct from 'string'
       or coalesce(pg_catalog.jsonb_typeof(item -> 'attended'), '') not in ('boolean', 'null')
       or pg_catalog.jsonb_typeof(item -> 'note') is distinct from 'string'
       or pg_catalog.char_length(item ->> 'note') > 4000 then
      raise exception 'Attendance entry is invalid' using errcode = '23514';
    end if;
    member_user_id := (item ->> 'userId')::uuid;
    if member_user_id = any(seen_users) or not exists (
      select 1 from public.organization_memberships as membership
      join public.ensemble_memberships as ensemble_membership
        on ensemble_membership.organization_membership_id = membership.id
      where membership.user_id = member_user_id
        and membership.status = 'active'
        and membership.role in ('owner', 'admin', 'member')
        and ensemble_membership.ensemble_id = target_ensemble_id
    ) then
      raise exception 'Attendance member is not eligible in this Ensemble' using errcode = '23514';
    end if;
    seen_users := pg_catalog.array_append(seen_users, member_user_id);

    -- Unknown attendance is not absence. Only explicitly recorded states write
    -- a row; former-member evidence and omitted rows remain untouched.
    if item ->> 'attended' is null then
      if nullif(pg_catalog.btrim(item ->> 'note'), '') is not null then
        raise exception 'Choose attendance before adding a note' using errcode = '23514';
      end if;
      continue;
    end if;
    insert into public.rehearsal_attendance (rehearsal_id, user_id, attended, note)
    values (target_rehearsal_id, member_user_id,
      (item ->> 'attended')::boolean, nullif(pg_catalog.btrim(item ->> 'note'), ''))
    on conflict (rehearsal_id, user_id) do update
    set attended = excluded.attended, note = excluded.note;
  end loop;
  -- The canonical save above owns source-Rehearsal validation and
  -- ordering. Apply modern audiences inside this transaction, so no partial
  -- audience or note changes can become visible if any assignment is invalid.
  -- Older wrap-up clients omit taskRange and preserve the existing link.
  for item in select value from pg_catalog.jsonb_array_elements(target_assignments) loop
    if item -> 'keepExisting' = 'true'::jsonb then continue; end if;
    select a.is_active into strict task_active from public.practice_assignments a
      where a.id = (item ->> 'id')::uuid and a.ensemble_id = target_ensemble_id
        and a.source_rehearsal_id = target_rehearsal_id;
    if item ? 'audienceScope' or item ? 'voiceGroupIds' then
      if coalesce(item ->> 'audienceScope', '') not in ('all', 'selected')
         or pg_catalog.jsonb_typeof(item -> 'voiceGroupIds') is distinct from 'array' then
        raise exception 'Practice Assignment audience is invalid' using errcode = '23514';
      end if;
      if pg_catalog.jsonb_array_length(item -> 'voiceGroupIds') > 50
         or exists (select 1 from pg_catalog.jsonb_array_elements(item -> 'voiceGroupIds') g
                    where pg_catalog.jsonb_typeof(g) is distinct from 'string') then
        raise exception 'Practice Assignment Voice Groups are invalid' using errcode = '23514';
      end if;
      select coalesce(array_agg(value::uuid), array[]::uuid[]) into selected_groups
      from pg_catalog.jsonb_array_elements_text(item -> 'voiceGroupIds');
      -- Also validate through the audience RPC when no range editor was sent;
      -- omitted taskRange must not detach an existing supporting passage.
      if not (item ? 'taskRange') then
        perform public.save_practice_assignment_with_audience(target_ensemble_id, (item ->> 'id')::uuid,
          item ->> 'title', item ->> 'description',
          nullif(item ->> 'dueAt', '')::timestamptz,
          nullif(item ->> 'pieceId', '')::uuid,
          nullif(item ->> 'targetRehearsalId', '')::uuid,
          task_active, item ->> 'audienceScope', selected_groups);
      end if;
    end if;
    if item ? 'taskRange' then
      perform public.save_practice_task(target_ensemble_id,
        pg_catalog.jsonb_build_object(
          'id', item ->> 'id', 'pieceId', item ->> 'pieceId', 'title', item ->> 'title',
          'description', item ->> 'description', 'dueAt', item ->> 'dueAt',
          'rehearsalId', item ->> 'targetRehearsalId', 'isActive', task_active,
          'audienceScope', coalesce(item ->> 'audienceScope', case when nullif(item ->> 'voiceGroupId', '') is null then 'all' else 'selected' end),
          'voiceGroupIds', coalesce(item -> 'voiceGroupIds', case when nullif(item ->> 'voiceGroupId', '') is null then '[]'::jsonb else pg_catalog.jsonb_build_array(item ->> 'voiceGroupId') end),
          'rangeMode', item -> 'taskRange' ->> 'rangeMode',
          'practiceSectionId', item -> 'taskRange' ->> 'practiceSectionId',
          'range', item -> 'taskRange' -> 'range'));
    end if;
  end loop;
  return result;
end;
$$;
