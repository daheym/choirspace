import { assignmentCompletions } from "../lib/practice/completions.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { concertAudienceNames } from "../lib/concerts/audience.ts";
import { transferPercent } from "../lib/supabase/upload-progress.ts";
import { isMemberPieceAvailableInEnsemble, PIECE_STATUSES } from "../lib/pieces.ts";

const read = file => readFileSync(file, "utf8");
const literal = read("lib/actions/account-deletion.ts").match(/const CONFIRMATION_VALUE = "([^"]+)"/u)[1];
for (const [locale, statuses] of [["en", ["Learning", "Ready", "Archived"]], ["de", ["Lernen", "Bereit", "Archiviert"]]]) {
  const messages = JSON.parse(read(`messages/${locale}.json`));
  for (const key of ["confirmationLabel", "confirmationHint"]) {
    assert.ok(messages.accountDeletion[key].includes(literal));
  }
  assert.deepEqual(PIECE_STATUSES.map(key => messages.guidedPractice.settings.statuses[key]), statuses);
  assert.deepEqual(["learning", "ready", "archived"].map(key => messages.pieces.status[key]), statuses);
  for (const key of ["statusImpact", "concertAudience", "playbackAudience", "uploadFinalizing"]) {
    assert.ok(messages.admin[key].length > 8 && !messages.admin[key].includes("?"));
  }
  assert.match(messages.admin.confirm.deletePieceFile, locale === "en" ? /markings/u : /Eintragungen/u);
}
for (const status of PIECE_STATUSES) {
  assert.equal(isMemberPieceAvailableInEnsemble(status, ["archived"]), false);
  assert.equal(isMemberPieceAvailableInEnsemble(status, ["active", "archived"]), true);
}
assert.equal(concertAudienceNames({ project_ensembles: [
  { ensembles: { name: "Chamber", status: "active" } },
  { ensembles: { name: "Former", status: "archived" } },
  { ensembles: null },
] }), "Chamber");
assert.equal(concertAudienceNames(), "");
assert.deepEqual([0, 500, 999, 1000, 1001].map(n => transferPercent(n, 1000)), [0, 50, 99, 99, 99]);
assert.equal(transferPercent(0, 0), 0);
const forms = read("components/AdminForms.tsx");
assert.equal(forms.match(/upload\.finalizing\(\);\s+await /gu)?.length, 5);
assert.doesNotMatch(forms, /feedbackFromMessage/u);
console.log("PASS EN/DE account confirmation, repertoire, audience, warning and upload checks");

// Read past the API response limit without accidentally mixing ensembles.
const marks = Array.from({ length: 1001 }, (_, i) => ({
  user_id: "member", resource_id: String(i).padStart(4, "0"), completed_at: "2026-01-01",
}));
const pages = [];
const client = {
  from(table) {
    assert.equal(table, "practice_assignment_completions");
    return this;
  },
  select(columns, options) {
    assert.match(columns, /practice_assignments!inner/u);
    assert.equal(options.count, "exact");
    return this;
  },
  eq(column, value) {
    assert.equal(value, column === "user_id" ? "member" : "choir");
    return this;
  },
  order() { return this; },
  range(start, end) {
    pages.push(start);
    this.data = marks.slice(start, end + 1);
    this.count = marks.length;
    return this;
  },
};
assert.deepEqual((await assignmentCompletions(client, "choir", "member")).data, marks);
assert.deepEqual(pages, [0, 500, 1000]);
await assert.rejects(assignmentCompletions({ ...client, range() {
  return { data: [], count: 1001 };
} }, "choir"), /changed during loading/u);
console.log("PASS paginated and incomplete completion reads");
