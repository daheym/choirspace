-- Synthetic fixture; every mutation is rolled back.
begin;
set local role postgres;
set local request.jwt.claim.sub = 'cd000001-0000-4000-8000-000000000003';
set local request.jwt.claim.role = 'authenticated';

create temporary table playback_target as
select file.id, file.piece_id, file.storage_path,
  'application/pdf'::text as mime_type, audience.ensemble_id, audience.id as audience_id
from public.piece_files as file
join public.ensemble_piece_file_audiences as audience
  on audience.piece_file_id = file.id
where file.file_type = 'pdf'
  and private.can_read_ensemble_piece(audience.ensemble_id, file.piece_id)
  and not private.can_read_ensemble_piece_file(audience.ensemble_id, file.piece_id, file.id)
limit 1;
grant select on playback_target to authenticated, anon;
do $$ begin
  if (select count(*) from playback_target) <> 1 then raise exception 'Missing other-voice fixture'; end if;
end $$;

create function pg_temp.assert_playback_access(expected boolean) returns void language plpgsql as $$
declare target record;
begin
  select * into strict target from playback_target;
  if exists(select 1 from public.piece_files where id = target.id) <> expected
    or exists(select 1 from public.ensemble_piece_file_audiences where id = target.audience_id) <> expected
    or exists(select 1 from private.current_user_readable_piece_files() where piece_file_id = target.id) <> expected
    or private.can_read_piece_file(target.piece_id, target.id) <> expected
    or private.can_read_ensemble_piece_file(target.ensemble_id, target.piece_id, target.id) <> expected
    or private.can_read_storage_object_candidate('choir-files', target.storage_path,
      pg_catalog.jsonb_build_object('mimetype', target.mime_type),
      (select private.current_storage_read_scopes())) <> expected
  then raise exception 'Playback authorization mismatch; expected %', expected; end if;
end $$;
grant execute on function pg_temp.assert_playback_access(boolean) to authenticated;

set local role authenticated;
select pg_temp.assert_playback_access(false); -- Other voice's sheet music stays restricted.
reset role;
update public.piece_files set file_type = 'audio', is_sheet_music = false
where id = (select id from playback_target);
update playback_target set mime_type = 'audio/mpeg';
set local role authenticated;
select pg_temp.assert_playback_access(true);
do $$ begin
  if not exists(select 1 from public.ensemble_piece_file_voice_groups
    where audience_id = (select audience_id from playback_target)) then
    raise exception 'Other-voice labels are missing';
  end if;
  if exists(select 1 from playback_target as t where
    private.can_read_ensemble_piece_file(t.ensemble_id, t.piece_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff')
    or private.can_read_ensemble_piece_file('ffffffff-ffff-ffff-ffff-ffffffffffff', t.piece_id, t.id)) then
    raise exception 'Unknown file or cross-ensemble access';
  end if;
end $$;
reset role;
update public.piece_files set file_type = 'musicxml', is_musicxml_playback = true
where id = (select id from playback_target);
update playback_target set mime_type = 'application/xml';
set local role authenticated;
select pg_temp.assert_playback_access(true);
reset role;
update public.piece_files set is_musicxml_playback = false where id = (select id from playback_target);
set local role authenticated;
select pg_temp.assert_playback_access(false); -- Ordinary MusicXML stays restricted.
reset role;
update public.piece_files set is_musicxml_playback = true where id = (select id from playback_target);

-- No voice assignment is still allowed to listen across voices.
savepoint no_voice;
update public.ensemble_memberships set voice_group_id = null
where organization_membership_id in (select id from public.organization_memberships
  where user_id = 'cd000001-0000-4000-8000-000000000003');
set local role authenticated;
select pg_temp.assert_playback_access(true);
reset role;
rollback to no_voice;

savepoint guest;
set local session_replication_role = replica;
update public.organization_memberships set role = 'guest', guest_can_view_sheet_music = true
where user_id = 'cd000001-0000-4000-8000-000000000003';
set local session_replication_role = origin;
set local role authenticated;
select pg_temp.assert_playback_access(false);
reset role;
rollback to guest;

savepoint inactive;
update public.organization_memberships set status = 'inactive'
where user_id = 'cd000001-0000-4000-8000-000000000003';
set local role authenticated;
select pg_temp.assert_playback_access(false);
reset role;
rollback to inactive;

savepoint no_ensemble;
delete from public.ensemble_memberships where organization_membership_id in
  (select id from public.organization_memberships where user_id = 'cd000001-0000-4000-8000-000000000003');
set local role authenticated;
select pg_temp.assert_playback_access(false);
reset role;
rollback to no_ensemble;

set local role authenticated;
set local request.jwt.claim.sub = 'ffffffff-ffff-ffff-ffff-ffffffffffff';
select pg_temp.assert_playback_access(false);
set local request.jwt.claim.sub = '';
select pg_temp.assert_playback_access(false);
reset role;
set local role anon;
do $$ begin
  begin
    if exists(select 1 from public.piece_files where id = (select id from playback_target)) then
      raise exception 'Anonymous playback access';
    end if;
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
rollback;
select 'Member playback access passed: audio, MusicXML, labels, guest, inactive, anonymous, membership and ensemble boundaries';
