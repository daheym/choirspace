import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import {
  assertLocalMigrationHistory,
  localDatabaseContainer,
  runLocalPsql,
} from "./local-database-check.mjs";

const container = localDatabaseContainer();
const testDatabase = process.env.MEASURE_ENTRY_TEST_DATABASE?.trim();
if (testDatabase) assert.match(testDatabase, /^codex_measure_entry_[a-z0-9_]+$/u);
else assertLocalMigrationHistory(container);

const fixture = readFileSync(
  "supabase/tests/personal_pdf_annotations_harness.sql",
  "utf8",
).split("select pg_catalog.set_config(", 1)[0];
const harness = readFileSync(
  "supabase/tests/measure_time_map_entry_select_rls_harness.sql",
  "utf8",
);
import { baseline, securedHelper, policySql } from "./lib/schema-contract.mjs";
const policy = policySql("Batch 5 read measure time map entries", "public.measure_time_map_entries");
for (const helper of ["current_user_management_access", "current_user_content_access"]) {
  securedHelper(helper);
  assert.ok(policy.includes("private." + helper + "("));
  assert.ok(baseline.includes("REVOKE ALL ON FUNCTION private." + helper + "() FROM PUBLIC;"));
  const grants = baseline.split("\n").filter(line => line.startsWith("GRANT EXECUTE ON FUNCTION private." + helper + "()"));
  assert.deepEqual(grants, ["GRANT EXECUTE ON FUNCTION private." + helper + "() TO authenticated;"]);
}
assert.match(policy, /public\.measure_time_maps[\s\S]*public\.pieces/u);
const output = testDatabase
  ? runIsolatedPsql(fixture + harness, container, testDatabase)
  : runLocalPsql(fixture + harness, container);
const passMarkers = output.match(/MEASURE_ENTRY_RLS\|PASS\|/gu) ?? [];
assert.equal(passMarkers.length, 9, output);

const plans = new Map();
for (const match of output.matchAll(/PLAN_BEGIN\|(before|after)\|(1044|3000)\r?\n([\s\S]*?)\r?\nPLAN_END/gu)) {
  plans.set(`${match[1]}:${match[2]}`, JSON.parse(match[3]));
}
assert.equal(plans.size, 4, output);

const counters = new Map();
for (const match of output.matchAll(/FUNCTION_CALLS\|(before|after)\|(1044|3000)\|(start|end)\|(\d+)/gu)) {
  counters.set(`${match[1]}:${match[2]}:${match[3]}`, Number(match[4]));
}
assert.equal(counters.size, 8, output);

const summaries = [];
for (const model of ["before", "after"]) {
  for (const scale of ["1044", "3000"]) {
    const statement = plans.get(`${model}:${scale}`)[0];
    const root = statement.Plan;
    const nodes = flattenPlan(root);
    summaries.push({
      model,
      scale: Number(scale),
      rows: root["Actual Rows"],
      planningMs: statement["Planning Time"],
      executionMs: statement["Execution Time"],
      sharedHitBlocks: root["Shared Hit Blocks"] ?? 0,
      sharedReadBlocks: root["Shared Read Blocks"] ?? 0,
      helperCalls:
        counters.get(`${model}:${scale}:end`) -
        counters.get(`${model}:${scale}:start`),
      authorizationMapLoops: nodes
        .filter((node) => node["Relation Name"] === "measure_time_maps")
        .reduce((sum, node) => sum + (node["Actual Loops"] ?? 0), 0),
      indexes: [...new Set(nodes.map((node) => node["Index Name"]).filter(Boolean))],
    });
  }
}

for (const scale of [1044, 3000]) {
  const before = summaries.find((item) => item.model === "before" && item.scale === scale);
  const after = summaries.find((item) => item.model === "after" && item.scale === scale);
  assert.equal(before.rows, scale);
  assert.equal(after.rows, scale);
  assert.ok(before.helperCalls >= scale, `Legacy helper was not row-correlated at ${scale}`);
  assert.equal(after.helperCalls, 0, `Set policy called legacy capability helper at ${scale}`);
  assert.ok(after.authorizationMapLoops <= 2, `Authorized-map relation repeated at ${scale}`);
  assert.ok(after.sharedHitBlocks < before.sharedHitBlocks, `Shared hits did not improve at ${scale}`);
  assert.ok(after.executionMs < before.executionMs, `Execution did not improve at ${scale}`);
  assert.ok(
    after.indexes.some((name) => [
      "measure_time_map_entries_organization_map_play_idx",
      "measure_time_map_entries_map_id_play_index_key",
      "measure_time_map_entries_map_id_idx",
    ].includes(name)),
    `Expected entry index absent at ${scale}`,
  );
}

for (const summary of summaries) {
  console.log(`MEASURE_ENTRY_RLS_PLAN|${JSON.stringify(summary)}`);
}
console.log(output.split(/\r?\n/u).filter((line) =>
  line.startsWith("MEASURE_ENTRY_RLS|PASS|") ||
  line.startsWith("HELPER_SCOPE|") ||
  line.startsWith("POLICY_HASH|"),
).join("\n"));

function flattenPlan(root) {
  const nodes = [];
  const visit = (node) => {
    nodes.push(node);
    for (const child of node.Plans ?? []) visit(child);
  };
  visit(root);
  return nodes;
}

function runIsolatedPsql(input, dbContainer, database) {
  const result = spawnSync("docker", [
    "exec", "-i", dbContainer, "psql", "-X", "-q", "-At",
    "-v", "ON_ERROR_STOP=1", "-U", "supabase_admin", "-d", database,
    "-f", "-",
  ], { encoding: "utf8", input, maxBuffer: 16 * 1024 * 1024, windowsHide: true });
  if (result.error || result.status !== 0) {
    throw new Error(result.error?.message || `${result.stderr}\n${result.stdout}`);
  }
  return result.stdout;
}
