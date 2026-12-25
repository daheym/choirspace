import { policySql, securedHelper } from "./lib/schema-contract.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";

const root = process.cwd();
import { disposableDatabase } from "./lib/disposable-target.mjs";
const { container } = disposableDatabase();
const memberId = "cd000001-0000-4000-8000-000000000003";
const managerId = "cd000001-0000-4000-8000-000000000001";
const sampleCount = 5;
const maximumMedianMs = 50;
const minimumImprovement = 2;

const harness = read("supabase/tests/public_rls_policy_regression_harness.sql");
for (const helper of [
  "current_user_management_access", "current_user_content_access",
  "current_user_readable_ensemble_pieces", "current_user_readable_projects",
  "current_user_authorized_pdf_piece_files", "current_user_manageable_rehearsals",
  "current_user_readable_rehearsals", "current_user_managed_active_practice_sections",
  "current_user_readable_rehearsal_practice_sections", "current_user_readable_practice_assignments",
  "current_user_readable_shared_practice_sections",
]) securedHelper(helper);
assert.match(policySql("Read authorized exact Storage objects", "storage.objects"),
  /storage\.allow_any_operation[\s\S]*can_read_storage_object_candidate/u);
assert.doesNotMatch(harness, /(?:postgresql|postgres):\/\/|supabase\.co/iu);
assert.doesNotMatch(harness, /^\s*commit\s*;/imu);
assert.match(harness, /^rollback;[\s\S]*PUBLIC_RLS\|PASS\|residue_rollback/mu);

const harnessStarted = performance.now();
const harnessOutput = runPsql(harness, "supabase_admin");
const harnessElapsedMs = performance.now() - harnessStarted;
const harnessMarkers = [
  "catalog_acl_owner_search_path_role_and_storage_exception",
  "all_seed_actor_exact_identifier_sets_21_tables",
  "rollback_guest_sheet_off_exact_ids",
  "rollback_guest_sheet_on_and_pdf_exclusion_exact_ids",
  "rollback_expired_guest_structural_denial_exact_ids",
  "selected_voice_and_archived_piece_exact_ids",
  "hidden_archived_selected_cross_ensemble_and_manager_inactive_exact_ids",
  "pdf_member_own_insert_returning_delete_and_other_user_denied",
  "pdf_active_sheet_guest_insert_denied",
  "manager_insert_and_seven_update_returning_smoke",
  "member_update_delete_and_insert_denied",
  "manager_seven_delete_returning_smoke",
  "residue_rollback",
];
for (const marker of harnessMarkers) {
  assert.ok(
    harnessOutput.includes(`PUBLIC_RLS|PASS|${marker}`),
    `Missing SQL regression marker ${marker}\n${harnessOutput}`,
  );
}
console.log(
  `PUBLIC_RLS_HARNESS|markers=${harnessMarkers.length}|elapsed_ms=${harnessElapsedMs.toFixed(0)}`,
);

const cases = [
  {
    actorId: memberId,
    actorLabel: "member",
    label: "concert_program_items",
    policyName: "Read authorized Concert programs",
    relation: "public.concert_program_items",
    selectSql: `select id from public.concert_program_items`,
    legacyUsing: `
      private.can_read_project(concert_id)
      and (
        item_type = 'break'
        or private.can_read_piece(piece_id)
      )
    `,
  },
  {
    actorId: memberId,
    actorLabel: "member",
    label: "ensemble_piece_file_audiences",
    policyName: "Read authorized Ensemble Piece-file audiences",
    relation: "public.ensemble_piece_file_audiences",
    selectSql: `select piece_file_id from public.ensemble_piece_file_audiences`,
    legacyUsing: `
      private.has_org_capability('content_management')
      or private.can_read_ensemble_piece_file(
        ensemble_id, piece_id, piece_file_id
      )
    `,
  },
  {
    actorId: memberId,
    actorLabel: "member",
    label: "ensemble_pieces",
    policyName: "Read authorized Ensemble repertoire",
    relation: "public.ensemble_pieces",
    selectSql: `select piece_id from public.ensemble_pieces`,
    legacyUsing: `
      private.can_read_ensemble_piece(ensemble_id, piece_id)
    `,
  },
  {
    actorId: memberId,
    actorLabel: "member",
    label: "project_pieces",
    policyName: "Phase 6.5F read associated Project programs",
    relation: "public.project_pieces",
    selectSql: `select piece_id from public.project_pieces`,
    legacyUsing: `
      private.can_read_project(project_id)
      and private.can_read_piece(piece_id)
    `,
  },
  {
    actorId: memberId,
    actorLabel: "member",
    label: "rehearsals",
    policyName: "Phase 6.5E read rehearsals",
    relation: "public.rehearsals",
    selectSql: `select id from public.rehearsals`,
    legacyUsing: `
      ensemble_id is not null
      and (
        private.can_manage_active_rehearsal_ensemble(ensemble_id)
        or private.can_read_rehearsal(id)
      )
    `,
  },
  {
    actorId: managerId,
    actorLabel: "manager",
    label: "rehearsal_attendance",
    policyName: "Phase 6.5E read rehearsal attendance",
    relation: "public.rehearsal_attendance",
    selectSql: `select id from public.rehearsal_attendance`,
    legacyUsing: `
      private.can_manage_rehearsal(rehearsal_id)
    `,
  },
];

assertSyntheticShape();
for (const actorId of new Set(cases.map((testCase) => testCase.actorId))) {
  assertAuthenticatedProbe(actorId);
}

for (const testCase of cases) {
  const legacy = benchmark(testCase, "legacy");
  const current = benchmark(testCase, "current");
  assert.equal(
    current.rows,
    legacy.rows,
    `${testCase.label} current and legacy visible row counts differ`,
  );
  assert.ok(
    current.rows > 0,
    `${testCase.label} performance probe is vacuous for ${testCase.actorLabel}`,
  );
  assert.ok(
    current.medianMs <= maximumMedianMs,
    diagnostic(`${testCase.label} current median exceeds ${maximumMedianMs} ms`, current),
  );
  assert.ok(
    legacy.medianMs / current.medianMs >= minimumImprovement,
    diagnostic(
      `${testCase.label} did not improve by at least ${minimumImprovement}x`,
      { current, legacy },
    ),
  );
  assertLegacyPlan(testCase, legacy.plan);
  assertSetBasedPlan(testCase, current.plan);
  printComparison(testCase, legacy, current);
}

console.log(`PUBLIC_RLS_POLICY_CHECK: PASS`);

function benchmark(testCase, mode) {
  const samples = [];
  let planDocument;
  for (let index = 0; index <= sampleCount; index += 1) {
    planDocument = explain(testCase, mode);
    if (index > 0) samples.push(Number(planDocument[0]["Execution Time"]));
  }
  const plan = planDocument[0].Plan;
  const sorted = [...samples].sort((left, right) => left - right);
  return {
    buffersHit: plan["Shared Hit Blocks"] ?? 0,
    medianMs: sorted[Math.floor(sorted.length / 2)],
    mode,
    plan,
    rows: plan["Actual Rows"],
    samples,
  };
}

function explain(testCase, mode) {
  const escapedPolicyName = testCase.policyName.replaceAll('"', '""');
  const legacyPolicy = mode === "legacy"
    ? `alter policy "${escapedPolicyName}" on ${testCase.relation} using (${testCase.legacyUsing});`
    : "";
  const output = query(`
    begin;
    ${legacyPolicy}
    select pg_catalog.set_config(
      'request.jwt.claims',
      pg_catalog.json_build_object(
        'sub', '${testCase.actorId}',
        'role', 'authenticated'
      )::text,
      true
    ) \\gset
    set local role authenticated;
    explain (analyze, buffers, verbose, format json)
    ${testCase.selectSql};
    rollback;
  `);
  return JSON.parse(output);
}

function assertSyntheticShape() {
  const shape = JSON.parse(query(`
    select pg_catalog.json_build_object(
      'concert_program_items', (
        select count(*) from public.concert_program_items

      ),
      'ensemble_piece_file_audiences', (
        select count(*) from public.ensemble_piece_file_audiences

      ),
      'ensemble_pieces', (
        select count(*) from public.ensemble_pieces

      ),
      'project_pieces', (
        select count(*) from public.project_pieces

      ),
      'rehearsals', (
        select count(*) from public.rehearsals

      ),
      'rehearsal_attendance', (
        select count(*) from public.rehearsal_attendance

      )
    )::text;
  `));
  for (const testCase of cases) {
    assert.ok(
      shape[testCase.label] >= 20,
      `Synthetic ${testCase.label} fixture has only ${shape[testCase.label]} rows`,
    );
  }
}

function assertAuthenticatedProbe(userId) {
  const identity = JSON.parse(query(`
    begin;
    select pg_catalog.set_config(
      'request.jwt.claims',
      pg_catalog.json_build_object(
        'sub', '${userId}',
        'role', 'authenticated'
      )::text,
      true
    ) \\gset
    set local role authenticated;
    select pg_catalog.json_build_object(
      'currentUser', current_user,
      'authUid', auth.uid(),
      'rowSecurity', current_setting('row_security')
    )::text;
    rollback;
  `));
  assert.deepEqual(identity, {
    authUid: userId,
    currentUser: "authenticated",
    rowSecurity: "on",
  }, "Performance probe would bypass RLS");
}

function assertLegacyPlan(testCase, plan) {
  assert.match(
    JSON.stringify(plan),
    /private\.can_(?:manage|read)_/u,
    diagnostic(`${testCase.label} legacy plan lacks its correlated helper`, { plan }),
  );
}

function assertSetBasedPlan(testCase, plan) {
  const serialized = JSON.stringify(plan);
  const helperScans = collectPlans(plan).filter((node) =>
    node["Node Type"] === "Function Scan" &&
    /^current_user_/u.test(node["Function Name"] ?? "")
  );
  assert.ok(
    helperScans.length > 0,
    diagnostic(`${testCase.label} current plan has no set-helper scan`, { plan }),
  );
  for (const helperScan of helperScans) {
    assert.ok(
      helperScan["Actual Loops"] <= 1,
      diagnostic(
        `${testCase.label} ${helperScan["Function Name"]} is row-correlated`,
        { plan },
      ),
    );
    assert.ok(
      ["InitPlan", "SubPlan"].includes(helperScan["Parent Relationship"]),
      diagnostic(
        `${testCase.label} ${helperScan["Function Name"]} is not an uncorrelated plan`,
        { plan },
      ),
    );
  }
  assert.doesNotMatch(
    serialized,
    /private\.can_(?:manage|read)_/u,
    diagnostic(`${testCase.label} current plan restored a correlated helper`, { plan }),
  );
}

function collectPlans(plan) {
  return [plan, ...(plan.Plans ?? []).flatMap((child) => collectPlans(child))];
}

function printComparison(testCase, legacy, current) {
  console.log([
    "PUBLIC_RLS_BENCH",
    testCase.label,
    `actor=${testCase.actorLabel}`,
    `rows=${current.rows}`,
    `legacy_median_ms=${legacy.medianMs.toFixed(3)}`,
    `current_median_ms=${current.medianMs.toFixed(3)}`,
    `relative=${(legacy.medianMs / current.medianMs).toFixed(2)}x`,
    `legacy_samples_ms=${legacy.samples.map((sample) => sample.toFixed(3)).join(",")}`,
    `current_samples_ms=${current.samples.map((sample) => sample.toFixed(3)).join(",")}`,
    `buffers_hit=${legacy.buffersHit}/${current.buffersHit}`,
  ].join("|"));
}

function diagnostic(message, result) {
  return `${message}\n${JSON.stringify(result, null, 2)}`;
}

function query(sql) {
  return runPsql(sql, "postgres").trim();
}

function runPsql(input, user) {
  const result = spawnSync("docker", [
    "exec", "-i", container, "psql", "-X", "-q", "-v", "ON_ERROR_STOP=1",
    "-U", user, "-d", "postgres", "-At",
  ], {
    cwd: root,
    encoding: "utf8",
    input,
    maxBuffer: 32 * 1024 * 1024,
    windowsHide: true,
  });
  assert.equal(
    result.status,
    0,
    (result.stderr || result.stdout || "Public RLS SQL command failed").trim(),
  );
  return result.stdout;
}

function read(relativePath) {
  return readFileSync(path.join(root, relativePath), "utf8");
}
