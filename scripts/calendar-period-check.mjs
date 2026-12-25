import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";

const source = await readFile(
  new URL("../lib/calendar-period.ts", import.meta.url),
  "utf8",
);
const { outputText } = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.ES2022,
    target: ts.ScriptTarget.ES2022,
  },
});
const {
  activeCalendarPeriodOrFilter,
  calendarPeriodEnd,
  hasCalendarPeriodEnded,
  pastCalendarPeriodOrFilter,
} = await import(
  `data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`
);

const startsAt = "2026-07-01T08:00:00.000Z";
const endsAt = "2026-08-31T18:00:00.000Z";

assert.equal(calendarPeriodEnd(startsAt, endsAt), endsAt);
assert.equal(calendarPeriodEnd(startsAt, null), startsAt);
assert.equal(
  hasCalendarPeriodEnded(startsAt, endsAt, "2026-07-28T12:00:00.000Z"),
  false,
);
assert.equal(hasCalendarPeriodEnded(startsAt, endsAt, endsAt), false);
assert.equal(
  hasCalendarPeriodEnded(startsAt, endsAt, "2026-08-31T18:00:00.001Z"),
  true,
);
assert.equal(
  hasCalendarPeriodEnded(startsAt, null, "2026-07-01T08:00:00.001Z"),
  true,
);

const nowIso = "2026-07-28T12:00:00.000Z";
assert.equal(
  activeCalendarPeriodOrFilter(nowIso),
  `ends_at.gte.${nowIso},and(ends_at.is.null,starts_at.gte.${nowIso})`,
);
assert.equal(
  pastCalendarPeriodOrFilter(nowIso),
  `ends_at.lt.${nowIso},and(ends_at.is.null,starts_at.lt.${nowIso})`,
);

const [
  memberCalendarSource,
  calendarReadModelSource,
  retentionActionSource,
  retentionPageSource,
  calendarPageSource,
  calendarArchivePageSource,
  calendarItemCardSource,
] =
  await Promise.all([
    readFile(new URL("../lib/member-calendar.ts", import.meta.url), "utf8"),
    readFile(
      new URL("../lib/calendar/read-model.ts", import.meta.url),
      "utf8",
    ),
    readFile(
      new URL("../lib/actions/calendar-retention.ts", import.meta.url),
      "utf8",
    ),
    readFile(
      new URL("../components/admin/CalendarRetentionPage.tsx", import.meta.url),
      "utf8",
    ),
    readFile(new URL("../app/calendar/page.tsx", import.meta.url), "utf8"),
    readFile(
      new URL("../app/calendar/archive/page.tsx", import.meta.url),
      "utf8",
    ),
    readFile(
      new URL("../components/CalendarItemCard.tsx", import.meta.url),
      "utf8",
    ),
  ]);

assert.match(memberCalendarSource, /loadMemberCalendarItems\(context, period\)/);
assert.match(calendarReadModelSource, /activeCalendarPeriodOrFilter\(nowIso\)/);
assert.match(calendarReadModelSource, /pastCalendarPeriodOrFilter\(nowIso\)/);
assert.doesNotMatch(
  calendarReadModelSource,
  /calendarEventsQuery\.(?:gte|lt)\("starts_at"/,
);
assert.doesNotMatch(retentionActionSource, /pastCalendarPeriodOrFilter\(/);
for (const rpc of [
  "save_calendar_retention_policy",
  "run_calendar_retention_cleanup",
  "delete_calendar_retention_items",
]) {
  assert.match(retentionActionSource, new RegExp(`rpc\\(\\s*"${rpc}"`));
}
assert.equal(
  retentionPageSource.match(/pastCalendarPeriodOrFilter\(/g)?.length,
  6,
);
assert.doesNotMatch(calendarPageSource, /\{t\("upcoming"\)\}/);
assert.match(
  calendarArchivePageSource,
  /redirectLegacyMemberRoute\(\["calendar", "archive"\]\)/,
);
assert.match(
  calendarItemCardSource,
  /\{!embedded && description && \(!compact \|\| showDescription\) \?/,
);

console.log("calendar period checks passed");
