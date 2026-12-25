import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { Upload } from "tus-js-client";
import { build } from "esbuild";
import {
  offlineMediaFixture as fixture,
  prepareOfflineMediaFixture,
  readLocalSupabaseStatus,
} from "./offline-protected-media-fixture.mjs";

// The status reader rejects hosted URLs. Reuse an already prepared fixture
// only when running alongside other local browser checks.
const status = process.argv.includes("--existing-fixture")
  ? readLocalSupabaseStatus()
  : (await prepareOfflineMediaFixture()).status;
const supabase = createClient(status.API_URL, status.PUBLISHABLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const signedIn = await supabase.auth.signInWithPassword({
  email: fixture.ownerEmail,
  password: fixture.ownerPassword,
});
assert.ifError(signedIn.error);
globalThis.__bulkUploadContext = { supabase, organizationId: fixture.organizationId };
const bundledAction = await build({
  absWorkingDir: process.cwd(),
  bundle: true,
  stdin: {
    contents: `
      export { importBulkPlaybackSetAction } from "./lib/actions/bulk-playback-import";
      export { buildManagedUploadFingerprint, selectManagedPreviousUpload } from "./lib/supabase/managed-storage";
    `,
    resolveDir: process.cwd(),
  },
  format: "esm",
  platform: "node",
  target: "node22",
  write: false,
  plugins: [{
    name: "local-action-context",
    setup(builder) {
      builder.onResolve({ filter: /^(?:server-only|next\/cache|@\/lib\/actions\/admin-mutation-context)$/ }, ({ path }) => ({ path, namespace: "bulk-test" }));
      builder.onLoad({ filter: /.*/, namespace: "bulk-test" }, ({ path }) => ({
        contents: path === "server-only" ? "" : path === "next/cache"
          ? "export function revalidatePath() {}"
          : "export async function requireAdminMutationContext() { return globalThis.__bulkUploadContext; }",
        loader: "js",
      }));
    },
  }],
});
const action = await import(`data:text/javascript;base64,${Buffer.from(bundledAction.outputFiles[0].contents).toString("base64")}`);
const reservations = [];
const cleanupErrors = [];
let primaryError;
let playbackSetId;
try {
  for (const [index, contentType] of ["audio/wav", "audio/wav"].entries()) {
    const resourceId = randomUUID();
    const objectName = `${fixture.organizationId}/pieces/${fixture.pieceId}/files/${resourceId}/${randomUUID()}-bulk-${index}.wav`;
    const bytes = Object.assign(wavBytes(), {
      name: `bulk-${index}.wav`, type: contentType,
      size: wavBytes().length, lastModified: 0,
    });
    const reserved = await supabase.rpc("reserve_storage_object_upload", {
      target_bucket_id: "choir-files",
      target_object_name: objectName,
      target_resource_kind: "piece_file",
      target_reserved_size_bytes: bytes.length,
    });
    assert.ifError(reserved.error);
    reservations.push({ resourceId, objectName, reservationToken: reserved.data });
    await new Promise((resolve, reject) => {
      const endpoint = `${status.API_URL}/storage/v1/upload/resumable`;
      const upload = new Upload(bytes, {
        endpoint,
        retryDelays: [],
        headers: { authorization: `Bearer ${signedIn.data.session.access_token}` },
        uploadDataDuringCreation: true,
        removeFingerprintOnSuccess: true,
        chunkSize: 6 * 1024 * 1024,
        metadata: { bucketName: "choir-files", objectName, resourceKind: "piece_file", contentType, cacheControl: "3600" },
        fingerprint: (file, options) => action.buildManagedUploadFingerprint({
          endpoint: options.endpoint ?? endpoint,
          bucket: "choir-files",
          objectName,
          resourceKind: "piece_file",
          reservationToken: reserved.data,
          file,
        }),
        onError: reject,
        onSuccess: resolve,
      });
      // This is the production preflight that a plain Upload.start() misses:
      // fingerprint validation runs before the first network request.
      upload.findPreviousUploads().then((previousUploads) => {
        const previous = action.selectManagedPreviousUpload(previousUploads, {
          bucket: "choir-files", objectName, resourceKind: "piece_file",
        });
        if (previous) upload.resumeFromPreviousUpload(previous);
        upload.start();
      }).catch(reject);
    });
    console.log(`BULK_PLAYBACK_UPLOAD|PASS|tus_${index}`);
  }
  const imported = await action.importBulkPlaybackSetAction({
    pieceId: fixture.pieceId,
    pieceSlug: fixture.pieceSlug,
    ensembleId: fixture.ensembleId,
    mode: "mixer_ready",
    name: "Bulk upload regression",
    idempotencyKey: randomUUID(),
    tracks: reservations.map((reservation, index) => ({
      pieceFileId: reservation.resourceId,
      role: "voice",
      voiceGroupId: fixture.voiceGroupId,
      durationSeconds: 2,
      originalFilename: `bulk-${index}.wav`,
      title: `Bulk ${index}`,
      storagePath: reservation.objectName,
      reservationToken: reservation.reservationToken,
    })),
    existingMeasureMapId: null,
    measureMapCsv: "export_type,playback_event_map\nplay_index,internal_measure,external_measure,occurrence,start_seconds,end_seconds,duration_seconds,needs_review\n1,1,1,1,0,0.5,0.5,false\n",
    noteperformerPlayback: true,
  });
  playbackSetId = imported.playbackSetId;
  assert.ok(imported.measureMapId);
  const importedTracks = await supabase.from("playback_tracks")
    .select("piece_file_id,voice_group_id")
    .eq("playback_set_id", playbackSetId);
  assert.ifError(importedTracks.error);
  assert.equal(importedTracks.data.length, 2);
  assert.ok(importedTracks.data.every((track) =>
    track.voice_group_id === fixture.voiceGroupId));
  console.log("BULK_PLAYBACK_UPLOAD|PASS|multiple_voice_tracks_per_group");
  const audiences = await supabase.from("ensemble_piece_file_audiences")
    .select("piece_file_id,ensemble_id,audience_scope")
    .in("piece_file_id", reservations.map((item) => item.resourceId));
  assert.ifError(audiences.error);
  assert.equal(audiences.data.length, reservations.length);
  assert.ok(audiences.data.every((row) =>
    row.ensemble_id === fixture.ensembleId && row.audience_scope === "all"));
  console.log("BULK_PLAYBACK_UPLOAD|PASS|selected_ensemble_audiences");
  const entries = await supabase.from("measure_time_map_entries")
    .select("play_index,start_seconds,end_seconds")
    .eq("map_id", imported.measureMapId)
    .order("play_index");
  assert.ifError(entries.error);
  assert.deepEqual(entries.data, [
    { play_index: 1, start_seconds: 1, end_seconds: 1.5 },
  ]);
  console.log("BULK_PLAYBACK_UPLOAD|PASS|noteperformer_measure_map_offset");
  for (const reservation of reservations) {
    const signed = await supabase.storage.from("choir-files").createSignedUrl(reservation.objectName, 60);
    assert.ifError(signed.error);
    const response = await fetch(signed.data.signedUrl);
    assert.equal(response.status, 200);
    assert.equal((await response.arrayBuffer()).byteLength, wavBytes().length);
  }
  console.log("BULK_PLAYBACK_UPLOAD|PASS|finalize_and_download");
} catch (error) {
  primaryError = error;
} finally {
  if (playbackSetId) {
    await cleanup("rollback", () => supabase.rpc("rollback_bulk_playback_set", {
      target_playback_set_id: playbackSetId,
    }));
  }
  for (const reservation of reservations) {
    const identity = {
      target_bucket_id: "choir-files",
      target_object_name: reservation.objectName,
      target_reservation_token: reservation.reservationToken,
    };
    const enteredCleanup = await cleanup("begin cleanup", () =>
      supabase.rpc("begin_storage_object_upload_cleanup", identity));
    if (!enteredCleanup) continue;
    await cleanup("remove", () =>
      supabase.storage.from("choir-files").remove([reservation.objectName]));
    await cleanup("release", () =>
      supabase.rpc("release_storage_object_upload", identity));
  }
  delete globalThis.__bulkUploadContext;
}

if (primaryError) {
  for (const error of cleanupErrors) console.error(error.message);
  throw primaryError;
}
if (cleanupErrors.length > 0) {
  throw new AggregateError(cleanupErrors, "Bulk playback regression cleanup failed");
}
console.log("BULK_PLAYBACK_UPLOAD|PASS|shared_map_rollback_and_storage_cleanup");

async function cleanup(label, operation) {
  try {
    const result = await operation();
    if (result.error) throw new Error(result.error.message);
    return true;
  } catch (error) {
    cleanupErrors.push(new Error(`${label}: ${error instanceof Error ? error.message : String(error)}`));
    return false;
  }
}

function wavBytes() {
  const dataSize = 32000;
  const bytes = Buffer.alloc(44 + dataSize);
  bytes.write("RIFF", 0);
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write("WAVEfmt ", 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(8000, 24);
  bytes.writeUInt32LE(16000, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write("data", 36);
  bytes.writeUInt32LE(dataSize, 40);
  return bytes;
}
