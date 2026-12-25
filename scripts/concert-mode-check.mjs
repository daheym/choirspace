import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { build } from "esbuild";

const program = await importBundled("lib/concerts/program.ts");
const navigation = await importBundled("lib/concerts/navigation.ts");
const offlineManifest = await importBundled("lib/concerts/offline-manifest.ts");
const offlinePackage = await importBundled("lib/offline/concert-package.ts");
const annotations = await importBundled("lib/pdf-annotations/model.ts");
const englishMessages = JSON.parse(await read("messages/en.json"));
const germanMessages = JSON.parse(await read("messages/de.json"));

const ids = {
  organization: "00000000-0000-0000-0000-000000000001",
  user: "20000000-0000-4000-8000-000000000001",
  membership: "30000000-0000-4000-8000-000000000001",
  ensemble: "40000000-0000-4000-8000-000000000001",
  concert: "50000000-0000-4000-8000-000000000001",
  zulu: "60000000-0000-4000-8000-000000000001",
  alpha: "60000000-0000-4000-8000-000000000002",
  pdf: "70000000-0000-4000-8000-000000000001",
  musicxml: "70000000-0000-4000-8000-000000000002",
  zuluFirst: "80000000-0000-4000-8000-000000000001",
  break: "80000000-0000-4000-8000-000000000002",
  alphaItem: "80000000-0000-4000-8000-000000000003",
  zuluRepeat: "80000000-0000-4000-8000-000000000004",
  song: "80000000-0000-4000-8000-000000000005",
};

const parsed = program.parseConcertProgramFormValue(JSON.stringify([
  { id: ids.zuluFirst, itemType: "piece", pieceId: ids.zulu },
  { id: ids.break, itemType: "break", title: "  Intermission  " },
  { id: ids.song, itemType: "song", title: "  Sing-along  " },
  { id: ids.alphaItem, itemType: "piece", pieceId: ids.alpha },
  { id: ids.zuluRepeat, itemType: "piece", pieceId: ids.zulu, isEncore: true },
]));
assert.deepEqual(parsed.map((item) => item.pieceId ?? item.title), [
  ids.zulu,
  "Intermission",
  "Sing-along",
  ids.alpha,
  ids.zulu,
], "explicit order and repeated pieces must survive form parsing");
assert.deepEqual(parsed.map((item) => item.isEncore), [
  false, false, false, false, true,
]);
const rpcItems = program.concertProgramRpcItems(parsed);
assert.equal(rpcItems[0].piece_id, rpcItems[4].piece_id);
assert.equal(rpcItems[0].is_encore, false);
assert.equal(rpcItems[4].is_encore, true);
assert.equal(program.draftFromProgramItem(rpcItems[4]).isEncore, true);
const encoreRow = { ...rpcItems[4], sort_order: 50, updated_at: "2026-11-23T00:00:00Z" };
assert.notEqual(
  program.stableConcertProgramSource([{ ...encoreRow, is_encore: false }]),
  program.stableConcertProgramSource([encoreRow]),
  "changing the encore label invalidates the concert package fingerprint",
);
assert.throws(
  () => program.parseConcertProgramFormValue(JSON.stringify([
    { id: ids.zuluFirst, itemType: "piece", pieceId: ids.zulu, isEncore: "true" },
  ])),
  /encore/u,
);
assert.throws(
  () => program.parseConcertProgramFormValue(JSON.stringify([
    { id: ids.break, itemType: "break", title: "Intermission", isEncore: true },
  ])),
  /encore/u,
);
assert.throws(
  () => program.parseConcertProgramFormValue(JSON.stringify([
    { id: ids.break, itemType: "break", title: "" },
  ])),
  /free-text/u,
);
assert.throws(
  () => program.parseConcertProgramFormValue(JSON.stringify([
    { id: ids.zuluFirst, itemType: "piece", pieceId: "not-a-uuid" },
  ])),
  /Piece/u,
);

assert.equal(navigation.initialConcertProgramIndex([
  { itemType: "break" }, { itemType: "song" }, { itemType: "piece" },
]), 2, "concert mode starts on the first scored piece");
assert.equal(navigation.adjacentConcertProgramIndex(1, 1, 3), 2);
assert.equal(navigation.adjacentConcertProgramIndex(0, -1, 3), 0);
assert.deepEqual(navigation.concertPdfTurn(2, 4, 1), {
  kind: "page", pageNumber: 3,
});
assert.deepEqual(navigation.concertPdfTurn(4, 4, 1), {
  direction: 1, kind: "program",
});
assert.deepEqual(navigation.concertPdfTurn(1, 4, -1), {
  direction: -1, kind: "program",
});
assert.equal(
  englishMessages.concertMode.songWithoutScore,
  "Song without digital score",
);
assert.equal(
  germanMessages.concertMode.songWithoutScore,
  "Lied ohne digitale Noten",
);
assert.equal(englishMessages.concertMode.nonMusicalItem, "Non-musical item");
assert.equal(
  germanMessages.concertMode.nonMusicalItem,
  "Nicht-musikalischer Programmpunkt",
);

const pdfDescriptor = descriptor(ids.pdf, ids.zulu, "pdf", "application/pdf");
const musicXmlDescriptor = descriptor(
  ids.musicxml,
  ids.alpha,
  "musicxml",
  "application/vnd.recordare.musicxml+xml",
);
const annotation = {
  annotationType: "pen",
  createdAt: "2026-08-30T00:00:00.000Z",
  geometry: { points: [{ x: 0.1, y: 0.2 }, { x: 0.4, y: 0.5 }] },
  id: "90000000-0000-4000-8000-000000000001",
  organizationId: ids.organization,
  pageNumber: 1,
  pieceFileId: ids.pdf,
  style: annotations.defaultPdfAnnotationStyle("pen"),
  updatedAt: "2026-08-30T00:00:00.000Z",
  userId: ids.user,
};
const pdfCandidate = candidate(ids.zulu, ids.pdf, "pdf", pdfDescriptor, [annotation]);
const musicXmlCandidate = candidate(
  ids.alpha,
  ids.musicxml,
  "musicxml",
  musicXmlDescriptor,
  [],
);
const model = {
  concert: { id: ids.concert, title: "Explicit program" },
  ensemble: { id: ids.ensemble, name: "Choir" },
  generatedAt: "2026-08-30T00:00:00.000Z",
  membershipId: ids.membership,
  organizationId: ids.organization,
  program: [
    concertItem(ids.zuluFirst, 10, "Zulu", piece(ids.zulu, "Zulu", pdfCandidate)),
    concertItem(ids.break, 20, "Intermission", null, "break"),
    concertItem(ids.song, 30, "Sing-along", null, "song"),
    concertItem(ids.alphaItem, 40, "Alpha", piece(ids.alpha, "Alpha", musicXmlCandidate)),
    { ...concertItem(ids.zuluRepeat, 50, "Zulu", piece(ids.zulu, "Zulu", pdfCandidate)), isEncore: true },
  ],
  programFingerprint: `sha256:${"c".repeat(64)}`,
  userId: ids.user,
};
const manifest = offlineManifest.buildOfflineConcertManifest(model, {
  [ids.alpha]: ids.musicxml,
  [ids.zulu]: ids.pdf,
});
assert.deepEqual(manifest.program.map((item) => item.itemType), [
  "piece", "break", "song", "piece", "piece",
]);
assert.deepEqual(manifest.program.map((item) => item.isEncore), [
  false, false, false, false, true,
]);
assert.equal(manifest.assets.length, 2, "repeated appearances share one stored score");
assert.equal(
  manifest.assets.reduce((total, asset) => total + (asset.expectedSize ?? 0), 0),
  2048,
  "the pre-download estimate includes each required score once",
);
assert.deepEqual(manifest.assets.map((asset) => asset.assetType).sort(), [
  "musicxml", "pdf",
]);
assert.equal(offlinePackage.isOfflineConcertPackageManifest(manifest), true);
assert.equal(offlinePackage.isOfflineConcertReady(manifest), true);
const legacyManifest = structuredClone(manifest);
for (const item of legacyManifest.program) delete item.isEncore;
assert.equal(offlinePackage.isOfflineConcertPackageManifest(legacyManifest), true);
const invalidEncore = structuredClone(manifest);
invalidEncore.program[1].isEncore = true;
assert.equal(offlinePackage.isOfflineConcertPackageManifest(invalidEncore), false);
const invalidFreeTextType = structuredClone(manifest);
invalidFreeTextType.program[1].itemType = "announcement";
assert.equal(offlinePackage.isOfflineConcertPackageManifest(invalidFreeTextType), false);

const missingChoice = offlineManifest.buildOfflineConcertManifest(model, {
  [ids.zulu]: ids.pdf,
});
assert.equal(offlinePackage.isOfflineConcertPackageManifest(missingChoice), true);
assert.equal(offlinePackage.isOfflineConcertReady(missingChoice), false);

const wrongRevision = structuredClone(manifest);
wrongRevision.program[0].score.annotations[0].pieceFileId = ids.musicxml;
assert.equal(
  offlinePackage.isOfflineConcertPackageManifest(wrongRevision),
  false,
  "offline annotations must stay bound to the exact PDF revision",
);

import { baseline, functionSql, tableSql } from "./lib/schema-contract.mjs";
const shellSource = await read("components/concerts/ConcertModeShell.tsx");
const pdfPageSource = await read("components/pdf/PdfPage.tsx");
const pdfShellSource = await read("components/pdf/PdfViewer.tsx");
const pdfViewerSource = await read("components/pdf/PdfDocumentViewer.tsx");
const offlineSnapshotSource = await read("components/OfflineSnapshot.tsx");
const concertSyncSource = await read("lib/offline/concert-sync.ts");
const scopedMutationSource = await read("lib/actions/scoped-admin-mutations.ts");

assert.match(baseline, /ALTER TABLE public\.concert_program_items ENABLE ROW LEVEL SECURITY/u);
assert.doesNotMatch(functionSql("public.replace_concert_program"), /SECURITY DEFINER/u);
assert.match(functionSql("public.get_authorized_piece_file_sizes"), /SECURITY DEFINER[\s\S]+private\.can_read_piece_file/u);
assert.match(baseline, /concert_program_items_concert_fkey FOREIGN KEY \(concert_id\)/u);
assert.match(baseline, /concert_program_items_piece_fkey FOREIGN KEY \(piece_id\)/u);
assert.match(tableSql("public.concert_program_items"), /'break'::text, 'song'::text[\s\S]*piece_id IS NULL/u);
assert.match(shellSource, /resolvePracticeAsset/u);
assert.match(shellSource, /wakeLock\.request\("screen"\)/u);
assert.match(shellSource, /requestFullscreen/u);
assert.match(shellSource, /MusicXmlViewer/u);
assert.doesNotMatch(shellSource, /Audio|Mixer|playback/iu);
assert.match(pdfViewerSource, /concertPdfTurn/u);
assert.match(pdfViewerSource, /onNextProgramItem/u);
assert.match(pdfViewerSource, /onPreviousProgramItem/u);
assert.match(shellSource, /className="h-full w-full"/u);
assert.match(pdfShellSource, /relative flex h-full min-h-0 w-full flex-col/u);
assert.match(pdfViewerSource, /min-h-0 flex-1 overflow-hidden bg-slate-900/u);
assert.doesNotMatch(pdfViewerSource, /absolute inset-x-0 bottom-0/u);
assert.match(pdfViewerSource, /bg-slate-950\/95/u);
assert.match(pdfViewerSource, /currentPage\} \/ \{pageCount/u);
assert.match(
  pdfViewerSource,
  /pageCount && currentPage >= pageCount \? \([\s\S]*concertT\("nextProgramItem"\)/u,
);
assert.match(pdfViewerSource, /borderless=\{performanceMode\}/u);
assert.match(pdfPageSource, /borderless/u);
assert.match(concertSyncSource, /isOfflineConcertReady/u);
assert.match(concertSyncSource, /commitStagedOfflinePackage/u);
assert.match(offlineSnapshotSource, /OfflineConcertMode/u);
assert.match(scopedMutationSource, /saveScopedProjectAction[^\n]*concert_program/u);

if (process.argv.includes("--full")) {
  const harness = await read("supabase/tests/concert_mode_program_harness.sql");
  const result = spawnSync(
    "docker",
    ["exec", "-i", process.env.SUPABASE_DB_CONTAINER ?? "supabase_db_choirspace-local", "psql", "--set", "ON_ERROR_STOP=1", "--username", "postgres", "--dbname", "postgres"],
    { encoding: "utf8", input: harness },
  );
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr || result.stdout);
  for (const marker of [
    "explicit_order_break_encore_duplicate_projection",
    "payload_and_inactive_member_constraints",
    "member_read_write_denied",
    "inactive_member_read_write_denied",
    "anonymous_write_denied",
    "reorder_delete_normalized",
    "residue_rollback",
  ]) {
    assert.match(result.stdout, new RegExp(`CONCERT_MODE\\|PASS\\|${marker}`, "u"));
  }
}

// The Profile entry point must authorize each request before loading any program.
const profileActionState = { role: "member", denied: false, calls: [], result: { kind: "choose_ensemble", concert: { id: ids.concert, title: "Concert" }, ensembles: [] } };
globalThis.__profileConcertActionTest = profileActionState;
const profileAction = await importBundled("lib/actions/prepare-profile-concert.ts", [{
  name: "profile-concert-authority-fixture",
  setup(builder) {
    builder.onResolve({ filter: /^@\/lib\/(access\/organization-route-context|concerts\/concert-mode-server)$/ }, (args) => ({ path: args.path, namespace: "profile-fixture" }));
    builder.onLoad({ filter: /.*/, namespace: "profile-fixture" }, (args) => ({
      loader: "js",
      contents: args.path.includes("organization-route-context")
        ? `export async function getOrganizationRouteContext(organizationId) {
            const state = globalThis.__profileConcertActionTest;
            if (state.denied) throw new Error("access_denied");
            return { organizationId, choirContext: { role: state.role } };
          }`
        : `export async function loadConcertMode(context, concertId, ensembleId) {
            const state = globalThis.__profileConcertActionTest;
            state.calls.push([context.organizationId, concertId, ensembleId]);
            return state.result;
          }`,
    }));
  },
}]);
for (const role of ["member", "admin", "owner"]) {
  profileActionState.role = role;
  assert.deepEqual(await profileAction.loadProfileConcertPreparation(ids.organization, ids.concert, ids.ensemble), profileActionState.result);
}
assert.deepEqual(profileActionState.calls[0], [ids.organization, ids.concert, ids.ensemble]);
profileActionState.role = "guest";
await assert.rejects(profileAction.loadProfileConcertPreparation(ids.organization, ids.concert), /forbidden/u);
profileActionState.denied = true;
await assert.rejects(profileAction.loadProfileConcertPreparation(ids.organization, ids.concert), /access_denied/u);
assert.equal(profileActionState.calls.length, 3);
await assert.rejects(profileAction.loadProfileConcertPreparation(ids.organization, "invalid"), /invalid/u);
profileActionState.denied = false;
profileActionState.role = "member";
profileActionState.result = null;
await assert.rejects(profileAction.loadProfileConcertPreparation(ids.organization, ids.concert), /unavailable/u);
delete globalThis.__profileConcertActionTest;

console.log("Concert Mode checks passed.");

function descriptor(assetId, pieceId, assetType, mimeType) {
  return {
    assetId,
    assetType,
    downloadUrl: `/api/o/${ids.organization}/e/${ids.ensemble}/pieces/${pieceId}/offline-assets/${assetId}`,
    ensembleId: ids.ensemble,
    expectedSize: 1024,
    logicalGroupId: null,
    membershipId: ids.membership,
    mimeType,
    organizationId: ids.organization,
    pieceId,
    remoteFingerprint: `sha256:${(assetId === ids.pdf ? "a" : "b").repeat(64)}`,
    title: assetType === "pdf" ? "PDF score" : "MusicXML score",
    userId: ids.user,
  };
}

function candidate(pieceId, fileId, kind, assetDescriptor, itemAnnotations) {
  return {
    annotations: itemAnnotations,
    descriptor: assetDescriptor,
    fileId,
    kind,
    pieceId,
    title: assetDescriptor.title,
  };
}

function piece(pieceId, title, score) {
  return {
    candidates: [score],
    composer: null,
    pieceId,
    resolvedCandidateId: score.fileId,
    scoreIssue: null,
    slug: title.toLowerCase(),
    title,
  };
}

function concertItem(id, sortOrder, title, itemPiece, itemType = "piece") {
  return { id, isEncore: false, itemType, piece: itemPiece, sortOrder, title };
}

async function read(path) {
  return readFile(path, "utf8");
}

async function importBundled(entryPoint, plugins = []) {
  const result = await build({
    absWorkingDir: process.cwd(),
    bundle: true,
    entryPoints: [entryPoint],
    plugins,
    format: "esm",
    platform: "node",
    target: "node22",
    write: false,
  });
  return import(
    `data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}`
  );
}
