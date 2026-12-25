import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";
const choir = "00000000-0000-0000-0000-000000000001";

// Local-only, metadata-only audit. The default run stays small enough for
// routine manual use; pass --scales=5000 or --scales=20000 explicitly for the
// bounded high-scale cases documented in the RLS performance checklist.
const root = process.cwd();
import { disposableDatabase } from "./lib/disposable-target.mjs";
const { container } = disposableDatabase();
const defaultScales = [100, 1_000];
const scales = parseScales(process.argv.slice(2));
const skipBaseline = process.argv.includes("--skip-baseline");
const printFullJson = process.argv.includes("--full-json");
const policyVariant = parseStringOption(process.argv.slice(2), "--policy=", "current");
const queryFilter = parseStringListOption(process.argv.slice(2), "--queries=");
const distributionFilter = parseStringListOption(process.argv.slice(2), "--distributions=");
const printPlans = process.argv.includes("--print-plans");
const assertEquivalence = process.argv.includes("--assert-equivalence");
const assertCiBudgets = process.argv.includes("--assert-ci-budgets");
const extendedMatrix = process.argv.includes("--extended-matrix");
const samplesPerPlan = 7;
const databasePrefix = `storage_scale_audit_${process.pid}`;
const templateDatabase = `${databasePrefix}_template`;
const databaseNamePattern = /^storage_scale_audit_[0-9]+_(?:template|case_[a-z0-9_]+)$/u;
const expectedMigrationVersions = readdirSync(path.join(root, "supabase", "migrations"))
  .filter((filename) => filename.endsWith(".sql"))
  .map((filename) => filename.split("_", 1)[0])
  .sort();
const expectedMigrationTip = expectedMigrationVersions.at(-1);
const ciDistributions = [
  "broad_member_mixed",
  "manager_mixed",
  "narrow_member",
  "unrelated_global",
];
const ciQueries = [
  "broad_limit_50",
  "exact_authorized_begin",
  "exact_unauthorized_existing",
  "helper_only",
];
const helperName = "private.current_storage_read_scopes()";

assert.match(container, /^supabase_db_[A-Za-z0-9_.-]+$/u, "Refusing an unexpected database container name");
assert.match(expectedMigrationTip ?? "", /^20\d{10,12}$/u, "Repository migration tip is invalid");
assert.ok(scales.length > 0, "At least one scale is required");
assert.ok(scales.every((scale) => scale >= 100 && scale <= 20_000), "Scales must be between 100 and 20,000");
if (assertCiBudgets) {
  assert.equal(policyVariant, "current", "CI budgets apply only to the deployed Storage policy");
  assert.deepEqual(scales, [100], "CI budgets require exactly the deterministic 100-row scale");
  assert.deepEqual(
    [...(distributionFilter ?? [])].sort(),
    ciDistributions,
    "CI budgets require the complete four-distribution matrix",
  );
  assert.deepEqual(
    [...(queryFilter ?? [])].sort(),
    ciQueries,
    "CI budgets require the complete four-query matrix",
  );
}
assert.equal(policyVariant, "current", "Only the installed Storage policy is supported");

const baselineCounts = readCounts("postgres");
const helperSource = query("postgres", `
  select function_row.prosrc
  from pg_catalog.pg_proc as function_row
  where function_row.oid = '${helperName}'::pg_catalog.regprocedure;
`).trim();
assert.doesNotMatch(helperSource, /storage\.objects/u, "Helper unexpectedly reads storage.objects");

const results = [];
let templateCreated = false;
let caseDatabase = null;

try {
  assertDatabaseAbsent(templateDatabase);
  createEmptyDatabase(templateDatabase);
  templateCreated = true;
  cloneDatabase("postgres", templateDatabase);
  assert.deepEqual(readCounts(templateDatabase), baselineCounts, "Disposable template row counts differ from the local baseline");
  const templateMigrationVersions = JSON.parse(query(templateDatabase, `
    select coalesce(pg_catalog.json_agg(version order by version), '[]'::json)::text
    from supabase_migrations.schema_migrations;
  `).trim());
  assert.deepEqual(
    templateMigrationVersions,
    expectedMigrationVersions,
    `Disposable template migration ledger does not match repository tip ${expectedMigrationTip}`,
  );
  console.log(`STORAGE_SCALE|BASELINE_COUNTS|${JSON.stringify(baselineCounts)}`);

  if (!skipBaseline) {
    await runCase({
      actor: {
        label: "baseline_member",
        userId: "cd000001-0000-4000-8000-000000000003",
      },
      distribution: "baseline",
      fixtureSql: baselineFixtureSql(),
      organizationId: "00000000-0000-0000-0000-000000000001",
      scale: baselineCounts["storage.objects"],
    });
    await runCase({
      actor: {
        label: "baseline_admin",
        userId: "cd000001-0000-4000-8000-000000000002",
      },
      distribution: "baseline",
      fixtureSql: baselineFixtureSql(),
      organizationId: "00000000-0000-0000-0000-000000000001",
      scale: baselineCounts["storage.objects"],
    });
  }

  for (const scale of scales) {
    const mixed = mixedFixture(scale);
    for (const actor of mixed.actors) {
      const distribution = actor.label === "manager" ? "manager_mixed" : "broad_member_mixed";
      if (distributionFilter && !distributionFilter.has(distribution)) continue;
      await runCase({
        ...mixed,
        actor,
        distribution,
        scale,
      });
    }

    const narrow = narrowFixture(scale);
    if (!distributionFilter || distributionFilter.has("narrow_member")) {
      await runCase({ ...narrow, actor: narrow.actors[0], distribution: "narrow_member", scale });
    }

    const unrelated = unrelatedFixture(scale);
    if (!distributionFilter || distributionFilter.has("unrelated_global")) {
      await runCase({
        ...unrelated,
        actor: unrelated.actors[0],
        distribution: "unrelated_global",
        scale,
      });
    }
  }

  if (assertCiBudgets) assertContinuousIntegrationBudgets(results);
  printSummary(results);
  if (printFullJson) console.log(`STORAGE_SCALE|RESULTS_JSON|${JSON.stringify(results)}`);
  console.log(`Storage-object scale audit completed (${samplesPerPlan} warm samples per query).`);
} finally {
  if (caseDatabase) dropDatabase(caseDatabase);
  if (templateCreated) dropDatabase(templateDatabase);
  const residue = query("postgres", `
    select pg_catalog.count(*)
    from pg_catalog.pg_database
    where datname like '${databasePrefix.replaceAll("'", "''")}%';
  `).trim();
  assert.equal(residue, "0", "Disposable scale-audit database residue remains");
}

async function runCase({ actor, distribution, fixtureSql, organizationId, scale, unauthorizedKey }) {
  const suffix = `${distribution}_${scale}_${actor.label}`.replaceAll(/[^a-z0-9_]/gu, "_");
  caseDatabase = `${databasePrefix}_case_${suffix}`;
  assert.match(caseDatabase, databaseNamePattern);
  assertDatabaseAbsent(caseDatabase);
  createDatabaseFromTemplate(caseDatabase, templateDatabase);

  try {
    if (fixtureSql) query(caseDatabase, fixtureSql, "supabase_admin");
    const currentVisibleKeys = assertEquivalence
      ? readVisibleKeys(caseDatabase, actor.userId)
      : null;

    analyzeHelperTables(caseDatabase);
    assertAuthenticatedProbe(caseDatabase, actor.userId);

    if (assertEquivalence) {
      assert.deepEqual(
        readVisibleKeys(caseDatabase, actor.userId),
        currentVisibleKeys,
        `${distribution}/${scale}/${actor.label} changed the exact visible key set`,
      );

      if (distribution === "narrow_member" || distribution === "unrelated_global") {
        assert.equal(currentVisibleKeys.filter(([bucket]) => bucket === "choir-files").length, 10,
          "The actor can only see the ten files in their ensemble");
      }
      console.log(
        `STORAGE_SCALE|EQUIVALENCE_PASS|${distribution}|${scale}|${actor.label}|keys=${currentVisibleKeys.length}`,
      );
    }

    const counts = readCounts(caseDatabase);
    const discovered = discoverActorKeys(caseDatabase, actor.userId, organizationId);
    assert.ok(discovered.visibleCount > 0, `${distribution}/${scale}/${actor.label} has no readable Storage fixture`);
    const tokens = readScopeMetrics(caseDatabase, actor.userId);
    const caseUnauthorizedKey = unauthorizedKey ?? discovered.unauthorizedExisting;
    assert.ok(caseUnauthorizedKey, `${distribution}/${scale}/${actor.label} lacks an existing unauthorized key`);

    const caseMetadata = {
      actor: actor.label,
      distribution,
      organizationId,
      readableObjects: discovered.visibleCount,
      scale,
      tokenBytes: tokens.tokenBytes,
      tokenCount: tokens.tokenCount,
    };
    console.log(`STORAGE_SCALE|CASE|${JSON.stringify({ ...caseMetadata, fixtureCounts: counts })}`);

    const queries = queryMatrix({
      actor,
      discovered,
      organizationId,
      unauthorizedKey: caseUnauthorizedKey,
    }).filter((shape) => !queryFilter || queryFilter.has(shape.name));
    assert.ok(
      queries.length > 0 || queryFilter?.has("helper_expanded_diagnostic"),
      "The query filter selected no benchmark shapes",
    );
    for (const shape of queries) {
      const result = benchmarkQuery(caseDatabase, actor.userId, shape);
      const record = { ...caseMetadata, ...result, query: shape.name };
      results.push(record);
      printBenchmark(record);
    }

    if (!queryFilter || queryFilter.has("helper_expanded_diagnostic")) {
      const expandedSource = query(caseDatabase, `
        select function_row.prosrc
        from pg_catalog.pg_proc as function_row
        where function_row.oid = '${helperName}'::pg_catalog.regprocedure;
      `).trim();
      const expanded = benchmarkQuery(caseDatabase, actor.userId, {
        name: "helper_expanded_diagnostic",
        role: "postgres",
        sql: expandedSource,
      });
      const expandedRecord = {
        ...caseMetadata,
        ...expanded,
        query: "helper_expanded_diagnostic",
      };
      results.push(expandedRecord);
      printBenchmark(expandedRecord);
    }
  } finally {
    dropDatabase(caseDatabase);
    const droppedDatabase = caseDatabase;
    caseDatabase = null;
    assertDatabaseAbsent(droppedDatabase);
    assert.deepEqual(
      readCounts(templateDatabase),
      baselineCounts,
      `Baseline counts drifted after ${distribution}/${scale}/${actor.label}`,
    );
    console.log(`STORAGE_SCALE|CLEANUP_PASS|${distribution}|${scale}|${actor.label}`);
  }
}

function printBenchmark(record) {
  console.log([
    "STORAGE_SCALE", "BENCH", record.distribution, record.scale, record.actor, record.query,
    `readable=${record.readableObjects}`,
    `tokens=${record.tokenCount}`,
    `bytes=${record.tokenBytes}`,
    `rows=${record.rows}`,
    `cold_plan_ms=${record.coldPlanningMs}`,
    `cold_exec_ms=${record.coldExecutionMs}`,
    `warm_plan_ms=${record.warmPlanningMedianMs}`,
    `warm_exec_ms=${record.warmExecutionMedianMs}`,
    `warm_min_ms=${record.warmExecutionMinMs}`,
    `warm_max_ms=${record.warmExecutionMaxMs}`,
    `shared_hits=${record.sharedHits}`,
    `shared_reads=${record.sharedReads}`,
    `local_hits=${record.localHits}`,
    `temp_reads=${record.tempReads}`,
    `temp_writes=${record.tempWrites}`,
    `helper_rows=${record.helperRows}`,
    `helper_loops=${record.helperLoops}`,
    `sort_kb=${record.maxSortMemoryKb}`,
    `hash_kb=${record.maxHashMemoryKb}`,
    `hash_batches=${record.hashBatches}`,
    `indexes=${record.indexNames.join(",") || "none"}`,
  ].join("|"));
}

function printSummary(records) {
  const cases = new Map();
  for (const record of records) {
    const key = `${record.distribution}|${record.scale}|${record.actor}`;
    if (!cases.has(key)) cases.set(key, []);
    cases.get(key).push(record);
  }

  for (const caseRecords of cases.values()) {
    const first = caseRecords[0];
    const byName = new Map(caseRecords.map((record) => [record.query, record]));
    const authorized = caseRecords.filter((record) => record.query.startsWith("exact_authorized_"));
    const maxAuthorized = authorized.reduce((maximum, record) =>
      !maximum || record.warmExecutionMedianMs > maximum.warmExecutionMedianMs ? record : maximum
    , null);
    const fields = {
      actor: first.actor,
      broadMs: byName.get("broad_limit_50")?.warmExecutionMedianMs,
      bucketMs: byName.get("bucket_limit_50")?.warmExecutionMedianMs,
      bytes: first.tokenBytes,
      coldExactMs: maxAuthorized?.coldExecutionMs,
      concertMs: byName.get("concert_exact")?.warmExecutionMedianMs,
      distribution: first.distribution,
      exactMaxMs: maxAuthorized?.warmExecutionMedianMs,
      exactSharedHits: maxAuthorized?.sharedHits,
      helperMs: byName.get("helper_only")?.warmExecutionMedianMs,
      helperSharedHits: byName.get("helper_expanded_diagnostic")?.sharedHits,
      prefixMultipleMs: byName.get("sdk_prefix_multiple")?.warmExecutionMedianMs,
      prefixOneMs: byName.get("sdk_prefix_one")?.warmExecutionMedianMs,
      readable: first.readableObjects,
      scale: first.scale,
      tempReads: Math.max(...caseRecords.map((record) => record.tempReads)),
      tempWrites: Math.max(...caseRecords.map((record) => record.tempWrites)),
      tokens: first.tokenCount,
      unauthorizedExistingMs: byName.get("exact_unauthorized_existing")?.warmExecutionMedianMs,
      unauthorizedForeignMs: byName.get("exact_unauthorized_foreign")?.warmExecutionMedianMs,
      unauthorizedNonexistentMs: byName.get("exact_unauthorized_nonexistent")?.warmExecutionMedianMs,
      brandingMs: byName.get("branding_exact")?.warmExecutionMedianMs,
    };
    console.log(`STORAGE_SCALE|SUMMARY|${JSON.stringify(fields)}`);
  }
}

function assertContinuousIntegrationBudgets(records) {
  assert.equal(records.length, 16, "CI must benchmark all 16 Storage scale records");
  for (const record of records) {
    assert.ok(
      record.warmExecutionMedianMs <= 20,
      `${record.distribution}/${record.actor}/${record.query} exceeded the 20 ms CI median budget`,
    );
    assert.equal(
      record.tempReads,
      0,
      `${record.distribution}/${record.actor}/${record.query} read temporary blocks`,
    );
    assert.equal(
      record.tempWrites,
      0,
      `${record.distribution}/${record.actor}/${record.query} wrote temporary blocks`,
    );
    assert.ok(
      record.helperLoops <= 1,
      `${record.distribution}/${record.actor}/${record.query} evaluated the Storage helper per row`,
    );
  }
  const maximumMedianMs = Math.max(...records.map((record) => record.warmExecutionMedianMs));
  console.log(
    `STORAGE_SCALE|CI_BUDGET_PASS|records=${records.length}|maximum_warm_median_ms=${maximumMedianMs}`,
  );
}

function queryMatrix({ actor, discovered, organizationId, unauthorizedKey }) {
  const authorized = [
    ["exact_authorized_begin", discovered.begin],
    ["exact_authorized_middle", discovered.middle],
    ["exact_authorized_end", discovered.end],
  ].filter(([, key]) => key);
  const queries = [
    {
      name: "helper_only",
      sql: `select scopes from ${helperName}`,

    },

    ...authorized.map(([name, key]) => ({ name, sql: exactSql(key) })),
    { name: "exact_unauthorized_existing", sql: exactSql(unauthorizedKey) },
    {
      name: "exact_unauthorized_foreign",
      sql: exactSql(discovered.foreignKey ?? unauthorizedKey),
    },
    {
      name: "exact_unauthorized_nonexistent",
      sql: exactSql(["choir-files", `${organizationId}/pieces/00000000-0000-0000-0000-000000000000/files/00000000-0000-0000-0000-000000000000/nonexistent.pdf`]),
    },
    {
      name: "sdk_prefix_one",
      sql: `select * from storage.search(${literal(discovered.onePrefix)}, ${literal(discovered.choirBucket)}, 50, ${discovered.oneLevel}, 0, '', 'name', 'asc')`,
    },
    {
      name: "sdk_prefix_multiple",
      sql: `select * from storage.search(${literal(`${organizationId}/pieces/`)}, 'choir-files', 50, 3, 0, '', 'name', 'asc')`,
    },
    {
      name: "sdk_prefix_one_bypass",
      role: "postgres",
      sql: `select * from storage.search(${literal(discovered.onePrefix)}, ${literal(discovered.choirBucket)}, 50, ${discovered.oneLevel}, 0, '', 'name', 'asc')`,
    },
    {
      name: "sdk_prefix_multiple_bypass",
      role: "postgres",
      sql: `select * from storage.search(${literal(`${organizationId}/pieces/`)}, 'choir-files', 50, 3, 0, '', 'name', 'asc')`,
    },
    {
      name: "broad_limit_50",
      sql: "select id, bucket_id, name from storage.objects limit 50",
    },
    {
      name: "bucket_limit_50",
      sql: "select id, bucket_id, name from storage.objects where bucket_id = 'choir-files' limit 50",
    },
  ];

  if (policyVariant === "current") {
    for (const requestedSize of [1, 10, 50, 100, 500]) {
      const keys = discovered.choirBatchKeys.slice(0, requestedSize);
      if (keys.length !== requestedSize) continue;
      queries.push({
        name: `sign_many_${requestedSize}`,
        operation: "storage.object.sign_many",
        sql: batchExactSql(keys),
      });
    }
    queries.push({
      name: "direct_no_operation",
      operation: null,
      sql: exactSql(discovered.begin),
    });
  }

  if (extendedMatrix) {
    if (discovered.pdf) {
      queries.push({ name: "exact_pdf", sql: exactSql(discovered.pdf) });
    }
    if (discovered.musicxml) {
      queries.push({ name: "exact_musicxml", sql: exactSql(discovered.musicxml) });
    }
    queries.push(
      {
        name: "sdk_prefix_page_2",
        sql: `select * from storage.search(${literal(`${organizationId}/pieces/`)}, 'choir-files', 50, 3, 50, '', 'name', 'asc')`,
      },
      {
        name: "sdk_prefix_multiple_desc",
        sql: `select * from storage.search(${literal(`${organizationId}/pieces/`)}, 'choir-files', 50, 3, 0, '', 'name', 'desc')`,
      },
      {
        name: "broad_page_2",
        sql: "select id, bucket_id, name from storage.objects order by name, id limit 50 offset 50",
      },
      {
        name: "bucket_page_2",
        sql: "select id, bucket_id, name from storage.objects where bucket_id = 'choir-files' order by name, id limit 50 offset 50",
      },
      {
        name: "mutation_piece_file_insert",
        role: "postgres",
        sql: `insert into public.piece_files (
          id, piece_id, file_type, title, storage_path
        )
        select probe.file_id, piece.id, 'pdf',
          'Storage index mutation probe',
          ${literal(organizationId)} || '/pieces/' || piece.id::text ||
          '/files/' || probe.file_id::text || '/' || probe.file_id::text ||
          '-index-probe.pdf'
        from public.pieces as piece
        cross join lateral (
          select gen_random_uuid() as file_id
        ) as probe

        order by piece.id
        limit 1`,
      },
    );
  }

  if (discovered.concert) {
    queries.push({ name: "concert_exact", sql: exactSql(discovered.concert) });
  }
  if (discovered.branding) {
    queries.push({ name: "branding_exact", sql: exactSql(discovered.branding) });
  }
  if (actor.label.includes("manager") || actor.label.includes("admin")) {
    assert.ok(discovered.branding, `${actor.label} lacks a readable branding key`);
  }
  return queries;
}

function benchmarkQuery(database, userId, shape) {
  const role = shape.role ?? "authenticated";
  const isListShape = shape.name.startsWith("sdk_prefix") ||
    shape.name.startsWith("broad_") || shape.name.startsWith("bucket_");
  const inferredOperation = isListShape ? "storage.object.list" : "storage.object.sign";
  const requestedOperation = Object.hasOwn(shape, "operation")
    ? shape.operation
    : inferredOperation;
  const operationStatement = requestedOperation ? `set local storage.operation = '${requestedOperation}';` : "";

  const replicationStatement = shape.name.startsWith("mutation_")
    ? "set local session_replication_role = replica;"
    : "";
  const explainStatements = Array.from({ length: samplesPerPlan + 1 }, (_, index) => `
    select 'STORAGE_SCALE_PLAN_${index}';
    explain (analyze, buffers, verbose, format json)
    ${shape.sql};
  `).join("\n");
  const roleStatement = role === "authenticated" ? "set local role authenticated;" : "set local role postgres;";
  const output = query(database, `
    begin;
    set local statement_timeout = '180s';
    set local lock_timeout = '5s';
    set local row_security = on;
    select pg_catalog.set_config(
      'request.jwt.claims',
      pg_catalog.json_build_object('sub', '${userId}', 'role', 'authenticated')::text,
      true
    ) \\gset
    ${roleStatement}
    ${operationStatement}
    ${replicationStatement}
    ${explainStatements}
    rollback;
  `);
  const documents = output
    .split(/^STORAGE_SCALE_PLAN_\d+$/gmu)
    .map((value) => value.trim())
    .filter(Boolean)
    .map((value) => JSON.parse(value));
  assert.equal(documents.length, samplesPerPlan + 1, `${shape.name} returned an unexpected plan count`);

  const cold = planMetrics(documents[0]);
  const warm = documents.slice(1).map(planMetrics);
  const orderedByExecution = [...warm].sort((left, right) => left.executionMs - right.executionMs);
  const median = orderedByExecution[Math.floor(orderedByExecution.length / 2)];
  if (printPlans) {
    const medianIndex = warm.findIndex((sample) => sample === median);
    const planNodes = collectPlans(documents[medianIndex + 1][0].Plan);
    console.log(`STORAGE_SCALE|TEMP_NODES|${shape.name}|${JSON.stringify(planNodes
      .filter((plan) => Number(plan["Temp Read Blocks"] ?? 0) > 0 || Number(plan["Temp Written Blocks"] ?? 0) > 0)
      .map((plan) => ({
        cte: plan["CTE Name"],
        loops: plan["Actual Loops"],
        node: plan["Node Type"],
        rows: plan["Actual Rows"],
        subplan: plan["Subplan Name"],
        tempReads: plan["Temp Read Blocks"],
        tempWrites: plan["Temp Written Blocks"],
        timeMs: plan["Actual Total Time"],
      })))}`);
    console.log(`STORAGE_SCALE|CTE_NODES|${shape.name}|${JSON.stringify(planNodes
      .filter((plan) => String(plan["Subplan Name"] ?? "").startsWith("CTE "))
      .map((plan) => ({
        name: plan["Subplan Name"],
        node: plan["Node Type"],
        rows: plan["Actual Rows"],
        sharedHits: plan["Shared Hit Blocks"],
        timeMs: plan["Actual Total Time"],
      })))}`);
    console.log(`STORAGE_SCALE|PLAN|${shape.name}|${JSON.stringify(documents[medianIndex + 1])}`);
  }
  const warmExecution = warm.map((sample) => sample.executionMs);
  const warmPlanning = warm.map((sample) => sample.planningMs);
  return {
    coldExecutionMs: cold.executionMs,
    coldPlanningMs: cold.planningMs,
    hashBatches: median.hashBatches,
    helperLoops: median.helperLoops,
    helperRows: median.helperRows,
    indexNames: median.indexNames,
    localHits: median.localHits,
    maxHashMemoryKb: median.maxHashMemoryKb,
    maxSortMemoryKb: median.maxSortMemoryKb,
    rows: median.rows,
    sequentialRelations: median.sequentialRelations,
    sharedHits: median.sharedHits,
    sharedReads: median.sharedReads,
    tempReads: median.tempReads,
    tempWrites: median.tempWrites,
    warmExecutionMaxMs: Math.max(...warmExecution),
    warmExecutionMedianMs: median.executionMs,
    warmExecutionMinMs: Math.min(...warmExecution),
    warmPlanningMaxMs: Math.max(...warmPlanning),
    warmPlanningMedianMs: medianOf(warmPlanning),
    warmPlanningMinMs: Math.min(...warmPlanning),
  };
}

function planMetrics(document) {
  const rootPlan = document[0].Plan;
  const plans = collectPlans(rootPlan);
  const helperScans = plans.filter((plan) =>
    plan["Node Type"] === "Function Scan" &&
    ["current_user_readable_storage_objects", "current_storage_read_scopes"].includes(
      plan["Function Name"],
    )
  );
  return {
    executionMs: Number(document[0]["Execution Time"]),
    hashBatches: Math.max(0, ...plans.map((plan) => Number(plan["Hash Batches"] ?? 0))),
    helperLoops: helperScans.reduce((total, plan) => total + Number(plan["Actual Loops"] ?? 0), 0),
    helperRows: helperScans.reduce((total, plan) => total + Number(plan["Actual Rows"] ?? 0), 0),
    indexNames: [...new Set(plans.map((plan) => plan["Index Name"]).filter(Boolean))].sort(),
    localHits: Number(rootPlan["Local Hit Blocks"] ?? 0),
    maxHashMemoryKb: Math.max(0, ...plans.map((plan) => Number(plan["Peak Memory Usage"] ?? 0))),
    maxSortMemoryKb: Math.max(0, ...plans.map((plan) => Number(plan["Sort Space Used"] ?? 0))),
    planningMs: Number(document[0]["Planning Time"]),
    rows: Number(rootPlan["Actual Rows"] ?? 0),
    sequentialRelations: [...new Set(plans
      .filter((plan) => plan["Node Type"] === "Seq Scan")
      .map((plan) => `${plan.Schema ?? ""}.${plan["Relation Name"] ?? ""}`))].sort(),
    sharedHits: Number(rootPlan["Shared Hit Blocks"] ?? 0),
    sharedReads: Number(rootPlan["Shared Read Blocks"] ?? 0),
    tempReads: Number(rootPlan["Temp Read Blocks"] ?? 0),
    tempWrites: Number(rootPlan["Temp Written Blocks"] ?? 0),
  };
}

function discoverActorKeys(database, userId, organizationId) {
  const output = query(database, `
    begin;
    set local row_security = on;
    select pg_catalog.set_config(
      'request.jwt.claims',
      pg_catalog.json_build_object('sub', '${userId}', 'role', 'authenticated')::text,
      true
    ) \\gset
    set local role authenticated;
    set local storage.operation = 'storage.object.sign';
    create temporary table scale_visible_objects on commit drop as
      select object_row.bucket_id, object_row.name
      from storage.objects as object_row;
    reset role;
    with ordered as materialized (
      select visible.bucket_id, visible.name,
        pg_catalog.row_number() over (order by visible.bucket_id, visible.name) as ordinal,
        pg_catalog.count(*) over () as total
      from scale_visible_objects as visible
    ), choir as materialized (
      select ordered.bucket_id, ordered.name,
        pg_catalog.array_length(pg_catalog.string_to_array(ordered.name, '/'), 1) as level
      from ordered
      where ordered.bucket_id = 'choir-files'
      order by ordered.name
      limit 1
    )
    select pg_catalog.json_build_object(
      'visibleCount', (select pg_catalog.count(*) from ordered),
      'begin', (select pg_catalog.json_build_array(bucket_id, name) from ordered order by ordinal limit 1),
      'middle', (select pg_catalog.json_build_array(bucket_id, name) from ordered where ordinal = ((total + 1) / 2) limit 1),
      'end', (select pg_catalog.json_build_array(bucket_id, name) from ordered order by ordinal desc limit 1),
      'concert', (select pg_catalog.json_build_array(bucket_id, name) from ordered where bucket_id = 'concert-recordings' order by name limit 1),
      'branding', (select pg_catalog.json_build_array(bucket_id, name) from ordered where bucket_id = 'organization-branding' order by name limit 1),
      'pdf', (
        select pg_catalog.json_build_array(object_row.bucket_id, object_row.name)
        from scale_visible_objects as visible
        join storage.objects as object_row
          on object_row.bucket_id = visible.bucket_id
         and object_row.name = visible.name
        where object_row.bucket_id = 'choir-files'
          and object_row.metadata ->> 'mimetype' = 'application/pdf'
        order by object_row.name
        limit 1
      ),
      'musicxml', (
        select pg_catalog.json_build_array(object_row.bucket_id, object_row.name)
        from scale_visible_objects as visible
        join storage.objects as object_row
          on object_row.bucket_id = visible.bucket_id
         and object_row.name = visible.name
        where object_row.bucket_id = 'choir-files'
          and object_row.metadata ->> 'mimetype' in (
            'application/vnd.recordare.musicxml+xml',
            'application/vnd.recordare.musicxml',
            'application/musicxml+xml', 'application/xml', 'text/xml'
          )
        order by object_row.name
        limit 1
      ),
      'choirBatchKeys', (
        select coalesce(
          pg_catalog.json_agg(
            pg_catalog.json_build_array(batch.bucket_id, batch.name)
            order by batch.ordinal
          ),
          '[]'::json
        )
        from (
          select ordered.bucket_id, ordered.name, ordered.ordinal
          from ordered
          where ordered.bucket_id = 'choir-files'
          order by ordered.ordinal
          limit 500
        ) as batch
      ),
      'choirBucket', (select bucket_id from choir),
      'onePrefix', (select pg_catalog.regexp_replace(name, '[^/]+$', '') from choir),
      'oneLevel', (select level from choir),
      'unauthorizedExisting', (
        select pg_catalog.json_build_array(object_row.bucket_id, object_row.name)
        from storage.objects as object_row
        where not exists (
          select 1 from scale_visible_objects as visible
          where visible.bucket_id = object_row.bucket_id and visible.name = object_row.name
        )
        order by (object_row.name like '${organizationId}/%') desc, object_row.bucket_id, object_row.name
        limit 1
      ),
      'foreignKey', (
        select pg_catalog.json_build_array(object_row.bucket_id, object_row.name)
        from storage.objects as object_row
        where not exists (
          select 1 from scale_visible_objects as visible
          where visible.bucket_id = object_row.bucket_id and visible.name = object_row.name
        )
          and object_row.name not like '${organizationId}/%'
          and object_row.name not like 'organization/${organizationId}/%'
        order by object_row.bucket_id, object_row.name
        limit 1
      )
    )::text;
    rollback;
  `).trim();
  const result = JSON.parse(output);
  assert.ok(result.choirBucket && result.onePrefix && result.oneLevel, "Actor has no choir-files prefix fixture");
  return result;
}

function readScopeMetrics(database, userId) {
  const output = query(database, `
    begin;
    set local row_security = on;
    select pg_catalog.set_config(
      'request.jwt.claims',
      pg_catalog.json_build_object('sub', '${userId}', 'role', 'authenticated')::text,
      true
    ) \\gset
    set local role authenticated;

      select pg_catalog.json_build_object(
        'tokenCount',
          pg_catalog.jsonb_array_length(readable.scopes -> 'memberships')
          + pg_catalog.jsonb_array_length(readable.scopes -> 'participants'),
        'tokenBytes', pg_catalog.pg_column_size(readable.scopes)
      )::text
      from ${helperName} as readable;

    rollback;
  `).trim();
  return JSON.parse(output);
}

function readVisibleKeys(database, userId, storageOperation = null) {
  const effectiveOperation = storageOperation ?? "storage.object.sign";
  const operationStatement = effectiveOperation
    ? `set local storage.operation = '${effectiveOperation}';`
    : "";
  const output = query(database, `
    begin;
    set local row_security = on;
    select pg_catalog.set_config(
      'request.jwt.claims',
      pg_catalog.json_build_object('sub', '${userId}', 'role', 'authenticated')::text,
      true
    ) \\gset
    set local role authenticated;
    ${operationStatement}
    select coalesce(
      pg_catalog.json_agg(
        pg_catalog.json_build_array(object_row.bucket_id, object_row.name)
        order by object_row.bucket_id, object_row.name
      ),
      '[]'::json
    )::text
    from storage.objects as object_row;
    rollback;
  `).trim();
  return JSON.parse(output);
}

function assertAuthenticatedProbe(database, userId) {
  const output = query(database, `
    begin;
    set local row_security = on;
    select pg_catalog.set_config(
      'request.jwt.claims',
      pg_catalog.json_build_object('sub', '${userId}', 'role', 'authenticated')::text,
      true
    ) \\gset
    set local role authenticated;
    select pg_catalog.json_build_object(
      'currentUser', current_user,
      'authUid', auth.uid(),
      'rowSecurity', pg_catalog.current_setting('row_security'),
      'bypassRls', (select rolbypassrls from pg_catalog.pg_roles where rolname = current_user)
    )::text;
    rollback;
  `).trim();
  assert.deepEqual(JSON.parse(output), {
    authUid: userId,
    bypassRls: false,
    currentUser: "authenticated",
    rowSecurity: "on",
  });
}

function baselineFixtureSql() {
  return `
    begin;
    select pg_catalog.set_config(
      'request.jwt.claims',
      pg_catalog.json_build_object(
        'sub', 'cd000001-0000-4000-8000-000000000003', 'role', 'authenticated'
      )::text,
      true
    ) \\gset
    set local role authenticated;
    create temporary table scale_baseline_pdf on commit drop as
      select file.storage_path
      from public.piece_files as file
      join private.current_user_readable_piece_files() as readable

        on readable.piece_file_id = file.id
      where file.file_type = 'pdf'
      order by file.storage_path
      limit 1;
    reset role;
    update storage.objects as object_row
    set metadata = pg_catalog.jsonb_build_object('mimetype', 'application/pdf')
    from scale_baseline_pdf as file
    where object_row.bucket_id = 'choir-files'
      and object_row.name = file.storage_path;
    insert into storage.objects (bucket_id, name, metadata)
    values (
      'organization-branding',
      'organization/00000000-0000-0000-0000-000000000001/scale-baseline.png',
      '{"mimetype":"image/png"}'
    ), (
      'choir-files',
      'a0000000-0000-4000-8000-000000000009/pieces/a9000000-0000-4000-8000-000000000001/files/a9100000-0000-4000-8000-000000000001/a9100000-0000-4000-8000-000000000001-foreign.pdf',
      '{"mimetype":"application/pdf"}'
    );
    commit;
  `;
}

function mixedFixture(scale) {
  const audienceFiles = Math.floor(scale * 0.70);
  const mixerFiles = Math.floor(scale * 0.05);
  const learningFiles = Math.floor(scale * 0.10);
  const concertFiles = Math.floor(scale * 0.10);
  const references = scale - audienceFiles - mixerFiles - learningFiles - concertFiles;
  const audiencePieces = Math.ceil(audienceFiles / 3);
  const orphanCount = Math.max(1, Math.floor(scale * 0.02));
  const pendingCount = Math.max(1, Math.floor(scale * 0.02));
  const org = choir;
  const foreignOrg = "a0000000-0000-4000-8000-000000000009";
  const broadUser = "a1000000-0000-4000-8000-000000000001";
  const managerUser = "a1000000-0000-4000-8000-000000000002";
  const ensemble = "a3000000-0000-4000-8000-000000000001";
  const voice = "a3100000-0000-4000-8000-000000000001";
  const project = "a8000000-0000-4000-8000-000000000001";
  return {
    actors: [
      { label: "broad_member", userId: broadUser },
      { label: "manager", userId: managerUser },
    ],
    organizationId: org,
    fixtureSql: `
      begin;
      set local statement_timeout = '180s';
      set local session_replication_role = replica;
      create function pg_temp.scale_uuid(scope text, ordinal bigint)
      returns uuid language sql immutable set search_path = ''
      as $$ select pg_catalog.md5(scope || ':' || ordinal::text)::uuid $$;

      create temporary table excluded_files on commit drop as select id from public.piece_files;
      create temporary table excluded_refs on commit drop as select id from public.piece_reference_recordings;
      create temporary table excluded_resources on commit drop as select id from public.learning_resources;
      create temporary table excluded_recordings on commit drop as select id from public.recordings;

      insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
        ('${broadUser}', 'storage-scale-broad@example.invalid', '{}', '{}', now(), now()),
        ('${managerUser}', 'storage-scale-manager@example.invalid', '{}', '{}', now(), now());
      insert into public.organization_memberships (
        id, user_id, email_normalized, display_name, role, status,
        onboarding_method, account_setup_status, guest_can_view_sheet_music, approved_at
      ) values
        ('a2000000-0000-4000-8000-000000000001', '${broadUser}', 'storage-scale-broad@example.invalid', 'Broad', 'member', 'active', 'admin_created', 'ready', false, now()),
        ('a2000000-0000-4000-8000-000000000002', '${managerUser}', 'storage-scale-manager@example.invalid', 'Manager', 'owner', 'active', 'admin_created', 'ready', false, now());
      insert into public.ensembles (id, name, short_name, status)
      values ('${ensemble}', 'Scale Ensemble', 'Scale', 'active');
      insert into public.voice_groups (id, ensemble_id, name, short_name, sort_order, is_active)
      values ('${voice}', '${ensemble}', 'Scale Voice', 'SV', 10, true);
      insert into public.ensemble_memberships (
        id, organization_membership_id, ensemble_id, voice_group_id
      ) values (
        'a3200000-0000-4000-8000-000000000001',
        'a2000000-0000-4000-8000-000000000001', '${ensemble}', '${voice}'
      );

      insert into public.pieces (id, title, slug, status, is_visible)
      select pg_temp.scale_uuid('main-audience-piece', n), 'Audience ' || n,
        'audience-' || n, 'ready', true
      from pg_catalog.generate_series(1, ${audiencePieces}) as generated(n);
      insert into public.pieces (id, title, slug, status, is_visible)
      select pg_temp.scale_uuid('main-mixer-piece', n), 'Mixer ' || n,
        'mixer-' || n, 'ready', true
      from pg_catalog.generate_series(1, ${mixerFiles}) as generated(n);
      insert into public.pieces (id, title, slug, status, is_visible)
      select pg_temp.scale_uuid('main-reference-piece', n), 'Reference ' || n,
        'reference-' || n, 'ready', true
      from pg_catalog.generate_series(1, ${references}) as generated(n);

      insert into public.ensemble_pieces (id, ensemble_id, piece_id, status, sort_order)
      select pg_temp.scale_uuid('main-audience-association', n), '${ensemble}',
        pg_temp.scale_uuid('main-audience-piece', n), 'active', n
      from pg_catalog.generate_series(1, ${audiencePieces}) as generated(n);
      insert into public.ensemble_pieces (id, ensemble_id, piece_id, status, sort_order)
      select pg_temp.scale_uuid('main-mixer-association', n), '${ensemble}',
        pg_temp.scale_uuid('main-mixer-piece', n), 'active', ${audiencePieces} + n
      from pg_catalog.generate_series(1, ${mixerFiles}) as generated(n);
      insert into public.ensemble_pieces (id, ensemble_id, piece_id, status, sort_order)
      select pg_temp.scale_uuid('main-reference-association', n), '${ensemble}',
        pg_temp.scale_uuid('main-reference-piece', n), 'active', ${audiencePieces + mixerFiles} + n
      from pg_catalog.generate_series(1, ${references}) as generated(n);

      insert into public.piece_files (
        id, piece_id, file_type, title, storage_path, is_sheet_music
      )
      select file_id, piece_id, file_type, 'Audience file ' || n,
        '${org}/pieces/' || piece_id || '/files/' || file_id || '/' || file_id || '-scale.' || extension,
        file_type in ('pdf', 'musicxml')
      from (
        select n, pg_temp.scale_uuid('main-audience-file', n) as file_id,
          pg_temp.scale_uuid('main-audience-piece', ((n - 1) / 3) + 1) as piece_id,
          case
            when n % 20 < 13 then 'pdf'
            when n % 20 < 16 then 'audio'
            when n % 20 < 18 then 'musicxml'
            when n % 20 = 18 then 'text'
            else 'other'
          end as file_type,
          case
            when n % 20 < 13 then 'pdf'
            when n % 20 < 16 then 'mp3'
            when n % 20 < 18 then 'musicxml'
            when n % 20 = 18 then 'txt'
            else 'bin'
          end as extension
        from pg_catalog.generate_series(1, ${audienceFiles}) as generated(n)
      ) as files;
      insert into public.ensemble_piece_file_audiences (
        id, ensemble_id, ensemble_piece_id, piece_id, piece_file_id, audience_scope
      )
      select pg_temp.scale_uuid('main-audience', n), '${ensemble}',
        pg_temp.scale_uuid('main-audience-association', ((n - 1) / 3) + 1),
        pg_temp.scale_uuid('main-audience-piece', ((n - 1) / 3) + 1),
        pg_temp.scale_uuid('main-audience-file', n),
        case when n % 10 = 0 then 'selected' else 'all' end
      from pg_catalog.generate_series(1, ${audienceFiles}) as generated(n);
      insert into public.ensemble_piece_file_voice_groups (
        ensemble_id, audience_id, voice_group_id
      )
      select '${ensemble}', pg_temp.scale_uuid('main-audience', n), '${voice}'
      from pg_catalog.generate_series(10, ${audienceFiles}, 10) as generated(n);

      insert into public.piece_files (
        id, piece_id, file_type, title, storage_path, is_sheet_music
      )
      select file_id, piece_id, 'audio', 'Mixer file ' || n,
        '${org}/pieces/' || piece_id || '/files/' || file_id || '/' || file_id || '-mixer.mp3', false
      from (
        select n, pg_temp.scale_uuid('main-mixer-file', n) as file_id,
          pg_temp.scale_uuid('main-mixer-piece', n) as piece_id
        from pg_catalog.generate_series(1, ${mixerFiles}) as generated(n)
      ) as files;
      insert into public.playback_sets (
        id, piece_id, ensemble_id, mode, name,
        synchronization_status, idempotency_key, import_fingerprint, created_by
      )
      select pg_temp.scale_uuid('main-playback-set', n),
        pg_temp.scale_uuid('main-mixer-piece', n), '${ensemble}', 'mixer_ready',
        'Mixer set ' || n, 'duration_validated', pg_temp.scale_uuid('main-idempotency', n),
        pg_catalog.repeat(pg_catalog.substr(pg_catalog.md5('main-fingerprint:' || n), 1, 1), 64), '${managerUser}'
      from pg_catalog.generate_series(1, ${mixerFiles}) as generated(n);
      insert into public.playback_tracks (
        id, piece_id, ensemble_id, playback_set_id, piece_file_id,
        role, voice_group_id, duration_seconds, original_filename, position
      )
      select pg_temp.scale_uuid('main-playback-track', n),
        pg_temp.scale_uuid('main-mixer-piece', n), '${ensemble}',
        pg_temp.scale_uuid('main-playback-set', n), pg_temp.scale_uuid('main-mixer-file', n),
        'accompaniment', null, 120, 'mixer-' || n || '.mp3', 0
      from pg_catalog.generate_series(1, ${mixerFiles}) as generated(n);

      insert into public.piece_reference_recordings (
        id, piece_id, title, recording_type, storage_path, is_published
      )
      select reference_id, piece_id, 'Reference ' || n, 'audio',
        '${org}/pieces/' || piece_id || '/reference-recordings/' || reference_id || '/' || reference_id || '-reference.mp3', true
      from (
        select n, pg_temp.scale_uuid('main-reference', n) as reference_id,
          pg_temp.scale_uuid('main-reference-piece', n) as piece_id
        from pg_catalog.generate_series(1, ${references}) as generated(n)
      ) as reference_rows;

      insert into public.learning_resources (
        id, title, slug, category, resource_type,
        file_path, musicxml_file_path, audio_file_path, is_visible
      )
      select resource_id, 'Learning ' || n, 'learning-' || n, 'Scale',
        case when n % 3 = 1 then 'pdf' else 'musicxml_exercise' end,
        case when n % 3 = 1 then '${org}/learning-resources/' || resource_id || '/pdf/' || resource_id || '-learning.pdf' end,
        case when n % 3 = 2 then '${org}/learning-resources/' || resource_id || '/musicxml/' || resource_id || '-learning.musicxml' end,
        case when n % 3 = 0 then '${org}/learning-resources/' || resource_id || '/audio/' || resource_id || '-learning.mp3' end,
        true
      from (
        select n, pg_temp.scale_uuid('main-learning', n) as resource_id
        from pg_catalog.generate_series(1, ${learningFiles}) as generated(n)
      ) as resources;

      insert into public.projects (id, title, slug, is_published)
      values ('${project}', 'Scale Concert', 'scale-concert', true);
      insert into public.project_ensembles (id, project_id, ensemble_id)
      values ('a8100000-0000-4000-8000-000000000001', '${project}', '${ensemble}');
      insert into public.recordings (
        id, project_id, piece_id, title, recording_type, storage_path, is_published
      )
      select recording_id, '${project}', null, 'Concert ' || n, 'audio',
        '${org}/concert-recordings/' || recording_id || '/' || recording_id || '-concert.mp3', true
      from (
        select n, pg_temp.scale_uuid('main-concert', n) as recording_id
        from pg_catalog.generate_series(1, ${concertFiles}) as generated(n)
      ) as recordings;

      insert into storage.objects (id, bucket_id, name, metadata)
      select pg_temp.scale_uuid('main-object-piece-file', row_number() over (order by file.id)),
        'choir-files', file.storage_path,
        pg_catalog.jsonb_build_object('mimetype', case file.file_type
          when 'pdf' then 'application/pdf' when 'audio' then 'audio/mpeg'
          when 'musicxml' then 'application/vnd.recordare.musicxml+xml'
          when 'text' then 'text/plain' else 'application/octet-stream' end)
      from public.piece_files as file where file.id not in (select id from excluded_files);
      insert into storage.objects (id, bucket_id, name, metadata)
      select pg_temp.scale_uuid('main-object-reference', n), 'choir-files', reference.storage_path,
        '{"mimetype":"audio/mpeg"}'
      from (
        select reference.*, row_number() over (order by reference.id) as n
        from public.piece_reference_recordings as reference where reference.id not in (select id from excluded_refs)
      ) as reference;
      insert into storage.objects (id, bucket_id, name, metadata)
      select pg_temp.scale_uuid('main-object-learning', n), 'choir-files', object_name,
        pg_catalog.jsonb_build_object('mimetype', mime_type)
      from (
        select row_number() over (order by resource.id) as n,
          coalesce(resource.file_path, resource.musicxml_file_path, resource.audio_file_path) as object_name,
          case when resource.file_path is not null then 'application/pdf'
            when resource.musicxml_file_path is not null then 'application/vnd.recordare.musicxml+xml'
            else 'audio/mpeg' end as mime_type
        from public.learning_resources as resource where resource.id not in (select id from excluded_resources)
      ) as learning;
      insert into storage.objects (id, bucket_id, name, metadata)
      select pg_temp.scale_uuid('main-object-concert', n), 'concert-recordings', recording.storage_path,
        '{"mimetype":"audio/mpeg"}'
      from (
        select recording.*, row_number() over (order by recording.id) as n
        from public.recordings as recording where recording.id not in (select id from excluded_recordings)
      ) as recording;

      insert into private.storage_object_bindings (
        bucket_id, object_name, resource_kind, resource_id,
        reservation_token, reserved_by, state, expires_at, finalized_at, object_size_bytes
      )
      select 'choir-files', file.storage_path, 'piece_file', file.id,
        pg_temp.scale_uuid('main-reservation-piece-file', row_number() over (order by file.id)),
        '${managerUser}', 'finalized', now() + interval '1 day', now(), 1
      from public.piece_files as file where file.id not in (select id from excluded_files);
      insert into private.storage_object_bindings (
        bucket_id, object_name, resource_kind, resource_id,
        reservation_token, reserved_by, state, expires_at, finalized_at, object_size_bytes
      )
      select 'choir-files', reference.storage_path, 'piece_reference_recording', reference.id,
        pg_temp.scale_uuid('main-reservation-reference', row_number() over (order by reference.id)),
        '${managerUser}', 'finalized', now() + interval '1 day', now(), 1
      from public.piece_reference_recordings as reference where reference.id not in (select id from excluded_refs);
      insert into private.storage_object_bindings (
        bucket_id, object_name, resource_kind, resource_id,
        reservation_token, reserved_by, state, expires_at, finalized_at, object_size_bytes
      )
      select 'choir-files', coalesce(resource.file_path, resource.musicxml_file_path, resource.audio_file_path),
        case when resource.file_path is not null then 'learning_resource_pdf'
          when resource.musicxml_file_path is not null then 'learning_resource_musicxml'
          else 'learning_resource_audio' end,
        resource.id, pg_temp.scale_uuid('main-reservation-learning', row_number() over (order by resource.id)),
        '${managerUser}', 'finalized', now() + interval '1 day', now(), 1
      from public.learning_resources as resource where resource.id not in (select id from excluded_resources);
      insert into private.storage_object_bindings (
        bucket_id, object_name, resource_kind, resource_id,
        reservation_token, reserved_by, state, expires_at, finalized_at, object_size_bytes
      )
      select 'concert-recordings', recording.storage_path, 'concert_recording', recording.id,
        pg_temp.scale_uuid('main-reservation-concert', row_number() over (order by recording.id)),
        '${managerUser}', 'finalized', now() + interval '1 day', now(), 1
      from public.recordings as recording where recording.id not in (select id from excluded_recordings);

      insert into storage.objects (id, bucket_id, name, metadata)
      select pg_temp.scale_uuid('main-object-orphan', n), 'choir-files', object_name,
        '{"mimetype":"application/pdf"}'
      from (
        select n, '${org}/pieces/' || pg_temp.scale_uuid('main-orphan-piece', n) || '/files/' ||
          pg_temp.scale_uuid('main-orphan-resource', n) || '/' || pg_temp.scale_uuid('main-orphan-resource', n) || '-orphan.pdf' as object_name
        from pg_catalog.generate_series(1, ${orphanCount}) as generated(n)
      ) as orphan;
      insert into private.storage_object_bindings (
        bucket_id, object_name, resource_kind, resource_id,
        reservation_token, reserved_by, state, expires_at, finalized_at, object_size_bytes
      )
      select 'choir-files', object_row.name, 'piece_file',
        pg_temp.scale_uuid('main-orphan-resource', n), pg_temp.scale_uuid('main-reservation-orphan', n),
        '${managerUser}', 'finalized', now() + interval '1 day', now(), 1
      from (
        select n, '${org}/pieces/' || pg_temp.scale_uuid('main-orphan-piece', n) || '/files/' ||
          pg_temp.scale_uuid('main-orphan-resource', n) || '/' || pg_temp.scale_uuid('main-orphan-resource', n) || '-orphan.pdf' as name
        from pg_catalog.generate_series(1, ${orphanCount}) as generated(n)
      ) as object_row;

      insert into storage.objects (id, bucket_id, name, metadata)
      select pg_temp.scale_uuid('main-object-pending', n), 'choir-files', object_name,
        '{"mimetype":"application/pdf"}'
      from (
        select n, '${org}/pieces/' || pg_temp.scale_uuid('main-pending-piece', n) || '/files/' ||
          pg_temp.scale_uuid('main-pending-resource', n) || '/' || pg_temp.scale_uuid('main-pending-resource', n) || '-pending.pdf' as object_name
        from pg_catalog.generate_series(1, ${pendingCount}) as generated(n)
      ) as pending;
      insert into private.storage_object_bindings (
        bucket_id, object_name, resource_kind, resource_id,
        reservation_token, reserved_by, state, expires_at
      )
      select 'choir-files', object_row.name, 'piece_file', null,
        pg_temp.scale_uuid('main-reservation-pending', n), '${managerUser}', 'reserved', now() + interval '1 day'
      from (
        select n, '${org}/pieces/' || pg_temp.scale_uuid('main-pending-piece', n) || '/files/' ||
          pg_temp.scale_uuid('main-pending-resource', n) || '/' || pg_temp.scale_uuid('main-pending-resource', n) || '-pending.pdf' as name
        from pg_catalog.generate_series(1, ${pendingCount}) as generated(n)
      ) as object_row;

      insert into storage.objects (bucket_id, name, metadata) values (
        'organization-branding', 'organization/${org}/scale-logo.png', '{"mimetype":"image/png"}'
      );

      insert into storage.objects (id, bucket_id, name, metadata) values (
        pg_temp.scale_uuid('main-foreign-object', 1), 'choir-files',
        '${foreignOrg}/pieces/a9000000-0000-4000-8000-000000000001/files/a9100000-0000-4000-8000-000000000001/a9100000-0000-4000-8000-000000000001-foreign.pdf',
        '{"mimetype":"application/pdf"}'
      );

      reset session_replication_role;
      commit;
    `,
  };
}

function narrowFixture(scale) {
  const org = choir;

  const user = "b1000000-0000-4000-8000-000000000001";
  const visibleEnsemble = "b3000000-0000-4000-8000-000000000001";
  const hiddenEnsemble = "b3000000-0000-4000-8000-000000000002";
  const readable = 10;
  const hidden = scale - readable;
  return {
    actors: [{ label: "narrow_member", userId: user }],
    organizationId: org,
    fixtureSql: basicPieceFixtureSql({
      actorUser: user,

      hidden,
      hiddenEnsemble,
      namespace: "narrow",
      org,
      readable,
      visibleEnsemble,
    }),
  };
}

function unrelatedFixture(scale) {
  const org = choir;

  const user = "d1000000-0000-4000-8000-000000000001";
  const visibleEnsemble = "d3000000-0000-4000-8000-000000000001";
  const hiddenEnsemble = "d3000000-0000-4000-8000-000000000009";
  return {
    actors: [{ label: "unrelated_global_member", userId: user }],
    organizationId: org,
    fixtureSql: basicPieceFixtureSql({
      actorUser: user,

      hidden: scale,
      hiddenEnsemble,
      namespace: "unrelated",
      org,
      readable: 10,
      visibleEnsemble,

    }),
  };
}

function basicPieceFixtureSql({
  actorUser,

  hidden,
  hiddenEnsemble,
  namespace,
  org,
  readable,
  visibleEnsemble,

}) {

  return `
    begin;
    set local statement_timeout = '180s';
    set local session_replication_role = replica;
    create function pg_temp.scale_uuid(scope text, ordinal bigint)
    returns uuid language sql immutable set search_path = ''
    as $$ select pg_catalog.md5(scope || ':' || ordinal::text)::uuid $$;
      create temporary table excluded_files on commit drop as select id from public.piece_files;
      create temporary table excluded_refs on commit drop as select id from public.piece_reference_recordings;
      create temporary table excluded_resources on commit drop as select id from public.learning_resources;
      create temporary table excluded_recordings on commit drop as select id from public.recordings;

    -- Only in this per-case clone. Whole-choir resources would otherwise
    -- contaminate a test whose only readable objects must be ensemble files.
    update public.learning_resources set is_visible = false
    where id in (select id from excluded_resources);

    insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values ('${actorUser}', 'storage-scale-${namespace}@example.invalid', '{}', '{}', now(), now());
    insert into public.organization_memberships (
      id, user_id, email_normalized, display_name, role, status,
      onboarding_method, account_setup_status, guest_can_view_sheet_music, approved_at
    ) values (
      pg_temp.scale_uuid('${namespace}-membership', 1), '${actorUser}',
      'storage-scale-${namespace}@example.invalid', 'Scale member', 'member', 'active',
      'admin_created', 'ready', false, now()
    );
    insert into public.ensembles (id, name, short_name, status) values
      ('${visibleEnsemble}', 'Visible scale ensemble', 'Visible', 'active'),
      ('${hiddenEnsemble}', 'Hidden scale ensemble', 'Hidden', 'active');
    insert into public.ensemble_memberships (
      id, organization_membership_id, ensemble_id, voice_group_id
    ) values (
      pg_temp.scale_uuid('${namespace}-ensemble-membership', 1),
      pg_temp.scale_uuid('${namespace}-membership', 1), '${visibleEnsemble}', null
    );

    insert into public.pieces (id, title, slug, status, is_visible)
    select pg_temp.scale_uuid('${namespace}-visible-piece', n), 'Visible ' || n,
      'visible-' || n, 'ready', true
    from pg_catalog.generate_series(1, ${readable}) as generated(n);
    insert into public.ensemble_pieces (id, ensemble_id, piece_id, status, sort_order)
    select pg_temp.scale_uuid('${namespace}-visible-association', n), '${visibleEnsemble}',
      pg_temp.scale_uuid('${namespace}-visible-piece', n), 'active', n
    from pg_catalog.generate_series(1, ${readable}) as generated(n);
    insert into public.piece_files (
      id, piece_id, file_type, title, storage_path, is_sheet_music
    )
    select file_id, piece_id, 'pdf', 'Visible file ' || n,
      '${org}/pieces/' || piece_id || '/files/' || file_id || '/' || file_id || '-visible.pdf', true
    from (
      select n, pg_temp.scale_uuid('${namespace}-visible-file', n) as file_id,
        pg_temp.scale_uuid('${namespace}-visible-piece', n) as piece_id
      from pg_catalog.generate_series(1, ${readable}) as generated(n)
    ) as files;
    insert into public.ensemble_piece_file_audiences (
      id, ensemble_id, ensemble_piece_id, piece_id, piece_file_id, audience_scope
    )
    select pg_temp.scale_uuid('${namespace}-visible-audience', n), '${visibleEnsemble}',
      pg_temp.scale_uuid('${namespace}-visible-association', n),
      pg_temp.scale_uuid('${namespace}-visible-piece', n),
      pg_temp.scale_uuid('${namespace}-visible-file', n), 'all'
    from pg_catalog.generate_series(1, ${readable}) as generated(n);

    insert into public.pieces (id, title, slug, status, is_visible)
    select pg_temp.scale_uuid('${namespace}-hidden-piece', n), 'Hidden ' || n,
      'hidden-' || n, 'ready', true
    from pg_catalog.generate_series(1, ${hidden}) as generated(n);
    insert into public.ensemble_pieces (id, ensemble_id, piece_id, status, sort_order)
    select pg_temp.scale_uuid('${namespace}-hidden-association', n), '${hiddenEnsemble}',
      pg_temp.scale_uuid('${namespace}-hidden-piece', n), 'active', n
    from pg_catalog.generate_series(1, ${hidden}) as generated(n);
    insert into public.piece_files (
      id, piece_id, file_type, title, storage_path, is_sheet_music
    )
    select file_id, piece_id, 'pdf', 'Hidden file ' || n,
      '${org}/pieces/' || piece_id || '/files/' || file_id || '/' || file_id || '-hidden.pdf', true
    from (
      select n, pg_temp.scale_uuid('${namespace}-hidden-file', n) as file_id,
        pg_temp.scale_uuid('${namespace}-hidden-piece', n) as piece_id
      from pg_catalog.generate_series(1, ${hidden}) as generated(n)
    ) as files;
    insert into public.ensemble_piece_file_audiences (
      id, ensemble_id, ensemble_piece_id, piece_id, piece_file_id, audience_scope
    )
    select pg_temp.scale_uuid('${namespace}-hidden-audience', n), '${hiddenEnsemble}',
      pg_temp.scale_uuid('${namespace}-hidden-association', n),
      pg_temp.scale_uuid('${namespace}-hidden-piece', n),
      pg_temp.scale_uuid('${namespace}-hidden-file', n), 'all'
    from pg_catalog.generate_series(1, ${hidden}) as generated(n);

    insert into storage.objects (id, bucket_id, name, metadata)
    select pg_temp.scale_uuid('${namespace}-object', row_number() over (order by file.id)),
      'choir-files', file.storage_path, '{"mimetype":"application/pdf"}'
    from public.piece_files as file
    where file.id not in (select id from excluded_files);
    insert into private.storage_object_bindings (
      bucket_id, object_name, resource_kind, resource_id,
      reservation_token, reserved_by, state, expires_at, finalized_at, object_size_bytes
    )
    select 'choir-files', file.storage_path, 'piece_file', file.id,
      pg_temp.scale_uuid('${namespace}-reservation', row_number() over (order by file.id)),
      '${actorUser}', 'finalized', now() + interval '1 day', now(), 1
    from public.piece_files as file
    where file.id not in (select id from excluded_files);
    reset session_replication_role;
    commit;
  `;
}

function analyzeHelperTables(database) {
  query(database, `
    analyze auth.users;
    analyze public.choir;
    analyze public.organization_memberships;
    analyze public.ensembles;
    analyze public.ensemble_memberships;
    analyze public.pieces;
    analyze public.ensemble_pieces;
    analyze public.piece_files;
    analyze public.ensemble_piece_file_audiences;
    analyze public.ensemble_piece_file_voice_groups;
    analyze public.playback_sets;
    analyze public.playback_tracks;
    analyze public.piece_reference_recordings;
    analyze public.learning_resources;
    analyze public.projects;
    analyze public.project_ensembles;
    analyze public.project_pieces;
    analyze public.recordings;
    analyze private.storage_object_bindings;
    analyze storage.objects;
    do \$block\$
    begin
      if pg_catalog.to_regclass(
        'private.experimental_storage_object_access_scopes'
      ) is not null then
        execute 'analyze private.experimental_storage_object_access_scopes';
      end if;
      if pg_catalog.to_regclass(
        'private.experimental_storage_authorization_scopes'
      ) is not null then
        execute 'analyze private.experimental_storage_authorization_scopes';
      end if;
    end
    \$block\$;
  `, "supabase_admin");
}

function readCounts(database) {
  const output = query(database, `
    select pg_catalog.json_object_agg(label, row_count order by label)::text
    from (
      select 'auth.users' as label, pg_catalog.count(*)::bigint as row_count from auth.users
      union all select 'private.storage_object_bindings', pg_catalog.count(*) from private.storage_object_bindings
      union all select 'public.ensemble_memberships', pg_catalog.count(*) from public.ensemble_memberships
      union all select 'public.ensemble_piece_file_audiences', pg_catalog.count(*) from public.ensemble_piece_file_audiences
      union all select 'public.ensemble_piece_file_voice_groups', pg_catalog.count(*) from public.ensemble_piece_file_voice_groups
      union all select 'public.ensemble_pieces', pg_catalog.count(*) from public.ensemble_pieces
      union all select 'public.ensembles', pg_catalog.count(*) from public.ensembles
      union all select 'public.learning_resources', pg_catalog.count(*) from public.learning_resources
      union all select 'public.organization_memberships', pg_catalog.count(*) from public.organization_memberships
      union all select 'public.choir', pg_catalog.count(*) from public.choir
      union all select 'public.piece_files', pg_catalog.count(*) from public.piece_files
      union all select 'public.piece_reference_recordings', pg_catalog.count(*) from public.piece_reference_recordings
      union all select 'public.pieces', pg_catalog.count(*) from public.pieces
      union all select 'public.playback_sets', pg_catalog.count(*) from public.playback_sets
      union all select 'public.playback_tracks', pg_catalog.count(*) from public.playback_tracks
      union all select 'public.project_ensembles', pg_catalog.count(*) from public.project_ensembles
      union all select 'public.project_pieces', pg_catalog.count(*) from public.project_pieces
      union all select 'public.projects', pg_catalog.count(*) from public.projects
      union all select 'public.recordings', pg_catalog.count(*) from public.recordings
      union all select 'storage.objects', pg_catalog.count(*) from storage.objects
    ) as counts;
  `).trim();
  return JSON.parse(output);
}

function exactSql([bucket, name]) {
  return `select id from storage.objects where bucket_id = ${literal(bucket)} and name = ${literal(name)}`;
}

function batchExactSql(keys) {
  const bucket = keys[0][0];
  assert.ok(keys.every(([candidateBucket]) => candidateBucket === bucket));
  const names = keys.map(([, name]) => literal(name)).join(",\n");
  return `
    select id
    from storage.objects
    where bucket_id = ${literal(bucket)}
      and name = any(array[${names}]::text[])
  `;
}

function literal(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

function collectPlans(plan) {
  return [plan, ...(plan.Plans ?? []).flatMap((child) => collectPlans(child))];
}

function medianOf(values) {
  const ordered = [...values].sort((left, right) => left - right);
  return ordered[Math.floor(ordered.length / 2)];
}

function parseScales(args) {
  const scaleArgument = args.find((argument) => argument.startsWith("--scales="));
  if (!scaleArgument) return defaultScales;
  return [...new Set(scaleArgument.slice("--scales=".length).split(",").map((value) => Number(value.trim())))];
}

function parseStringOption(args, prefix, fallback) {
  const argument = args.find((value) => value.startsWith(prefix));
  return argument ? argument.slice(prefix.length) : fallback;
}

function parseStringListOption(args, prefix) {
  const argument = args.find((value) => value.startsWith(prefix));
  if (!argument) return null;
  return new Set(argument.slice(prefix.length).split(",").map((value) => value.trim()).filter(Boolean));
}

function createEmptyDatabase(database) {
  assertSafeDatabaseName(database);
  runDocker(["createdb", "-U", "postgres", "-T", "template0", database]);
}

function createDatabaseFromTemplate(database, template) {
  assertSafeDatabaseName(database);
  assertSafeDatabaseName(template);
  query("postgres", `create database ${identifier(database)} template ${identifier(template)};`);
}

function cloneDatabase(source, target) {
  assert.equal(source, "postgres");
  assertSafeDatabaseName(target);
  const dump = runDocker([
    "pg_dump", "-U", "postgres", "-d", source, "--format=plain", "--no-comments",
    "--no-publications", "--no-subscriptions", "--exclude-extension=pg_cron", "--exclude-schema=cron",
  ], undefined, 512 * 1024 * 1024, null);
  runDocker(["psql", "-X", "-q", "-v", "ON_ERROR_STOP=1", "-U", "supabase_admin", "-d", target], dump.stdout, 512 * 1024 * 1024);
}

function dropDatabase(database) {
  assertSafeDatabaseName(database);
  query("postgres", `
    select pg_catalog.pg_terminate_backend(activity.pid)
    from pg_catalog.pg_stat_activity as activity
    where activity.datname = ${literal(database)}
      and activity.pid <> pg_catalog.pg_backend_pid();
    drop database if exists ${identifier(database)};
  `, "supabase_admin");
}

function assertDatabaseAbsent(database) {
  assertSafeDatabaseName(database);
  assert.equal(
    query("postgres", `select pg_catalog.count(*) from pg_catalog.pg_database where datname = ${literal(database)};`).trim(),
    "0",
    `Disposable database ${database} already exists`,
  );
}

function assertSafeDatabaseName(database) {
  assert.match(database, databaseNamePattern, `Unsafe disposable database name: ${database}`);
}

function identifier(value) {
  return `"${value.replaceAll('"', '""')}"`;
}

function query(database, sql, user = "postgres") {
  const result = runDocker(
    ["psql", "-X", "-q", "-v", "ON_ERROR_STOP=1", "-U", user, "-d", database, "-At"],
    sql,
    512 * 1024 * 1024,
  );
  return result.stdout.toString("utf8");
}

function runDocker(args, input, maxBuffer = 128 * 1024 * 1024, encoding = null) {
  const result = spawnSync("docker", ["exec", "-i", container, ...args], {
    cwd: root,
    encoding,
    input,
    maxBuffer,
    windowsHide: true,
  });
  assert.equal(
    result.status,
    0,
    (result.stderr?.toString("utf8") || result.stdout?.toString("utf8") || "Docker database command failed").trim(),
  );
  return result;
}
