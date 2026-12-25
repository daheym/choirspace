import "server-only";

import type { createClient } from "@/lib/supabase/server";
import type {
  MeasureTimeMap,
  MeasureTimeMapEntry,
} from "@/types/database";

type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>;

export const MEMBER_MEASURE_TIME_MAP_SELECT =
  "id, piece_id, audio_file_id, is_active, loop_end_trim_ms, measure_time_map_entries(id, map_id, play_index, internal_measure, external_measure, occurrence, start_seconds, end_seconds, duration_seconds, needs_review)" as const;

export type MeasureTimeMapDatabaseEntry = Pick<
  MeasureTimeMapEntry,
  | "id"
  | "map_id"
  | "play_index"
  | "internal_measure"
  | "external_measure"
  | "occurrence"
  | "start_seconds"
  | "end_seconds"
  | "duration_seconds"
  | "needs_review"
>;

export type MemberMeasureTimeMap = Pick<
  MeasureTimeMap,
  | "id"
  | "piece_id"
  | "audio_file_id"
  | "is_active"
  | "loop_end_trim_ms"
> &
  Readonly<{
    measure_time_map_entries: readonly MeasureTimeMapDatabaseEntry[];
  }>;

/**
 * Runtime provenance marker for a measure-map read made by this server module.
 * The private field prevents a caller from fabricating a reusable read object;
 * scope and row checks below still defend against passing a genuine read to the
 * wrong organization or piece.
 */
class ScopedActiveMeasureMapsRead {
  readonly #serverAuthorizedRead = true;
  readonly maps: readonly MemberMeasureTimeMap[] | null;

  constructor(
    readonly organizationId: string,
    readonly pieceId: string,
    maps: readonly MemberMeasureTimeMap[] | null,
  ) {
    this.maps = maps === null
      ? null
      : Object.freeze(
          maps.map((map) => Object.freeze({
            ...map,
            measure_time_map_entries: Object.freeze(
              map.measure_time_map_entries.map((entry) =>
                Object.freeze({ ...entry })
              ),
            ),
          })),
        );
  }

  isServerAuthorizedRead() {
    return this.#serverAuthorizedRead;
  }
}

export type ActiveMeasureMapsRead = ScopedActiveMeasureMapsRead;

export async function loadActiveMeasureMapsForPiece(
  supabase: SupabaseServerClient,
  organizationId: string,
  pieceId: string,
  measureMapIds?: readonly string[],
): Promise<ActiveMeasureMapsRead> {
  let query = supabase
    .from("measure_time_maps")
    .select(MEMBER_MEASURE_TIME_MAP_SELECT)
    .eq("piece_id", pieceId)
    .eq("is_active", true);
  if (measureMapIds) {
    query = query.in("id", [...measureMapIds]);
  }
  const { data, error } = await query;

  return new ScopedActiveMeasureMapsRead(
    organizationId,
    pieceId,
    error ? null : (data ?? []),
  );
}

export function activeMeasureMapsForScope(
  read: ActiveMeasureMapsRead,
  organizationId: string,
  pieceId: string,
): readonly MemberMeasureTimeMap[] | null {
  if (
    !(read instanceof ScopedActiveMeasureMapsRead) ||
    !read.isServerAuthorizedRead() ||
    read.organizationId !== organizationId ||
    read.pieceId !== pieceId ||
    read.maps === null ||
    !read.maps.every(
      (map) =>
        map.piece_id === pieceId &&
        map.is_active &&
        map.measure_time_map_entries.every(
          (entry) =>
            entry.map_id === map.id,
        ),
    )
  ) {
    return null;
  }

  return read.maps;
}

export async function getActiveMeasureMap(
  supabase: SupabaseServerClient,
  pieceId: string,
  audioFileId: string,
) {
  const { data: track } = await supabase
    .from("playback_tracks")
    .select("playback_set_id")
    .eq("piece_id", pieceId)
    .eq("piece_file_id", audioFileId)
    .maybeSingle();
  if (track) {
    const { data: playbackSet } = await supabase
      .from("playback_sets")
      .select("measure_map_id")
      .eq("piece_id", pieceId)
      .eq("id", track.playback_set_id)
      .maybeSingle();
    if (playbackSet?.measure_map_id) {
      return supabase
        .from("measure_time_maps")
        .select(MEMBER_MEASURE_TIME_MAP_SELECT)
        .eq("piece_id", pieceId)
        .eq("id", playbackSet.measure_map_id)
        .eq("is_active", true)
        .order("play_index", {
          referencedTable: "measure_time_map_entries",
          ascending: true,
        })
        .maybeSingle();
    }
  }

  return supabase
    .from("measure_time_maps")
    .select(MEMBER_MEASURE_TIME_MAP_SELECT)
    .eq("piece_id", pieceId)
    .eq("audio_file_id", audioFileId)
    .eq("is_active", true)
    .order("play_index", {
      referencedTable: "measure_time_map_entries",
      ascending: true,
    })
    .maybeSingle();
}

export function databaseEntryToMeasureMapEntry(
  entry: MeasureTimeMapDatabaseEntry,
) {
  return {
    id: entry.id,
    mapId: entry.map_id,
    playIndex: entry.play_index,
    internalMeasure: entry.internal_measure,
    externalMeasure: entry.external_measure,
    occurrence: entry.occurrence,
    startSeconds: entry.start_seconds,
    endSeconds: entry.end_seconds,
    durationSeconds: entry.duration_seconds,
    needsReview: entry.needs_review,
  };
}
