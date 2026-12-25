import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { build } from "esbuild";
import { runLocalPsql, localDatabaseContainer } from "./local-database-check.mjs";

async function load(file, mocks = {}) {
  const built = await build({ entryPoints: [file], bundle: true, platform: "node", format: "esm", write: false,
    plugins: [{ name: "boundaries", setup(builder) {
      builder.onResolve({ filter: /.*/ }, ({ path }) => path in mocks ? { path, namespace: "fixture" } : undefined);
      builder.onLoad({ filter: /.*/, namespace: "fixture" }, ({ path }) => ({ contents: mocks[path], loader: "ts" }));
    } }] });
  return import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString("base64")}`);
}
const core = await load("lib/bulk-member-invitations.ts");
for (const separator of ["\n", ",", ";", " \t\r\n"]) {
  assert.equal(core.parseMemberEmails(`one@example.com${separator}two@example.com`).rows.length, 2);
}
assert.deepEqual(core.parseMemberEmails("   "), { rows: [], duplicates: 0 });
const parsed = core.parseMemberEmails("One@example.com;one@example.com, foo@ bad\tsecond@example.com");
assert.equal(parsed.duplicates, 1); assert.equal(parsed.rows[0].email, "One@example.com");
assert.equal(parsed.rows.length, 4); assert.equal(parsed.rows.filter(row => row.selected).length, 2);
assert.equal(core.validMemberRow(parsed.rows[0]), true);
assert.throws(() => core.validateBulkRows(Array(101).fill(parsed.rows[0])));
assert.throws(() => core.validateBulkRows([parsed.rows[0], parsed.rows[0]]));
const org = "00000000-0000-0000-0000-000000000001";
const actor = "72200000-0000-4000-8000-000000000001";
const ensemble = "72300000-0000-4000-8000-000000000001";
const otherEnsemble = "72300000-0000-4000-8000-000000000002";
const voice = "72400000-0000-4000-8000-000000000001";
const changed = core.editSelectedRows(parsed.rows, { ensembleId: ensemble });
assert.equal(changed[0].ensembleId, ensemble); assert.equal(changed[1].ensembleId, "");
assert.equal(core.editSelectedRows(changed, { voiceGroupId: voice })[0].voiceGroupId, voice);
assert.equal(core.editSelectedRows(core.editSelectedRows(changed, { voiceGroupId: voice }), { ensembleId: otherEnsemble })[0].voiceGroupId, "");
assert.equal(changed.filter(row => !row.selected).length, 2);

// In-memory PostgREST boundary; production actions, validation and orchestration
// execute unchanged. No Auth, mail provider or hosted endpoint is contacted.
let tables, sends, denied, concurrent, maxConcurrent;
function reset() {
  tables = { ensembles: [{ id: ensemble, status: "active" }],
    voice_groups: [{ id: voice, ensemble_id: ensemble, is_active: true }],
    organization_memberships: [], choir_invitations: [], ensemble_memberships: [],
    bulk_member_operations: [], bulk_member_operation_rows: [] };
  sends = []; denied = false; concurrent = 0; maxConcurrent = 0;
}
class Query {
  constructor(table) { this.table = table; this.filters = []; this.action = "select"; }
  select() { return this; }
  eq(key, value) { this.filters.push(row => row[key] === value); return this; }
  neq(key, value) { this.filters.push(row => row[key] !== value); return this; }
  in(key, values) { this.filters.push(row => values.includes(row[key])); return this; }
  is(key, value) { return this.eq(key, value); }
  lt(key, value) { this.filters.push(row => row[key] < value); return this; }
  gte(key, value) { this.filters.push(row => row[key] >= value); return this; }
  order() { return this; }
  limit(value) { this.take = value; return this; }
  single() { this.one = true; return this; }
  maybeSingle() { this.one = true; return this; }
  update(value) { this.action = "update"; this.value = value; return this; }
  delete() { this.action = "delete"; return this; }
  upsert(value, options) { this.action = "upsert"; this.value = value; this.keys = options.onConflict.split(","); return this; }
  then(resolve, reject) { return Promise.resolve().then(() => {
    const table = tables[this.table];
    if (this.action === "upsert") {
      for (const value of Array.isArray(this.value) ? this.value : [this.value]) {
        if (!table.some(row => this.keys.every(key => row[key] === value[key]))) {
          table.push({ created_at: new Date().toISOString(), updated_at: new Date().toISOString(), lease_until: "0000", ...structuredClone(value) });
        }
      }
      return { data: null, error: null };
    }
    let matching = table.filter(row => this.filters.every(filter => filter(row)));
    if (this.take) matching = matching.slice(0, this.take);
    if (this.action === "update") matching.forEach(row => Object.assign(row, this.value));
    if (this.action === "delete") tables[this.table] = table.filter(row => !matching.includes(row));
    return { data: this.one ? matching[0] ?? null : structuredClone(matching), error: null };
  }).then(resolve, reject); }
}
const database = { from: table => new Query(table), async rpc(name, args) {
  if (name === "start_bulk_member_operation") {
    const stored = tables.bulk_member_operations.find(row => row.id === args.target_id);
    if (stored && (JSON.stringify(stored.rows) !== JSON.stringify(args.target_rows) || stored.actor_membership_id !== args.target_actor_membership_id)) throw new Error("operation_payload_changed");
    if (!stored) {
      tables.bulk_member_operations.push({ id: args.target_id, actor_membership_id: args.target_actor_membership_id, rows: structuredClone(args.target_rows), lease_until: "0000", created_at: new Date().toISOString() });
      for (const row of args.target_rows) tables.bulk_member_operation_rows.push({ operation_id: args.target_id, row_id: row.id,
        email_normalized: row.email.toLowerCase(), updated_at: new Date().toISOString(),
        status: args.target_results.find(result => result.id === row.id).status });
    }
    return { error: null };
  }
  assert.equal(name, "add_member_initial_ensemble");
  tables.ensemble_memberships.push({ organization_membership_id: args.target_membership_id, ensemble_id: args.target_ensemble_id, voice_group_id: args.target_voice_group_id });
  return { error: null };
} };
globalThis.bulkFixture = {
  database,
  async context(id, work, capability) {
    assert.equal(capability, "membership_administration");
    if (denied || id !== org) throw new Error("unauthorized");
    return work({ organizationId: org, supabase: database, choirContext: { organizationId: org, membershipId: actor } });
  },
  async invite(form) {
    const email = form.get("email").toLowerCase();
    concurrent++; maxConcurrent = Math.max(maxConcurrent, concurrent);
    await new Promise(resolve => setTimeout(resolve, 1));
    concurrent--;
    if (email.startsWith("fail")) return { status: "error", message: "Rate limited" };
    sends.push(email);
    tables.organization_memberships.push({ id: email, email_normalized: email, status: "pending", display_name: form.get("display_name") });
    tables.choir_invitations.push({ id: email, email_normalized: email, accepted_at: null, cancelled_at: null, delivery_status: "sent" });
    return { status: "idle" };
  },
  async retry(form) { sends.push(form.get("invitation_id")); return { ok: true }; },
};
const actions = await load("lib/actions/bulk-member-invitations.ts", {
  "next/cache": "export function revalidatePath() {}",
  "@/lib/actions/admin-mutation-context": "export const runCanonicalAdminMutation = (...args) => globalThis.bulkFixture.context(...args);",
  "@/lib/privileged/member-onboarding-repository": "export class MemberOnboardingRepository { database = globalThis.bulkFixture.database; }",
  "@/lib/actions/member-onboarding": "export const executeBulkMemberInvite = form => globalThis.bulkFixture.invite(form); export const executeBulkInvitationRetry = form => globalThis.bulkFixture.retry(form);",
});
reset();
const row = { ...parsed.rows[0], ensembleId: ensemble, voiceGroupId: voice };
assert.equal((await actions.preflightBulkMembers(org, [row]))[0].status, "ready");
assert.deepEqual(sends, []);
assert.equal((await actions.preflightBulkMembers(org, [{ ...row, ensembleId: otherEnsemble }]))[0].status, "blocked");
assert.equal((await actions.preflightBulkMembers(org, [{ ...row, voiceGroupId: otherEnsemble }]))[0].status, "blocked");
tables.organization_memberships.push({ id: "member", email_normalized: "one@example.com", status: "active", role: "member", display_name: "Established" });
assert.equal((await actions.preflightBulkMembers(org, [row]))[0].status, "add_ensemble");
assert.equal((await actions.preflightBulkMembers(org, [{ ...row, ensembleId: "", voiceGroupId: "" }]))[0].status, "already_member");
const operationId = "72600000-0000-4000-8000-000000000001";
await actions.startBulkMembers(org, operationId, [row]);
assert.equal((await actions.processBulkMembers(org, operationId)).results[0].status, "membership_added");
assert.equal(tables.organization_memberships[0].display_name, "Established");
assert.equal(tables.ensemble_memberships[0].voice_group_id, voice);
assert.equal((await actions.preflightBulkMembers(org, [row]))[0].status, "already_member");
for (const delivery of ["sent", "preparing", "failed"]) {
  tables.choir_invitations = [{ id: "pending", email_normalized: "one@example.com", accepted_at: null, cancelled_at: null, delivery_status: delivery }];
  assert.equal((await actions.preflightBulkMembers(org, [row]))[0].status, delivery === "failed" ? "retry_invitation" : "already_invited");
}
denied = true;
for (const attempt of [() => actions.preflightBulkMembers(org, [row]), () => actions.startBulkMembers(org, operationId, [row]),
  () => actions.processBulkMembers(org, operationId), () => actions.retryBulkMembers(org, operationId), () => actions.readBulkMembers(org)]) await assert.rejects(attempt, /unauthorized/);
denied = false;
await assert.rejects(() => actions.preflightBulkMembers(otherEnsemble, [row]), /unauthorized/);

reset();
const hundred = core.parseMemberEmails(Array.from({ length: 100 }, (_, i) => `user${i}@example.com`).join("\n")).rows;
await Promise.all([actions.startBulkMembers(org, operationId, hundred), actions.startBulkMembers(org, operationId, hundred)]);
assert.equal(tables.bulk_member_operations.length, 1); assert.equal(tables.bulk_member_operation_rows.length, 100);
await assert.rejects(() => actions.startBulkMembers(org, operationId, [row]), /payload_changed/);
await Promise.all([actions.processBulkMembers(org, operationId), actions.processBulkMembers(org, operationId)]);
let value = await actions.readBulkMembers(org, operationId);
while (value.results.some(row => row.status === "queued")) value = await actions.processBulkMembers(org, operationId);
assert.equal(sends.length, 100); assert.equal(new Set(sends).size, 100); assert.equal(maxConcurrent, 1);
await actions.processBulkMembers(org, operationId); await actions.retryBulkMembers(org, operationId);
assert.equal(sends.length, 100); assert.equal(value.results.every(row => row.status === "invited"), true);

reset();
await actions.startBulkMembers(org, operationId, core.parseMemberEmails("ok@example.com fail@example.com").rows);
value = await actions.processBulkMembers(org, operationId);
assert.deepEqual(value.results.map(row => row.status), ["invited", "failed"]);
await actions.retryBulkMembers(org, operationId); await actions.processBulkMembers(org, operationId);
assert.deepEqual(sends, ["ok@example.com"]);
tables.bulk_member_operation_rows[1].status = "processing";
tables.bulk_member_operation_rows[1].updated_at = "2000-01-01T00:00:00Z";
value = await actions.processBulkMembers(org, operationId);
assert.equal(value.results[1].status, "uncertain");
assert.equal((await actions.retryBulkMembers(org, operationId)).results[1].status, "uncertain");
assert.equal((await actions.preflightBulkMembers(org, core.parseMemberEmails("fail@example.com").rows))[0].status, "uncertain");
reset();
tables.choir_invitations.push({ id: "failed-invite", email_normalized: "one@example.com", accepted_at: null, cancelled_at: null, delivery_status: "failed" });
await actions.startBulkMembers(org, operationId, [row]);
assert.equal((await actions.processBulkMembers(org, operationId)).results[0].status, "resent");
assert.deepEqual(sends, ["failed-invite"]);
reset();
tables.ensembles.push({ id: otherEnsemble, status: "active" });
assert.equal((await actions.preflightBulkMembers(org, [{ ...row, ensembleId: "", voiceGroupId: "" }]))[0].status, "ensemble_required");
console.log("Bulk parsing, classification, authorization, 100-row orchestration, duplicate submission, partial failure and uncertain delivery checks passed.");

if (process.argv.includes("--sql")) {
  const fixture = readFileSync("supabase/tests/phase6_5h2_ensemble_onboarding_assignments_harness.sql", "utf8")
    .split("-- Isolate the single-Ensemble default")[0];
  const harness = readFileSync("supabase/tests/bulk_member_invitations_harness.sql", "utf8");
  console.log(runLocalPsql(fixture + harness + "\nrollback;", localDatabaseContainer([])));
}
