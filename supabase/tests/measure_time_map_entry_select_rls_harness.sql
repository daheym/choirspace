-- Focused Measure Map entry SELECT-policy equivalence and scale proof. The
-- launcher prepends the shared two-Organization repertoire fixture. Everything
-- runs in its transaction and rolls back.

create function pg_temp.check_measure_entry_rls(ok boolean, label text)
returns text language plpgsql as $$
begin
  if ok is distinct from true then
    raise exception 'Measure entry SELECT RLS test failed: %', label;
  end if;
  return 'MEASURE_ENTRY_RLS|PASS|' || label;
end;
$$;

insert into auth.users (
  id, email, encrypted_password, raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at
) values
  ('9e100000-0000-4000-8000-000000000001', 'entry-guest-no-pdf@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('9e100000-0000-4000-8000-000000000002', 'entry-expired@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now()),
  ('9e100000-0000-4000-8000-000000000003', 'entry-inactive@example.invalid', 'fixture-password-hash', '{"password_setup_completed":true}', '{}', now(), now());

insert into public.organization_memberships (
  id, user_id, email_normalized, display_name, role, status,
  onboarding_method, account_setup_status, guest_can_view_sheet_music,
  guest_access_expires_at, approved_at
) values
  ('9e200000-0000-4000-8000-000000000001', '9e100000-0000-4000-8000-000000000001', 'entry-guest-no-pdf@example.invalid', 'Guest no PDF', 'guest', 'active', 'admin_created', 'ready', false, now() + interval '7 days', now()),
  ('9e200000-0000-4000-8000-000000000002', '9e100000-0000-4000-8000-000000000002', 'entry-expired@example.invalid', 'Expired guest', 'guest', 'active', 'admin_created', 'ready', true, now() - interval '1 day', now()),
  ('9e200000-0000-4000-8000-000000000003', '9e100000-0000-4000-8000-000000000003', 'entry-inactive@example.invalid', 'Inactive member', 'member', 'inactive', 'admin_created', 'ready', false, null, now());

insert into public.ensemble_memberships (
  id, organization_membership_id, ensemble_id, voice_group_id
) values
  ('9e500000-0000-4000-8000-000000000001', '9e200000-0000-4000-8000-000000000001', '7a300000-0000-4000-8000-000000000001', '7a400000-0000-4000-8000-000000000001'),
  ('9e500000-0000-4000-8000-000000000002', '9e200000-0000-4000-8000-000000000002', '7a300000-0000-4000-8000-000000000001', '7a400000-0000-4000-8000-000000000001'),
  ('9e500000-0000-4000-8000-000000000003', '9e200000-0000-4000-8000-000000000003', '7a300000-0000-4000-8000-000000000001', '7a400000-0000-4000-8000-000000000001');

insert into public.pieces (id, title, slug, status, is_visible)
values ('9e600000-0000-4000-8000-000000000001', 'Hidden map Piece', 'hidden-map-piece', 'ready', false);
insert into public.ensemble_pieces (id, ensemble_id, piece_id, status, sort_order)
values ('9e700000-0000-4000-8000-000000000001', '7a300000-0000-4000-8000-000000000001', '9e600000-0000-4000-8000-000000000001', 'active', 20);

set local session_replication_role = replica;
insert into public.piece_files (
  id, piece_id, file_type, title, storage_path, is_sheet_music
) values ('9e800000-0000-4000-8000-000000000001', '9e600000-0000-4000-8000-000000000001', 'pdf', 'Hidden map file', 'measure-entry/hidden.pdf', true);
set local session_replication_role = origin;
insert into public.ensemble_piece_file_audiences (
  id, ensemble_id, ensemble_piece_id, piece_id,
  piece_file_id, audience_scope
) values ('9e900000-0000-4000-8000-000000000001', '7a300000-0000-4000-8000-000000000001', '9e700000-0000-4000-8000-000000000001', '9e600000-0000-4000-8000-000000000001', '9e800000-0000-4000-8000-000000000001', 'all');

set local session_replication_role = replica;
insert into public.piece_files (
  id, piece_id, file_type, title, storage_path, is_sheet_music
)
select pg_catalog.md5('scale-file-' || value)::uuid,
  '7a600000-0000-4000-8000-000000000001', 'pdf',
  'Scale file ' || value, 'measure-entry/scale-' || value || '.pdf', true
 from pg_catalog.generate_series(1, 6) value;
set local session_replication_role = origin;
insert into public.ensemble_piece_file_audiences (
  id, ensemble_id, ensemble_piece_id, piece_id,
  piece_file_id, audience_scope
)
select pg_catalog.md5('scale-audience-' || value)::uuid,
  '7a300000-0000-4000-8000-000000000001',
  '7a700000-0000-4000-8000-000000000001',
  '7a600000-0000-4000-8000-000000000001',
  pg_catalog.md5('scale-file-' || value)::uuid, 'all'
 from pg_catalog.generate_series(1, 6) value;

insert into public.projects (
  id, title, slug, starts_at, is_published
) values (
  '9e750000-0000-4000-8000-000000000001',
  'Published Measure Map project', 'published-measure-map-project',
  now() + interval '7 days', true
);
insert into public.project_ensembles (
  id, project_id, ensemble_id
) values (
  '9e760000-0000-4000-8000-000000000001',
  '9e750000-0000-4000-8000-000000000001',
  '7a300000-0000-4000-8000-000000000001'
);
insert into public.project_pieces (project_id, piece_id)
values (
  '9e750000-0000-4000-8000-000000000001',
  '7a600000-0000-4000-8000-000000000001'
);

insert into public.measure_time_maps (
  id, piece_id, audio_file_id, is_active, entry_count
) values
  ('9ea00000-0000-4000-8000-000000000001', '7a600000-0000-4000-8000-000000000001', '7a800000-0000-4000-8000-000000000001', true, 6),
  ('9ea00000-0000-4000-8000-000000000002', '7a600000-0000-4000-8000-000000000001', '7a800000-0000-4000-8000-000000000002', false, 1),
  ('9ea00000-0000-4000-8000-000000000003', '9e600000-0000-4000-8000-000000000001', '9e800000-0000-4000-8000-000000000001', true, 1),
  ('9ea00000-0000-4000-8000-000000000004', '7a600000-0000-4000-8000-000000000002', '7a800000-0000-4000-8000-000000000003', true, 1),
  ('9ea00000-0000-4000-8000-000000000005', '7a600000-0000-4000-8000-000000000001', '7a800000-0000-4000-8000-000000000002', true, 1044);

insert into public.measure_time_map_entries (
  id, map_id, play_index, internal_measure, start_seconds, end_seconds
)
select pg_catalog.md5('hot-entry-' || value)::uuid,
  case when value <= 174 then '9ea00000-0000-4000-8000-000000000001'::uuid
       else '9ea00000-0000-4000-8000-000000000005'::uuid end,
  case when value <= 174 then value else value - 174 end,
  value, value::numeric, value::numeric + 1
 from pg_catalog.generate_series(1, 1044) value;
insert into public.measure_time_map_entries (
  id, map_id, play_index, internal_measure
) values
  ('9eb00000-0000-4000-8000-000000000001', '9ea00000-0000-4000-8000-000000000002', 1, 1),
  ('9eb00000-0000-4000-8000-000000000002', '9ea00000-0000-4000-8000-000000000003', 1, 1),
  ('9eb00000-0000-4000-8000-000000000003', '9ea00000-0000-4000-8000-000000000004', 1, 1);

-- A larger, independently bounded target exercises scale without changing the
-- representative six-map/1,044-entry query shape.
insert into public.measure_time_maps (
  id, piece_id, audio_file_id, is_active, entry_count
)
select pg_catalog.md5('scale-map-' || value)::uuid,
  '7a600000-0000-4000-8000-000000000001',
  pg_catalog.md5('scale-file-' || value)::uuid,
  true, 500
 from pg_catalog.generate_series(1, 6) value;
insert into public.measure_time_map_entries (
  id, map_id, play_index, internal_measure
)
select pg_catalog.md5('scale-entry-' || map_no || '-' || entry_no)::uuid,
  pg_catalog.md5('scale-map-' || map_no)::uuid,
  entry_no, entry_no
 from pg_catalog.generate_series(1, 6) map_no
cross join pg_catalog.generate_series(1, 500) entry_no;

-- Ensure the 3,000-row scale target is selective in the single-choir schema.
-- Populate a different map so both plans have a reason to use the map index.
insert into public.measure_time_map_entries (id, map_id, play_index, internal_measure)
select pg_catalog.md5('other-map-' || value)::uuid,
  '9ea00000-0000-4000-8000-000000000003', value, value
from pg_catalog.generate_series(2, 20000) value;
analyze public.measure_time_map_entries;

create temporary table measure_entry_policy_snapshot as
select qual from pg_catalog.pg_policies
where schemaname = 'public' and tablename = 'measure_time_map_entries'
  and policyname = 'Batch 5 read measure time map entries';

create temporary table measure_entry_visibility (
  policy_model text, persona text, entry_id uuid
);
grant select, insert on measure_entry_visibility to authenticated;

create temporary table measure_entry_helper_scope (
  persona text, allowed boolean
);
grant select, insert on measure_entry_helper_scope to authenticated;

create function pg_temp.capture_measure_entries(model text, persona text, actor uuid)
returns void language plpgsql as $$
begin
  perform pg_catalog.set_config('request.jwt.claims',
    pg_catalog.json_build_object('sub', actor, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into measure_entry_visibility
  select model, persona, entry.id from public.measure_time_map_entries entry
  where entry.id in (
    '9eb00000-0000-4000-8000-000000000001',
    '9eb00000-0000-4000-8000-000000000002',
    '9eb00000-0000-4000-8000-000000000003'
  );
  execute 'reset role';
end;
$$;

create function pg_temp.capture_content_read_organizations(
  persona text, actor uuid
)
returns void language plpgsql as $$
begin
  perform pg_catalog.set_config('request.jwt.claims',
    pg_catalog.json_build_object('sub', actor, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into measure_entry_helper_scope
  select persona,scope.allowed
  from private.current_user_content_access() as scope;
  execute 'reset role';
end;
$$;

-- Capture the exact legacy result sets.
alter policy "Batch 5 read measure time map entries"
on public.measure_time_map_entries
using (
  private.has_org_capability('content_management')
  or (
    private.has_org_capability('content_read')
    and exists (
      select 1 from public.measure_time_maps as map
      join public.pieces as piece
        on (piece.id) = (map.piece_id)
      where map.id = measure_time_map_entries.map_id
        and map.is_active = true and piece.is_visible = true
    )
  )
);
select pg_temp.capture_measure_entries('legacy', 'owner', '7a100000-0000-4000-8000-000000000006');
select pg_temp.capture_measure_entries('legacy', 'admin', '7a100000-0000-4000-8000-000000000003');
select pg_temp.capture_measure_entries('legacy', 'member', '7a100000-0000-4000-8000-000000000001');
select pg_temp.capture_measure_entries('legacy', 'guest_pdf', '7a100000-0000-4000-8000-000000000005');
select pg_temp.capture_measure_entries('legacy', 'guest_no_pdf', '9e100000-0000-4000-8000-000000000001');
select pg_temp.capture_measure_entries('legacy', 'expired_guest', '9e100000-0000-4000-8000-000000000002');
select pg_temp.capture_measure_entries('legacy', 'inactive_member', '9e100000-0000-4000-8000-000000000003');
select pg_temp.capture_measure_entries('legacy', 'former_singer', '7a100000-0000-4000-8000-000000000004');

do $$ declare q text; begin
  select qual into strict q from measure_entry_policy_snapshot;
  execute pg_catalog.format('alter policy %I on public.measure_time_map_entries using (%s)', 'Batch 5 read measure time map entries', q);
end $$;
select pg_temp.capture_measure_entries('set_based', 'owner', '7a100000-0000-4000-8000-000000000006');
select pg_temp.capture_measure_entries('set_based', 'admin', '7a100000-0000-4000-8000-000000000003');
select pg_temp.capture_measure_entries('set_based', 'member', '7a100000-0000-4000-8000-000000000001');
select pg_temp.capture_measure_entries('set_based', 'guest_pdf', '7a100000-0000-4000-8000-000000000005');
select pg_temp.capture_measure_entries('set_based', 'guest_no_pdf', '9e100000-0000-4000-8000-000000000001');
select pg_temp.capture_measure_entries('set_based', 'expired_guest', '9e100000-0000-4000-8000-000000000002');
select pg_temp.capture_measure_entries('set_based', 'inactive_member', '9e100000-0000-4000-8000-000000000003');
select pg_temp.capture_measure_entries('set_based', 'former_singer', '7a100000-0000-4000-8000-000000000004');

select pg_temp.check_measure_entry_rls(not exists (
  (select persona, entry_id from measure_entry_visibility where policy_model='legacy' except select persona, entry_id from measure_entry_visibility where policy_model='set_based')
  union all
  (select persona, entry_id from measure_entry_visibility where policy_model='set_based' except select persona, entry_id from measure_entry_visibility where policy_model='legacy')
), 'legacy_and_set_based_entry_id_sets_match');
select 'PERSONA_COUNT|' || policy_model || '|' || persona || '|' || count(*)
from measure_entry_visibility group by policy_model, persona order by policy_model, persona;
select pg_temp.check_measure_entry_rls(
  (select count(*) from measure_entry_visibility where policy_model='set_based' and persona='owner') = 3
  and (select count(*) from measure_entry_visibility where policy_model='set_based' and persona='admin') = 3
  and (select count(*) from measure_entry_visibility where policy_model='set_based' and persona='member') = 0
  and (select count(*) from measure_entry_visibility where policy_model='set_based' and persona='former_singer') = 0
  and not exists (select 1 from measure_entry_visibility where policy_model='set_based' and persona in ('guest_pdf','guest_no_pdf','expired_guest','inactive_member')),
  'persona_visibility_matrix_exact');

select pg_temp.check_measure_entry_rls(
  pg_catalog.has_schema_privilege('authenticated', 'private', 'USAGE')
  and pg_catalog.has_function_privilege(
    'authenticated',
    'private.current_user_content_access()',
    'EXECUTE'
  )
  and not pg_catalog.has_function_privilege(
    'anon',
    'private.current_user_content_access()',
    'EXECUTE'
  )
  and not pg_catalog.has_function_privilege(
    'public',
    'private.current_user_content_access()',
    'EXECUTE'
  ),
  'content_read_helper_acl_exact');

select pg_temp.capture_content_read_organizations(
  'owner', '7a100000-0000-4000-8000-000000000006'
);
select pg_temp.capture_content_read_organizations(
  'admin', '7a100000-0000-4000-8000-000000000003'
);
select pg_temp.capture_content_read_organizations(
  'member', '7a100000-0000-4000-8000-000000000001'
);
select pg_temp.capture_content_read_organizations(
  'former_singer', '7a100000-0000-4000-8000-000000000004'
);
select pg_temp.capture_content_read_organizations(
  'guest_pdf', '7a100000-0000-4000-8000-000000000005'
);
select pg_temp.capture_content_read_organizations(
  'guest_no_pdf', '9e100000-0000-4000-8000-000000000001'
);
select pg_temp.capture_content_read_organizations(
  'expired_guest', '9e100000-0000-4000-8000-000000000002'
);
select pg_temp.capture_content_read_organizations(
  'inactive_member', '9e100000-0000-4000-8000-000000000003'
);

select 'HELPER_SCOPE|' || persona || '|' ||
  coalesce(pg_catalog.string_agg(allowed::text, ',' order by allowed), '')
from (
  values
    ('owner'), ('admin'), ('member'), ('former_singer'),
    ('guest_pdf'), ('guest_no_pdf'), ('expired_guest'), ('inactive_member')
) as persona_list(persona)
left join measure_entry_helper_scope using (persona)
group by persona
order by persona;

select pg_temp.check_measure_entry_rls(
  (select pg_catalog.count(*) from measure_entry_helper_scope) = 3
  and not exists (
    select 1
    from measure_entry_helper_scope
    where allowed is not true or persona in ('former_singer', 'guest_pdf', 'guest_no_pdf', 'expired_guest', 'inactive_member')
  )
  and (select pg_catalog.count(*) from measure_entry_helper_scope
       where persona = 'owner') = 1
  and (select pg_catalog.count(*) from measure_entry_helper_scope
       where persona = 'admin') = 1
  and (select pg_catalog.count(*) from measure_entry_helper_scope
       where persona = 'member') = 1
  and (select pg_catalog.count(*) from measure_entry_helper_scope
       where persona = 'former_singer') = 0,
  'content_read_helper_direct_scope_exact');

do $$
begin
  execute 'set local role anon';
  begin
    perform 1
    from private.current_user_content_access();
    raise exception 'anonymous helper execution unexpectedly succeeded';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
end;
$$;
select pg_temp.check_measure_entry_rls(
  true, 'anonymous_helper_execute_denied'
);

select pg_catalog.set_config('request.jwt.claims', '{"sub":"7a100000-0000-4000-8000-000000000005","role":"authenticated"}', true);
set local role authenticated;
select pg_temp.check_measure_entry_rls(
  exists (select 1 from public.measure_time_maps where id='9ea00000-0000-4000-8000-000000000001')
  and not exists (select 1 from public.measure_time_map_entries where map_id='9ea00000-0000-4000-8000-000000000001'),
  'sheet_music_guest_can_read_map_but_not_entries');
reset role;

-- Unknown maps and audio files cannot be used as parents.
do $$ begin
  begin
    insert into public.measure_time_map_entries (map_id,play_index,internal_measure)
    values ('9ea00000-0000-4000-8000-000000000099',9999,9999);
    raise exception 'orphan entry binding accepted';
  exception when foreign_key_violation then null; end;
  begin
    insert into public.measure_time_maps (piece_id,audio_file_id,is_active)
    values ('7a600000-0000-4000-8000-000000000001','7a800000-0000-4000-8000-000000000099',false);
    raise exception 'orphan map binding accepted';
  exception when foreign_key_violation then null; end;
end $$;
select pg_temp.check_measure_entry_rls(true, 'composite_parent_bindings_reject_orphan_rows');

do $$ begin
  execute 'set local role anon';
  begin
    perform 1 from public.measure_time_map_entries limit 1;
    raise exception 'anonymous entry read unexpectedly succeeded';
  exception when insufficient_privilege then null; end;
  execute 'reset role';
end $$;
select pg_temp.check_measure_entry_rls(true, 'anonymous_caller_denied');

-- Bare identifiers remain insufficient for a former singer.
select pg_catalog.set_config('request.jwt.claims', '{"sub":"7a100000-0000-4000-8000-000000000004","role":"authenticated"}', true);
set local role authenticated;
select pg_temp.check_measure_entry_rls(
  not exists (select 1 from public.measure_time_map_entries where id=pg_catalog.md5('hot-entry-1')::uuid)
  and not exists (select 1 from public.measure_time_map_entries where map_id='9ea00000-0000-4000-8000-000000000001')
  and not exists (select 1 from public.measure_time_maps where id='9ea00000-0000-4000-8000-000000000001')
  and not exists (select 1 from public.pieces where id='7a600000-0000-4000-8000-000000000001')
  and not exists (select 1 from public.piece_files where id='7a800000-0000-4000-8000-000000000001'),
  'former_singer_bare_uuid_probes_fail_closed');
reset role;

set local track_functions = 'all';
create temporary table measure_entry_helper_oid as
select 'private.has_org_capability(text)'::regprocedure::oid as oid;
grant select on measure_entry_helper_oid to authenticated;
select pg_catalog.set_config('request.jwt.claims', '{"sub":"7a100000-0000-4000-8000-000000000001","role":"authenticated"}', true);

alter policy "Batch 5 read measure time map entries" on public.measure_time_map_entries
using (private.has_org_capability('content_management') or (private.has_org_capability('content_read') and exists (select 1 from public.measure_time_maps map join public.pieces piece on (piece.id)=(map.piece_id) where map.id=measure_time_map_entries.map_id and map.is_active=true and piece.is_visible=true)));
set local role authenticated;
select 'FUNCTION_CALLS|before|1044|start|' || coalesce((select calls from pg_catalog.pg_stat_xact_user_functions where funcid=(select oid from measure_entry_helper_oid)),0);
select 'PLAN_BEGIN|before|1044';
explain (analyze,buffers,format json) select entry.id from public.measure_time_map_entries entry where entry.map_id in ('9ea00000-0000-4000-8000-000000000001','9ea00000-0000-4000-8000-000000000005') order by entry.map_id,entry.play_index;
select 'PLAN_END';
select 'FUNCTION_CALLS|before|1044|end|' || coalesce((select calls from pg_catalog.pg_stat_xact_user_functions where funcid=(select oid from measure_entry_helper_oid)),0);
select 'FUNCTION_CALLS|before|3000|start|' || coalesce((select calls from pg_catalog.pg_stat_xact_user_functions where funcid=(select oid from measure_entry_helper_oid)),0);
select 'PLAN_BEGIN|before|3000';
explain (analyze,buffers,format json) select entry.id from public.measure_time_map_entries entry where entry.map_id in (pg_catalog.md5('scale-map-1')::uuid, pg_catalog.md5('scale-map-2')::uuid, pg_catalog.md5('scale-map-3')::uuid, pg_catalog.md5('scale-map-4')::uuid, pg_catalog.md5('scale-map-5')::uuid, pg_catalog.md5('scale-map-6')::uuid) order by entry.map_id,entry.play_index;
select 'PLAN_END';
select 'FUNCTION_CALLS|before|3000|end|' || coalesce((select calls from pg_catalog.pg_stat_xact_user_functions where funcid=(select oid from measure_entry_helper_oid)),0);
reset role;

do $$ declare q text; begin select qual into strict q from measure_entry_policy_snapshot; execute pg_catalog.format('alter policy %I on public.measure_time_map_entries using (%s)','Batch 5 read measure time map entries',q); end $$;
set local role authenticated;
select 'FUNCTION_CALLS|after|1044|start|' || coalesce((select calls from pg_catalog.pg_stat_xact_user_functions where funcid=(select oid from measure_entry_helper_oid)),0);
select 'PLAN_BEGIN|after|1044';
explain (analyze,buffers,format json) select entry.id from public.measure_time_map_entries entry where entry.map_id in ('9ea00000-0000-4000-8000-000000000001','9ea00000-0000-4000-8000-000000000005') order by entry.map_id,entry.play_index;
select 'PLAN_END';
select 'FUNCTION_CALLS|after|1044|end|' || coalesce((select calls from pg_catalog.pg_stat_xact_user_functions where funcid=(select oid from measure_entry_helper_oid)),0);
select 'FUNCTION_CALLS|after|3000|start|' || coalesce((select calls from pg_catalog.pg_stat_xact_user_functions where funcid=(select oid from measure_entry_helper_oid)),0);
select 'PLAN_BEGIN|after|3000';
explain (analyze,buffers,format json) select entry.id from public.measure_time_map_entries entry where entry.map_id in (pg_catalog.md5('scale-map-1')::uuid, pg_catalog.md5('scale-map-2')::uuid, pg_catalog.md5('scale-map-3')::uuid, pg_catalog.md5('scale-map-4')::uuid, pg_catalog.md5('scale-map-5')::uuid, pg_catalog.md5('scale-map-6')::uuid) order by entry.map_id,entry.play_index;
select 'PLAN_END';
select 'FUNCTION_CALLS|after|3000|end|' || coalesce((select calls from pg_catalog.pg_stat_xact_user_functions where funcid=(select oid from measure_entry_helper_oid)),0);
reset role;

select 'POLICY_HASH|' || pg_catalog.md5(coalesce(qual,'') || '|' || coalesce(with_check,'')) from pg_catalog.pg_policies where schemaname='public' and tablename='measure_time_map_entries' and policyname='Batch 5 read measure time map entries';
rollback;
