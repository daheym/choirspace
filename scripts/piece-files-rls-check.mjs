import { baseline, policySql, securedHelper } from "./lib/schema-contract.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";

const root = process.cwd();
import { disposableDatabase } from "./lib/disposable-target.mjs";
const { container } = disposableDatabase();
const actors = [
  ["member", "cd000001-0000-4000-8000-000000000003", 42],
  ["admin", "cd000001-0000-4000-8000-000000000002", 77],
  ["owner", "cd000001-0000-4000-8000-000000000001", 77],
];
const sampleCount = 7;
const maximumMedianMs = 30;
const maximumSelectiveMedianMs = 15;

const harness = read("supabase/tests/piece_files_rls_regression_harness.sql");
const reader = securedHelper("current_user_readable_piece_files");
assert.match(reader, /mixer_visible_files[\s\S]*public\.playback_tracks[\s\S]*public\.playback_sets/u);
assert.match(policySql("Phase 6.5F read Ensemble-authorized Piece files", "public.piece_files"), /current_user_readable_piece_files/u);
assert.match(baseline, /REVOKE ALL ON FUNCTION private\.complete_practice_assignment\(.*\) FROM PUBLIC;/u);
assert.match(baseline, /GRANT EXECUTE ON FUNCTION private\.complete_practice_assignment\(.*\) TO authenticated;/u);
assert.doesNotMatch(harness, /(?:postgresql|postgres):\/\/|supabase\.co|\bcommit\b/iu);

const harnessOutput = runPsql(harness, "supabase_admin");
for (const marker of [
  "catalog_hardening_and_write_policies",
  "all_seed_actor_exact_identifier_sets",
  "guest_without_sheet_music_access_denied",
  "guest_with_sheet_music_access_exact_identifier_set",
  "expired_guest_denied",
  "unassigned_direct_ids_denied",
  "inactive_membership_denied",
  "missing_ensemble_membership_denied",
  "voice_group_change_exact_identifier_set",
  "member_write_behavior_unchanged",
  "owner_update_delete_behavior_unchanged",
  "residue_rollback",
]) {
  assert.ok(
    harnessOutput.includes(`PIECE_FILES_RLS|PASS|${marker}`),
    `Missing SQL regression marker ${marker}\n${harnessOutput}`,
  );
}

const seedShape = JSON.parse(query(`
  select pg_catalog.json_build_object(
    'files', (select count(*) from public.piece_files),
    'memberships', (select count(*) from public.organization_memberships),
    'activeActors', (select count(*) from public.organization_memberships where status = 'active'),
    'musicxmlFiles', (select count(*) from public.piece_files where file_type = 'musicxml')
  )::text;
`));
assert.ok(seedShape.files >= 75, `Synthetic seed has only ${seedShape.files} Piece files`);
assert.ok(seedShape.activeActors >= 20, `Synthetic seed has only ${seedShape.activeActors} active actors`);
assert.equal(seedShape.musicxmlFiles, 0, "The synthetic selective fixture expects an all-PDF baseline");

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
      diagnostic("Member policy did not improve by at least 2x", current),
    );
  }
  results.push({ current, label, legacy });
}

const memberId = actors[0][1];
const selectiveFileId = query(`
  begin;
  set local role authenticated;
  set local request.jwt.claim.sub = '${memberId}';
  set local request.jwt.claim.role = 'authenticated';
  select id from public.piece_files

  order by id limit 1;
  rollback;
`);
assert.match(selectiveFileId, /^[0-9a-f-]{36}$/u);
const selectivePrelude = `
  update public.piece_files
  set file_type = 'musicxml'
  where id = '${selectiveFileId}';
`;
const selectiveLegacy = benchmark({
  label: "member_musicxml",
  mode: "legacy",
  prelude: selectivePrelude,
  predicate: "and file_type = 'musicxml'",
  userId: memberId,
});
const selectiveCurrent = benchmark({
  label: "member_musicxml",
  mode: "current",
  prelude: selectivePrelude,
  predicate: "and file_type = 'musicxml'",
  userId: memberId,
});
assert.equal(selectiveLegacy.rows, 1, "Legacy selective fixture returned the wrong row count");
assert.equal(selectiveCurrent.rows, 1, "Current selective fixture returned the wrong row count");
assert.ok(
  selectiveCurrent.medianMs <= maximumSelectiveMedianMs,
  diagnostic(
    `Selective current median exceeded ${maximumSelectiveMedianMs} ms`,
    selectiveCurrent,
  ),
);
assertStructuralPlan("member_musicxml", selectiveCurrent.plan);

for (const result of results) {
  printComparison(result.label, result.legacy, result.current);
}
printComparison("member_musicxml", selectiveLegacy, selectiveCurrent);
console.log(
  `Piece-file RLS checks passed (${sampleCount} measured warm-cache samples per plan).`,
);

function benchmark({ label, mode, predicate = "", prelude = "", userId }) {
  const samples = [];
  let planDocument;
  for (let index = 0; index <= sampleCount; index += 1) {
    planDocument = explain({ mode, predicate, prelude, userId });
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

function explain({ mode, predicate, prelude, userId }) {
  const legacyPolicy = mode === "legacy"
    ? `
      drop policy "Phase 6.5F read Ensemble-authorized Piece files"
      on public.piece_files;
      create policy "Phase 6.5F read Ensemble-authorized Piece files"
      on public.piece_files for select to authenticated
      using (private.can_read_piece_file(piece_id, id));
    `
    : "";
  const output = query(`
    begin;
    ${legacyPolicy}
    ${prelude}
    set local role authenticated;
    set local request.jwt.claim.sub = '${userId}';
    set local request.jwt.claim.role = 'authenticated';
    explain (analyze, buffers, format json)
    select id from public.piece_files
    where true ${predicate};
    rollback;
  `);
  return JSON.parse(output);
}

function assertAuthenticatedProbe(userId) {
  const identity = JSON.parse(query(`
    begin;
    set local role authenticated;
    set local request.jwt.claim.sub = '${userId}';
    set local request.jwt.claim.role = 'authenticated';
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
    node["Function Name"] === "current_user_readable_piece_files"
  );
  assert.equal(
    helperScans.length,
    1,
    diagnostic(`${label} plan lacks exactly one set-helper scan`, { plan }),
  );
  assert.equal(
    helperScans[0]["Actual Loops"],
    1,
    diagnostic(`${label} set helper is not statement-scoped`, { plan }),
  );
  assert.doesNotMatch(
    serialized,
    /can_read_piece_file/u,
    diagnostic(`${label} plan restored the correlated helper`, { plan }),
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
    "PIECE_FILES_RLS_BENCH",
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
    (result.stderr || result.stdout || "Piece-file RLS SQL command failed").trim(),
  );
  return result.stdout;
}

function read(relativePath) {
  return readFileSync(path.join(root, relativePath), "utf8");
}
