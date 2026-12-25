import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { build } from "esbuild";

import { baseline as choir, functionSql, tableSql } from "./lib/schema-contract.mjs";
const migration = functionSql("public.import_bulk_playback_set");
const harness = read("supabase/tests/bulk_playback_import_harness.sql");
const action = read("lib/actions/bulk-playback-import.ts");
const component = read("components/BulkPlaybackImportForm.tsx");
const route = read(
  "app/o/[organizationId]/admin/pieces/[pieceSlug]/bulk-import/page.tsx",
);
const adminAction = read("lib/actions/admin.ts");
const mapLookup = read("lib/measure-maps-server.ts");
const logic = await importTypeScriptModule("lib/playback-import.ts");
const managedStorage = await importTypeScriptModule("lib/supabase/managed-storage.ts");
const storageKeys = await importTypeScriptModule("lib/supabase/private-storage-key.ts");

// The resumable-upload fingerprint must accept the installation UUID.
const fingerprintInput = {
  endpoint: "http://127.0.0.1:54321/storage/v1/upload/resumable",
  file: { name: "practice.mp3", type: "audio/mpeg", size: 1024, lastModified: 0 },
  reservationToken: "9b900000-0000-4000-8000-000000000001",
};
for (const resourceKind of [
  "piece_file", "piece_reference_recording", "learning_resource_pdf",
  "learning_resource_musicxml", "learning_resource_audio", "concert_recording",
]) {
  const target = storageKeys.buildManagedPrivateStorageKey({
    organizationId: "00000000-0000-0000-0000-000000000001",
    pieceId: "9b600000-0000-4000-8000-000000000001",
    resourceId: "9b800000-0000-4000-8000-000000000001",
    objectId: "9b900000-0000-4000-8000-000000000002",
    resourceKind,
    fileName: "practice.mp3",
  });
  const input = { ...fingerprintInput, ...target };
  const first = await managedStorage.buildManagedUploadFingerprint(input);
  assert.match(first, /^choirspace-managed-v1:[0-9a-f]{64}$/u);
  assert.equal(first, await managedStorage.buildManagedUploadFingerprint(input));
  assert.notEqual(first, await managedStorage.buildManagedUploadFingerprint({
    ...input, reservationToken: "9b900000-0000-4000-8000-000000000003",
  }));
  await assert.rejects(managedStorage.buildManagedUploadFingerprint({
    ...input, bucket: target.bucket === "choir-files" ? "concert-recordings" : "choir-files",
  }), /invalid managed Storage target/u);
  await assert.rejects(managedStorage.buildManagedUploadFingerprint({
    ...input, objectName: target.objectName.replace("/", "/../"),
  }), /invalid managed Storage target/u);
}
await managedStorage.buildManagedUploadFingerprint({
  ...fingerprintInput,
  bucket: "choir-files",
  resourceKind: "piece_file",
  objectName: "pieces/legacy-piece/audio/1700000000000-9b800000-0000-4000-8000-000000000001-practice.mp3",
});

const groups = [
  { id: "upper-1", name: "Upper Voices", shortName: "UV" },
  { id: "children-1", name: "Kinderstimme 1", shortName: "K1" },
  { id: "children-2", name: "Kinderstimme 2", shortName: "K2" },
];

// Historical data remains protected by ensemble and voice group keys.
assert.match(route, /getAdminRouteContextOrNotFound\(organizationId\)/);
const rpc = migration;
assert.match(rpc, /private\.control_plane_actor\(\s*'content_management'/);
assert.match(choir, /REVOKE ALL ON FUNCTION public\.import_bulk_playback_set\(.*\) FROM PUBLIC;/u);
assert.doesNotMatch(choir, /GRANT .* ON FUNCTION public\.import_bulk_playback_set\(.*\) TO (?:anon|service_role|PUBLIC)/u);
assert.match(choir, /GRANT EXECUTE ON FUNCTION public\.import_bulk_playback_set\(.*\) TO authenticated;/u);
assert.match(choir, /foreign key \(ensemble_id, piece_id\)/i);
assert.match(choir, /foreign key \(ensemble_id, voice_group_id\)/i);
assert.doesNotMatch(rpc, /\btarget_organization_id\b/);

// Traditional and mixer-ready semantics are explicit and legacy/manual audio
// remains traditional by absence of a track row.
assert.match(tableSql("public.playback_sets"), /mode = ANY.*'traditional'.*'mixer_ready'/u);
assert.match(tableSql("public.playback_tracks"), /role = ANY.*'voice'.*'accompaniment'/u);
assert.match(tableSql("public.playback_tracks"), /role = 'voice'.*voice_group_id IS NOT NULL/u);
assert.match(tableSql("public.playback_tracks"), /role = 'accompaniment'.*voice_group_id IS NULL/u);
assert.match(migration, /target_mode = 'traditional' and accompaniment_count <> 0/);
assert.doesNotMatch(adminAction, /playback_sets|playback_tracks/);
assert.match(adminAction, /export async function uploadPieceFileAction/);

// Flexible configured Voice Groups drive filename suggestions. No SATB enum or
// fixed authoritative label exists in the new runtime/domain files.
assert.equal(
  logic.suggestVoiceGroup("motet_upper.mp3", groups).voiceGroupId,
  "upper-1",
);
assert.equal(
  logic.suggestVoiceGroup("motet_k1.mp3", groups).voiceGroupId,
  "children-1",
);
assert.equal(
  logic.suggestVoiceGroup("motet_k2.mp3", groups).voiceGroupId,
  "children-2",
);
assert.equal(
  logic.suggestVoiceGroup("mozart_voice2.mp3", groups).voiceGroupId,
  null,
);
assert.equal(logic.suggestPlaybackTrackRole("motet_klavier.wav"), "accompaniment");
assert.equal(logic.suggestPlaybackTrackRole("motet_upper.wav"), "voice");
for (const source of [
  read("lib/playback-import.ts"),
  component,
  action,
  migration,
]) {
  assert.doesNotMatch(source, /type\s+Voice\s*=\s*['"](?:soprano|alto|tenor|bass)/i);
}
assert.match(component, /updateTrack\(track\.key, \{ voiceGroupId: event\.target\.value \}\)/);

// Multiple playback files may intentionally represent the same Voice Group.
assert.doesNotMatch(choir, /CREATE UNIQUE INDEX playback_tracks_one_voice_per_set_idx/u);
assert.match(choir, /CREATE INDEX playback_tracks_set_voice_group_idx/u);
assert.doesNotMatch(migration, /A Voice Group can only appear once in a playback set/u);

// Duration comparison is conservative and truthfully named. A-cappella sets
// are valid because accompaniment_count is capped, never required.
assert.equal(
  logic.validateMixerDurations([222.12, 222.118, 222.121]).status,
  "duration_validated",
);
assert.equal(
  logic.validateMixerDurations([222, 197, 222]).status,
  "invalid",
);
assert.equal(
  logic.validateMixerDurations([222, null]).status,
  "unverified",
);
assert.match(migration, /synchronization_status := 'duration_validated'/);
assert.match(migration, /duration_spread > duration_tolerance/);
assert.doesNotMatch(migration, /accompaniment_count\s*=\s*0[\s\S]+raise exception/);

// One set points at one shared Measure Map; lookup resolves it before the
// legacy per-file fallback, so existing loop behavior remains compatible.
assert.match(choir, /playback_sets_measure_map_fkey/);
assert.match(choir, /foreign key \(piece_id, ensemble_id, playback_set_id\)/i);
assert.match(migration, /set measure_map_id = imported_map_id/);
assert.match(migration, /Measure Map timeline exceeds an imported audio duration/);
assert.equal((migration.match(/insert into public\.measure_time_maps/g) ?? []).length, 1);
assert.ok(mapLookup.indexOf('.from("playback_sets")') < mapLookup.lastIndexOf('.eq("audio_file_id", audioFileId)'));
assert.match(component, /<textarea[\s\S]+measureMapCsv/u);
assert.match(component, /noteperformerPlayback/u);
assert.match(component, /timestampOffsetSeconds: noteperformerPlayback \? 1 : 0/u);
assert.match(action, /timestampOffsetSeconds: input\.noteperformerPlayback === true \? 1 : 0/u);
assert.match(action, /input\.noteperformerPlayback === true && !input\.measureMapCsv\?\.trim\(\)/u);

// The current importer assigns mixer tracks to exactly their ensemble.
assert.match(migration, /if target_mode = 'traditional' then[\s\S]+set_ensemble_piece_file_audience/);
assert.match(migration, /delete from public\.ensemble_piece_file_audiences/);
assert.match(migration, /else[\s\S]*set_ensemble_piece_file_audience\([\s\S]*'all'/);
assert.match(functionSql("private.current_user_readable_playback_tracks"), /mode = 'traditional'/u);

// Canonical creation is transactional, retry-safe, and has an explicit
// rollback path for Storage finalization failures.
assert.match(choir, /playback_sets_idempotency_key UNIQUE/);
assert.match(migration, /Playback import idempotency key conflicts with another payload/);
assert.match(migration, /import_fingerprint/);
assert.match(migration, /pg_advisory_xact_lock/);
assert.match(migration, /item\.value -> 'role'/);
assert.doesNotMatch(migration, /'tracks', target_tracks/);
assert.match(action, /finalize_storage_object_upload/);
assert.match(action, /result\.created \? input\.tracks : \[\]/);
assert.match(action, /rollback_bulk_playback_set/);
assert.match(component, /cleanupBulkPlaybackUploads\(reservations\)/);
assert.match(component, /failureStage: "upload" \| "save"/u);
assert.match(component, /errors\.session/u);
assert.match(component, /errors\.upload/u);
assert.match(component, /errors\.save/u);
assert.match(harness, /^\\set ON_ERROR_STOP on/mu);
assert.match(harness, /\bbegin;/u);
assert.match(harness, /rollback;[\s\S]*residue_rollback/u);
assert.doesNotMatch(harness, /(?:postgresql|postgres):\/\/|supabase\.co|\bcommit\b/iu);

// The future mixer query is unambiguous from set + tracks alone.
for (const requiredColumn of [
  "playback_set_id",
  "piece_file_id",
  "role",
  "voice_group_id",
  "duration_seconds",
  "synchronization_status",
  "measure_map_id",
]) {
  assert.match(migration, new RegExp(`\\b${requiredColumn}\\b`));
}

if (process.argv.includes("--full")) {
  const sqlResult = runPsql(harness);
  for (const marker of [
    "traditional_shared_map",
    "idempotent_retry",
    "mixer_ready_roles_and_ensemble_audiences",
    "multiple_voice_tracks_per_group",
    "a_cappella",
    "invalid_sets_atomic",
    "ensemble_and_member_denied",
    "member_playback_compatibility",
    "rollback_cleanup",
    "rollback_shared_measure_map",
    "function_hardening",
    "residue_rollback",
  ]) {
    assert.ok(
      sqlResult.stdout.includes(`BULK_PLAYBACK|PASS|${marker}`),
      `missing SQL marker ${marker}\n${sqlResult.stdout}`,
    );
  }
}

console.log("bulk playback import checks passed");

function read(path) {
  return readFileSync(path, "utf8");
}

async function importTypeScriptModule(relativePath) {
  const result = await build({
    absWorkingDir: process.cwd(),
    bundle: true,
    entryPoints: [relativePath],
    format: "esm",
    platform: "node",
    target: "node20",
    write: false,
  });
  return import(
    `data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}`
  );
}

function runPsql(input) {
  const result = spawnSync(
    "docker",
    [
      "exec", "-i", process.env.SUPABASE_DB_CONTAINER ?? "supabase_db_choirspace-local", "psql", "-X", "-q",
      "-v", "ON_ERROR_STOP=1", "-U", "supabase_admin", "-d", "postgres", "-At",
    ],
    {
      cwd: process.cwd(),
      encoding: "utf8",
      input,
      maxBuffer: 16 * 1024 * 1024,
      windowsHide: true,
    },
  );
  assert.equal(
    result.status,
    0,
    (result.stderr || result.stdout || "Bulk playback SQL harness failed").trim(),
  );
  return result;
}
