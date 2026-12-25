\set ON_ERROR_STOP on

begin;
-- Keep catalog expression deparsing identical for postgres/supabase_admin.
set local search_path = public;
set local row_security = on;
set local statement_timeout = '60s';

-- Layer writes deliberately use invoker helpers. Annotation SELECT resolves
-- authorized layers relationally and retains the volatile read helper only in
-- its caller-owned legacy INSERT ... RETURNING fallback. Freeze only these
-- reviewed policies; all other row-correlated can_* policies still fail.
create temporary table expected_layer_helper_policies (
  tablename name, policyname name, cmd text, expression_hash text
) on commit drop;
insert into expected_layer_helper_policies values
  ('pdf_annotation_layers', 'Create authorized annotation layers', 'INSERT', 'cc1ac027b32a80f88ae8be331c70f5a9'),
  ('pdf_annotation_layers', 'Delete authorized annotation layers', 'DELETE', 'f095840e0290d3a51ec78481ec921800'),
  ('pdf_annotation_layers', 'Read authorized annotation layers', 'SELECT', '9e5fc6f1ed4065a08a3de8dcaab0d1f5'),
  ('pdf_annotations', 'Create authorized layered PDF annotations', 'INSERT', '150ad42e4cb573319e705efea0b8ebbd'),
  ('pdf_annotations', 'Delete authorized layered PDF annotations', 'DELETE', 'd8d17cbd21d0261ebf0a820a0505e490'),
  ('pdf_annotations', 'Read authorized layered PDF annotations', 'SELECT', '01a06b39d84028c348805008cb1294df');

do $$
declare
  helper record;
  target_table pg_catalog.regclass;
begin
  if exists (
    select 1 from expected_layer_helper_policies expected
    where not exists (
      select 1 from pg_catalog.pg_policies policy
      where policy.schemaname = 'public'
        and policy.tablename = expected.tablename
        and policy.policyname = expected.policyname
        and policy.cmd = expected.cmd
        and policy.roles = array['authenticated']::name[]
        and policy.permissive = 'PERMISSIVE'
        and pg_catalog.md5(coalesce(policy.qual, '') || '|' || coalesce(policy.with_check, '')) = expected.expression_hash
    )
  ) then
    raise exception 'Annotation layer helper policy contract drifted';
  end if;

  if exists (
    select 1
    from pg_catalog.pg_policies as policy
    where policy.schemaname = 'public'
      and not exists (
        select 1 from expected_layer_helper_policies expected
        where expected.tablename = policy.tablename
          and expected.policyname = policy.policyname
      )
      and (
        coalesce(policy.qual, '') like '%private.can_%'
        or coalesce(policy.with_check, '') like '%private.can_%'
      )
  ) then
    raise exception 'A public policy still contains private.can_*';
  end if;

  if (
    select pg_catalog.count(*)
    from pg_catalog.pg_policies as policy
    where policy.schemaname = 'storage'
      and policy.tablename = 'objects'
      and (
        coalesce(policy.qual, '') like '%can_%storage_object%'
        or coalesce(policy.with_check, '') like '%can_%storage_object%'
      )
  ) <> 3
  or not exists (
    select 1
    from pg_catalog.pg_policies as policy
    where policy.schemaname = 'storage'
      and policy.tablename = 'objects'
      and policy.policyname = 'Read authorized exact Storage objects'
      and policy.cmd = 'SELECT'
      and policy.roles = array['authenticated']::name[]
      and policy.qual like '%storage.allow_any_operation%'
      and policy.qual like '%can_read_storage_object_candidate%'
      and policy.qual like '%current_storage_read_scopes%'
      and policy.with_check is null
      and pg_catalog.md5(policy.qual) = '8e2991c7f76594b7b100bcb95e836b2c'
  ) then
    raise exception 'Storage candidate-first exception drifted';
  end if;

  for helper in
    select *
    from (values
      ('private.current_active_membership()', false),
      ('private.current_user_management_access()', true),
      ('private.current_user_content_access()', true),
      ('private.current_user_managed_active_ensembles()', true),
      ('private.current_user_participant_ensembles()', true),
      ('private.current_user_readable_ensemble_pieces()', true),
      ('private.current_user_readable_piece_keys()', true),
      ('private.current_user_readable_ensemble_piece_files()', true),
      ('private.current_user_readable_piece_file_keys()', true),
      ('private.current_user_readable_projects()', true),
      ('private.current_user_authorized_pdf_piece_files()', true),
      ('private.current_user_readable_playback_tracks()', true),
      ('private.current_user_readable_voice_groups()', true),
      ('private.current_user_manageable_rehearsals()', true),
      ('private.current_user_readable_rehearsals()', true),
      ('private.current_user_manageable_rehearsal_attendance_targets()', true),
      ('private.current_user_readable_rehearsal_piece_keys()', true),
      ('private.current_user_managed_active_practice_sections()', true),
      ('private.current_user_readable_rehearsal_practice_sections()', true),
      ('private.current_user_readable_practice_assignments()', true),
      ('private.current_user_readable_shared_practice_sections()', true)
    ) as expected(signature, authenticated_execute)
  loop
    if not exists (
      select 1
      from pg_catalog.pg_proc as function_row
      join pg_catalog.pg_roles as owner_role
        on owner_role.oid = function_row.proowner
      where function_row.oid = helper.signature::pg_catalog.regprocedure
        and function_row.proowner = 'phase3_authorization_owner'::pg_catalog.regrole
        and function_row.prosecdef = true
        and function_row.provolatile = 's'
        and function_row.proretset = true
        and function_row.proconfig @> array['search_path=""']::text[]
        and owner_role.rolcanlogin = false
        and owner_role.rolinherit = false
        and owner_role.rolbypassrls = true
    )
    or pg_catalog.has_function_privilege(
      'authenticated', helper.signature::pg_catalog.regprocedure, 'EXECUTE'
    ) is distinct from helper.authenticated_execute
    or pg_catalog.has_function_privilege(
      'public', helper.signature::pg_catalog.regprocedure, 'EXECUTE'
    )
    or pg_catalog.has_function_privilege(
      'anon', helper.signature::pg_catalog.regprocedure, 'EXECUTE'
    )
    or pg_catalog.has_function_privilege(
      'service_role', helper.signature::pg_catalog.regprocedure, 'EXECUTE'
    ) then
      raise exception 'Set helper metadata/ACL drift: %', helper.signature;
    end if;
  end loop;

  foreach target_table in array array[
    'public.concert_program_items'::pg_catalog.regclass,
    'public.ensemble_piece_file_audiences'::pg_catalog.regclass,
    'public.ensemble_pieces'::pg_catalog.regclass,
    'public.measure_time_maps'::pg_catalog.regclass,
    'public.pdf_annotations'::pg_catalog.regclass,
    'public.pdf_annotation_layers'::pg_catalog.regclass,
    'public.piece_reference_recordings'::pg_catalog.regclass,
    'public.playback_sets'::pg_catalog.regclass,
    'public.playback_tracks'::pg_catalog.regclass,
    'public.practice_assignment_voice_groups'::pg_catalog.regclass,
    'public.practice_assignments'::pg_catalog.regclass,
    'public.practice_sections'::pg_catalog.regclass,
    'public.project_ensembles'::pg_catalog.regclass,
    'public.project_pieces'::pg_catalog.regclass,
    'public.projects'::pg_catalog.regclass,
    'public.recordings'::pg_catalog.regclass,
    'public.rehearsal_attendance'::pg_catalog.regclass,
    'public.rehearsal_pieces'::pg_catalog.regclass,
    'public.rehearsal_practice_sections'::pg_catalog.regclass,
    'public.rehearsal_voice_groups'::pg_catalog.regclass,
    'public.rehearsals'::pg_catalog.regclass,
    'public.voice_groups'::pg_catalog.regclass
  ]
  loop
    if not exists (
      select 1
      from pg_catalog.pg_class as relation
      where relation.oid = target_table
        and relation.relowner = 'postgres'::pg_catalog.regrole
        and relation.relrowsecurity = true
        and relation.relforcerowsecurity = false
    ) then
      raise exception 'Target relation owner/RLS drift: %', target_table;
    end if;
  end loop;

  if (
    select pg_catalog.count(*)
    from pg_catalog.pg_auth_members as membership
    where membership.roleid = 'phase3_authorization_owner'::pg_catalog.regrole
      and membership.member = 'postgres'::pg_catalog.regrole
  ) <> 1
  or not exists (
    select 1
    from pg_catalog.pg_auth_members as membership
    where membership.roleid = 'phase3_authorization_owner'::pg_catalog.regrole
      and membership.member = 'postgres'::pg_catalog.regrole
      and membership.grantor = 'supabase_admin'::pg_catalog.regrole
      and membership.admin_option = true
      and membership.inherit_option = false
      and membership.set_option = false
  )
  or pg_catalog.has_schema_privilege(
    'phase3_authorization_owner', 'private', 'CREATE'
  ) then
    raise exception 'Authorization-owner membership/schema state was not restored';
  end if;
end;
$$;
select 'PUBLIC_RLS|PASS|catalog_acl_owner_search_path_role_and_storage_exception';

create function pg_temp.legacy_public_visibility(target_user_id uuid)
returns table (
  table_name text,
  row_key text
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.json_build_object(
      'sub', target_user_id,
      'role', 'authenticated'
    )::text,
    true
  );

  return query
  select 'concert_program_items'::text,
    pg_catalog.jsonb_build_array(item.id)::text
  from public.concert_program_items as item
  where private.can_read_project(item.concert_id)
    and (
      item.item_type = 'break'
      or private.can_read_piece(item.piece_id)
    )

  union all
  select 'ensemble_piece_file_audiences',
    pg_catalog.jsonb_build_array(audience.id)::text
  from public.ensemble_piece_file_audiences as audience
  where private.has_org_capability('content_management'
    )
    or private.can_read_ensemble_piece_file(
      audience.ensemble_id,
      audience.piece_id,
      audience.piece_file_id
    )

  union all
  select 'ensemble_pieces',
    pg_catalog.jsonb_build_array(association.id)::text
  from public.ensemble_pieces as association
  where private.can_read_ensemble_piece(
    association.ensemble_id,
    association.piece_id
  )

  union all
  select 'measure_time_maps',
    pg_catalog.jsonb_build_array(measure_map.id)::text
  from public.measure_time_maps as measure_map
  where private.has_org_capability('content_management'
    )
    or (
      measure_map.is_active = true
      and private.can_read_piece(measure_map.piece_id
      )
      and private.can_read_piece_file(
        measure_map.piece_id,
        measure_map.audio_file_id
      )
    )

  union all
  select 'pdf_annotations',
    pg_catalog.jsonb_build_array(annotation.id)::text
  from public.pdf_annotations as annotation
  where exists (
      select 1 from public.pdf_annotation_layers layer
      where layer.id = annotation.layer_id
        and layer.piece_file_id = annotation.piece_file_id
        and (layer.layer_type = 'shared' or layer.owner_user_id = auth.uid())
    )
    and private.has_org_capability('content_read'
    )
    and exists (
      select 1
      from public.piece_files as file
      where file.id = annotation.piece_file_id
        and file.file_type = 'pdf'
        and private.can_read_piece_file(file.piece_id, file.id
        )
    )

  union all
  select 'piece_reference_recordings',
    pg_catalog.jsonb_build_array(recording.id)::text
  from public.piece_reference_recordings as recording
  where private.has_org_capability('content_management'
    )
    or (
      recording.is_published = true
      and private.can_read_piece(recording.piece_id)
    )

  union all
  select 'playback_sets',
    pg_catalog.jsonb_build_array(playback_set.id)::text
  from public.playback_sets as playback_set
  where private.has_org_capability('content_management'
    )
    or (
      playback_set.mode = 'traditional'
      and private.can_read_piece(playback_set.piece_id
      )
    )
    or (
      playback_set.mode = 'mixer_ready'
      and private.can_read_piece(playback_set.piece_id
      )
      and private.has_org_capability('content_read'
      )
      and private.has_exact_ensemble_access(playback_set.ensemble_id
      )
    )

  union all
  select 'playback_tracks',
    pg_catalog.jsonb_build_array(track.id)::text
  from public.playback_tracks as track
  where private.has_org_capability('content_management'
    )
    or (
      exists (
        select 1
        from public.playback_sets as playback_set
        where playback_set.id = track.playback_set_id
          and playback_set.mode = 'traditional'
      )
      and private.can_read_piece_file(track.piece_id, track.piece_file_id
      )
    )
    or private.can_read_mixer_playback_set(
      track.piece_id,
      track.ensemble_id,
      track.playback_set_id
    )

  union all
  select 'practice_assignment_voice_groups',
    pg_catalog.jsonb_build_array(
      audience.practice_assignment_id,
      audience.voice_group_id
    )::text
  from public.practice_assignment_voice_groups as audience
  where private.can_read_practice_assignment(
    audience.ensemble_id,
    audience.practice_assignment_id
  )

  union all
  select 'practice_assignments',
    pg_catalog.jsonb_build_array(assignment.id)::text
  from public.practice_assignments as assignment
  where private.can_read_practice_assignment(
    assignment.ensemble_id,
    assignment.id
  )

  union all
  select 'practice_sections',
    pg_catalog.jsonb_build_array(section.id)::text
  from public.practice_sections as section
  where private.can_read_shared_practice_section(section.id
  )

  union all
  select 'project_ensembles',
    pg_catalog.jsonb_build_array(association.id)::text
  from public.project_ensembles as association
  where private.has_org_capability('content_management'
    )
    or private.can_read_project(association.project_id
    )

  union all
  select 'project_pieces',
    pg_catalog.jsonb_build_array(
      association.project_id,
      association.piece_id
    )::text
  from public.project_pieces as association
  where private.can_read_project(association.project_id
    )
    and private.can_read_piece(association.piece_id
    )

  union all
  select 'projects',
    pg_catalog.jsonb_build_array(project.id)::text
  from public.projects as project
  where private.can_read_project(project.id)

  union all
  select 'recordings',
    pg_catalog.jsonb_build_array(recording.id)::text
  from public.recordings as recording
  where private.has_org_capability('content_management'
    )
    or (
      recording.is_published = true
      and private.can_read_project(recording.project_id
      )
      and (
        recording.piece_id is null
        or private.can_read_piece(recording.piece_id
        )
      )
    )

  union all
  select 'rehearsal_attendance',
    pg_catalog.jsonb_build_array(attendance.id)::text
  from public.rehearsal_attendance as attendance
  where private.can_manage_rehearsal(attendance.rehearsal_id
  )

  union all
  select 'rehearsal_pieces',
    pg_catalog.jsonb_build_array(link.id)::text
  from public.rehearsal_pieces as link
  where private.can_read_rehearsal(link.rehearsal_id)
    and (
      private.has_org_capability('content_management'
      )
      or exists (
        select 1
        from public.rehearsals as rehearsal
        where rehearsal.id = link.rehearsal_id
          and rehearsal.ensemble_id is not null
          and private.can_read_ensemble_piece(
            rehearsal.ensemble_id,
            link.piece_id
          )
      )
    )

  union all
  select 'rehearsal_practice_sections',
    pg_catalog.jsonb_build_array(link.id)::text
  from public.rehearsal_practice_sections as link
  where private.can_read_rehearsal_practice_section(link.rehearsal_id, link.practice_section_id
  )

  union all
  select 'rehearsal_voice_groups',
    pg_catalog.jsonb_build_array(
      audience.rehearsal_id,
      audience.voice_group_id
    )::text
  from public.rehearsal_voice_groups as audience
  where private.can_read_rehearsal(audience.rehearsal_id
  )

  union all
  select 'rehearsals',
    pg_catalog.jsonb_build_array(rehearsal.id)::text
  from public.rehearsals as rehearsal
  where rehearsal.ensemble_id is not null
    and (
      private.can_manage_active_rehearsal_ensemble(rehearsal.ensemble_id
      )
      or private.can_read_rehearsal(rehearsal.id
      )
    )

  union all
  select 'voice_groups',
    pg_catalog.jsonb_build_array(voice_group.id)::text
  from public.voice_groups as voice_group
  where private.has_org_capability('voice_groups_management'
    )
    or (
      voice_group.ensemble_id is not null
      and private.can_read_ensemble_voice_group(
        voice_group.ensemble_id,
        voice_group.id
      )
    );
end;
$$;

set local role authenticated;
create function pg_temp.actual_public_visibility(target_user_id uuid)
returns table (
  table_name text,
  row_key text
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if current_user <> 'authenticated'
     or pg_catalog.current_setting('row_security') <> 'on' then
    raise exception 'Actual visibility probe is not authenticated with RLS enabled';
  end if;

  perform pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.json_build_object(
      'sub', target_user_id,
      'role', 'authenticated'
    )::text,
    true
  );

  return query
  select 'concert_program_items'::text,
    pg_catalog.jsonb_build_array(item.id)::text
  from public.concert_program_items as item
  union all
  select 'ensemble_piece_file_audiences',
    pg_catalog.jsonb_build_array(audience.id)::text
  from public.ensemble_piece_file_audiences as audience
  union all
  select 'ensemble_pieces',
    pg_catalog.jsonb_build_array(association.id)::text
  from public.ensemble_pieces as association
  union all
  select 'measure_time_maps',
    pg_catalog.jsonb_build_array(measure_map.id)::text
  from public.measure_time_maps as measure_map
  union all
  select 'pdf_annotations',
    pg_catalog.jsonb_build_array(annotation.id)::text
  from public.pdf_annotations as annotation
  union all
  select 'piece_reference_recordings',
    pg_catalog.jsonb_build_array(recording.id)::text
  from public.piece_reference_recordings as recording
  union all
  select 'playback_sets',
    pg_catalog.jsonb_build_array(playback_set.id)::text
  from public.playback_sets as playback_set
  union all
  select 'playback_tracks',
    pg_catalog.jsonb_build_array(track.id)::text
  from public.playback_tracks as track
  union all
  select 'practice_assignment_voice_groups',
    pg_catalog.jsonb_build_array(
      audience.practice_assignment_id,
      audience.voice_group_id
    )::text
  from public.practice_assignment_voice_groups as audience
  union all
  select 'practice_assignments',
    pg_catalog.jsonb_build_array(assignment.id)::text
  from public.practice_assignments as assignment
  union all
  select 'practice_sections',
    pg_catalog.jsonb_build_array(section.id)::text
  from public.practice_sections as section
  union all
  select 'project_ensembles',
    pg_catalog.jsonb_build_array(association.id)::text
  from public.project_ensembles as association
  union all
  select 'project_pieces',
    pg_catalog.jsonb_build_array(
      association.project_id,
      association.piece_id
    )::text
  from public.project_pieces as association
  union all
  select 'projects',
    pg_catalog.jsonb_build_array(project.id)::text
  from public.projects as project
  union all
  select 'recordings',
    pg_catalog.jsonb_build_array(recording.id)::text
  from public.recordings as recording
  union all
  select 'rehearsal_attendance',
    pg_catalog.jsonb_build_array(attendance.id)::text
  from public.rehearsal_attendance as attendance
  union all
  select 'rehearsal_pieces',
    pg_catalog.jsonb_build_array(link.id)::text
  from public.rehearsal_pieces as link
  union all
  select 'rehearsal_practice_sections',
    pg_catalog.jsonb_build_array(link.id)::text
  from public.rehearsal_practice_sections as link
  union all
  select 'rehearsal_voice_groups',
    pg_catalog.jsonb_build_array(
      audience.rehearsal_id,
      audience.voice_group_id
    )::text
  from public.rehearsal_voice_groups as audience
  union all
  select 'rehearsals',
    pg_catalog.jsonb_build_array(rehearsal.id)::text
  from public.rehearsals as rehearsal
  union all
  select 'voice_groups',
    pg_catalog.jsonb_build_array(voice_group.id)::text
  from public.voice_groups as voice_group;
end;
$$;
set local role postgres;

create function pg_temp.assert_public_visibility_equivalent(
  target_user_id uuid,
  case_label text
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  differences jsonb;
begin
  with legacy as materialized (
    select visible.table_name, visible.row_key
    from pg_temp.legacy_public_visibility(target_user_id) as visible
  ),
  actual as materialized (
    select visible.table_name, visible.row_key
    from pg_temp.actual_public_visibility(target_user_id) as visible
  ),
  legacy_only as (
    select legacy.table_name, legacy.row_key
    from legacy
    except
    select actual.table_name, actual.row_key
    from actual
  ),
  actual_only as (
    select actual.table_name, actual.row_key
    from actual
    except
    select legacy.table_name, legacy.row_key
    from legacy
  ),
  difference_rows as (
    select 'legacy_only'::text as side, legacy_only.* from legacy_only
    union all
    select 'actual_only'::text as side, actual_only.* from actual_only
  )
  select pg_catalog.jsonb_agg(
    pg_catalog.to_jsonb(difference_rows)
    order by difference_rows.side, difference_rows.table_name, difference_rows.row_key
  )
  into differences
  from difference_rows;

  if differences is not null then
    raise exception 'Visibility mismatch for % (%): %',
      case_label, target_user_id, differences;
  end if;
end;
$$;

do $$
declare
  actor record;
begin
  for actor in
    select user_row.id
    from auth.users as user_row
    order by user_row.id
  loop
    perform pg_temp.assert_public_visibility_equivalent(
      actor.id, 'seed actor'
    );
  end loop;
end;
$$;
select 'PUBLIC_RLS|PASS|all_seed_actor_exact_identifier_sets_21_tables';

-- Add a real Guest identity only inside this transaction. It reuses the
-- synthetic Organization/Ensemble graph, so the three Guest states are
-- checked against realistic published Project, Piece, file-audience, and
-- voice-group rows rather than a synthetic boolean probe.
set local session_replication_role = replica;
insert into auth.users (
  id, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values (
  'b9701000-0000-4000-8000-000000000001',
  'public-rls-guest@example.invalid',
  '{}'::jsonb,
  '{}'::jsonb,
  pg_catalog.now(),
  pg_catalog.now()
);

insert into public.organization_memberships (
  id,
  user_id,
  email_normalized,
  display_name,
  role,
  status,
  guest_can_view_sheet_music,
  guest_access_expires_at,
  approved_at,
  onboarding_method,
  account_setup_status
) values (
  'b9702000-0000-4000-8000-000000000001',
  'b9701000-0000-4000-8000-000000000001',
  'public-rls-guest@example.invalid',
  'Public RLS Guest',
  'guest',
  'active',
  false,
  pg_catalog.now() + interval '1 day',
  pg_catalog.now(),
  'admin_created',
  'ready'
);

insert into public.voice_groups (
  id, ensemble_id, name, short_name, sort_order, is_active
)
select
  'b9703000-0000-4000-8000-000000000001',
  template.ensemble_id,
  'Guest inactive voice',
  'GIV',
  999,
  false
 from public.ensemble_memberships as template
join public.organization_memberships as membership
  on membership.id = template.organization_membership_id
where membership.user_id = 'cd000001-0000-4000-8000-000000000003'
limit 1;

insert into public.ensemble_memberships (
  id,
  organization_membership_id,
  ensemble_id,
  voice_group_id
)
select
  'b9704000-0000-4000-8000-000000000001',
  'b9702000-0000-4000-8000-000000000001',
  template.ensemble_id,
  'b9703000-0000-4000-8000-000000000001'
 from public.ensemble_memberships as template
join public.organization_memberships as membership
  on membership.id = template.organization_membership_id
where membership.user_id = 'cd000001-0000-4000-8000-000000000003'
limit 1;
set local session_replication_role = origin;

do $$
declare
  guest_id constant uuid := 'b9701000-0000-4000-8000-000000000001';
  audience_count integer;
begin
  perform pg_temp.assert_public_visibility_equivalent(
    guest_id, 'active Guest without sheet access'
  );

  select pg_catalog.count(*)
  into audience_count
  from pg_temp.actual_public_visibility(guest_id) as visible
  where visible.table_name = 'ensemble_piece_file_audiences';

  if audience_count <> 0 then
    raise exception 'Guest without sheet access read % file audiences', audience_count;
  end if;
end;
$$;
select 'PUBLIC_RLS|PASS|rollback_guest_sheet_off_exact_ids';

set local session_replication_role = replica;
update public.organization_memberships
set guest_can_view_sheet_music = true
where id = 'b9702000-0000-4000-8000-000000000001';
set local session_replication_role = origin;

do $$
declare
  guest_id constant uuid := 'b9701000-0000-4000-8000-000000000001';
  audience_count integer;
  target_file_id uuid;
begin
  perform pg_temp.assert_public_visibility_equivalent(
    guest_id, 'active Guest with sheet access'
  );

  select pg_catalog.count(*)
  into audience_count
  from pg_temp.actual_public_visibility(guest_id) as visible
  where visible.table_name = 'ensemble_piece_file_audiences';

  if audience_count = 0 then
    raise exception 'Guest with sheet access had no all-audience PDF fixture';
  end if;

  perform pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.json_build_object(
      'sub', guest_id,
      'role', 'authenticated'
    )::text,
    true
  );
  select file.id
  into target_file_id
  from public.piece_files as file
  where file.file_type = 'pdf'
    and file.is_sheet_music = true
    and private.can_read_piece_file(file.piece_id, file.id
    )
  order by file.id
  limit 1;

  if target_file_id is null then
    raise exception 'Guest PDF fixture selection failed';
  end if;

  set local session_replication_role = replica;
  -- This deliberately unauthorized Guest fixture bypasses insert triggers, so
  -- bind its layer explicitly rather than relying on the legacy-client trigger.
  insert into public.pdf_annotation_layers (
    id, piece_file_id, layer_type, owner_user_id, created_by_user_id
  ) values (
    'b9706000-0000-4000-8000-000000000001',
    target_file_id, 'personal', guest_id, guest_id
  );
  insert into public.pdf_annotations (
    id,
    layer_id,
    user_id,
    piece_file_id,
    page_number,
    annotation_type,
    geometry,
    style
  ) values (
    'b9705000-0000-4000-8000-000000000001',
    'b9706000-0000-4000-8000-000000000001',
    guest_id,
    target_file_id,
    1,
    'pen',
    '{"points":[{"x":0.1,"y":0.2},{"x":0.4,"y":0.5}]}'::jsonb,
    '{"color":"#0f172a","width":0.004,"opacity":1}'::jsonb
  );
  set local session_replication_role = origin;

  perform pg_temp.assert_public_visibility_equivalent(
    guest_id, 'Guest PDF annotation exclusion'
  );
  if exists (
    select 1
    from pg_temp.actual_public_visibility(guest_id) as visible
    where visible.table_name = 'pdf_annotations'
      and visible.row_key = pg_catalog.jsonb_build_array(
        '00000000-0000-0000-0000-000000000001'::uuid,
        'b9705000-0000-4000-8000-000000000001'::uuid
      )::text
  ) then
    raise exception 'Guest read a personal PDF annotation despite lacking content_read';
  end if;
end;
$$;
select 'PUBLIC_RLS|PASS|rollback_guest_sheet_on_and_pdf_exclusion_exact_ids';

set local session_replication_role = replica;
update public.organization_memberships
set guest_access_expires_at = pg_catalog.now() - interval '1 day'
where id = 'b9702000-0000-4000-8000-000000000001';
set local session_replication_role = origin;

do $$
declare
  guest_id constant uuid := 'b9701000-0000-4000-8000-000000000001';
  visible_count integer;
begin
  perform pg_temp.assert_public_visibility_equivalent(
    guest_id, 'expired Guest'
  );

  select pg_catalog.count(*)
  into visible_count
  from pg_temp.actual_public_visibility(guest_id) as visible;

  if visible_count <> 0 then
    raise exception 'Expired Guest retained structural visibility: % rows',
      visible_count;
  end if;
end;
$$;
select 'PUBLIC_RLS|PASS|rollback_expired_guest_structural_denial_exact_ids';

do $$
declare
  matching_member constant uuid := 'cd000001-0000-4000-8000-000000000003';
  no_voice_member constant uuid := 'cd000001-0000-4000-8000-000000000004';
  archived_count integer;
  selected_count integer;
begin
  if not exists (
    select 1
    from public.organization_memberships as membership
    join public.choir as organization
      on true
     and organization.status = 'active'
    join public.ensemble_memberships as ensemble_membership
      on ensemble_membership.organization_membership_id = membership.id
     and ensemble_membership.voice_group_id is null
    join public.ensembles as ensemble
      on ensemble.id = ensemble_membership.ensemble_id
     and ensemble.status = 'active'
    where membership.user_id = no_voice_member
      and membership.status = 'active'
      and membership.role = 'member'
  ) then
    raise exception 'No-voice seed actor no longer has the required active exact Ensemble membership';
  end if;

  perform pg_temp.assert_public_visibility_equivalent(
    matching_member, 'selected voice and archived Piece member'
  );
  perform pg_temp.assert_public_visibility_equivalent(
    no_voice_member, 'member without voice group'
  );

  perform pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.json_build_object(
      'sub', matching_member,
      'role', 'authenticated'
    )::text,
    true
  );
  select pg_catalog.count(*)
  into selected_count
  from public.ensemble_piece_file_audiences as audience
  where audience.audience_scope = 'selected'
    and private.can_read_ensemble_piece_file(
      audience.ensemble_id,
      audience.piece_id,
      audience.piece_file_id
    );
  select pg_catalog.count(*)
  into archived_count
  from public.ensemble_pieces as association
  join public.pieces as piece
    on piece.id = association.piece_id
  where association.status = 'active'
    and piece.status = 'archived'
    and private.can_read_ensemble_piece(
      association.ensemble_id,
      association.piece_id
    );

  if selected_count = 0 or archived_count = 0 then
    raise exception 'Seed lacks matching selected-audience (%) or archived-Piece (%) coverage',
      selected_count, archived_count;
  end if;

  perform pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.json_build_object(
      'sub', no_voice_member,
      'role', 'authenticated'
    )::text,
    true
  );
  if exists (
    select 1
    from public.ensemble_piece_file_audiences as audience
    where audience.audience_scope = 'selected'
      and private.can_read_ensemble_piece_file(
        audience.ensemble_id,
        audience.piece_id,
        audience.piece_file_id
      )
  ) then
    raise exception 'Member without a voice group matched a selected file audience';
  end if;
end;
$$;
select 'PUBLIC_RLS|PASS|selected_voice_and_archived_piece_exact_ids';

-- Explicitly exercise edge states that the synthetic seed does not
-- otherwise contain: a hidden Piece, an archived Ensemble, selected and hidden
-- Rehearsals, a cross-Ensemble optional Rehearsal reference (legacy data can
-- contain one even though current FKs reject it), and inactive manager rows.
create temporary table public_rls_edge_piece on commit drop as
select
  association.ensemble_id,
  association.id as ensemble_piece_id,
  association.piece_id
from public.ensemble_pieces as association
join public.pieces as piece
  on piece.id = association.piece_id
where association.ensemble_id = 'cd000003-0000-4000-8000-000000000001'
  and association.status = 'active'
  and piece.is_visible = true
order by association.id
limit 1;

create temporary table public_rls_archived_ensemble_piece on commit drop as
select
  association.ensemble_id,
  association.id as ensemble_piece_id,
  association.piece_id
from public.ensemble_pieces as association
join public.pieces as piece
  on piece.id = association.piece_id
where association.ensemble_id = 'cd000003-0000-4000-8000-000000000001'
  and association.status = 'active'
  and piece.is_visible = true
  and association.id <> (
    select edge.ensemble_piece_id from public_rls_edge_piece as edge
  )
order by association.id
limit 1;

do $$
begin
  if (select pg_catalog.count(*) from public_rls_edge_piece) <> 1
     or (select pg_catalog.count(*) from public_rls_archived_ensemble_piece) <> 1 then
    raise exception 'Could not select deterministic hidden/archived-Ensemble edge Pieces';
  end if;
end;
$$;

set local session_replication_role = replica;
update public.pieces as piece
set is_visible = false
from public_rls_edge_piece as edge
where piece.id = edge.piece_id;

insert into public.ensembles (
  id, name, short_name, status, sort_order
) values
  (
    'b9703000-0000-4000-8000-000000000002',
    'RLS active Ensemble B',
    'RLS-B',
    'active',
    998
  ),
  (
    'b9703000-0000-4000-8000-000000000003',
    'RLS archived Ensemble',
    'RLS-AR',
    'archived',
    999
  );

insert into public.voice_groups (
  id, ensemble_id, name, short_name, sort_order, is_active
) values (
  'b9703000-0000-4000-8000-000000000004',
  'b9703000-0000-4000-8000-000000000002',
  'RLS Ensemble B voice',
  'RLS-BV',
  1,
  true
);

insert into public.ensemble_memberships (
  id, organization_membership_id, ensemble_id, voice_group_id
)
select
  'b9704000-0000-4000-8000-000000000002',
  membership.id,
  'b9703000-0000-4000-8000-000000000002',
  'b9703000-0000-4000-8000-000000000004'
 from public.organization_memberships as membership
where membership.user_id = 'cd000001-0000-4000-8000-000000000003';

insert into public.ensemble_memberships (
  id, organization_membership_id, ensemble_id, voice_group_id
)
select
  'b9704000-0000-4000-8000-000000000003',
  membership.id,
  'b9703000-0000-4000-8000-000000000003',
  null
 from public.organization_memberships as membership
where membership.user_id = 'cd000001-0000-4000-8000-000000000003';

insert into public.ensemble_pieces (
  id, ensemble_id, piece_id, status, sort_order
)
select
  'b9706000-0000-4000-8000-000000000001',
  'b9703000-0000-4000-8000-000000000003',
  edge.piece_id,
  'active',
  1
 from public_rls_archived_ensemble_piece as edge;

insert into public.rehearsals (
  id,
  ensemble_id,
  starts_at,
  audience_scope,
  member_hidden_at,
  description
) values
  (
    'b9707000-0000-4000-8000-000000000001',
    'b9703000-0000-4000-8000-000000000002',
    pg_catalog.now() + interval '2 days',
    'all',
    null,
    'Cross-Ensemble readable rehearsal'
  ),
  (
    'b9707000-0000-4000-8000-000000000002',
    'cd000003-0000-4000-8000-000000000001',
    pg_catalog.now() + interval '3 days',
    'selected',
    null,
    'Selected rehearsal'
  ),
  (
    'b9707000-0000-4000-8000-000000000003',
    'cd000003-0000-4000-8000-000000000001',
    pg_catalog.now() + interval '4 days',
    'all',
    pg_catalog.now(),
    'Member-hidden rehearsal'
  );

insert into public.rehearsal_voice_groups (ensemble_id, rehearsal_id, voice_group_id
) values (
  'cd000003-0000-4000-8000-000000000001',
  'b9707000-0000-4000-8000-000000000002',
  'cd000004-0000-4000-8000-000000000001'
);

insert into public.practice_assignments (
  id,
  ensemble_id,
  rehearsal_id,
  title,
  audience_scope,
  is_active
) values
  (
    'b9708000-0000-4000-8000-000000000001',
    'cd000003-0000-4000-8000-000000000001',
    'b9707000-0000-4000-8000-000000000001',
    'Cross-Ensemble optional rehearsal',
    'all',
    true
  ),
  (
    'b9708000-0000-4000-8000-000000000002',
    'cd000003-0000-4000-8000-000000000001',
    'b9707000-0000-4000-8000-000000000003',
    'Hidden rehearsal assignment',
    'all',
    true
  ),
  (
    'b9708000-0000-4000-8000-000000000003',
    'cd000003-0000-4000-8000-000000000001',
    null,
    'Inactive manager-only assignment',
    'all',
    false
  );

insert into public.practice_sections (
  id, piece_id, title, is_active
)
select
  'b9709000-0000-4000-8000-000000000001',
  edge.piece_id,
  'Inactive manager-only section',
  false
 from public_rls_edge_piece as edge;
set local session_replication_role = origin;

do $$
declare
  member_id constant uuid := 'cd000001-0000-4000-8000-000000000003';
  owner_id constant uuid := 'cd000001-0000-4000-8000-000000000001';
  edge_piece record;
  archived_ensemble_piece record;
begin
  select * into strict edge_piece from public_rls_edge_piece;
  select * into strict archived_ensemble_piece
  from public_rls_archived_ensemble_piece;

  perform pg_temp.assert_public_visibility_equivalent(
    member_id, 'hidden Piece, archived Ensemble, selected/hidden/cross Rehearsal'
  );
  perform pg_temp.assert_public_visibility_equivalent(
    owner_id, 'manager inactive-row wildcards'
  );

  perform pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.json_build_object(
      'sub', member_id,
      'role', 'authenticated'
    )::text,
    true
  );
  if private.can_read_ensemble_piece(
       edge_piece.ensemble_id,
       edge_piece.piece_id
     )
     or private.can_read_ensemble_piece(
       'b9703000-0000-4000-8000-000000000003',
       archived_ensemble_piece.piece_id
     )
     or not private.can_read_rehearsal(
       'b9707000-0000-4000-8000-000000000002'
     )
     or private.can_read_rehearsal(
       'b9707000-0000-4000-8000-000000000003'
     )
     or not private.can_read_practice_assignment(
       edge_piece.ensemble_id,
       'b9708000-0000-4000-8000-000000000001'
     )
     or private.can_read_practice_assignment(
       edge_piece.ensemble_id,
       'b9708000-0000-4000-8000-000000000002'
     ) then
    raise exception 'Member edge-state fixture did not reach its intended legacy branches';
  end if;

  if not exists (
       select 1
       from pg_temp.actual_public_visibility(owner_id) as visible
       where visible.table_name = 'practice_assignments'
         and visible.row_key = pg_catalog.jsonb_build_array(
           'b9708000-0000-4000-8000-000000000003'::uuid
         )::text
     )
     or not exists (
       select 1
       from pg_temp.actual_public_visibility(owner_id) as visible
       where visible.table_name = 'practice_sections'
         and visible.row_key = pg_catalog.jsonb_build_array(
           'b9709000-0000-4000-8000-000000000001'::uuid
         )::text
     )
     or not exists (
       select 1
       from pg_temp.actual_public_visibility(owner_id) as visible
       where visible.table_name = 'voice_groups'
         and visible.row_key = pg_catalog.jsonb_build_array(
           'b9703000-0000-4000-8000-000000000001'::uuid
         )::text
     ) then
    raise exception 'Manager lost an inactive row protected by an outer management branch';
  end if;
end;
$$;
select 'PUBLIC_RLS|PASS|hidden_archived_selected_cross_ensemble_and_manager_inactive_exact_ids';

-- DML smoke for every table whose UPDATE depends on its SELECT policy. Each
-- manager UPDATE uses RETURNING, which fails if the new SELECT policy does not
-- preserve the management wildcard. Ordinary members must see zero UPDATE and
-- DELETE targets, and a representative valid INSERT must fail at RLS.
create temporary table public_rls_dml_target on commit drop as
select
  association.ensemble_id,
  association.piece_id,
  section.id as practice_section_id,
  'cd000004-0000-4000-8000-000000000001'::uuid as voice_group_id,
  'cd000001-0000-4000-8000-000000000003'::uuid as member_user_id
from public.ensemble_pieces as association
join public.pieces as piece
  on piece.id = association.piece_id
 and piece.is_visible = true
cross join lateral (
  select candidate.id
  from public.practice_sections as candidate
  where candidate.is_active = true and candidate.piece_id = association.piece_id
  order by candidate.id
  limit 1
) as section
where association.ensemble_id = 'cd000003-0000-4000-8000-000000000001'
  and association.status = 'active'
order by association.id, section.id
limit 1;

do $$
begin
  if (select pg_catalog.count(*) from public_rls_dml_target) <> 1 then
    raise exception 'Could not select a deterministic DML target graph';
  end if;
end;
$$;
grant select on public_rls_dml_target to authenticated;

select pg_catalog.set_config(
  'request.jwt.claims',
  '{"sub":"cd000001-0000-4000-8000-000000000003","role":"authenticated"}',
  true
);
create temporary table public_rls_member_pdf_target on commit drop as
select file.id as piece_file_id
from public.piece_files as file
where file.file_type = 'pdf'
  and private.can_read_piece_file(file.piece_id, file.id
  )
order by file.id
limit 1;
grant select on public_rls_member_pdf_target to authenticated;

do $$
begin
  if (select pg_catalog.count(*) from public_rls_member_pdf_target) <> 1 then
    raise exception 'Could not select an authorized member PDF target';
  end if;
end;
$$;

set local role authenticated;
do $$
declare
  target record;
  returned_id uuid;
begin
  select * into strict target from public_rls_member_pdf_target;

  insert into public.pdf_annotations (
    id,
    user_id,
    piece_file_id,
    page_number,
    annotation_type,
    geometry,
    style
  ) values (
    'b9710000-0000-4000-8000-000000000006',
    'cd000001-0000-4000-8000-000000000003',
    target.piece_file_id,
    1,
    'pen',
    '{"points":[{"x":0.1,"y":0.2},{"x":0.4,"y":0.5}]}'::jsonb,
    '{"color":"#0f172a","width":0.004,"opacity":1}'::jsonb
  )
  returning id into returned_id;
  if returned_id <> 'b9710000-0000-4000-8000-000000000006'::uuid then
    raise exception 'Authorized member PDF INSERT RETURNING failed';
  end if;

  delete from public.pdf_annotations
  where id = 'b9710000-0000-4000-8000-000000000006'
  returning id into returned_id;
  if returned_id <> 'b9710000-0000-4000-8000-000000000006'::uuid then
    raise exception 'Authorized member PDF DELETE RETURNING failed';
  end if;

  begin
    insert into public.pdf_annotations (
      id,
      user_id,
      piece_file_id,
      page_number,
      annotation_type,
      geometry,
      style
    ) values (
      'b9710000-0000-4000-8000-000000000007',
      'cd000001-0000-4000-8000-000000000001',
      target.piece_file_id,
      1,
      'pen',
      '{"points":[{"x":0.1,"y":0.2},{"x":0.4,"y":0.5}]}'::jsonb,
      '{"color":"#0f172a","width":0.004,"opacity":1}'::jsonb
    );
    raise exception 'Member inserted a PDF annotation for another user';
  exception when insufficient_privilege then
    null;
  end;
end;
$$;
set local role postgres;
select 'PUBLIC_RLS|PASS|pdf_member_own_insert_returning_delete_and_other_user_denied';

set local session_replication_role = replica;
update public.organization_memberships
set guest_can_view_sheet_music = true,
    guest_access_expires_at = pg_catalog.now() + interval '1 day'
where id = 'b9702000-0000-4000-8000-000000000001';
set local session_replication_role = origin;
select pg_catalog.set_config(
  'request.jwt.claims',
  '{"sub":"b9701000-0000-4000-8000-000000000001","role":"authenticated"}',
  true
);
create temporary table public_rls_guest_pdf_target on commit drop as
select file.id as piece_file_id
from public.piece_files as file
where file.file_type = 'pdf'
  and file.is_sheet_music = true
  and private.can_read_piece_file(file.piece_id, file.id
  )
order by file.id
limit 1;
grant select on public_rls_guest_pdf_target to authenticated;

do $$
begin
  if (select pg_catalog.count(*) from public_rls_guest_pdf_target) <> 1 then
    raise exception 'Could not select an active Guest-readable sheet PDF target';
  end if;
end;
$$;

set local role authenticated;
do $$
declare
  target record;
begin
  select * into strict target from public_rls_guest_pdf_target;
  begin
    insert into public.pdf_annotations (
      id,
      user_id,
      piece_file_id,
      page_number,
      annotation_type,
      geometry,
      style
    ) values (
      'b9710000-0000-4000-8000-000000000008',
      'b9701000-0000-4000-8000-000000000001',
      target.piece_file_id,
      1,
      'pen',
      '{"points":[{"x":0.1,"y":0.2},{"x":0.4,"y":0.5}]}'::jsonb,
      '{"color":"#0f172a","width":0.004,"opacity":1}'::jsonb
    );
    raise exception 'Guest inserted its own PDF annotation';
  exception when insufficient_privilege then
    null;
  end;
end;
$$;
set local role postgres;
select 'PUBLIC_RLS|PASS|pdf_active_sheet_guest_insert_denied';

-- This trigger is SECURITY INVOKER and calls a deliberately non-executable
-- private helper for direct authenticated INSERTs. Runtime assignment creation
-- uses a control-plane RPC. Disable only that unrelated validator inside this
-- rolled-back RLS smoke so the policy itself can be exercised directly.
alter table public.practice_assignments
disable trigger validate_practice_assignment_relationships_on_write;

select pg_catalog.set_config(
  'request.jwt.claims',
  '{"sub":"cd000001-0000-4000-8000-000000000001","role":"authenticated"}',
  true
);
set local role authenticated;

do $$
declare
  target record;
  returned_id uuid;
  returned_key uuid;
begin
  select * into strict target from public_rls_dml_target;

  insert into public.rehearsals (
    id, ensemble_id, starts_at, audience_scope, description
  ) values (
    'b9710000-0000-4000-8000-000000000001',
    target.ensemble_id,
    pg_catalog.now() + interval '10 days',
    'selected',
    'DML RLS probe'
  )
  returning id into returned_id;
  if returned_id <> 'b9710000-0000-4000-8000-000000000001'::uuid then
    raise exception 'Rehearsal INSERT RETURNING failed';
  end if;

  insert into public.rehearsal_voice_groups (ensemble_id, rehearsal_id, voice_group_id
  ) values (
    target.ensemble_id,
    'b9710000-0000-4000-8000-000000000001',
    target.voice_group_id
  )
  returning voice_group_id into returned_key;
  if returned_key is distinct from target.voice_group_id then
    raise exception 'Rehearsal audience INSERT RETURNING failed';
  end if;

  insert into public.rehearsal_pieces (
    id, rehearsal_id, piece_id, note
  ) values (
    'b9710000-0000-4000-8000-000000000002',
    'b9710000-0000-4000-8000-000000000001',
    target.piece_id,
    'DML probe'
  )
  returning id into returned_id;
  if returned_id <> 'b9710000-0000-4000-8000-000000000002'::uuid then
    raise exception 'Rehearsal Piece INSERT RETURNING failed';
  end if;

  insert into public.rehearsal_practice_sections (
    id,
    ensemble_id,
    rehearsal_id,
    practice_section_id,
    target_voice_group_id,
    sort_order
  ) values (
    'b9710000-0000-4000-8000-000000000003',
    target.ensemble_id,
    'b9710000-0000-4000-8000-000000000001',
    target.practice_section_id,
    target.voice_group_id,
    1
  )
  returning id into returned_id;
  if returned_id <> 'b9710000-0000-4000-8000-000000000003'::uuid then
    raise exception 'Rehearsal Practice Section INSERT RETURNING failed';
  end if;

  insert into public.rehearsal_attendance (
    id, rehearsal_id, user_id, attended, note
  ) values (
    'b9710000-0000-4000-8000-000000000004',
    'b9710000-0000-4000-8000-000000000001',
    target.member_user_id,
    false,
    'DML probe'
  )
  returning id into returned_id;
  if returned_id <> 'b9710000-0000-4000-8000-000000000004'::uuid then
    raise exception 'Rehearsal Attendance INSERT RETURNING failed';
  end if;

  insert into public.practice_assignments (
    id,
    ensemble_id,
    piece_id,
    rehearsal_id,
    title,
    audience_scope,
    is_active
  ) values (
    'b9710000-0000-4000-8000-000000000005',
    target.ensemble_id,
    target.piece_id,
    'b9710000-0000-4000-8000-000000000001',
    'DML Assignment probe',
    'selected',
    true
  )
  returning id into returned_id;
  if returned_id <> 'b9710000-0000-4000-8000-000000000005'::uuid then
    raise exception 'Practice Assignment INSERT RETURNING failed';
  end if;

  insert into public.practice_assignment_voice_groups (ensemble_id, practice_assignment_id, voice_group_id
  ) values (
    target.ensemble_id,
    'b9710000-0000-4000-8000-000000000005',
    target.voice_group_id
  )
  returning voice_group_id into returned_key;
  if returned_key is distinct from target.voice_group_id then
    raise exception 'Practice Assignment audience INSERT RETURNING failed';
  end if;

  set constraints all immediate;

  update public.rehearsals
  set description = 'DML RLS probe updated'
  where id = 'b9710000-0000-4000-8000-000000000001'
  returning id into returned_id;
  if returned_id <> 'b9710000-0000-4000-8000-000000000001'::uuid then
    raise exception 'Rehearsal UPDATE RETURNING failed';
  end if;

  update public.rehearsal_voice_groups
  set created_at = created_at + interval '1 second'
  where rehearsal_id = 'b9710000-0000-4000-8000-000000000001'
    and voice_group_id = target.voice_group_id
  returning voice_group_id into returned_key;
  if returned_key is distinct from target.voice_group_id then
    raise exception 'Rehearsal audience UPDATE RETURNING failed';
  end if;

  update public.rehearsal_pieces
  set note = 'DML probe updated'
  where id = 'b9710000-0000-4000-8000-000000000002'
  returning id into returned_id;
  if returned_id <> 'b9710000-0000-4000-8000-000000000002'::uuid then
    raise exception 'Rehearsal Piece UPDATE RETURNING failed';
  end if;

  update public.rehearsal_practice_sections
  set sort_order = 2
  where id = 'b9710000-0000-4000-8000-000000000003'
  returning id into returned_id;
  if returned_id <> 'b9710000-0000-4000-8000-000000000003'::uuid then
    raise exception 'Rehearsal Practice Section UPDATE RETURNING failed';
  end if;

  update public.rehearsal_attendance
  set attended = true, note = 'DML probe updated'
  where id = 'b9710000-0000-4000-8000-000000000004'
  returning id into returned_id;
  if returned_id <> 'b9710000-0000-4000-8000-000000000004'::uuid then
    raise exception 'Rehearsal Attendance UPDATE RETURNING failed';
  end if;

  update public.practice_assignments
  set title = 'DML Assignment probe updated'
  where id = 'b9710000-0000-4000-8000-000000000005'
  returning id into returned_id;
  if returned_id <> 'b9710000-0000-4000-8000-000000000005'::uuid then
    raise exception 'Practice Assignment UPDATE RETURNING failed';
  end if;

  update public.practice_assignment_voice_groups
  set created_at = created_at + interval '1 second'
  where practice_assignment_id = 'b9710000-0000-4000-8000-000000000005'
    and voice_group_id = target.voice_group_id
  returning voice_group_id into returned_key;
  if returned_key is distinct from target.voice_group_id then
    raise exception 'Practice Assignment audience UPDATE RETURNING failed';
  end if;
end;
$$;
select 'PUBLIC_RLS|PASS|manager_insert_and_seven_update_returning_smoke';

select pg_catalog.set_config(
  'request.jwt.claims',
  '{"sub":"cd000001-0000-4000-8000-000000000003","role":"authenticated"}',
  true
);
do $$
declare
  affected integer;
begin
  update public.rehearsals set description = 'member denied'
  where id = 'b9710000-0000-4000-8000-000000000001';
  get diagnostics affected = row_count;
  if affected <> 0 then raise exception 'Member updated Rehearsal'; end if;

  update public.rehearsal_voice_groups set created_at = created_at
  where rehearsal_id = 'b9710000-0000-4000-8000-000000000001';
  get diagnostics affected = row_count;
  if affected <> 0 then raise exception 'Member updated Rehearsal audience'; end if;

  update public.rehearsal_pieces set note = 'member denied'
  where id = 'b9710000-0000-4000-8000-000000000002';
  get diagnostics affected = row_count;
  if affected <> 0 then raise exception 'Member updated Rehearsal Piece'; end if;

  update public.rehearsal_practice_sections set sort_order = 99
  where id = 'b9710000-0000-4000-8000-000000000003';
  get diagnostics affected = row_count;
  if affected <> 0 then raise exception 'Member updated Rehearsal Practice Section'; end if;

  update public.rehearsal_attendance set attended = false
  where id = 'b9710000-0000-4000-8000-000000000004';
  get diagnostics affected = row_count;
  if affected <> 0 then raise exception 'Member updated Rehearsal Attendance'; end if;

  update public.practice_assignments set title = 'member denied'
  where id = 'b9710000-0000-4000-8000-000000000005';
  get diagnostics affected = row_count;
  if affected <> 0 then raise exception 'Member updated Practice Assignment'; end if;

  update public.practice_assignment_voice_groups set created_at = created_at
  where practice_assignment_id = 'b9710000-0000-4000-8000-000000000005';
  get diagnostics affected = row_count;
  if affected <> 0 then raise exception 'Member updated Practice Assignment audience'; end if;

  delete from public.rehearsals
  where id = 'b9710000-0000-4000-8000-000000000001';
  get diagnostics affected = row_count;
  if affected <> 0 then raise exception 'Member deleted Rehearsal'; end if;

  delete from public.rehearsal_voice_groups
  where rehearsal_id = 'b9710000-0000-4000-8000-000000000001';
  get diagnostics affected = row_count;
  if affected <> 0 then raise exception 'Member deleted Rehearsal audience'; end if;

  delete from public.rehearsal_pieces
  where id = 'b9710000-0000-4000-8000-000000000002';
  get diagnostics affected = row_count;
  if affected <> 0 then raise exception 'Member deleted Rehearsal Piece'; end if;

  delete from public.rehearsal_practice_sections
  where id = 'b9710000-0000-4000-8000-000000000003';
  get diagnostics affected = row_count;
  if affected <> 0 then raise exception 'Member deleted Rehearsal Practice Section'; end if;

  delete from public.rehearsal_attendance
  where id = 'b9710000-0000-4000-8000-000000000004';
  get diagnostics affected = row_count;
  if affected <> 0 then raise exception 'Member deleted Rehearsal Attendance'; end if;

  delete from public.practice_assignments
  where id = 'b9710000-0000-4000-8000-000000000005';
  get diagnostics affected = row_count;
  if affected <> 0 then raise exception 'Member deleted Practice Assignment'; end if;

  delete from public.practice_assignment_voice_groups
  where practice_assignment_id = 'b9710000-0000-4000-8000-000000000005';
  get diagnostics affected = row_count;
  if affected <> 0 then raise exception 'Member deleted Practice Assignment audience'; end if;

  begin
    insert into public.rehearsals (
      id, ensemble_id, starts_at, audience_scope
    ) values (
      'b9710000-0000-4000-8000-0000000000ff',
      'cd000003-0000-4000-8000-000000000001',
      pg_catalog.now() + interval '20 days',
      'all'
    );
    raise exception 'Member inserted a Rehearsal';
  exception when insufficient_privilege then
    null;
  end;
end;
$$;
select 'PUBLIC_RLS|PASS|member_update_delete_and_insert_denied';

select pg_catalog.set_config(
  'request.jwt.claims',
  '{"sub":"cd000001-0000-4000-8000-000000000001","role":"authenticated"}',
  true
);
-- Defer the cross-row audience validators while each selected parent and its
-- final audience link are deleted as one logical operation. Force them below
-- after the parents are gone, matching the atomic application write path.
set constraints all deferred;
do $$
declare
  returned_id uuid;
  returned_key uuid;
begin
  delete from public.practice_assignment_voice_groups
  where practice_assignment_id = 'b9710000-0000-4000-8000-000000000005'
  returning voice_group_id into returned_key;
  if returned_key is null then raise exception 'Manager audience DELETE RETURNING failed'; end if;

  delete from public.practice_assignments
  where id = 'b9710000-0000-4000-8000-000000000005'
  returning id into returned_id;
  if returned_id is null then raise exception 'Manager Assignment DELETE RETURNING failed'; end if;

  delete from public.rehearsal_attendance
  where id = 'b9710000-0000-4000-8000-000000000004'
  returning id into returned_id;
  if returned_id is null then raise exception 'Manager Attendance DELETE RETURNING failed'; end if;

  delete from public.rehearsal_practice_sections
  where id = 'b9710000-0000-4000-8000-000000000003'
  returning id into returned_id;
  if returned_id is null then raise exception 'Manager Rehearsal Section DELETE RETURNING failed'; end if;

  delete from public.rehearsal_pieces
  where id = 'b9710000-0000-4000-8000-000000000002'
  returning id into returned_id;
  if returned_id is null then raise exception 'Manager Rehearsal Piece DELETE RETURNING failed'; end if;

  delete from public.rehearsal_voice_groups
  where rehearsal_id = 'b9710000-0000-4000-8000-000000000001'
  returning voice_group_id into returned_key;
  if returned_key is null then raise exception 'Manager Rehearsal audience DELETE RETURNING failed'; end if;

  delete from public.rehearsals
  where id = 'b9710000-0000-4000-8000-000000000001'
  returning id into returned_id;
  if returned_id is null then raise exception 'Manager Rehearsal DELETE RETURNING failed'; end if;
end;
$$;
set constraints all immediate;
set local role postgres;
select 'PUBLIC_RLS|PASS|manager_seven_delete_returning_smoke';

alter table public.practice_assignments
enable trigger validate_practice_assignment_relationships_on_write;

rollback;
select 'PUBLIC_RLS|PASS|residue_rollback';
