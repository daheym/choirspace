grant phase3_control_plane_owner, phase3_authorization_owner to postgres with inherit true, set true;

-- The bearer has no auth.uid(). Apply the same active ensemble test to
-- its membership as current_user_readable_projects applies to the viewer.
-- Managers see published concerts through the separate management policy.
CREATE OR REPLACE FUNCTION public.read_calendar_subscription_feed(target_token_hash text) RETURNS TABLE(organization_name text, organization_locale text, organization_timezone text, event_kind text, event_id uuid, ensemble_name text, rehearsal_type text, title text, starts_at timestamp with time zone, ends_at timestamp with time zone, location text, description text, is_cancelled boolean, updated_at timestamp with time zone)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  subscription_record record;
  returned_count integer;
begin
  if target_token_hash is null or target_token_hash !~ '^[0-9a-f]{64}$' then
    return;
  end if;

  select membership.id as membership_id,
         membership.role,
         settings.organization_name,
         settings.locale,
         settings.timezone
  into subscription_record
  from public.calendar_subscription_tokens as subscription
  join public.organization_memberships as membership
    on membership.id = subscription.organization_membership_id
  join public.choir as organization
    on true
  join public.organization_settings as settings
    on settings.id = organization.id
  where subscription.token_hash = target_token_hash
    and subscription.revoked_at is null
    and private.membership_allows_access(
      membership.status, membership.role, membership.guest_access_expires_at,
      membership.onboarding_method, membership.account_setup_status
    )
    and membership.role in ('owner', 'admin', 'member')
    and organization.status = 'active'

    and settings.is_active = true;

  if not found then
    return;
  end if;

  return query
  select feed.*
  from (
  select subscription_record.organization_name::text as organization_name,
         subscription_record.locale::text as organization_locale,
         subscription_record.timezone::text as organization_timezone,
         'rehearsal'::text as event_kind,
         rehearsal.id as event_id,
         ensemble.name as ensemble_name,
         rehearsal.type as rehearsal_type,
         null::text as title,
         rehearsal.starts_at as starts_at,
         rehearsal.ends_at as ends_at,
         rehearsal.location as location,
         null::text as description,
         rehearsal.is_cancelled as is_cancelled,
         rehearsal.updated_at as updated_at
  from public.rehearsals as rehearsal
  join public.ensembles as ensemble
    on ensemble.id = rehearsal.ensemble_id
   and ensemble.status = 'active'
  where rehearsal.member_hidden_at is null
    and rehearsal.starts_at >= now() - interval '90 days'
    and rehearsal.starts_at <= now() + interval '18 months'
    and (
      subscription_record.role in ('owner', 'admin')
      or exists (
        select 1
        from public.ensemble_memberships as ensemble_membership
        where ensemble_membership.organization_membership_id = subscription_record.membership_id
          and ensemble_membership.ensemble_id = rehearsal.ensemble_id
          and (
            rehearsal.audience_scope = 'all'
            or (
              rehearsal.audience_scope = 'selected'
              and ensemble_membership.voice_group_id is not null
              and exists (
                select 1
                from public.rehearsal_voice_groups as audience
                where audience.ensemble_id = rehearsal.ensemble_id
                  and audience.rehearsal_id = rehearsal.id
                  and audience.voice_group_id = ensemble_membership.voice_group_id
              )
            )
          )
      )
    )

  union all

  select subscription_record.organization_name::text,
         subscription_record.locale::text,
         subscription_record.timezone::text,
         'concert'::text,
         project.id,
         null::text,
         null::text,
         project.title,
         project.starts_at,
         null::timestamptz,
         project.location,
         project.description,
         false,
         coalesce(project.updated_at, project.created_at, project.starts_at)
  from public.projects as project
  where project.is_published = true
    and (
      subscription_record.role in ('owner', 'admin')
      or exists (
        select 1
        from public.project_ensembles as target
        join public.ensembles as ensemble
          on ensemble.id = target.ensemble_id and ensemble.status = 'active'
        join public.ensemble_memberships as participant
          on participant.ensemble_id = target.ensemble_id
         and participant.organization_membership_id = subscription_record.membership_id
        where target.project_id = project.id
      )
    )
    and project.starts_at is not null
    and project.starts_at >= now() - interval '90 days'
    and project.starts_at <= now() + interval '18 months'

  union all

  select subscription_record.organization_name::text,
         subscription_record.locale::text,
         subscription_record.timezone::text,
         'calendar_event'::text,
         calendar_event.id,
         null::text,
         null::text,
         calendar_event.title,
         calendar_event.starts_at,
         calendar_event.ends_at,
         calendar_event.location,
         calendar_event.description,
         calendar_event.is_cancelled,
         coalesce(
           calendar_event.updated_at,
           calendar_event.created_at,
           calendar_event.starts_at
         )
  from public.calendar_events as calendar_event
  where calendar_event.visibility = 'members'
    and calendar_event.member_hidden_at is null
    and calendar_event.starts_at >= now() - interval '90 days'
    and calendar_event.starts_at <= now() + interval '18 months'
  ) as feed
  order by feed.starts_at, feed.event_kind, feed.event_id;

  get diagnostics returned_count = row_count;
  if returned_count = 0 then
    return query select
      subscription_record.organization_name::text,
      subscription_record.locale::text,
      subscription_record.timezone::text,
      null::text,
      null::uuid,
      null::text,
      null::text,
      null::text,
      null::timestamptz,
      null::timestamptz,
      null::text,
      null::text,
      null::boolean,
      null::timestamptz;
  end if;
end;
$_$;

-- Status determines discovery, never authorization. Retain the optimized
-- bulk projections and storage candidate checks alongside the scalar check.

CREATE OR REPLACE FUNCTION private.can_read_ensemble_piece(target_ensemble_id uuid, target_piece_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
select target_ensemble_id is not null
    and target_piece_id is not null
    and (
      private.has_org_capability(
        'content_management'
      )
      or (
        private.has_exact_ensemble_access(
          target_ensemble_id
        )
        and exists (
          select 1
          from public.ensemble_pieces as association
          join public.pieces as piece
            on piece.id = association.piece_id
          where association.ensemble_id = target_ensemble_id
            and association.piece_id = target_piece_id
            and association.status = 'active'
            and piece.is_visible = true
        )
        and (
          not private.is_active_guest()
          or exists (
            select 1
            from public.project_pieces as program_piece
            join public.projects as project
              on project.id = program_piece.project_id
            join public.project_ensembles as project_ensemble
              on project_ensemble.project_id = project.id
            where program_piece.piece_id = target_piece_id
              and project.is_published = true
              and project_ensemble.ensemble_id = target_ensemble_id
          )
        )
      )
    );
$$;

CREATE OR REPLACE FUNCTION private.can_read_storage_object_candidate(target_bucket_id text, target_object_name text, target_metadata jsonb, caller_scopes jsonb) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  actor_id uuid := nullif(caller_scopes ->> 'userId', '')::uuid;
  binding record;
  binding_is_valid boolean := false;
  binding_membership_role text;
  resolved_count integer := 0;
  resolved_access boolean := false;
  target_mime_type text;

begin
  if actor_id is null then
    return false;
  end if;

  if target_bucket_id = 'organization-branding'
     and target_object_name ~
       '^organization/00000000-0000-0000-0000-000000000001/[a-z0-9][a-z0-9._-]*$' then
    return exists (
      select 1
      from pg_catalog.jsonb_to_recordset(
        caller_scopes -> 'memberships'
      ) as membership(
        role text,
        "guestCanViewSheetMusic" boolean
      )
      where membership.role in ('owner', 'admin')
    );
  end if;

  select
    candidate.bucket_id,
    candidate.object_name,
    candidate.resource_kind,
    candidate.resource_id,
    candidate.reserved_by,
    candidate.state,
    candidate.cleanup_authorized_by,
    candidate.cleanup_authorized_generation,
    candidate.cleanup_generation,
    candidate.cleanup_authorized_at,
    candidate.cleanup_requested_at,
    candidate.cleanup_authorization_expires_at
  into binding
  from private.storage_object_bindings as candidate

  where candidate.bucket_id = target_bucket_id
    and candidate.object_name = target_object_name;

  if not found then
    return false;
  end if;

  select membership.role into binding_membership_role
  from pg_catalog.jsonb_to_recordset(
    caller_scopes -> 'memberships'
  ) as membership(
    role text,
    "guestCanViewSheetMusic" boolean
  );

  if binding_membership_role in ('owner', 'admin') then
    if binding.state = 'finalized' then
      return true;
    end if;
    if binding.state in ('reserved', 'claimed')
       and binding.reserved_by = actor_id then
      return true;
    end if;
    if binding.state = 'cleanup'
       and binding.cleanup_authorized_by = actor_id
       and binding.cleanup_authorized_generation = binding.cleanup_generation
       and binding.cleanup_authorized_at >= binding.cleanup_requested_at
       and binding.cleanup_authorization_expires_at >
         pg_catalog.clock_timestamp() then
      return true;
    end if;
  end if;

  if binding.state <> 'finalized' or binding.resource_id is null then
    return false;
  end if;

  binding_is_valid := case binding.resource_kind
    when 'piece_file' then exists (
      select 1
      from public.piece_files as file
      where file.id = binding.resource_id
        and file.storage_path = binding.object_name
        and binding.bucket_id = 'choir-files'
    )
    when 'piece_reference_recording' then exists (
      select 1
      from public.piece_reference_recordings as reference
      where reference.id = binding.resource_id
        and reference.storage_path = binding.object_name
        and binding.bucket_id = 'choir-files'
    )
    when 'learning_resource_pdf' then exists (
      select 1
      from public.learning_resources as resource
      where resource.id = binding.resource_id
        and resource.file_path = binding.object_name
        and binding.bucket_id = 'choir-files'
    )
    when 'learning_resource_musicxml' then exists (
      select 1
      from public.learning_resources as resource
      where resource.id = binding.resource_id
        and resource.musicxml_file_path = binding.object_name
        and binding.bucket_id = 'choir-files'
    )
    when 'learning_resource_audio' then exists (
      select 1
      from public.learning_resources as resource
      where resource.id = binding.resource_id
        and resource.audio_file_path = binding.object_name
        and binding.bucket_id = 'choir-files'
    )
    when 'concert_recording' then exists (
      select 1
      from public.recordings as recording
      where recording.id = binding.resource_id
        and recording.storage_path = binding.object_name
        and binding.bucket_id = 'concert-recordings'
    )
    else false
  end;

  if not binding_is_valid then
    return false;
  end if;

  if target_bucket_id = 'choir-files' then
    if target_object_name is null
       or target_object_name = ''
       or target_object_name is distinct from
         pg_catalog.btrim(target_object_name)
       or exists (
         select 1
         from pg_catalog.unnest(
           pg_catalog.string_to_array(target_object_name, '/')
         ) as segment(value)
         where segment.value in ('', '.', '..')
       )
       or pg_catalog.jsonb_typeof(target_metadata) is distinct from
         'object' then
      return false;
    end if;

    target_mime_type := pg_catalog.btrim(target_metadata ->> 'mimetype');
    if target_mime_type is null or target_mime_type = '' then
      return false;
    end if;

    with participants as materialized (
      select participant.*
      from pg_catalog.jsonb_to_recordset(
        caller_scopes -> 'participants'
      ) as participant(
        role text,
        "guestCanViewSheetMusic" boolean,
        "ensembleId" uuid,
        "voiceGroupId" uuid
      )
    ),
    readable_associations as materialized (
      select
        participant.role,
        participant."guestCanViewSheetMusic" as guest_can_view_sheet_music,
        participant."ensembleId" as ensemble_id,
        participant."voiceGroupId" as voice_group_id,
        association.id as ensemble_piece_id,
        association.piece_id
      from participants as participant
      join public.ensemble_pieces as association
        on association.ensemble_id = participant."ensembleId"
      join public.pieces as piece
        on piece.id = association.piece_id
       and piece.is_visible = true
      where association.status = 'active'
      and (
        participant.role <> 'guest'
        or exists (
          select 1
          from public.project_pieces as project_piece
          join public.projects as project
            on project.id = project_piece.project_id
           and project.is_published = true
          join public.project_ensembles as project_ensemble
            on project_ensemble.project_id = project.id
           and project_ensemble.ensemble_id = participant."ensembleId"
          where project_piece.piece_id = association.piece_id
        )
      )
    ),
    candidates as (
      select
        case file.file_type
          when 'pdf' then target_mime_type = 'application/pdf'
          when 'audio' then target_mime_type in (
            'audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav',
            'audio/mp4', 'audio/aac', 'audio/ogg',
            'application/octet-stream'
          )
          when 'musicxml' then target_mime_type in (
            'application/vnd.recordare.musicxml+xml',
            'application/vnd.recordare.musicxml',
            'application/musicxml+xml', 'application/xml', 'text/xml'
          )
          when 'text' then target_mime_type = 'text/plain'
          when 'other' then target_mime_type = 'application/octet-stream'
          else false
        end as metadata_is_consistent,
        (
          exists (
            select 1
            from readable_associations as readable
            join public.ensemble_piece_file_audiences as audience
              on audience.ensemble_id = readable.ensemble_id
             and audience.ensemble_piece_id = readable.ensemble_piece_id
             and audience.piece_id = readable.piece_id
             and audience.piece_file_id = file.id
            where readable.piece_id = file.piece_id
              and (
                (
                  readable.role = 'member'
                  and (
                    file.file_type = 'audio'
                    or (file.file_type = 'musicxml' and file.is_musicxml_playback)
                    or audience.audience_scope = 'all'
                    or (
                      audience.audience_scope = 'selected'
                      and exists (
                        select 1
                        from public.ensemble_piece_file_voice_groups
                          as voice_audience
                        where voice_audience.ensemble_id =
                              audience.ensemble_id
                          and voice_audience.audience_id = audience.id
                          and voice_audience.voice_group_id =
                              readable.voice_group_id
                      )
                    )
                  )
                )
                or (
                  readable.role = 'guest'
                  and readable.guest_can_view_sheet_music = true
                  and file.file_type = 'pdf'
                  and file.is_sheet_music = true
                  and audience.audience_scope = 'all'
                )
              )
          )
          or exists (
            select 1
            from public.playback_tracks as track
            join public.playback_sets as playback_set
              on playback_set.piece_id = track.piece_id
             and playback_set.ensemble_id = track.ensemble_id
             and playback_set.id = track.playback_set_id
             and playback_set.mode = 'mixer_ready'
             and playback_set.synchronization_status = 'duration_validated'
            join participants as participant
              on participant."ensembleId" = track.ensemble_id
             and participant.role = 'member'
            where track.piece_id = file.piece_id
              and track.piece_file_id = file.id
              and exists (
                select 1
                from readable_associations as readable_piece
                where readable_piece.piece_id = track.piece_id
                  and readable_piece.role = 'member'
              )
          )
        ) as actor_is_authorized
      from public.piece_files as file
      where binding.resource_kind = 'piece_file'
        and file.id = binding.resource_id
        and file.storage_path = target_object_name

      union all

      select
        target_mime_type in (
          'audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav',
          'audio/mp4', 'audio/aac', 'audio/ogg',
          'application/octet-stream'
        ),
        reference.is_published = true
        and exists (
          select 1
          from readable_associations as readable
          where readable.piece_id = reference.piece_id
        )
      from public.piece_reference_recordings as reference
      where binding.resource_kind = 'piece_reference_recording'
        and reference.id = binding.resource_id
        and reference.storage_path = target_object_name

      union all

      select
        target_mime_type = 'application/pdf',
        resource.is_visible = true
        and exists (
          select 1
          from pg_catalog.jsonb_to_recordset(
            caller_scopes -> 'memberships'
          ) as membership(
            role text,
            "guestCanViewSheetMusic" boolean
          )
          where membership.role = 'member'
        )
      from public.learning_resources as resource
      where binding.resource_kind = 'learning_resource_pdf'
        and resource.id = binding.resource_id
        and resource.resource_type in (
          'pdf', 'pdf_youtube', 'musicxml_exercise'
        )
        and resource.file_path = target_object_name

      union all

      select
        target_mime_type in (
          'application/vnd.recordare.musicxml+xml',
          'application/vnd.recordare.musicxml',
          'application/musicxml+xml', 'application/xml', 'text/xml'
        ),
        resource.is_visible = true
        and exists (
          select 1
          from pg_catalog.jsonb_to_recordset(
            caller_scopes -> 'memberships'
          ) as membership(
            role text,
            "guestCanViewSheetMusic" boolean
          )
          where membership.role = 'member'
        )
      from public.learning_resources as resource
      where binding.resource_kind = 'learning_resource_musicxml'
        and resource.id = binding.resource_id
        and resource.resource_type = 'musicxml_exercise'
        and resource.musicxml_file_path = target_object_name

      union all

      select
        target_mime_type in (
          'audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav',
          'audio/mp4', 'audio/aac', 'audio/ogg',
          'application/octet-stream'
        ),
        resource.is_visible = true
        and exists (
          select 1
          from pg_catalog.jsonb_to_recordset(
            caller_scopes -> 'memberships'
          ) as membership(
            role text,
            "guestCanViewSheetMusic" boolean
          )
          where membership.role = 'member'
        )
      from public.learning_resources as resource
      where binding.resource_kind = 'learning_resource_audio'
        and resource.id = binding.resource_id
        and resource.resource_type = 'musicxml_exercise'
        and resource.audio_file_path = target_object_name
    )
    select
      pg_catalog.count(*)::integer,
      coalesce(pg_catalog.bool_and(
        candidate.metadata_is_consistent
        and candidate.actor_is_authorized
      ), false)
    into resolved_count, resolved_access
    from candidates as candidate;

    return resolved_count = 1 and resolved_access;
  end if;

  if target_bucket_id = 'concert-recordings' then
    return exists (
      with participants as materialized (
        select participant.*
        from pg_catalog.jsonb_to_recordset(
          caller_scopes -> 'participants'
        ) as participant(
          role text,
          "guestCanViewSheetMusic" boolean,
          "ensembleId" uuid,
          "voiceGroupId" uuid
        )
      ),
      readable_associations as materialized (
        select
          participant.role,
          participant."ensembleId" as ensemble_id,
          association.piece_id
        from participants as participant
        join public.ensemble_pieces as association
          on association.ensemble_id = participant."ensembleId"
        join public.pieces as piece
          on piece.id = association.piece_id
         and piece.is_visible = true
        where association.status = 'active'
        and (
          participant.role <> 'guest'
          or exists (
            select 1
            from public.project_pieces as project_piece
            join public.projects as project
              on project.id = project_piece.project_id
             and project.is_published = true
            join public.project_ensembles as project_ensemble
              on project_ensemble.project_id = project.id
             and project_ensemble.ensemble_id = participant."ensembleId"
            where project_piece.piece_id = association.piece_id
          )
        )
      )
      select 1
      from public.recordings as recording
      where binding.resource_kind = 'concert_recording'
        and recording.id = binding.resource_id
        and recording.storage_path = target_object_name
        and recording.is_published = true
        and (
          exists (
            select 1
            from pg_catalog.jsonb_to_recordset(
              caller_scopes -> 'memberships'
            ) as membership(
              role text,
              "guestCanViewSheetMusic" boolean
            )
            where membership.role in ('owner', 'admin')
          )
          or exists (
            select 1
            from public.projects as project
            join public.project_ensembles as project_ensemble
              on project_ensemble.project_id = project.id
            join participants as participant
              on participant."ensembleId" = project_ensemble.ensemble_id
            where project.id = recording.project_id
              and project.is_published = true
          )
        )
        and (
          recording.piece_id is null
          or exists (
            select 1
            from readable_associations as readable
            where readable.piece_id = recording.piece_id
          )
        )
    );
  end if;

  return false;
end;
$_$;

CREATE OR REPLACE FUNCTION private.current_user_readable_ensemble_pieces() RETURNS TABLE(ensemble_id uuid, ensemble_piece_id uuid, piece_id uuid, member_role text, voice_group_id uuid, guest_can_view_sheet_music boolean)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
BEGIN
 RETURN QUERY

  select distinct
    participant.ensemble_id,
    association.id,
    association.piece_id,
    participant.member_role,
    participant.voice_group_id,
    participant.guest_can_view_sheet_music
  from private.current_user_participant_ensembles() as participant
  join public.ensemble_pieces as association
    on association.ensemble_id = participant.ensemble_id
  join public.pieces as piece
    on piece.id = association.piece_id
   and piece.is_visible = true
  where association.status = 'active'
  and (
    participant.member_role <> 'guest'
    or exists (
      select 1
      from public.project_pieces as project_piece
      join public.projects as project
        on project.id = project_piece.project_id
       and project.is_published = true
      join public.project_ensembles as project_ensemble
        on project_ensemble.project_id = project.id
       and project_ensemble.ensemble_id = participant.ensemble_id
      where project_piece.piece_id = association.piece_id
    )
  );

END;
$$;

CREATE OR REPLACE FUNCTION private.current_user_readable_piece_files() RETURNS TABLE(piece_file_id uuid)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
BEGIN
 RETURN QUERY

  with active_memberships as materialized (
    select
      membership.organization_membership_id,
      membership.member_role as role,
      membership.guest_can_view_sheet_music,
      membership.guest_access_expires_at
    from private.current_active_membership() as membership
  ),
  management_organizations as materialized (
    select true as allowed
    from active_memberships as membership
    where membership.role in ('owner', 'admin')
  ),
  participant_ensembles as materialized (
    select
      membership.organization_membership_id,
      membership.role,
      membership.guest_can_view_sheet_music,
      ensemble_membership.ensemble_id,
      ensemble_membership.voice_group_id
    from active_memberships as membership
    join public.ensemble_memberships as ensemble_membership
      on ensemble_membership.organization_membership_id =
       membership.organization_membership_id
    join public.ensembles as ensemble
      on ensemble.id = ensemble_membership.ensemble_id
     and ensemble.status = 'active'
    where membership.role = 'member'
       or (
         membership.role = 'guest'
         and (
           membership.guest_access_expires_at is null
           or membership.guest_access_expires_at > pg_catalog.now()
         )
       )
  ),
  readable_ensemble_pieces as materialized (
    select
      participant.role,
      participant.guest_can_view_sheet_music,
      participant.ensemble_id,
      participant.voice_group_id,
      association.id as ensemble_piece_id,
      association.piece_id
    from participant_ensembles as participant
    join public.ensemble_pieces as association
      on association.ensemble_id = participant.ensemble_id
    join public.pieces as piece
      on piece.id = association.piece_id
     and piece.is_visible = true
    where association.status = 'active'
    and (
      participant.role <> 'guest'
      or exists (
        select 1
        from public.project_pieces as project_piece
        join public.projects as project
          on project.id = project_piece.project_id
         and project.is_published = true
        join public.project_ensembles as project_ensemble
          on project_ensemble.project_id = project.id
         and project_ensemble.ensemble_id = participant.ensemble_id
        where project_piece.piece_id = association.piece_id
      )
    )
  ),
  audience_visible_files as materialized (
    select
      file.id as piece_file_id
    from readable_ensemble_pieces as readable_piece
    join public.piece_files as file
      on file.piece_id = readable_piece.piece_id
    join public.ensemble_piece_file_audiences as audience
      on audience.ensemble_id = readable_piece.ensemble_id
     and audience.ensemble_piece_id = readable_piece.ensemble_piece_id
     and audience.piece_id = readable_piece.piece_id
     and audience.piece_file_id = file.id
    where (
      readable_piece.role = 'member'
      and (
        (file.file_type = 'audio' or (file.file_type = 'musicxml' and file.is_musicxml_playback))
        or audience.audience_scope = 'all'
        or (
          audience.audience_scope = 'selected'
          and exists (
            select 1
            from public.ensemble_piece_file_voice_groups as voice_audience
            where voice_audience.ensemble_id = audience.ensemble_id
              and voice_audience.audience_id = audience.id
              and voice_audience.voice_group_id = readable_piece.voice_group_id
          )
        )
      )
    )
    or (
      readable_piece.role = 'guest'
      and readable_piece.guest_can_view_sheet_music = true
      and file.file_type = 'pdf'
      and file.is_sheet_music = true
      and audience.audience_scope = 'all'
    )
  ),
  member_readable_pieces as materialized (
    select distinct readable_piece.piece_id
    from readable_ensemble_pieces as readable_piece
    where readable_piece.role = 'member'
  ),
  mixer_visible_files as materialized (
    select
      track.piece_file_id
    from public.playback_tracks as track
    join public.playback_sets as playback_set
      on playback_set.piece_id = track.piece_id
     and playback_set.ensemble_id = track.ensemble_id
     and playback_set.id = track.playback_set_id
     and playback_set.mode = 'mixer_ready'
     and playback_set.synchronization_status = 'duration_validated'
    join participant_ensembles as participant
      on participant.ensemble_id = track.ensemble_id
     and participant.role = 'member'
    join member_readable_pieces as readable_piece
      on readable_piece.piece_id = track.piece_id
  )
  select file.id
  from public.piece_files as file
  join management_organizations as management
    on TRUE

  union

  select visible_file.piece_file_id
  from audience_visible_files as visible_file

  union

  select visible_file.piece_file_id
  from mixer_visible_files as visible_file;

END;
$$;

CREATE OR REPLACE FUNCTION private.current_user_readable_pieces() RETURNS TABLE(authorization_keys text[])
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
with active_memberships as materialized (
    select
      membership.organization_membership_id,
      membership.member_role as role,
      membership.guest_access_expires_at
    from private.current_active_membership() as membership
  ),
  management_organizations as materialized (
    select true as allowed
    from active_memberships as membership
    where membership.role in ('owner', 'admin')
  ),
  participant_ensembles as materialized (
    select
      membership.role,
      ensemble_membership.ensemble_id
    from active_memberships as membership
    join public.ensemble_memberships as ensemble_membership
      on ensemble_membership.organization_membership_id =
       membership.organization_membership_id
    join public.ensembles as ensemble
      on ensemble.id = ensemble_membership.ensemble_id
     and ensemble.status = 'active'
    where membership.role = 'member'
       or (
         membership.role = 'guest'
         and (
           membership.guest_access_expires_at is null
           or membership.guest_access_expires_at > pg_catalog.now()
         )
       )
  ),
  participant_readable_pieces as materialized (
    select
      association.piece_id
    from participant_ensembles as participant
    join public.ensemble_pieces as association
      on association.ensemble_id = participant.ensemble_id
    join public.pieces as piece
      on piece.id = association.piece_id
     and piece.is_visible = true
    where association.status = 'active'
    and (
      participant.role <> 'guest'
      or exists (
        select 1
        from public.project_pieces as project_piece
        join public.projects as project
          on project.id = project_piece.project_id
         and project.is_published = true
        join public.project_ensembles as project_ensemble
          on project_ensemble.project_id = project.id
         and project_ensemble.ensemble_id = participant.ensemble_id
        where project_piece.piece_id = association.piece_id
      )
    )
  ),
  authorization_scope as materialized (
    select
      'manage' as authorization_key
    from management_organizations as management

    union

    select
      'piece:' || readable_piece.piece_id::text
    from participant_readable_pieces as readable_piece
  )
  select coalesce(
    pg_catalog.array_agg(
      scope.authorization_key
      order by scope.authorization_key
    ),
    array[]::text[]
  ) as authorization_keys
  from authorization_scope as scope;
$$;

-- Only permanent piece deletion removes its associations. The assignment
-- FK still prevents deleting an association on its own. Check it at statement
-- end so both cascades from pieces can finish in either order.
alter table public.ensemble_pieces
  drop constraint ensemble_pieces_organization_piece_fkey,
  add constraint ensemble_pieces_organization_piece_fkey
    foreign key (piece_id) references public.pieces(id) on delete cascade;
alter table public.practice_assignments
  drop constraint practice_assignments_organization_ensemble_piece_fkey,
  add constraint practice_assignments_organization_ensemble_piece_fkey
    foreign key (ensemble_id, piece_id) references public.ensemble_pieces(ensemble_id, piece_id)
    on delete no action;

-- Dropping the piece restriction on a recording could expand its audience.
-- As for programme items, require an explicit edit first.
alter table public.recordings
  drop constraint recordings_organization_piece_fkey,
  add constraint recordings_organization_piece_fkey
    foreign key (piece_id) references public.pieces(id) on delete restrict;

revoke phase3_control_plane_owner, phase3_authorization_owner from postgres granted by postgres;
