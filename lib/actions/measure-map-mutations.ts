import "server-only";

import { NextResponse } from "next/server";
import { readBoundedText } from "@/lib/bounded-text";
import {
  measureMapEntryToImportRow,
  parseMeasureMapCsv,
} from "@/lib/measure-maps";
import type { AdminMutationContext } from "@/lib/actions/admin-mutation-context";

type UpdateRequest = {
  loopEndTrimMs?: unknown;
  referenceBpm?: unknown;
};

type ImportRequest = UpdateRequest & {
  audioFileId?: unknown;
  csvText?: unknown;
  allowExportTypeOverride?: unknown;
  applyToAllAudioFiles?: unknown;
  noteperformerPlayback?: unknown;
};

const updateFields = new Set(["loopEndTrimMs", "referenceBpm"]);
const importFields = new Set([
  ...updateFields,
  "audioFileId",
  "csvText",
  "allowExportTypeOverride",
  "applyToAllAudioFiles",
  "noteperformerPlayback",
]);

export async function updateMeasureMapMutation(
  request: Request,
  context: AdminMutationContext,
  pieceId: string,
  mapId: string,
) {
  const body = await readJson<UpdateRequest>(request, updateFields);
  if (!body.ok) return body.response;
  const loopEndTrimMs = parseLoopEndTrimMs(body.value.loopEndTrimMs);
  const referenceBpm = parseReferenceBpm(body.value.referenceBpm);
  if (loopEndTrimMs === null || referenceBpm === undefined) {
    return invalidUpdate();
  }

  const map = await loadExactMap(context, pieceId, mapId);
  if (!map) return missingMap();
  const { error } = await context.supabase
    .from("measure_time_maps")
    .update({ loop_end_trim_ms: loopEndTrimMs, reference_bpm: referenceBpm })
    .eq("piece_id", pieceId)
    .eq("id", map.id);
  return error ? safeDatabaseError() : success();
}

export async function deleteMeasureMapMutation(
  context: AdminMutationContext,
  pieceId: string,
  mapId: string,
) {
  const map = await loadExactMap(context, pieceId, mapId);
  if (!map) return missingMap();
  const { error } = await context.supabase
    .from("measure_time_maps")
    .delete()
    .eq("piece_id", pieceId)
    .eq("id", map.id);
  return error ? safeDatabaseError() : success();
}

export async function importMeasureMapsMutation(
  request: Request,
  context: AdminMutationContext,
  pieceId: string,
) {
  const body = await readJson<ImportRequest>(request, importFields);
  if (!body.ok) return body.response;
  const audioFileId = typeof body.value.audioFileId === "string"
    ? body.value.audioFileId.trim()
    : "";
  const csvText = typeof body.value.csvText === "string" ? body.value.csvText : "";
  const loopEndTrimMs = parseLoopEndTrimMs(body.value.loopEndTrimMs, 100);
  const referenceBpm = parseReferenceBpm(body.value.referenceBpm);
  if (!audioFileId || !csvText.trim() || loopEndTrimMs === null || referenceBpm === undefined) {
    return NextResponse.json({ success: false, errors: ["The import request is invalid."] }, { status: 400 });
  }

  const [{ data: piece }, { data: audioFiles }] = await Promise.all([
    context.supabase.from("pieces").select("id").eq("id", pieceId).maybeSingle(),
    context.supabase.from("piece_files").select("id").eq("piece_id", pieceId).eq("file_type", "audio"),
  ]);
  if (!piece) return NextResponse.json({ success: false, errors: ["The import target was not found."] }, { status: 404 });
  const selectedAudioFile = audioFiles?.find((file) => file.id === audioFileId);
  if (!selectedAudioFile) {
    return NextResponse.json({ success: false, errors: ["The selected audio file is invalid."] }, { status: 400 });
  }
  const audioFileIds = body.value.applyToAllAudioFiles !== false
    ? (audioFiles ?? []).map((file) => file.id)
    : [selectedAudioFile.id];
  const parsed = parseMeasureMapCsv(csvText, {
    allowUnexpectedExportType: body.value.allowExportTypeOverride === true,
    timestampOffsetSeconds: body.value.noteperformerPlayback === true ? 1 : 0,
  });
  const summary = {
    entryCount: parsed.entries.length,
    reviewCount: parsed.entries.filter((entry) => entry.needsReview).length,
    warningCount: parsed.warnings.length,
    warnings: parsed.warnings,
    errors: parsed.errors,
  };
  if (parsed.errors.length > 0) {
    return NextResponse.json({ success: false, summary, errors: parsed.errors }, { status: 400 });
  }
  const { data: mapIds, error } = await context.supabase.rpc("import_measure_time_maps", {
    target_piece_id: pieceId,
    target_audio_file_ids: audioFileIds,
    target_playback_order_string: parsed.metadata.playbackOrderString,
    target_entries: parsed.entries.map(measureMapEntryToImportRow),
    target_loop_end_trim_ms: loopEndTrimMs,
    target_reference_bpm: referenceBpm,
  });
  if (error || !mapIds || mapIds.length !== audioFileIds.length) return safeDatabaseError(summary);
  return NextResponse.json({ success: true, mapIds, summary: { ...summary, audioFileCount: audioFileIds.length } });
}

async function loadExactMap(context: AdminMutationContext, pieceId: string, mapId: string) {
  const { data } = await context.supabase
    .from("measure_time_maps")
    .select("id")
    .eq("piece_id", pieceId)
    .eq("id", mapId)
    .maybeSingle();
  return data;
}

async function readJson<T extends object>(request: Request, allowedFields: Set<string>) {
  try {
    // Includes JSON escaping overhead, before allocating/parsing the body.
    const value = JSON.parse(await readBoundedText(request, 4 * 1024 * 1024)) as T;
    if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some((key) => !allowedFields.has(key))) {
      throw new Error("invalid");
    }
    return { ok: true as const, value };
  } catch {
    return {
      ok: false as const,
      response: NextResponse.json({ success: false, errors: ["The request body is invalid."] }, { status: 400 }),
    };
  }
}

function parseLoopEndTrimMs(value: unknown, fallback?: number) {
  if ((value === null || value === undefined || value === "") && fallback !== undefined) return fallback;
  const number = typeof value === "number" ? value : Number(value);
  return Number.isInteger(number) && number >= 0 && number <= 300 ? number : null;
}

function parseReferenceBpm(value: unknown) {
  if (value === null || value === undefined || value === "") return null;
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) && number >= 40 && number <= 240 ? number : undefined;
}

function success() {
  return NextResponse.json({ success: true }, { headers: { "Cache-Control": "no-store" } });
}

function missingMap() {
  return NextResponse.json({ success: false, errors: ["The measure playback map was not found."] }, { status: 404 });
}

function invalidUpdate() {
  return NextResponse.json({ success: false, errors: ["The update request is invalid."] }, { status: 400 });
}

function safeDatabaseError(summary?: object) {
  return NextResponse.json({ success: false, ...(summary ? { summary } : {}), errors: ["The measure playback map could not be changed."] }, { status: 400 });
}
