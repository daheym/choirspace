import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";

const source = await readFile(new URL("../lib/calendar-batch.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.ES2022,
    target: ts.ScriptTarget.ES2022,
  },
});
const { generateWeeklyDates, MAX_BATCH_EVENT_COUNT } = await import(
  `data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`
);

assert.deepEqual(
  generateWeeklyDates({
    startDate: "2026-09-01",
    endDate: "2026-09-29",
    weekday: 2,
  }),
  ["2026-09-01", "2026-09-08", "2026-09-15", "2026-09-22", "2026-09-29"],
);

assert.deepEqual(
  generateWeeklyDates({
    startDate: "2026-09-02",
    endDate: "2026-09-15",
    weekday: 2,
  }),
  ["2026-09-08", "2026-09-15"],
);

assert.deepEqual(
  generateWeeklyDates({
    startDate: "2026-09-01",
    occurrenceCount: 3,
    weekday: 2,
  }),
  ["2026-09-01", "2026-09-08", "2026-09-15"],
);

assert.deepEqual(
  generateWeeklyDates({
    startDate: "2026-09-01",
    endDate: "2026-09-29",
    weekday: 2,
    skipDates: ["2026-09-08", "2026-09-22"],
  }),
  ["2026-09-01", "2026-09-15", "2026-09-29"],
);

assert.throws(
  () =>
    generateWeeklyDates({
      startDate: "2026-09-30",
      endDate: "2026-09-01",
      weekday: 2,
    }),
  /End date/,
);

assert.throws(
  () =>
    generateWeeklyDates({
      startDate: "2026-09-01",
      occurrenceCount: MAX_BATCH_EVENT_COUNT + 1,
      weekday: 2,
    }),
  /between 1 and 80/,
);

assert.throws(
  () =>
    generateWeeklyDates({
      startDate: "2026-09-01",
      endDate: "2026-09-01",
      weekday: 3,
    }),
  /No rehearsals/,
);

console.log("calendar batch checks passed");
