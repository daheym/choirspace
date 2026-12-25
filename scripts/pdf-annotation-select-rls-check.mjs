import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  assertLocalMigrationHistory,
  localDatabaseContainer,
  runLocalPsql,
} from "./local-database-check.mjs";

const container = localDatabaseContainer();
assertLocalMigrationHistory(container);

const fixture = readFileSync(
  "supabase/tests/personal_pdf_annotations_harness.sql",
  "utf8",
).split("select pg_catalog.set_config(", 1)[0];
const harness = readFileSync(
  "supabase/tests/pdf_annotation_select_rls_harness.sql",
  "utf8",
);
import { policySql } from "./lib/schema-contract.mjs";
assert.match(policySql("Read authorized layered PDF annotations", "public.pdf_annotations"),
  /FOR SELECT TO authenticated[\s\S]*case[\s\S]*public\.pdf_annotation_layers[\s\S]*private\.can_read_pdf_annotation_layer/iu);
const output = runLocalPsql(fixture + harness, container);

const passMarkers = output.match(/ANNOTATION_SELECT_RLS\|PASS\|/gu) ?? [];
assert.equal(passMarkers.length, 13, output);

const plans = new Map();
const planPattern = /PLAN_BEGIN\|(before|after)\|(155|1000)\r?\n([\s\S]*?)\r?\nPLAN_END/gu;
for (const match of output.matchAll(planPattern)) {
  const [, model, scale, json] = match;
  plans.set(`${model}:${scale}`, JSON.parse(json));
}
assert.equal(plans.size, 4, output);

const functionCounters = new Map();
const functionPattern = /FUNCTION_CALLS\|(before|after)\|(155|1000)\|(start|end)\|(\d+)/gu;
for (const [, model, scale, boundary, calls] of output.matchAll(functionPattern)) {
  functionCounters.set(`${model}:${scale}:${boundary}`, Number(calls));
}
assert.equal(functionCounters.size, 8, output);

const summaries = [];
for (const model of ["before", "after"]) {
  for (const scale of ["155", "1000"]) {
    const planDocument = plans.get(`${model}:${scale}`);
    assert.ok(Array.isArray(planDocument) && planDocument.length === 1);
    const statement = planDocument[0];
    const root = statement.Plan;
    const nodes = flattenPlan(root);
    const layerNodes = nodes.filter(
      (node) => node["Relation Name"] === "pdf_annotation_layers",
    );
    const startCalls = functionCounters.get(`${model}:${scale}:start`);
    const endCalls = functionCounters.get(`${model}:${scale}:end`);
    const helperCalls = endCalls - startCalls;
    summaries.push({
      model,
      scale: Number(scale),
      rows: root["Actual Rows"],
      planningMs: statement["Planning Time"],
      executionMs: statement["Execution Time"],
      sharedHitBlocks: root["Shared Hit Blocks"] ?? 0,
      sharedReadBlocks: root["Shared Read Blocks"] ?? 0,
      rowsRemovedByFilter: nodes.reduce(
        (sum, node) => sum + (node["Rows Removed by Filter"] ?? 0),
        0,
      ),
      sortMethods: nodes
        .filter((node) => node["Sort Method"])
        .map((node) => `${node["Sort Method"]}:${node["Sort Space Used"] ?? 0}${node["Sort Space Type"] ? ` ${node["Sort Space Type"]}` : ""}`),
      helperCalls,
      layerPlanLoops: layerNodes.reduce(
        (sum, node) => sum + (node["Actual Loops"] ?? 0),
        0,
      ),
      layerPlanNodeTypes: [...new Set(layerNodes.map((node) => node["Node Type"]))],
    });
  }
}

for (const scale of [155, 1000]) {
  const before = summaries.find(
    (summary) => summary.model === "before" && summary.scale === scale,
  );
  const after = summaries.find(
    (summary) => summary.model === "after" && summary.scale === scale,
  );
  assert.equal(before.rows, scale);
  assert.equal(after.rows, scale);
  assert.ok(
    before.helperCalls >= scale,
    `Legacy helper calls were not row-correlated at scale ${scale}: ${before.helperCalls}`,
  );
  assert.equal(
    after.helperCalls,
    0,
    `Set-based read unexpectedly called the volatile helper at scale ${scale}`,
  );
  assert.equal(
    after.layerPlanLoops,
    1,
    `Authorized layer relation was not evaluated once at scale ${scale}`,
  );
  assert.ok(
    after.sharedHitBlocks < before.sharedHitBlocks,
    `Set-based plan did not reduce shared hits at scale ${scale}`,
  );
  assert.ok(
    after.executionMs < before.executionMs,
    `Set-based plan did not improve execution time at scale ${scale}`,
  );
}

for (const summary of summaries) {
  console.log(`ANNOTATION_SELECT_RLS_PLAN|${JSON.stringify(summary)}`);
}
console.log(
  output
    .split(/\r?\n/u)
    .filter((line) =>
      line.startsWith("ANNOTATION_SELECT_RLS|PASS|")
      || line.startsWith("POLICY_HASH|")
      || line.startsWith("POLICY_HASH_PUBLIC|"),
    )
    .join("\n"),
);

function flattenPlan(root) {
  const nodes = [];
  const visit = (node) => {
    nodes.push(node);
    for (const child of node.Plans ?? []) visit(child);
  };
  visit(root);
  return nodes;
}
