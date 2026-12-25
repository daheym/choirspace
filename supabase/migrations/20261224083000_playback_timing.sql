-- A new audio object has a new timeline even when its row ID is retained.
-- Keep imported maps for review, excluding them from active playback.
grant phase3_control_plane_owner to postgres with inherit true, set true;
grant create on schema private to phase3_control_plane_owner;
create function private.invalidate_replaced_audio_timing() returns trigger
  language plpgsql security definer set search_path = '' as $$
declare
  affected_sets uuid[];
begin
  select array_agg(distinct t.playback_set_id) into affected_sets
  from public.playback_tracks t where t.piece_file_id = old.id;

  update public.measure_time_maps set is_active = false
  where audio_file_id = old.id and is_active;

  update public.playback_sets s
    set measure_map_id = null,
        synchronization_status = case when s.id = any(affected_sets)
          then 'unverified' else s.synchronization_status end
    where s.id = any(affected_sets) or s.measure_map_id in (
      select m.id from public.measure_time_maps m where m.audio_file_id = old.id
    );

  update public.practice_sections
    set audio_start_seconds = null, audio_end_seconds = null
    where (audio_file_id = old.id or playback_set_id = any(affected_sets))
      and (audio_start_seconds is not null or audio_end_seconds is not null);
  return new;
end;
$$;
alter function private.invalidate_replaced_audio_timing() owner to phase3_control_plane_owner;
revoke all on function private.invalidate_replaced_audio_timing() from public, anon, authenticated, service_role;
revoke create on schema private from phase3_control_plane_owner;
create trigger invalidate_replaced_audio_timing after update of storage_path on public.piece_files
  for each row when (old.file_type = 'audio' and old.storage_path is distinct from new.storage_path)
  execute function private.invalidate_replaced_audio_timing();
revoke phase3_control_plane_owner from postgres granted by postgres;
