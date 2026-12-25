import { policySql, securedHelper } from "./lib/schema-contract.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";

const root = process.cwd();
import { disposableDatabase } from "./lib/disposable-target.mjs";
const { container } = disposableDatabase();
const actors = [
  ["member", "cd000001-0000-4000-8000-000000000003", 25],
  ["admin", "cd000001-0000-4000-8000-000000000002", 25],
  ["owner", "cd000001-0000-4000-8000-000000000001", 25],
];
const sampleCount = 7;
const maximumMedianMs = 20;
const maximumSelectiveMedianMs = 15;

const harness = read("supabase/tests/pieces_rls_regression_harness.sql");
const reader = securedHelper("current_user_readable_pieces");
assert.match(reader, /participant_ensembles as materialized[\s\S]*participant_readable_pieces as materialized/u);
assert.match(reader, /'manage'[\s\S]*'piece:'/u);
assert.match(policySql("Phase 6.5F read Organization repertoire", "public.pieces"), /current_user_readable_pieces/u);
assert.doesNotMatch(harness, /(?:postgresql|postgres):\/\/|supabase\.co|\bcommit\b/iu);

const harnessOutput = runPsql(harness, "supabase_admin");
for (const marker of [
  "catalog_hardening_write_policies_and_no_cycle",
  "all_synthetic_actor_exact_identifier_sets",
  "purpose_built_authorization_matrix_exact_ids",
  "foreign_and_null_identifiers_denied",
  "piece_visibility_independent_of_narrower_file_visibility",
  "member_write_behavior_unchanged",
  "owner_and_admin_write_behavior_unchanged",
  "residue_rollback",
]) {
  assert.ok(
    harnessOutput.includes(`PIECES_RLS|PASS|${marker}`),
    `Missing SQL regression marker ${marker}\n${harnessOutput}`,
  );
}

const seedShape = JSON.parse(query(`
  select pg_catalog.json_build_object(
    'pieces', (select count(*) from public.pieces),
    'ensemblePieces', (select count(*) from public.ensemble_pieces),
    'activeActors', (select count(*) from public.organization_memberships where status = 'active')
  )::text;
`));
assert.equal(seedShape.pieces, 25, "Synthetic seed no longer has exactly 25 Pieces");
assert.equal(seedShape.ensemblePieces, 25, "Synthetic seed no longer has exactly 25 Ensemble Pieces");
assert.ok(seedShape.activeActors >= 20, `Synthetic seed has only ${seedShape.activeActors} active actors`);

const results = [];
for (const [label, userId, expectedRows] of actors) {
  assertAuthenticatedProbe(userId);
  const legacy = benchmark({ label, mode: "legacy", userId });
  const current = benchmark({ label, mode: "current", userId });
  assert.equal(legacy.rows, expectedRows, `${label} legacy row count changed`);
  assert.equal(current.rows, expectedRows, `${label} current row count changed`);
  assert.ok(
    current.medianMs <= maximumMedianMs,
    diagnostic(`${label} current median exceeded ${maximumMedianMs} ms`, current),
  );
  assertStructuralPlan(label, current.plan);
  if (label === "member") {
    assert.ok(
      current.medianMs < legacy.medianMs * 0.5,
      diagnostic("Member Piece policy did not improve by at least 2x", current),
    );
  }
  results.push({ current, label, legacy });
}

const memberId = actors[0][1];
const memberOverviewLegacy = benchmark({
  label: "member_visible_overview",
  mode: "legacy",
  predicate: "and is_visible = true",
  orderBy: "order by title, id",
  userId: memberId,
});
const memberOverviewCurrent = benchmark({
  label: "member_visible_overview",
  mode: "current",
  predicate: "and is_visible = true",
  orderBy: "order by title, id",
  userId: memberId,
});
assert.equal(memberOverviewLegacy.rows, 25);
assert.equal(memberOverviewCurrent.rows, 25);
assert.ok(
  memberOverviewCurrent.medianMs <= maximumMedianMs,
  diagnostic("Member overview median exceeded the listing budget", memberOverviewCurrent),
);
assertStructuralPlan("member_visible_overview", memberOverviewCurrent.plan);

const detailSlug = query(`
  select slug from public.pieces

  order by id limit 1;
`);
assert.match(detailSlug, /^exercise-\d+$/u);
const memberDetailLegacy = benchmark({
  label: "member_slug_detail",
  mode: "legacy",
  predicate: `and slug = '${detailSlug}' and is_visible = true`,
  userId: memberId,
});
const memberDetailCurrent = benchmark({
  label: "member_slug_detail",
  mode: "current",
  predicate: `and slug = '${detailSlug}' and is_visible = true`,
  userId: memberId,
});
assert.equal(memberDetailLegacy.rows, 1);
assert.equal(memberDetailCurrent.rows, 1);
assert.ok(
  memberDetailCurrent.medianMs <= maximumSelectiveMedianMs,
  diagnostic(
    `Selective current median exceeded ${maximumSelectiveMedianMs} ms`,
    memberDetailCurrent,
  ),
);
assertStructuralPlan("member_slug_detail", memberDetailCurrent.plan);

for (const result of results) {
  printComparison(result.label, result.legacy, result.current);
}
printComparison(
  "member_visible_overview",
  memberOverviewLegacy,
  memberOverviewCurrent,
);
printComparison("member_slug_detail", memberDetailLegacy, memberDetailCurrent);
console.log(
  `Piece RLS checks passed (${sampleCount} measured warm-cache samples per plan).`,
);

function benchmark({ label, mode, orderBy = "", predicate = "", userId }) {
  const samples = [];
  let planDocument;
  for (let index = 0; index <= sampleCount; index += 1) {
    planDocument = explain({ mode, orderBy, predicate, userId });
    if (index > 0) samples.push(Number(planDocument[0]["Execution Time"]));
  }
  const plan = planDocument[0].Plan;
  const sorted = [...samples].sort((left, right) => left - right);
  return {
    buffers: {
      hit: plan["Shared Hit Blocks"] ?? 0,
      read: plan["Shared Read Blocks"] ?? 0,
    },
    label,
    medianMs: sorted[Math.floor(sorted.length / 2)],
    mode,
    plan,
    rows: plan["Actual Rows"],
    samples,
    shape: plan["Node Type"],
  };
}

function explain({ mode, orderBy, predicate, userId }) {
  const legacyPolicy = mode === "legacy"
    ? `
      drop policy "Phase 6.5F read Organization repertoire"
      on public.pieces;
      create policy "Phase 6.5F read Organization repertoire"
      on public.pieces for select to authenticated
      using (private.can_read_piece(id));
    `
    : "";
  const output = query(`
    begin;
    ${legacyPolicy}
    select pg_catalog.set_config(
      'request.jwt.claims',
      pg_catalog.json_build_object(
        'sub', '${userId}',
        'role', 'authenticated'
      )::text,
      true
    ) \\gset
    set local role authenticated;
    explain (analyze, buffers, verbose, format json)
    select id from public.pieces
    where true ${predicate}
    ${orderBy};
    rollback;
  `);
  return JSON.parse(output);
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

function assertStructuralPlan(label, plan) {
  const serialized = JSON.stringify(plan);
  const helperScans = collectPlans(plan).filter((node) =>
    node["Node Type"] === "Function Scan" &&
    node["Function Name"] === "current_user_readable_pieces"
  );
  assert.equal(
    helperScans.length,
    1,
    diagnostic(`${label} plan lacks exactly one Piece set-helper scan`, { plan }),
  );
  assert.equal(
    helperScans[0]["Actual Loops"],
    1,
    diagnostic(`${label} Piece set helper is not statement-scoped`, { plan }),
  );
  assert.equal(
    helperScans[0]["Parent Relationship"],
    "InitPlan",
    diagnostic(`${label} Piece set helper is not a statement-scoped InitPlan`, { plan }),
  );
  assert.equal(
    helperScans[0]["Actual Rows"],
    1,
    diagnostic(`${label} Piece scope helper did not return one key set`, { plan }),
  );
  assert.match(serialized, /InitPlan/u, diagnostic(`${label} has no InitPlan`, { plan }));
  assert.doesNotMatch(
    serialized,
    /can_read_piece/u,
    diagnostic(`${label} plan restored the correlated Piece helper`, { plan }),
  );
}

function collectPlans(plan) {
  return [
    plan,
    ...(plan.Plans ?? []).flatMap((child) => collectPlans(child)),
  ];
}

function printComparison(label, legacy, current) {
  const improvement = legacy.medianMs / current.medianMs;
  console.log([
    "PIECES_RLS_BENCH",
    label,
    `rows=${current.rows}`,
    `legacy_median_ms=${legacy.medianMs.toFixed(3)}`,
    `current_median_ms=${current.medianMs.toFixed(3)}`,
    `relative=${improvement.toFixed(2)}x`,
    `legacy_buffers_hit=${legacy.buffers.hit}`,
    `current_buffers_hit=${current.buffers.hit}`,
    `buffers_read=${legacy.buffers.read}/${current.buffers.read}`,
    `shape=${legacy.shape}->${current.shape}`,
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
    (result.stderr || result.stdout || "Piece RLS SQL command failed").trim(),
  );
  return result.stdout;
}

function read(relativePath) {
  return readFileSync(path.join(root, relativePath), "utf8");
}
