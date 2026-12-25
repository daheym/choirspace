import assert from "node:assert/strict";
import { build } from "esbuild";

// Exercise the member read model and offline package builder together. Only
// Storage signing is stubbed; mixer availability and asset selection are real.
const stubs = {
  "server-only": "",
  "@/lib/files": `export async function withSignedUrls(_client, files) {
    return files.map(file => ({ ...file, signedUrl: 'signed:' + file.id }));
  }`,
  "@/lib/piece-reference-recordings":
    "export async function withPieceReferenceRecordingSignedUrls(_client, rows) { return rows; }",
  "@/lib/recordings": `export const RECORDING_RELATIONS_SELECT = '*';
    export async function withRecordingSignedUrls(_client, rows) { return rows; }`,
};
const bundled = await build({
  stdin: {
    contents: `export { loadPieceMemberData } from './lib/pieces/read-model';
      export { buildAuthorizedOfflinePiecePackage, loadAuthorizedOfflinePiecePackage } from './lib/offline/package-server';
      export { loadAdminPieceDetail } from './lib/admin/content';`,
    resolveDir: process.cwd(),
  },
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
  plugins: [{
    name: "playback-signing-stubs",
    setup(context) {
      context.onResolve({ filter: /.*/ }, ({ path }) =>
        Object.hasOwn(stubs, path) ? { path, namespace: "stub" } : undefined);
      context.onLoad({ filter: /.*/, namespace: "stub" }, ({ path }) => ({
        contents: stubs[path], loader: "js",
      }));
    },
  }],
});
const { loadPieceMemberData, buildAuthorizedOfflinePiecePackage, loadAuthorizedOfflinePiecePackage, loadAdminPieceDetail } = await import(
  `data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString("base64")}`
);

const piece = { id: "piece", title: "Piece", slug: "piece", status: "in_progress", ensemble_pieces: [{ ensemble_id: "ensemble", status: "active" }] };
const sets = ["new-mixer", "old-mixer"].map((id) => ({
  id, piece_id: piece.id, ensemble_id: "ensemble",
  mode: "mixer_ready", synchronization_status: "duration_validated", name: id,
}));
const tracks = sets.flatMap((set) => ["voice", "accompaniment"].map((role) => ({
  id: `${set.id}-${role}`, piece_file_id: `${set.id}-${role}`, role,
  piece_id: piece.id, ensemble_id: "ensemble",
  playback_set_id: set.id, voice_group_id: role === "voice" ? "voice" : null,
  duration_seconds: 60,
})));
const mixerFiles = tracks.map((track) => file(track.piece_file_id, "audio", "mixer_ready"));
const ordinaryFiles = [
  file("manual-audio"),
  file("imported-traditional", "audio", "traditional"),
  file("score", "pdf"),
  { ...file("interactive-score", "musicxml"), is_sheet_music: true, is_musicxml_playback: true },
];
const allFiles = [...ordinaryFiles, ...mixerFiles];

for (const includeAssetUrls of [true, false]) {
  const context = fixture(allFiles);
  const data = await loadPieceMemberData(context, piece, { includeAssetUrls });
  assert.deepEqual(data.signedFiles.map(({ id }) => id), ordinaryFiles.map(({ id }) => id),
    "manual audio, traditional imports and scores remain; mixer voices and accompaniment do not");
  assert.equal(data.voiceMixer.sets.length, 2, "both mixer sets remain playable");
  assert.equal(data.voiceMixer.sourceFiles.length, 4, "mixer source files remain available");
  assert.ok(data.signedFiles.every(({ signedUrl }) => includeAssetUrls ? signedUrl : signedUrl === null));

  const { manifest } = await buildAuthorizedOfflinePiecePackage(context, piece, data);
  assert.deepEqual(manifest.assets.filter(({ assetType, logicalGroupId }) =>
    assetType === "audio" && logicalGroupId === null).map(({ assetId }) => assetId).sort(),
  ["imported-traditional", "manual-audio"], "offline standalone audio contains only traditional recordings");
  assert.deepEqual(manifest.mixerSets[0].assetIds, ["new-mixer-voice", "new-mixer-accompaniment"]);
  assert.equal(manifest.assets.filter(({ logicalGroupId }) => logicalGroupId === "new-mixer").length, 2);
  assert.ok(!manifest.assets.some(({ assetId }) => assetId.startsWith("old-mixer")),
    "a nondefault mixer set must not be downloaded as traditional recordings");
}

// All-voice visibility must not expand background download selection.
const otherVoice = file("other-voice");
otherVoice.ensemble_piece_file_audiences[0] = {
  ensemble_id: "ensemble", audience_scope: "selected",
  voice_group_audience_links: [{ voice_group_id: "other-voice" }],
};
const otherXml = { ...otherVoice, id: "other-xml", file_type: "musicxml", is_musicxml_playback: true };
const voiceContext = fixture([...allFiles, otherVoice, otherXml]);
const voiceData = await loadPieceMemberData(voiceContext, piece);
assert.ok(voiceData.signedFiles.some(({ id }) => id === "other-voice"));
const voicePackage = await buildAuthorizedOfflinePiecePackage(voiceContext, piece, voiceData);
for (const id of ["other-voice", "other-xml"]) {
  assert.ok(voicePackage.availableAssets.some(({ assetId }) => assetId === id), "other voices can use the existing on-open asset resolver");
  assert.ok(!voicePackage.manifest.assets.some(({ assetId }) => assetId === id), "other voices must not inflate automatic own-voice packages");
}

const mixerOnly = await loadPieceMemberData(fixture(mixerFiles), piece);
assert.deepEqual(mixerOnly.signedFiles, [], "deleting traditional audio then uploading mixer tracks leaves no traditional entries");
assert.equal(mixerOnly.voiceMixer.sets.length, 2);

const unavailable = await loadPieceMemberData(fixture(allFiles, { mixerError: true }), piece);
assert.equal(unavailable.voiceMixer.issue, "load_failed");
assert.deepEqual(unavailable.signedFiles.map(({ id }) => id), ordinaryFiles.map(({ id }) => id),
  "mixer loading failures must not turn mixer stems into traditional recordings");

const otherEnsemble = file("other-ensemble");
otherEnsemble.ensemble_piece_file_audiences[0].ensemble_id = "other-ensemble";
const scoped = await loadPieceMemberData(fixture([...allFiles, otherEnsemble]), piece);
assert.ok(!scoped.signedFiles.some(({ id }) => id === otherEnsemble.id), "exact ensemble audiences remain enforced");

assert.deepEqual((await loadPieceMemberData(fixture([]), piece)).signedFiles, []);
const originalError = console.error;
const diagnostics = [];
console.error = (...args) => diagnostics.push(args);
try {
  for (const relation of ["musicxml_playback_analyses", "musicxml_part_mappings"]) {
    for (const [status, code, message] of [
      [400, "PGRST200", `Could not find a relationship between 'piece_files' and '${relation}' in the schema cache`],
      [403, "42501", "permission denied for table piece_files"],
      [503, "PGRST000", "Authorization: Bearer secret; user content; https://example.invalid/private?token=secret"],
    ]) {
      const context = fixture(allFiles, { fileError: { status, error: { code, message, details: "private row", hint: "secret" } } });
      await assert.rejects(() => loadPieceMemberData(context, piece), /^Error: piece_file_read_failed$/u);
      assert.equal(context.fileReads, 1, "failed file query is not retried");
      await assert.rejects(() => loadAuthorizedOfflinePiecePackage(context, piece.id), /^Error: piece_file_read_failed$/u,
        "offline generation must not return a successful empty manifest");
      context.choirContext.role = "admin";
      await assert.rejects(() => loadAdminPieceDetail(context, "piece"), /^Error: piece_file_read_failed$/u);
    }
  }
} finally { console.error = originalError; }
assert.equal(diagnostics.length, 18);
assert.ok(diagnostics.every(([event, data]) => event === "piece_file_read_failed" && data.code && data.status));
assert.ok(!JSON.stringify(diagnostics).includes("secret"));
assert.ok(!JSON.stringify(diagnostics).includes("private row"));
assert.ok(diagnostics.some(([, data]) => data.message.includes("musicxml_part_mappings")));

// A configured set map is authoritative, including when it becomes unavailable.
const traditionalWithSet = { ...file("traditional-shared"), playback_tracks: [{ playback_sets: {
  id: "traditional-set", mode: "traditional", measure_map_id: "shared-map",
} }] };
const mapRow = (id, audio_file_id) => ({ id, piece_id: piece.id,
  audio_file_id, is_active: true, loop_end_trim_ms: 100, measure_time_map_entries: [] });
const sharedMaps = (await loadPieceMemberData(fixture([traditionalWithSet], { mapRows: [
  mapRow("file-map", "traditional-shared"), mapRow("shared-map", "anchor"),
] }), piece)).maps.filter(map => map.audio_file_id === "traditional-shared");
assert.deepEqual(sharedMaps.map(map => map.id), ["shared-map"]);
const unavailableShared = (await loadPieceMemberData(fixture([traditionalWithSet], { mapRows: [
  mapRow("file-map", "traditional-shared"),
] }), piece)).maps.filter(map => map.audio_file_id === "traditional-shared");
assert.deepEqual(unavailableShared, [], "an unavailable authoritative set map must not fall back to a different file timeline");

console.log("Piece playback listing checks passed: mixer-only, mixed imports, unavailable mixer, ensemble scope and offline grouping");

function file(id, fileType = "audio", mode = null) {
  return {
    id, piece_id: piece.id, title: id, file_type: fileType,
    storage_path: `${id}.${fileType === "audio" ? "mp3" : fileType}`,
    audience_scope: "all", is_sheet_music: fileType === "pdf", is_musicxml_playback: false,
    ensemble_piece_file_audiences: [{ ensemble_id: "ensemble", audience_scope: "all", voice_group_audience_links: [] }],
    playback_tracks: mode ? [{ playback_sets: { mode } }] : [],
  };
}

function fixture(files, { mixerError = false, fileError = null, mapRows = [] } = {}) {
  const context = {
    fileReads: 0,
    ensembleId: "ensemble", memberVoiceGroupId: "voice",
    choirContext: { organizationId: "org", membershipId: "membership", userId: "user", role: "member", status: "active" },
    supabase: {
      from(table) {
        const filters = [];
        let selection = "";
        const query = {
          select(value) { selection = value; return query; },
          eq(column, value) { filters.push([column, value]); return query; },
          in(column, values) { filters.push([column, values]); return query; },
          not() { return query; },
          order() { return query; },
          range(start, end) {
            assert.equal(table, "practice_assignment_completions");
            assert.ok(filters.some(([column, value]) => column === "practice_assignments.ensemble_id" && value === "ensemble"));
            assert.deepEqual([start, end], [0, 499]);
            return query;
          },
          maybeSingle() { return Promise.resolve({ data: piece, error: null }); },
          then(resolve, reject) {
            assert.ok(!filters.some(([column]) => column === "organization_id"));
            if (table === "piece_files" && selection.includes("ensemble_piece_file_audiences")) {
              assert.ok(selection.includes("playback_tracks(playback_sets("), "the query must load canonical playback modes");
              if (context.choirContext.role === "member") {
                assert.ok(filters.some(([column, value]) => column === "playback_tracks.ensemble_id" && value === "ensemble"));
                assert.ok(!filters.some(([column]) => column === "playback_tracks.organization_id"));
              }
              context.fileReads++;
              if (fileError) return Promise.resolve({ data: null, ...fileError }).then(resolve, reject);
            }
            if (table === "playback_sets" && mixerError) {
              return Promise.resolve({ data: null, error: { message: "unavailable" } }).then(resolve, reject);
            }
            const rows = {
              piece_files: files, playback_sets: sets, playback_tracks: tracks, measure_time_maps: mapRows,
              voice_groups: [{ id: "voice", ensemble_id: "ensemble", name: "Voice" }],
            }[table] ?? [];
            const data = rows.filter((row) => filters.every(([column, value]) =>
              column.includes(".") || (Array.isArray(value) ? value.includes(row[column]) : row[column] === value)));
            return Promise.resolve({ data, count: data.length, error: null }).then(resolve, reject);
          },
        };
        return query;
      },
    },
  };
  return context;
}
