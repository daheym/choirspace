import "server-only";

import { revalidatePath } from "next/cache";
import { requireAdminMutationContext } from "@/lib/actions/admin-mutation-context";
import {
  measureMapEntryToImportRow,
  parseMeasureMapCsv,
} from "@/lib/measure-maps";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";
import type {
  PlaybackImportMode,
  PlaybackTrackRole,
} from "@/lib/playback-import";
import type { Json } from "@/types/database";

export type BulkPlaybackTrackInput = Readonly<{
  pieceFileId: string;
  role: PlaybackTrackRole;
  voiceGroupId: string | null;
  durationSeconds: number;
  originalFilename: string;
  title: string;
  storagePath: string;
  reservationToken: string;
}>;

export type BulkPlaybackImportInput = Readonly<{
  pieceId: string;
  pieceSlug: string;
  ensembleId: string;
  mode: PlaybackImportMode;
  name: string;
  idempotencyKey: string;
  tracks: readonly BulkPlaybackTrackInput[];
  existingMeasureMapId?: string | null;
  measureMapCsv?: string | null;
  noteperformerPlayback?: boolean;
}>;

export type BulkPlaybackImportResult = Readonly<{
  playbackSetId: string;
  measureMapId: string | null;
  created: boolean;
}>;

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

export async function importBulkPlaybackSetAction(
  input: BulkPlaybackImportInput,
): Promise<BulkPlaybackImportResult> {
  const context = await requireAdminMutationContext();
  validateInput(input);

  const parsedMap = input.measureMapCsv?.trim()
    ? parseMeasureMapCsv(input.measureMapCsv, {
        timestampOffsetSeconds: input.noteperformerPlayback === true ? 1 : 0,
      })
    : null;
  if (parsedMap && parsedMap.errors.length > 0) {
    throw new Error(parsedMap.errors.join("\n"));
  }

  const targetTracks = input.tracks.map((track) => ({
    piece_file_id: track.pieceFileId,
    role: track.role,
    voice_group_id: track.voiceGroupId,
    duration_seconds: Math.round(track.durationSeconds * 1000) / 1000,
    original_filename: track.originalFilename,
    title: track.title,
    storage_path: track.storagePath,
  }));
  const targetMeasureMap = parsedMap
    ? {
        playback_order_string: parsedMap.metadata.playbackOrderString,
        loop_end_trim_ms: 100,
        reference_bpm: null,
        entries: parsedMap.entries.map(measureMapEntryToImportRow),
      }
    : null;
  const { data, error } = await context.supabase.rpc(
    "import_bulk_playback_set",
    {
      target_piece_id: input.pieceId,
      target_ensemble_id: input.ensembleId,
      target_mode: input.mode,
      target_name: input.name.trim(),
      target_idempotency_key: input.idempotencyKey,
      target_tracks: targetTracks as Json,
      target_existing_measure_map_id: input.existingMeasureMapId ?? null,
      target_measure_map: targetMeasureMap as Json | null,
    },
  );
  if (error) {
    throw new Error(error.message);
  }

  const result = parseResult(data);
  try {
    for (const track of result.created ? input.tracks : []) {
      const { error: finalizationError } = await context.supabase.rpc(
        "finalize_storage_object_upload",
        {
          target_bucket_id: "choir-files",
          target_object_name: track.storagePath,
          target_resource_kind: "piece_file",
          target_resource_id: track.pieceFileId,
          target_reservation_token: track.reservationToken,
        },
      );
      if (finalizationError) {
        throw new Error(finalizationError.message);
      }
    }
  } catch (finalizationError) {
    if (result.created) {
      await context.supabase.rpc("rollback_bulk_playback_set", {
        target_playback_set_id: result.playbackSetId,
      });
    }
    throw finalizationError;
  }

  revalidatePath(
    buildOrganizationScopedPath(context.organizationId, [
      "admin",
      "pieces",
      input.pieceSlug,
    ]),
  );
  revalidatePath(
    buildOrganizationScopedPath(context.organizationId, [
      "e",
      input.ensembleId,
      "pieces",
      input.pieceSlug,
    ]),
  );
  return result;
}

function validateInput(input: BulkPlaybackImportInput) {
  if (
    !uuidPattern.test(input.pieceId)
    || !uuidPattern.test(input.ensembleId)
    || !uuidPattern.test(input.idempotencyKey)
    || !input.pieceSlug
    || !["traditional", "mixer_ready"].includes(input.mode)
    || !input.name.trim()
    || input.name.trim().length > 160
    || input.tracks.length < 1
    || input.tracks.length > 32
    || (input.existingMeasureMapId && !uuidPattern.test(input.existingMeasureMapId))
    || (input.existingMeasureMapId && input.measureMapCsv?.trim())
    || (input.noteperformerPlayback !== undefined
      && typeof input.noteperformerPlayback !== "boolean")
    || (input.noteperformerPlayback === true && !input.measureMapCsv?.trim())
  ) {
    throw new Error("The bulk playback import request is invalid.");
  }

  for (const track of input.tracks) {
    if (
      !uuidPattern.test(track.pieceFileId)
      || !uuidPattern.test(track.reservationToken)
      || !["voice", "accompaniment"].includes(track.role)
      || !Number.isFinite(track.durationSeconds)
      || track.durationSeconds <= 0
      || !track.originalFilename.trim()
      || track.originalFilename.length > 255
      || !track.title.trim()
      || track.title.trim().length > 255
      || !track.storagePath
      || (track.role === "voice" && !track.voiceGroupId)
      || (track.role === "accompaniment" && track.voiceGroupId !== null)
      || (track.voiceGroupId !== null && !uuidPattern.test(track.voiceGroupId))
    ) {
      throw new Error("One or more playback tracks are invalid.");
    }
  }
}

function parseResult(value: Json | null): BulkPlaybackImportResult {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("The bulk playback import returned an invalid result.");
  }
  const playbackSetId = value.playbackSetId;
  const measureMapId = value.measureMapId;
  const created = value.created;
  if (
    typeof playbackSetId !== "string"
    || (measureMapId !== null && typeof measureMapId !== "string")
    || typeof created !== "boolean"
  ) {
    throw new Error("The bulk playback import returned an invalid result.");
  }
  return { playbackSetId, measureMapId, created };
}
