import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { build } from "esbuild";
import { assertLocalMigrationHistory, localDatabaseContainer, runLocalPsql } from "./local-database-check.mjs";

const bundled = await build({ entryPoints: ["lib/practice/task.ts"], bundle: true, platform: "node", format: "esm", write: false });
const { emptyTaskRange, parsePracticeTaskRange, taskRangePayload, mappedTaskLoop, resolveTaskTarget } =
  await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString("base64")}`);
const id = "8ab00000-0000-4000-8000-000000000001";
const range = { ...emptyTaskRange, rangeMode: "new", startMeasure: 2, endMeasure: 4, playbackTarget: `audio:${id}` };
assert.deepEqual(parsePracticeTaskRange(range), range);
for (const invalid of [null, {}, { ...range, startMeasure: 0 }, { ...range, endMeasure: 1 },
  { ...range, startMeasure: 1.25 }, { ...range, endMeasure: Infinity }, { ...range, defaultTempoPercent: 0 },
  { ...range, playbackTarget: "https://example.invalid/audio" }, { ...range, rangeMode: "existing", practiceSectionId: "foreign" }]) {
  assert.equal(parsePracticeTaskRange(invalid), null);
}
assert.equal(taskRangePayload(range).audioFileId, id);
assert.equal(taskRangePayload({ ...range, playbackTarget: `set:${id}` }).playbackSetId, id);
assert.equal(taskRangePayload(emptyTaskRange).audioFileId, null);
const entries = scale => Array.from({ length: 8 }, (_, i) => ({
  playIndex: i + 1, internalMeasure: i + 1, externalMeasure: null, occurrence: 1,
  startSeconds: i * scale, endSeconds: (i + 1) * scale, durationSeconds: scale, needsReview: false,
}));
assert.equal(mappedTaskLoop(entries(2), 2, 4).startSeconds, 2);
assert.equal(mappedTaskLoop(entries(4), 2, 4).startSeconds, 4);
assert.equal(mappedTaskLoop(entries(2), 2, 4).endSeconds, 8);
assert.equal(mappedTaskLoop(entries(4), 2, 4).endSeconds, 16);
assert.equal(mappedTaskLoop([], 2, 4), null);
assert.equal(mappedTaskLoop(entries(2), 2, 99), null);
const options = { audioFiles: [{ id }], sets: [{ id: "set", fileIds: [id, "second"] }], maps: {} };
assert.deepEqual(resolveTaskTarget(options, "set:set"), [id, "second"]);
assert.deepEqual(resolveTaskTarget(options, `audio:${id}`), [id]);
assert.deepEqual(resolveTaskTarget(options, "set:unknown"), []);
console.log("PRACTICE_TASK|PASS|validation_and_recording_specific_timelines");
const container = localDatabaseContainer([]);
assertLocalMigrationHistory(container);
const output = runLocalPsql(readFileSync("supabase/tests/practice_task_workflow_harness.sql", "utf8"), container);
assert.match(output, /PRACTICE_TASK\|PASS/u);
console.log(output.trim().split("\n").at(-1));
