import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import ICAL from "ical.js";
import { build } from "esbuild";

const root = process.cwd();
const read = (relativePath) =>
  readFileSync(path.join(root, relativePath), "utf8");

import { baseline, functionSql, tableSql } from "./lib/schema-contract.mjs";
const harnessPath =
  "supabase/tests/personal_calendar_subscriptions_harness.sql";
const feed = functionSql("public.read_calendar_subscription_feed");
const harness = read(harnessPath);
const route = read("app/api/calendar/subscription/[token]/route.ts");
const actions = read("lib/actions/calendar-subscription.ts");
const repository = read("lib/calendar-subscriptions/repository.ts");
const profileCard = read("components/profile/CalendarSubscriptionCard.tsx");
const proxy = read("proxy.ts");
const serviceWorkerAuthority = read("lib/pwa-service-worker.ts");
const architecture = read("docs/architecture/calendar-subscriptions.md");
const environmentExample = read(".env.example");

const tokenTable = tableSql("public.calendar_subscription_tokens");
assert.match(tokenTable, /token_hash text NOT NULL/u);
assert.match(tokenTable, /token_ciphertext text NOT NULL/u);
assert.doesNotMatch(tokenTable, /\btoken\s+text\b/iu);
assert.match(baseline, /ALTER TABLE public\.calendar_subscription_tokens ENABLE ROW LEVEL SECURITY/u);
assert.doesNotMatch(baseline, /GRANT .* ON TABLE public\.calendar_subscription_tokens TO (?:PUBLIC|anon|authenticated|service_role)/u);
assert.match(baseline, /calendar_subscription_tokens_organization_membership_key UNIQUE \(organization_membership_id\)/u);
assert.match(baseline, /calendar_subscription_tokens_membership_fkey .* ON DELETE CASCADE/u);
assert.match(feed, /membership\.status = 'active'/u);
assert.match(feed, /membership\.role in \('owner', 'admin', 'member'\)/u);
assert.match(feed, /ensemble_membership\.organization_membership_id = subscription_record\.membership_id/u);
assert.match(feed, /calendar_event\.visibility = 'members'/u);
assert.match(feed, /project\.is_published = true/u);
assert.doesNotMatch(
  feed,
  /planned_notes|archive_summary|homework_notes|correction_notes|worked_on_notes|rehearsal_attendance/iu,
);

for (const functionName of [
  "save_calendar_subscription_token",
  "get_calendar_subscription_token",
  "revoke_calendar_subscription_token",
  "read_calendar_subscription_feed",
]) {
  const body = functionSql("public." + functionName);
  assert.match(body, /SECURITY DEFINER\s+SET search_path TO ''/u);
  const target = " ON FUNCTION public." + functionName + "(";
  const grants = baseline.split("\n").filter(line => /^(?:GRANT|REVOKE) /u.test(line) && line.includes(target));
  assert.equal(grants.length, 2);
  assert.ok(grants.some(line => line.startsWith("REVOKE ALL") && line.endsWith(" FROM PUBLIC;")));
  const role = /^(save|read)_/u.test(functionName) ? "service_role" : "authenticated";
  assert.ok(grants.some(line => line.startsWith("GRANT EXECUTE") && line.endsWith(" TO " + role + ";")));
}
assert.match(harness, /^\\set ON_ERROR_STOP on/mu);
assert.match(harness, /invalid token returned feed data/u);
assert.match(harness, /revoked token retained feed access/u);
assert.match(harness, /regeneration did not invalidate the old token/u);
assert.match(harness, /inactive membership retained feed access/u);
assert.match(harness, /exact Ensemble or Voice Group rehearsal visibility failed/u);
assert.match(harness, /sensitive description entered feed projection/u);
assert.doesNotMatch(harness, /(?:postgresql|postgres):\/\/|supabase\.co|\bcommit\b/iu);

assert.match(actions, /resolveOrganizationAccess/u);
assert.match(actions, /context\.role === "guest"/u);
assert.match(actions, /assertWritesEnabled/u);
assert.match(repository, /createPrivilegedDatabaseClient\(\)\.rpc/u);
assert.doesNotMatch(repository, /console\.(?:log|error)\([^)]*token/iu);
assert.match(route, /dynamic = "force-dynamic"/u);
assert.match(route, /runtime = "nodejs"/u);
assert.match(route, /Cache-Control": "private, no-store/u);
assert.match(route, /Content-Type": "text\/calendar; charset=utf-8"/u);
assert.match(route, /status: 404/u);
assert.match(profileCard, /Copy subscription link|t\("copy"\)/u);
assert.match(profileCard, /createCalendarSubscriptionAction/u);
assert.match(profileCard, /revokeCalendarSubscriptionAction/u);
assert.match(
  proxy,
  /const publicRoutes = \[[\s\S]*"\/api\/calendar\/subscription"/u,
);
assert.match(
  proxy,
  /const writeFreezeReadOnlyRoutes = \[[\s\S]*"\/api\/calendar\/subscription"/u,
);
assert.match(serviceWorkerAuthority, /url\.pathname\.startsWith\("\/api\/"\)/u);
assert.match(environmentExample, /CALENDAR_SUBSCRIPTION_ENCRYPTION_KEY/u);
for (const contract of [
  "exact `organization_membership`",
  "current time or later",
  "18 months",
  "private, no-store",
  "Two-way sync",
  "AES-256-GCM",
]) {
  assert.ok(architecture.includes(contract), `missing architecture contract: ${contract}`);
}

const [cryptoModule, icsModule] = await Promise.all([
  bundleModule("lib/calendar-subscriptions/crypto.ts"),
  bundleModule("lib/calendar-subscriptions/ics.ts"),
]);

process.env.CALENDAR_SUBSCRIPTION_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString(
  "base64",
);

const tokens = new Set();
for (let index = 0; index < 256; index += 1) {
  const token = cryptoModule.generateCalendarSubscriptionToken();
  assert.match(token, /^[A-Za-z0-9_-]{43}$/u);
  assert.equal(cryptoModule.isCalendarSubscriptionToken(token), true);
  assert.equal(tokens.has(token), false);
  tokens.add(token);

  const tokenHash = cryptoModule.hashCalendarSubscriptionToken(token);
  const ciphertext = cryptoModule.encryptCalendarSubscriptionToken(token);
  assert.match(tokenHash, /^[0-9a-f]{64}$/u);
  assert.equal(ciphertext.includes(token), false);
  assert.equal(cryptoModule.decryptCalendarSubscriptionToken(ciphertext), token);
}

const tamperedParts = cryptoModule
  .encryptCalendarSubscriptionToken([...tokens][0])
  .split(".");
tamperedParts[2] = `${tamperedParts[2][0] === "A" ? "B" : "A"}${tamperedParts[2].slice(1)}`;
const tamperedCiphertext = tamperedParts.join(".");
assert.throws(() =>
  cryptoModule.decryptCalendarSubscriptionToken(tamperedCiphertext),
);

const baseEvent = {
  sourceId: "6ca60000-0000-4000-8000-000000000001",
  sourceKind: "rehearsal",
  summary: "Kammerchor — Probe, Satz 1; \"Gloria\"",
  startsAt: "2026-10-25T01:30:00.000Z",
  endsAt: "2026-10-25T03:30:00.000Z",
  location: "Saal; Nordflügel",
  description:
    "Öffentliche Zeile eins\nZeile zwei with a deliberately long UTF-8 description that must be folded without splitting a character.",
  isCancelled: true,
  updatedAt: "2026-08-29T10:15:30.000Z",
};
const secondEvent = {
  sourceId: "6ca80000-0000-4000-8000-000000000001",
  sourceKind: "calendar_event",
  summary: "Workshop Übung",
  startsAt: "2026-11-01T09:00:00.000Z",
  endsAt: null,
  location: null,
  description: "Safe event text",
  isCancelled: false,
  updatedAt: "2026-08-29T10:16:30.000Z",
};
const pastEvent = {
  ...secondEvent,
  sourceId: "6ca90000-0000-4000-8000-000000000001",
  summary: "Past rehearsal",
  startsAt: "2026-08-31T09:00:00.000Z",
};
for (const [start, end] of [
  ["2026-03-29T01:30:00+01:00", "2026-03-29T03:30:00+02:00"],
  ["2026-10-24T23:30:00+02:00", "2026-10-26T02:30:00+01:00"],
]) {
  const event = { ...baseEvent, startsAt: start, endsAt: end };
  for (const ms of [Date.parse(start)-1, Date.parse(start), Date.parse(start)+1,
    Date.parse(end)-1, Date.parse(end), Date.parse(end)+1]) {
    const now = new Date(ms);
    assert.equal(icsModule.isCurrentOrUpcoming(event, now), ms < Date.parse(end));
    assert.equal(icsModule.isCurrentOrUpcoming({ startsAt: start }, now), ms <= Date.parse(start));
    assert.equal(icsModule.createCalendarSubscriptionIcs({ calendarName: "X", events: [event] }, now)
      .includes("STATUS:CANCELLED"), ms < Date.parse(end));
  }
}
const day = { ...baseEvent, startsAt: "2026-03-29", endsAt: null };
const midnight = new Date("2026-03-29T22:00:00Z");
assert.equal(icsModule.isCurrentOrUpcoming(day, midnight, "Europe/Berlin"), false);
assert.equal(icsModule.isCurrentOrUpcoming(day, midnight, "America/New_York"), true);
assert.equal(icsModule.isCurrentOrUpcoming({ ...day, endsAt: "2026-03-30" }, midnight, "Europe/Berlin"), false);
assert.match(icsModule.createCalendarSubscriptionIcs({ calendarName: "X", events: [day] }, midnight),
  /DTSTART;VALUE=DATE:20260329/u);
const ics = icsModule.createCalendarSubscriptionIcs({
  calendarName: "Chörle — Choirspace",
  timezone: "Europe/Berlin",
  events: [pastEvent, baseEvent, secondEvent],
}, new Date("2026-09-04T00:00:00.000Z"));

assert.equal(ics.includes("\r\n"), true);
assert.equal(ics.endsWith("\r\n"), true);
for (const line of ics.split("\r\n")) {
  assert.ok(Buffer.byteLength(line, "utf8") <= 75, `unfolded ICS line: ${line}`);
}

const calendar = new ICAL.Component(ICAL.parse(ics));
const parsedEvents = calendar
  .getAllSubcomponents("vevent")
  .map((component) => new ICAL.Event(component));
assert.equal(parsedEvents.length, 2);
assert.equal(ics.includes(pastEvent.summary), false);
assert.equal(parsedEvents[0].summary, baseEvent.summary);
assert.equal(parsedEvents[0].location, baseEvent.location);
assert.equal(parsedEvents[0].description, baseEvent.description);
assert.equal(parsedEvents[0].startDate.toJSDate().toISOString(), baseEvent.startsAt);
assert.equal(parsedEvents[0].endDate.toJSDate().toISOString(), baseEvent.endsAt);
assert.equal(parsedEvents[0].component.getFirstPropertyValue("status"), "CANCELLED");
assert.match(parsedEvents[0].uid, /^[0-9a-f]{64}@calendar\.choirspace\.invalid$/u);
assert.equal(ics.includes(baseEvent.sourceId), false);

const updatedUid = icsModule.stableCalendarEventUid({
  ...baseEvent,
  startsAt: "2026-10-25T02:30:00.000Z",
  updatedAt: "2026-09-01T00:00:00.000Z",
});
assert.equal(updatedUid, parsedEvents[0].uid);
assert.notEqual(
  updatedUid,
  icsModule.stableCalendarEventUid({
    sourceId: secondEvent.sourceId,
    sourceKind: secondEvent.sourceKind,
  }),
);
assert.match(ics, /DTSTART:20261025T013000Z/u);
assert.match(ics, /LAST-MODIFIED:20260829T101530Z/u);

if (process.argv.includes("--full")) {
  runSqlHarness();
}

console.log(
  process.argv.includes("--full")
    ? "Calendar subscription static, parser, crypto, and SQL checks passed"
    : "Calendar subscription static, parser, and crypto checks passed",
);


async function bundleModule(entryPoint) {
  const result = await build({
    bundle: true,
    entryPoints: [path.join(root, entryPoint)],
    format: "esm",
    platform: "node",
    plugins: [
      {
        name: "server-only-test-stub",
        setup(api) {
          api.onResolve({ filter: /^server-only$/ }, () => ({
            namespace: "server-only-stub",
            path: "server-only",
          }));
          api.onLoad(
            { filter: /.*/, namespace: "server-only-stub" },
            () => ({ contents: "export {};", loader: "js" }),
          );
        },
      },
    ],
    write: false,
  });
  const source = result.outputFiles[0].text;
  return import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);
}

function runSqlHarness() {
  const beginIndex = harness.indexOf("\nbegin;");
  const rollbackIndex = harness.lastIndexOf("\nrollback;");
  assert.notEqual(beginIndex, -1, "harness begin is missing");
  assert.notEqual(rollbackIndex, -1, "harness rollback is missing");
  const transactionalHarness = harness.slice(
    beginIndex + "\nbegin;".length,
    rollbackIndex,
  );
  const sql = [
    "\\set ON_ERROR_STOP on",
    "\\pset format unaligned",
    "\\pset tuples_only on",
    "begin;",
    transactionalHarness,
    "rollback;",
  ].join("\n");
  const result = spawnSync(
    "docker",
    [
      "exec",
      "-i",
      process.env.SUPABASE_DB_CONTAINER ?? "supabase_db_choirspace-local",
      "psql",
      "-X",
      "-q",
      "-v",
      "ON_ERROR_STOP=1",
      "-U",
      "supabase_admin",
      "-d",
      "postgres",
      "-At",
    ],
    {
      cwd: root,
      encoding: "utf8",
      input: sql,
      maxBuffer: 16 * 1024 * 1024,
      windowsHide: true,
    },
  );
  assert.equal(
    result.status,
    0,
    (result.stderr || result.stdout || "Calendar subscription SQL harness failed").trim(),
  );
  for (const marker of [
    "create_hash_storage_and_acl",
    "authorized_feed_projection",
    "revoke_and_regenerate",
    "membership_changes_rechecked",
    "membership_delete_cascades_token",
    "guest_denied",
    "rehearsal_update_metadata",
  ]) {
    assert.ok(
      result.stdout.includes(`CALENDAR_SUBSCRIPTION|PASS|${marker}`),
      `missing SQL marker ${marker}\n${result.stdout}`,
    );
  }
}
