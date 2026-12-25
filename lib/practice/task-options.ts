import "server-only";
import { withSignedUrls } from "@/lib/files";
import { databaseEntryToMeasureMapEntry, MEMBER_MEASURE_TIME_MAP_SELECT } from "@/lib/measure-maps-server";
import type { EnsembleRouteContext } from "@/lib/access/ensemble-route-context";
import type { PracticeTaskPlaybackOptions } from "./task";

export async function loadPracticeTaskOptions(context: EnsembleRouteContext): Promise<PracticeTaskPlaybackOptions> {
  const { ensembleId } = context;
  const { supabase, choirContext } = context.organizationContext;
  const [files, sets, maps, passages] = await Promise.all([
    supabase.from("piece_files").select("*, ensemble_piece_file_audiences!inner(ensemble_id), playback_tracks(playback_set_id)").eq("file_type", "audio")
      .eq("ensemble_piece_file_audiences.ensemble_id", ensembleId).order("title"),
    supabase.from("playback_sets").select("id, piece_id, name, mode, synchronization_status, measure_map_id, playback_tracks(piece_file_id)").eq("ensemble_id", ensembleId).order("name"),
    supabase.from("measure_time_maps").select(MEMBER_MEASURE_TIME_MAP_SELECT).eq("is_active", true),
    supabase.from("practice_sections").select("id, piece_id, title, is_standalone, ensemble_practice_section_audiences!inner(ensemble_id, is_active)").eq("is_active", true).eq("is_standalone", true)
      .eq("ensemble_practice_section_audiences.ensemble_id", ensembleId).eq("ensemble_practice_section_audiences.is_active", true)
      .not("start_measure", "is", null).not("end_measure", "is", null).order("title"),
  ]);
  for (const result of [files, sets, maps, passages]) if (result.error) throw result.error;
  const signed = await withSignedUrls(supabase, files.data ?? [], choirContext);
  const mapRows = maps.data ?? [];
  const entries = (id: string) => (mapRows.find(map => map.id === id)?.measure_time_map_entries ?? [])
    .map(databaseEntryToMeasureMapEntry).sort((a,b) => a.playIndex - b.playIndex);
  const mapEntries: PracticeTaskPlaybackOptions["maps"] = {};
  for (const file of signed) {
    const set = sets.data?.find(row => row.playback_tracks.some(track => track.piece_file_id === file.id));
    const map = set?.measure_map_id ?? mapRows.find(row => row.audio_file_id === file.id)?.id;
    mapEntries[file.id] = map ? entries(map) : [];
  }
  return {
    passages: passages.data ?? [],
    audioFiles: signed.map(file => ({ id: file.id, piece_id: file.piece_id!, title: file.title,
      signedUrl: file.signedUrl, playbackSetId: file.playback_tracks[0]?.playback_set_id ?? null })),
    sets: (sets.data ?? []).filter(set => set.mode === "traditional" || set.synchronization_status === "duration_validated")
      .map(set => ({ id: set.id, piece_id: set.piece_id, name: set.name, mode: set.mode as "traditional" | "mixer_ready",
        fileIds: set.playback_tracks.map(track => track.piece_file_id) })),
    maps: mapEntries,
  };
}
