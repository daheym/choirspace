import "server-only";

import { withSignedUrls } from "@/lib/files";
import {
  activeMeasureMapsForScope,
  databaseEntryToMeasureMapEntry,
  loadActiveMeasureMapsForPiece,
  type ActiveMeasureMapsRead,
  type MemberMeasureTimeMap,
} from "@/lib/measure-maps-server";
import type { PiecesReadContext } from "@/lib/pieces/read-model";
import type {
  VoiceMixerAvailability,
  VoiceMixerPlaybackSet,
} from "@/lib/voice-mixer/model";
import type {
  Piece,
  PieceFile,
  PlaybackSet,
  PlaybackTrack,
  VoiceGroup,
} from "@/types/database";

const MIXER_PIECE_FILE_SELECT =
  "id, piece_id, storage_path, title, file_type, sort_order, created_at" as const;

type MixerPlaybackSet = Pick<
  PlaybackSet,
  "id" | "measure_map_id" | "name" | "synchronization_status"
>;

type MixerPlaybackTrack = Pick<
  PlaybackTrack,
  | "duration_seconds"
  | "id"
  | "piece_file_id"
  | "playback_set_id"
  | "role"
  | "voice_group_id"
>;

type MixerVoiceGroup = Pick<VoiceGroup, "id" | "name">;
type MixerPieceFile = Pick<
  PieceFile,
  | "created_at"
  | "file_type"
  | "id"
  | "piece_id"
  | "sort_order"
  | "storage_path"
  | "title"
>;

export async function loadVoiceMixerAvailability(
  context: PiecesReadContext,
  piece: Piece,
  {
    includeSignedUrls = true,
    preloadedMeasureMaps,
  }: {
    includeSignedUrls?: boolean;
    preloadedMeasureMaps?: PromiseLike<ActiveMeasureMapsRead>;
  } = {},
): Promise<VoiceMixerAvailability & { sourceFiles: readonly MixerPieceFile[] }> {
  const { supabase, choirContext } = context;
  const organizationId = choirContext.organizationId;
  if (choirContext.role === "guest") {
    return { issue: null, sets: [], sourceFiles: [] };
  }

  const { data: setRows, error: setError } = await supabase
    .from("playback_sets")
    .select("id, measure_map_id, name, synchronization_status")
    .eq("piece_id", piece.id)
    .eq("ensemble_id", context.ensembleId)
    .eq("mode", "mixer_ready")
    .order("created_at", { ascending: false })
    .order("id", { ascending: true });

  if (setError) return { issue: "load_failed", sets: [], sourceFiles: [] };
  const allSets: MixerPlaybackSet[] = setRows ?? [];
  const playableSets = allSets.filter(
    (set) => set.synchronization_status === "duration_validated",
  );
  if (playableSets.length === 0) {
    return {
      issue: allSets.some((set) => set.synchronization_status === "invalid")
        ? "invalid"
        : allSets.some((set) => set.synchronization_status === "unverified")
          ? "unverified"
          : null,
      sets: [],
      sourceFiles: [],
    };
  }

  const setIds = playableSets.map((set) => set.id);
  const { data: trackRows, error: trackError } = await supabase
    .from("playback_tracks")
    .select("id, playback_set_id, piece_file_id, voice_group_id, role, duration_seconds")
    .eq("piece_id", piece.id)
    .eq("ensemble_id", context.ensembleId)
    .in("playback_set_id", setIds)
    .order("position", { ascending: true })
    .order("id", { ascending: true });
  if (trackError) return { issue: "load_failed", sets: [], sourceFiles: [] };

  const tracks: MixerPlaybackTrack[] = trackRows ?? [];
  const fileIds = Array.from(new Set(tracks.map((track) => track.piece_file_id)));
  const voiceGroupIds = Array.from(
    new Set(
      tracks
        .map((track) => track.voice_group_id)
        .filter((id): id is string => Boolean(id)),
    ),
  );
  const mapIds = Array.from(
    new Set(
      playableSets
        .map((set) => set.measure_map_id)
        .filter((id): id is string => Boolean(id)),
    ),
  );

  const [filesResult, groupsResult, reusableMapsRead] = await Promise.all([
    fileIds.length > 0
      ? supabase
          .from("piece_files")
          .select(MIXER_PIECE_FILE_SELECT)
          .eq("piece_id", piece.id)
          .in("id", fileIds)
          .order("sort_order", { ascending: true })
          .order("title", { ascending: true })
          .order("id", { ascending: true })
      : Promise.resolve({ data: [], error: null }),
    voiceGroupIds.length > 0
      ? supabase
          .from("voice_groups")
          .select("id, name")
          .eq("ensemble_id", context.ensembleId)
          .in("id", voiceGroupIds)
      : Promise.resolve({ data: [], error: null }),
    preloadedMeasureMaps ?? Promise.resolve(null),
  ]);

  if (filesResult.error || groupsResult.error) {
    return { issue: "load_failed", sets: [], sourceFiles: [] };
  }

  let maps: readonly MemberMeasureTimeMap[] | null = mapIds.length === 0
    ? []
    : reusableMapsRead
      ? activeMeasureMapsForScope(reusableMapsRead, organizationId, piece.id)
      : null;
  if (maps === null && mapIds.length > 0) {
    const fallbackRead = await loadActiveMeasureMapsForPiece(
      supabase,
      organizationId,
      piece.id,
      mapIds,
    );
    maps = activeMeasureMapsForScope(fallbackRead, organizationId, piece.id);
  }
  if (maps === null) {
    return { issue: "load_failed", sets: [], sourceFiles: [] };
  }

  const requestedMapIds = new Set(mapIds);
  const mixerMaps = maps.filter((map) => requestedMapIds.has(map.id));

  const files: MixerPieceFile[] = filesResult.data ?? [];
  // Admin Piece ordering is stored on the files. Track positions only record
  // the import order and do not change when an admin reorders the playbacks.
  const fileOrder = new Map(files.map((file, index) => [file.id, index]));
  let signedFiles: (MixerPieceFile & { signedUrl: string | null })[];
  try {
    signedFiles = includeSignedUrls
      ? await withSignedUrls(supabase, files, choirContext)
      : files.map((file) => ({ ...file, signedUrl: null }));
  } catch {
    return { issue: "tracks_unavailable", sets: [], sourceFiles: [] };
  }
  const filesById = new Map(signedFiles.map((file) => [file.id, file]));
  const groups: MixerVoiceGroup[] = groupsResult.data ?? [];
  const groupsById = new Map(
    groups.map((group) => [group.id, group]),
  );
  const mapsById = new Map(
    mixerMaps.map((map) => [map.id, map]),
  );

  const sets = playableSets.flatMap((set): VoiceMixerPlaybackSet[] => {
    const setTracks = tracks
      .filter((track) => track.playback_set_id === set.id)
      .sort((a, b) =>
        (fileOrder.get(a.piece_file_id) ?? Number.MAX_SAFE_INTEGER) -
        (fileOrder.get(b.piece_file_id) ?? Number.MAX_SAFE_INTEGER)
      );
    if (
      setTracks.length === 0 ||
      !setTracks.some((track) => track.role === "voice")
    ) {
      return [];
    }
    const mappedTracks = setTracks.flatMap((track) => {
      const file = filesById.get(track.piece_file_id);
      const voiceGroup = track.voice_group_id
        ? groupsById.get(track.voice_group_id)
        : null;
      if (
        !file ||
        (includeSignedUrls && !file.signedUrl) ||
        (track.role === "voice" && !voiceGroup)
      ) {
        return [];
      }
      return [{
        durationSeconds: track.duration_seconds,
        id: track.id,
        label: file.title,
        pieceFileId: track.piece_file_id,
        role: track.role,
        signedUrl: file.signedUrl,
        voiceGroupId: track.voice_group_id,
        voiceGroupLabel: voiceGroup?.name ?? null,
      }];
    });
    if (mappedTracks.length !== setTracks.length) return [];

    const map = set.measure_map_id ? mapsById.get(set.measure_map_id) : null;
    return [{
      id: set.id,
      mapEntries: (map?.measure_time_map_entries ?? [])
        .toSorted((a, b) => a.play_index - b.play_index)
        .map(databaseEntryToMeasureMapEntry),
      measureMapId: set.measure_map_id,
      name: set.name,
      tracks: mappedTracks,
    }];
  });

  return {
    issue: sets.length === playableSets.length ? null : "tracks_unavailable",
    sets,
    sourceFiles: files,
  };
}
