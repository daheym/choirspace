import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

async function importTypeScriptModule(relativePath) {
  const result = await build({
    absWorkingDir: process.cwd(),
    bundle: true,
    entryPoints: [fileURLToPath(new URL(relativePath, import.meta.url))],
    format: "esm",
    platform: "node",
    target: "node20",
    write: false,
  });

  return import(
    `data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}`
  );
}

const {
  comparePiecesByTitle,
  comparePracticeAssignments,
  comparePracticeSections,
  compareRecordings,
  moveId,
  nextManualPosition,
  normalizedPositions,
  pieceFileOrderSection,
} = await importTypeScriptModule("../lib/ordering.ts");

const pieces = [
  { id: "piece-z", title: "Zulu" },
  { id: "piece-a2", title: "Alpha 2" },
  { id: "piece-a10", title: "Alpha 10" },
];
assert.deepEqual(
  pieces.toSorted(comparePiecesByTitle).map((piece) => piece.id),
  ["piece-a2", "piece-a10", "piece-z"],
);

assert.equal(nextManualPosition([]), 10);
assert.equal(nextManualPosition([{ sort_order: 0 }, { sort_order: null }]), 10);
assert.equal(
  nextManualPosition([{ sort_order: 10 }, { sort_order: 30 }]),
  40,
);
assert.deepEqual(normalizedPositions(["a", "b", "c"]), [
  { id: "a", sortOrder: 10 },
  { id: "b", sortOrder: 20 },
  { id: "c", sortOrder: 30 },
]);

const sheetMusicIds = ["pdf-1", "pdf-2"];
const playbackIds = ["audio-1", "audio-2", "audio-3"];
assert.deepEqual(
  moveId(playbackIds, "audio-3", "audio-1"),
  ["audio-3", "audio-1", "audio-2"],
);
assert.deepEqual(sheetMusicIds, ["pdf-1", "pdf-2"]);
assert.equal(pieceFileOrderSection("audio"), "audio");
assert.equal(pieceFileOrderSection("pdf"), "pdf");
assert.equal(pieceFileOrderSection("musicxml"), "musicxml");
assert.equal(pieceFileOrderSection("unsupported"), "other");

const assignments = [
  {
    id: "no-due",
    title: "No due date",
    due_at: null,
    created_at: "2026-07-01T10:00:00.000Z",
  },
  {
    id: "upcoming",
    title: "Upcoming",
    due_at: "2026-08-01T10:00:00.000Z",
    created_at: "2026-07-01T10:00:00.000Z",
  },
  {
    id: "overdue",
    title: "Overdue",
    due_at: "2026-07-01T10:00:00.000Z",
    created_at: "2026-07-01T10:00:00.000Z",
  },
  {
    id: "same-due-later-created",
    title: "Same due",
    due_at: "2026-08-01T10:00:00.000Z",
    created_at: "2026-07-02T10:00:00.000Z",
  },
];
assert.deepEqual(
  assignments
    .toSorted(comparePracticeAssignments)
    .map((assignment) => assignment.id),
  ["overdue", "upcoming", "same-due-later-created", "no-due"],
);

const passages = [
  {
    id: "no-measure",
    title: "No measure",
    start_measure: null,
    created_at: "2026-07-01T10:00:00.000Z",
  },
  {
    id: "measure-20",
    title: "Later",
    start_measure: 20,
    created_at: "2026-07-01T10:00:00.000Z",
  },
  {
    id: "measure-4-b",
    title: "B title",
    start_measure: 4,
    created_at: "2026-07-01T10:00:00.000Z",
  },
  {
    id: "measure-4-a",
    title: "A title",
    start_measure: 4,
    created_at: "2026-07-02T10:00:00.000Z",
  },
];
assert.deepEqual(
  passages.toSorted(comparePracticeSections).map((passage) => passage.id),
  ["measure-4-a", "measure-4-b", "measure-20", "no-measure"],
);

const recordings = [
  {
    id: "undated",
    title: "Undated",
    recording_date: null,
    created_at: "2026-07-03T10:00:00.000Z",
  },
  {
    id: "older",
    title: "Older",
    recording_date: "2026-06-01",
    created_at: "2026-07-01T10:00:00.000Z",
  },
  {
    id: "newer-z",
    title: "Zulu",
    recording_date: "2026-07-01",
    created_at: "2026-07-02T10:00:00.000Z",
  },
  {
    id: "newer-a",
    title: "Alpha",
    recording_date: "2026-07-01",
    created_at: "2026-07-01T10:00:00.000Z",
  },
];
assert.deepEqual(
  recordings.toSorted(compareRecordings).map((recording) => recording.id),
  ["newer-a", "newer-z", "older", "undated"],
);

const [
  adminFormsSource,
  recordingFormSource,
  adminActionsSource,
  piecesPageSource,
  practicePageSource,
  difficultPassagesSource,
  concertPageSource,
  sortableListSource,
  unsavedChangesWarningSource,
] = await Promise.all([
  readFile(new URL("../components/AdminForms.tsx", import.meta.url), "utf8"),
  readFile(new URL("../components/RecordingForm.tsx", import.meta.url), "utf8"),
  readFile(new URL("../lib/actions/admin.ts", import.meta.url), "utf8"),
  readFile(new URL("../lib/pieces/read-model.ts", import.meta.url), "utf8"),
  readFile(new URL("../lib/practice/read-model.ts", import.meta.url), "utf8"),
  readFile(
    new URL("../lib/practice/read-model.ts", import.meta.url),
    "utf8",
  ),
  readFile(new URL("../lib/concerts/read-model.ts", import.meta.url), "utf8"),
  readFile(
    new URL("../components/SortableAdminList.tsx", import.meta.url),
    "utf8",
  ),
  readFile(
    new URL("../lib/use-unsaved-changes-warning.ts", import.meta.url),
    "utf8",
  ),
]);

assert.doesNotMatch(adminFormsSource, /common\.sortOrder|name="sort_order"/);
assert.doesNotMatch(recordingFormSource, /common\.sortOrder|name="sort_order"/);
const piecesOverviewSource = piecesPageSource.split(
  "export async function loadVisiblePiece",
)[0];
assert.match(piecesOverviewSource, /\.order\("title", \{ ascending: true \}\)/);
assert.doesNotMatch(piecesOverviewSource, /\.order\("sort_order"/);
assert.match(
  practicePageSource,
  /\.order\("due_at", \{ ascending: true, nullsFirst: false \}\)/,
);
assert.match(
  difficultPassagesSource,
  /\.order\("start_measure", \{ ascending: true, nullsFirst: false \}\)/,
);
assert.doesNotMatch(difficultPassagesSource, /\.order\("sort_order"/);
assert.match(
  concertPageSource,
  /\.order\("recording_date", \{ ascending: false, nullsFirst: false \}\)/,
);
assert.doesNotMatch(
  concertPageSource,
  /\.from\("recordings"\)[\s\S]{0,300}\.order\("sort_order"/,
);
assert.match(
  sortableListSource,
  /useUnsavedChangesWarning\(dirty, ordering\("unsavedWarning"\)\)/,
);
assert.match(sortableListSource, /overflow-visible rounded-xl border/);
assert.doesNotMatch(sortableListSource, /overflow-hidden rounded-xl border/);
assert.match(unsavedChangesWarningSource, /addEventListener\("beforeunload"/);
assert.match(
  unsavedChangesWarningSource,
  /addEventListener\(\s*"navigate"/,
);
assert.match(unsavedChangesWarningSource, /document\.addEventListener\("click"/);
assert.match(unsavedChangesWarningSource, /window\.confirm\(message\)/);

assert.match(
  adminActionsSource,
  /nextPieceFilePosition\(\s*supabase,\s*pieceId,\s*"musicxml",\s*\)/,
);
assert.doesNotMatch(
  adminActionsSource,
  /sort_order:\s*numberValue\(formData,\s*"sort_order"\)/,
);
import { baseline, functionSql } from "./lib/schema-contract.mjs";
const reorder = functionSql("public.reorder_piece_files");
assert.doesNotMatch(reorder, /SECURITY DEFINER/iu);
assert.match(reorder, /and file\.piece_id = target_piece_id\s+and file\.file_type = target_file_type/u);
assert.match(reorder, /set sort_order = ordered\.position::int \* 10/u);
assert.match(baseline, /REVOKE ALL ON FUNCTION public\.reorder_piece_files\(.*\) FROM PUBLIC;/u);
assert.doesNotMatch(baseline, /GRANT .* ON FUNCTION public\.reorder_piece_files\(.*\) TO (?:PUBLIC|anon)/u);

console.log("ordering checks passed");
