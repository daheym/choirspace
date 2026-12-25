-- MusicXML Piece integration authorization and revision-lifecycle regression.
-- Selects a manager/member/Ensemble/Piece tuple from the prepared database and
-- rolls every fixture mutation back.

begin;

-- A real Auth user without membership must have no access.
set local session_replication_role = replica;
insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data)
values ('9fa00000-0000-4000-8000-000000000001', 'musicxml-other@example.invalid', '{}', '{}');

insert into public.ensembles (id, name)
values ('9fa00000-0000-4000-8000-000000000004', 'Other ensemble');
insert into public.voice_groups (id, ensemble_id, name)
values ('9fa00000-0000-4000-8000-000000000005', '9fa00000-0000-4000-8000-000000000004', 'Other voice');
set local session_replication_role = origin;

create function pg_temp.check_musicxml(ok boolean, label text)
returns text language plpgsql as $$
begin
  if ok is distinct from true then
    raise exception 'MusicXML Piece integration test failed: %', label;
  end if;
  return 'MUSICXML_PIECE|PASS|' || label;
end;
$$;

create temporary table musicxml_fixture as
select
  member.user_id as member_user_id,
  manager.user_id as manager_user_id,
  ensemble_membership.ensemble_id,
  ensemble_membership.voice_group_id,
  ensemble_piece.id as ensemble_piece_id,
  ensemble_piece.piece_id,
  other_member.user_id as other_user_id,
  other_voice_group.id as other_voice_group_id
from public.organization_memberships as member
join public.ensemble_memberships as ensemble_membership
  on ensemble_membership.organization_membership_id = member.id
join public.ensemble_pieces as ensemble_piece
  on ensemble_piece.ensemble_id = ensemble_membership.ensemble_id
 and ensemble_piece.status = 'active'
join public.pieces as piece
  on piece.id = ensemble_piece.piece_id
 and piece.is_visible = true
cross join lateral (
  select candidate.user_id
  from public.organization_memberships as candidate
  where candidate.role in ('owner', 'admin')
    and candidate.status = 'active'
  order by candidate.role, candidate.id
  limit 1
) as manager
cross join (select '9fa00000-0000-4000-8000-000000000001'::uuid as user_id) as other_member
cross join lateral (
  select candidate.id
  from public.voice_groups as candidate
  where candidate.id = '9fa00000-0000-4000-8000-000000000005'
  order by candidate.id
  limit 1
) as other_voice_group
where member.role = 'member'
  and member.status = 'active'
  and ensemble_membership.voice_group_id is not null
order by member.id, ensemble_piece.id
limit 1;

grant select on musicxml_fixture to authenticated;

select pg_temp.check_musicxml(
  (select count(*) = 1 from musicxml_fixture),
  'fixture has manager, member, Piece, voice group, and nonmember'
);

set local session_replication_role = replica;
insert into public.piece_files (
  id, piece_id, file_type, title, storage_path,
  is_sheet_music, is_musicxml_playback
)
select
  '9f800000-0000-4000-8000-000000000001', piece_id,
  'musicxml', 'Arbitrary voices and piano',
  'musicxml-piece/revision-a.musicxml', true, true
 from musicxml_fixture;
set local session_replication_role = origin;

insert into public.ensemble_piece_file_audiences (
  id, ensemble_id, ensemble_piece_id, piece_id,
  piece_file_id, audience_scope
)
select
  '9f900000-0000-4000-8000-000000000001', ensemble_id,
  ensemble_piece_id, piece_id,
  '9f800000-0000-4000-8000-000000000001', 'all'
 from musicxml_fixture;

insert into public.musicxml_playback_analyses (
  piece_file_id, source_revision, schema_version,
  compiler_version, status, playable, detected_parts
)
select
  '9f800000-0000-4000-8000-000000000001',
  'musicxml-piece/revision-a.musicxml', 1,
  'alphatab-1.8.3-choirspace-2', 'ready', true,
  '[
    {"sourcePartId":"cantus-x","displayName":"Cantus","instrumentName":"Voice","staffCount":1,"voiceCount":1},
    {"sourcePartId":"continuo-42","displayName":"Continuo","instrumentName":"Piano","staffCount":2,"voiceCount":2},
    {"sourcePartId":"free-part","displayName":"Free part","instrumentName":null,"staffCount":1,"voiceCount":1}
  ]'::jsonb
 from musicxml_fixture;

select pg_catalog.set_config(
  'request.jwt.claims',
  pg_catalog.json_build_object(
    'sub', (select manager_user_id from musicxml_fixture),
    'role', 'authenticated'
  )::text,
  true
);
set local role authenticated;
select pg_temp.check_musicxml(
  (select not is_musicxml_score_following from public.piece_files
   where id = '9f800000-0000-4000-8000-000000000001'),
  'existing standalone usage defaults to no score following'
);
update public.piece_files set is_musicxml_score_following = true
where id = '9f800000-0000-4000-8000-000000000001';
select pg_temp.check_musicxml(
  (select is_musicxml_score_following from public.piece_files
   where id = '9f800000-0000-4000-8000-000000000001'),
  'admin enables score-following player'
);
select public.save_musicxml_part_mappings(
  '9f800000-0000-4000-8000-000000000001',
  'musicxml-piece/revision-a.musicxml',
  pg_catalog.jsonb_build_array(
    pg_catalog.jsonb_build_object(
      'sourcePartId', 'cantus-x', 'role', 'voice',
      'voiceGroupId', (select voice_group_id from musicxml_fixture)
    ),
    '{"sourcePartId":"continuo-42","role":"accompaniment","voiceGroupId":null}'::jsonb,
    '{"sourcePartId":"free-part","role":"other","voiceGroupId":null}'::jsonb
  )
);
select pg_temp.check_musicxml(
  (select count(*) = 3 from public.musicxml_part_mappings
   where piece_file_id = '9f800000-0000-4000-8000-000000000001'),
  'admin maps arbitrary parts without SATB assumptions'
);
-- Both the RPC and direct RLS-authorized analysis writes enforce work budgets.
do $$
declare payload jsonb; denied boolean;
begin
  foreach payload in array array[
    null::jsonb, '{}'::jsonb,
    (select jsonb_agg(jsonb_build_object('sourcePartId', 'p' || n, 'role', 'other')) from generate_series(1, 33) n),
    jsonb_build_array(jsonb_build_object('sourcePartId', repeat('x', 241), 'role', 'other')),
    jsonb_build_array(jsonb_build_object('sourcePartId', 'cantus-x', 'role', 'other', 'extra', repeat('x', 32768))),
    '[{"sourcePartId":"cantus-x","role":null}]'::jsonb
  ] loop
    denied := false;
    begin
      perform public.save_musicxml_part_mappings(
        '9f800000-0000-4000-8000-000000000001', 'musicxml-piece/revision-a.musicxml', payload);
    exception when raise_exception then denied := true;
    end;
    if not denied then raise exception 'oversized/invalid mapping was accepted'; end if;
  end loop;
  foreach payload in array array[
    (select jsonb_agg(jsonb_build_object('sourcePartId', 'p' || n, 'displayName', 'Part')) from generate_series(1, 33) n),
    jsonb_build_array(jsonb_build_object('sourcePartId', repeat('x', 241), 'displayName', 'Part')),
    jsonb_build_array(jsonb_build_object('sourcePartId', 'p', 'displayName', repeat('x', 241))),
    jsonb_build_array(jsonb_build_object('sourcePartId', 'p', 'displayName', 'Part', 'extra', repeat('x', 65536)))
  ] loop
    denied := false;
    begin
      update public.musicxml_playback_analyses set detected_parts = payload
      where piece_file_id = '9f800000-0000-4000-8000-000000000001';
    exception when check_violation then denied := true;
    end;
    if not denied then raise exception 'oversized detected parts were accepted'; end if;
  end loop;
end;
$$;
select pg_temp.check_musicxml(
  private.musicxml_parts_within_budget((select jsonb_agg(jsonb_build_object(
    'sourcePartId', 'p' || n, 'displayName', repeat('x', 240))) from generate_series(1,32) n)),
  'maximum supported detected-part cardinality and labels accepted'
);
select pg_temp.check_musicxml(
  (select count(*) = 3 from public.musicxml_part_mappings where piece_file_id = '9f800000-0000-4000-8000-000000000001'),
  'resource-limit denials leave existing mappings unchanged'
);
-- Direct authenticated writes cannot inflate member-facing analysis payloads.
do $$
declare payload text[]; target_column text; denied boolean;
begin
  foreach target_column in array array['reasons', 'warnings'] loop
    for payload in select v from (values
      (array_fill('x'::text, array[17])), (array[repeat('x', 257)]),
      (array[repeat(chr(8364), 86)]), (array[null::text]),
      (array[['nested', 'array']])
    ) inputs(v) loop
      denied := false;
      begin
        execute format('update public.musicxml_playback_analyses set %I = $1 where piece_file_id = $2', target_column)
          using payload, '9f800000-0000-4000-8000-000000000001'::uuid;
      exception when check_violation then denied := true;
      end;
      if not denied then raise exception 'oversized/invalid diagnostics accepted: %', target_column; end if;
    end loop;
  end loop;
  foreach target_column in array array['compiler_version', 'analysis_error_code', 'source_revision'] loop
    denied := false;
    begin
      execute format('update public.musicxml_playback_analyses set %I = $1 where piece_file_id = $2', target_column)
        using repeat('x', case target_column when 'compiler_version' then 129 when 'analysis_error_code' then 257 else 4097 end),
          '9f800000-0000-4000-8000-000000000001'::uuid;
    exception when check_violation then denied := true;
    end;
    if not denied then raise exception 'oversized analysis field accepted: %', target_column; end if;
  end loop;
end;
$$;
update public.musicxml_playback_analyses
set reasons = array_fill(repeat('x', 256), array[16]), warnings = array_fill(repeat('x', 256), array[16]),
  compiler_version = repeat('x',128), analysis_error_code = repeat('x',256)
where piece_file_id = '9f800000-0000-4000-8000-000000000001';
select pg_temp.check_musicxml(
  (select cardinality(reasons) = 16 and cardinality(warnings) = 16 from public.musicxml_playback_analyses
   where piece_file_id = '9f800000-0000-4000-8000-000000000001'),
  'bounded diagnostic cardinality and byte limits accepted'
);
update public.musicxml_playback_analyses
set reasons = '{}', warnings = '{}', compiler_version = 'alphatab-1.8.3-choirspace-2', analysis_error_code = null
where piece_file_id = '9f800000-0000-4000-8000-000000000001';
reset role;

select pg_catalog.set_config(
  'request.jwt.claims',
  pg_catalog.json_build_object(
    'sub', (select member_user_id from musicxml_fixture),
    'role', 'authenticated'
  )::text,
  true
);
set local role authenticated;
select pg_temp.check_musicxml(
  (select count(*) = 1 from public.musicxml_playback_analyses
   where piece_file_id = '9f800000-0000-4000-8000-000000000001'),
  'authorized member reads compatibility'
);
select pg_temp.check_musicxml(
  (select is_musicxml_score_following from public.piece_files
   where id = '9f800000-0000-4000-8000-000000000001'),
  'authorized member reads score-following opt-in'
);
with changed as (
  update public.piece_files set is_musicxml_score_following = false
  where id = '9f800000-0000-4000-8000-000000000001' returning id
)
select pg_temp.check_musicxml((select count(*) = 0 from changed),
  'member cannot change score-following opt-in');
select pg_temp.check_musicxml(
  (select count(*) = 3 from public.musicxml_part_mappings
   where piece_file_id = '9f800000-0000-4000-8000-000000000001'),
  'authorized member reads offline mapping metadata'
);
do $$
begin
  begin
    perform public.save_musicxml_part_mappings(
      '9f800000-0000-4000-8000-000000000001',
      'musicxml-piece/revision-a.musicxml', '[]'::jsonb
    );
    raise exception 'member mapping mutation unexpectedly succeeded';
  exception
    when others then
      if sqlerrm = 'member mapping mutation unexpectedly succeeded' then raise; end if;
  end;
end;
$$;
reset role;

select pg_catalog.set_config(
  'request.jwt.claims',
  pg_catalog.json_build_object(
    'sub', (select other_user_id from musicxml_fixture),
    'role', 'authenticated'
  )::text,
  true
);
set local role authenticated;
select pg_temp.check_musicxml(
  (select count(*) = 0 from public.musicxml_playback_analyses
   where piece_file_id = '9f800000-0000-4000-8000-000000000001'),
  'nonmember cannot read compatibility'
);
select pg_temp.check_musicxml(
  (select count(*) = 0 from public.musicxml_part_mappings
   where piece_file_id = '9f800000-0000-4000-8000-000000000001'),
  'nonmember cannot read mappings'
);
with changed as (
  update public.piece_files set is_musicxml_score_following = false
  where id = '9f800000-0000-4000-8000-000000000001' returning id
)
select pg_temp.check_musicxml((select count(*) = 0 from changed),
  'nonmember cannot change score-following opt-in');
reset role;

set local role anon;
do $$
declare changed integer;
begin
  begin
    update public.piece_files set is_musicxml_score_following = false
    where id = '9f800000-0000-4000-8000-000000000001';
    get diagnostics changed = row_count;
    if changed <> 0 then raise exception 'anonymous score-following mutation succeeded'; end if;
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;
select pg_temp.check_musicxml(
  (select is_musicxml_score_following from public.piece_files
   where id = '9f800000-0000-4000-8000-000000000001'),
  'anonymous mutation denied and opt-in preserved'
);

do $$
begin
  begin
    update public.piece_files set is_musicxml_playback = false
    where id = '9f800000-0000-4000-8000-000000000001';
    raise exception 'combined player without playback unexpectedly succeeded';
  exception when check_violation then null;
  end;
end;
$$;

do $$
begin
  begin
    insert into public.musicxml_part_mappings (piece_file_id, source_revision, source_part_id,
      role, voice_group_id
    )
    select
      '9f800000-0000-4000-8000-000000000001',
      'musicxml-piece/revision-a.musicxml', 'missing-group', 'voice',
      'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid
    from musicxml_fixture;
    raise exception 'missing voice group unexpectedly succeeded';
  exception
    when foreign_key_violation then null;
  end;
end;
$$;

alter table public.piece_files disable trigger user;
alter table public.piece_files enable trigger invalidate_musicxml_file_revision;
update public.piece_files
set storage_path = 'musicxml-piece/revision-b.musicxml'
where id = '9f800000-0000-4000-8000-000000000001';

select pg_temp.check_musicxml(
  not exists (
    select 1 from public.musicxml_playback_analyses
    where piece_file_id = '9f800000-0000-4000-8000-000000000001'
  ),
  'replacement invalidates compatibility'
);
select pg_temp.check_musicxml(
  not exists (
    select 1 from public.musicxml_part_mappings
    where piece_file_id = '9f800000-0000-4000-8000-000000000001'
  ),
  'replacement invalidates mappings'
);

rollback;
