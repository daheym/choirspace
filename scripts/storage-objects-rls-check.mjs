import { policySql, securedHelper } from "./lib/schema-contract.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";

const root = process.cwd();
import { disposableDatabase } from "./lib/disposable-target.mjs";
const { container } = disposableDatabase();
const organizationId = "00000000-0000-0000-0000-000000000001";
const actors = {
  admin: "cd000001-0000-4000-8000-000000000002",
  member: "cd000001-0000-4000-8000-000000000003",
  narrowMember: "cd000001-0000-4000-8000-000000000004",
  noAccess: "ffffffff-ffff-ffff-ffff-ffffffffffff",
  owner: "cd000001-0000-4000-8000-000000000001",
  pending: "cd000001-0000-4000-8000-000000000024",
};
const samplesPerPlan = 7;

const harness = read("supabase/tests/storage_objects_rls_regression_harness.sql");
const scopes = securedHelper("current_storage_read_scopes");
const candidate = securedHelper("can_read_storage_object_candidate");
assert.match(scopes, /requester as materialized[\s\S]*participants as materialized/u);
assert.match(candidate, /candidate\.bucket_id = target_bucket_id/u);
assert.doesNotMatch(scopes + candidate, /storage\.objects/u);
assert.match(policySql("Read authorized exact Storage objects", "storage.objects"),
  /SELECT storage\.allow_any_operation\(ARRAY\[[\s\S]*can_read_storage_object_candidate/u);
assert.doesNotMatch(harness, /(?:postgresql|postgres):\/\/|supabase\.co|\bcommit\b/iu);

const harnessOutput = runPsql(harness, "supabase_admin");
for (const marker of [
  "catalog_privileges_and_write_policies",
  "all_synthetic_actors_broad_and_point_exact_keys",
  "pdf_musicxml_audio_text_other_learning_exact_keys",
  "branding_paths_buckets_and_spoofing_exact_keys",
  "pending_bound_orphan_deleted_lifecycle_exact_keys",
  "membership_ensemble_voice_guest_and_singleton_states",
  "anon_denied_and_service_role_unchanged",
  "residue_rollback",
]) {
  assert.ok(
    harnessOutput.includes(`STORAGE_OBJECTS_RLS|PASS|${marker}`),
    `Missing Storage SQL regression marker ${marker}\n${harnessOutput}`,
  );
}

assertAuthenticatedProbe(actors.member);

const pdfPath = query(`
  begin;
  select pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.json_build_object(
      'sub', '${actors.member}', 'role', 'authenticated'
    )::text,
    true
  ) \\gset
  set local role authenticated;
  select file.storage_path
  from public.piece_files as file
  join private.current_user_readable_piece_files() as readable
    on readable.piece_file_id = file.id
  where file.file_type = 'pdf'
  order by file.storage_path
  limit 1;
  rollback;
`);
assert.ok(pdfPath.startsWith(`${organizationId}/pieces/`), "Missing readable PDF fixture");

const concertPath = query(`
  begin;
  select pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.json_build_object(
      'sub', '${actors.member}', 'role', 'authenticated'
    )::text,
    true
  ) \\gset
  select pg_catalog.set_config(
    'storage.operation', 'storage.object.sign', true
  ) \\gset
  set local role authenticated;
  select name from storage.objects
  where bucket_id = 'concert-recordings'
  order by name limit 1;
  rollback;
`);
assert.ok(concertPath.includes("concert-recordings"), "Missing readable Concert recording fixture");

const pdfPrelude = `
  update storage.objects
  set metadata = pg_catalog.jsonb_build_object('mimetype', 'application/pdf')
  where bucket_id = 'choir-files' and name = '${pdfPath}';
`;
const brandingPath = `organization/${organizationId}/benchmark-logo.png`;
const brandingPrelude = `
  insert into storage.objects (bucket_id, name, metadata)
  values ('organization-branding', '${brandingPath}', '{"mimetype":"image/png"}')
  on conflict (bucket_id, name) do update set metadata = excluded.metadata;
`;

const queryShapes = [
  {
    actors: ["member", "admin"],
    maxCurrentMs: 20,
    name: "signed_url_exact_pdf",
    prelude: pdfPrelude,
    sql: `select id from storage.objects where bucket_id = 'choir-files' and name = '${pdfPath}' limit 1`,
  },
  {
    actors: ["member", "admin"],
    maxCurrentMs: 20,
    name: "offline_exact_pdf_metadata",
    prelude: pdfPrelude,
    sql: `select id, metadata from storage.objects where bucket_id = 'choir-files' and name = '${pdfPath}' limit 1`,
  },
  {
    actors: ["member", "admin"],
    maxCurrentMs: 20,
    name: "concert_recording_exact",
    sql: `select id from storage.objects where bucket_id = 'concert-recordings' and name = '${concertPath}' limit 1`,
  },
  {
    actors: ["admin"],
    maxCurrentMs: 20,
    name: "branding_exact",
    prelude: brandingPrelude,
    sql: `select id from storage.objects where bucket_id = 'organization-branding' and name = '${brandingPath}' limit 1`,
  },
];

const comparisons = [];
for (const shape of queryShapes) {
  for (const actorLabel of shape.actors) {
    const userId = actors[actorLabel];
    const legacy = benchmark(shape, actorLabel, userId, "legacy");
    const current = benchmark(shape, actorLabel, userId, "current");
    assert.equal(
      current.rows,
      legacy.rows,
      `${actorLabel}/${shape.name} row count changed`,
    );
    assert.ok(
      current.medianMs <= shape.maxCurrentMs,
      diagnostic(`${actorLabel}/${shape.name} exceeded ${shape.maxCurrentMs} ms`, current),
    );
    assertStructuralPlan(actorLabel, shape.name, current.plan);
    if (["admin", "owner"].includes(actorLabel)) {
      assert.ok(
        current.medianMs <= Math.max(20, legacy.medianMs * 2.5),
        diagnostic(`${actorLabel}/${shape.name} materially regressed`, current),
      );
    }
    assert.ok(
      current.medianMs <= Math.max(20, legacy.medianMs * 2.5),
      diagnostic(`${actorLabel}/${shape.name} point lookup materially regressed`, current),
    );
    comparisons.push({ actorLabel, current, legacy, shape });
  }
}

assertFinalCatalog();
for (const comparison of comparisons) printComparison(comparison);
console.log(
  `Storage-object RLS checks passed (${samplesPerPlan} measured warm-cache samples per mode).`,
);

function benchmark(shape, actorLabel, userId, mode) {
  const planDocuments = explainSamples(shape, userId, mode);
  assert.equal(planDocuments.length, samplesPerPlan + 1);
  const warmDocuments = planDocuments.slice(1);
  const ordered = [...warmDocuments].sort(
    (left, right) => Number(left[0]["Execution Time"]) - Number(right[0]["Execution Time"]),
  );
  const medianDocument = ordered[Math.floor(ordered.length / 2)];
  const plan = medianDocument[0].Plan;
  const samples = warmDocuments.map((document) => Number(document[0]["Execution Time"]));
  return {
    actorLabel,
    buffers: {
      hit: plan["Shared Hit Blocks"] ?? 0,
      read: plan["Shared Read Blocks"] ?? 0,
    },
    coldMs: Number(planDocuments[0][0]["Execution Time"]),
    medianMs: Number(medianDocument[0]["Execution Time"]),
    mode,
    plan,
    rows: plan["Actual Rows"],
    samples,
    shape: plan["Node Type"],
  };
}

function explainSamples(shape, userId, mode) {
  const explainStatements = Array.from(
    { length: samplesPerPlan + 1 },
    (_, index) => `
      select 'STORAGE_PLAN_${index}';
      explain (analyze, buffers, verbose, format json)
      ${shape.sql};
    `,
  ).join("\n");
  const output = query(`
    begin;
    ${mode === "legacy" ? legacySelectPolicies() : ""}
    ${shape.prelude ?? ""}
    select pg_catalog.set_config(
      'request.jwt.claims',
      pg_catalog.json_build_object(
        'sub', '${userId}', 'role', 'authenticated'
      )::text,
      true
    ) \\gset
    select pg_catalog.set_config(
      'storage.operation', 'storage.object.sign', true
    ) \\gset
    set local role authenticated;
    ${explainStatements}
    rollback;
  `);
  return output
    .split(/^STORAGE_PLAN_\d+$/gmu)
    .map((value) => value.trim())
    .filter(Boolean)
    .map((value) => JSON.parse(value));
}

function legacySelectPolicies() {
  return `
    drop policy "Read authorized exact Storage objects" on storage.objects;
    create policy "Legacy benchmark branding" on storage.objects
      for select to authenticated using (
        bucket_id = 'organization-branding'
        and name ~ '^organization/00000000-0000-0000-0000-000000000001/[a-z0-9][a-z0-9._-]*$'
        and private.has_org_capability(
          'organization_settings_management'
        )
      );
    create policy "Batch 8 read bound choir file objects" on storage.objects
      for select to authenticated using (
        private.has_finalized_storage_binding(bucket_id, name)
        and private.can_read_choir_file_storage_object(bucket_id, name, metadata)
      );
    create policy "Batch 8 read pending managed objects" on storage.objects
      for select to authenticated using (
        private.can_read_pending_storage_object(bucket_id, name)
      );
    create policy "Phase 5D read managed objects for management" on storage.objects
      for select to authenticated using (
        private.can_read_managed_storage_object(bucket_id, name)
      );
    create policy "Phase 6.5F read associated Concert recording objects"
      on storage.objects for select to authenticated using (
        bucket_id = 'concert-recordings'
        and private.has_finalized_storage_binding(bucket_id, name)
        and exists (
          select 1 from public.recordings as recording
          where recording.storage_path = storage.objects.name
            and recording.is_published = true
            and private.can_read_project(
              recording.project_id
            )
            and (
              recording.piece_id is null
              or private.can_read_piece(
                recording.piece_id
              )
            )
        )
      );
  `;
}

function assertAuthenticatedProbe(userId) {
  const identity = JSON.parse(query(`
    begin;
    select pg_catalog.set_config(
      'request.jwt.claims',
      pg_catalog.json_build_object(
        'sub', '${userId}', 'role', 'authenticated'
      )::text,
      true
    ) \\gset
    set local role authenticated;
    select pg_catalog.json_build_object(
      'currentUser', current_user,
      'authUid', auth.uid(),
      'rowSecurity', pg_catalog.current_setting('row_security'),
      'bypassRls', (
        select role_row.rolbypassrls from pg_catalog.pg_roles as role_row
        where role_row.rolname = current_user
      )
    )::text;
    rollback;
  `));
  assert.deepEqual(identity, {
    authUid: userId,
    bypassRls: false,
    currentUser: "authenticated",
    rowSecurity: "on",
  }, "Performance probe would bypass RLS");
}

function assertStructuralPlan(actorLabel, shapeName, plan) {
  const serialized = JSON.stringify(plan);
  const helperScans = collectPlans(plan).filter((node) =>
    node["Node Type"] === "Function Scan" &&
    node["Function Name"] === "current_storage_read_scopes"
  );
  assert.equal(
    helperScans.length,
    1,
    diagnostic(`${actorLabel}/${shapeName} lacks exactly one scope-helper scan`, { plan }),
  );
  assert.equal(
    helperScans[0]["Actual Loops"],
    1,
    diagnostic(`${actorLabel}/${shapeName} scope helper is not statement-scoped`, { plan }),
  );
  assert.equal(
    helperScans[0]["Parent Relationship"],
    "InitPlan",
    diagnostic(`${actorLabel}/${shapeName} scope helper is not an InitPlan`, { plan }),
  );
  assert.doesNotMatch(
    serialized,
    /current_user_readable_storage_objects|can_read_choir_file_storage_object|can_read_pending_storage_object|can_read_managed_storage_object|has_finalized_storage_binding/u,
    diagnostic(`${actorLabel}/${shapeName} restored a legacy correlated helper`, { plan }),
  );
}

function assertFinalCatalog() {
  const catalog = JSON.parse(query(`
    select pg_catalog.json_build_object(
      'selectPolicies', (
        select pg_catalog.array_agg(policy.polname order by policy.polname)
        from pg_catalog.pg_policy as policy
        where policy.polrelid = 'storage.objects'::pg_catalog.regclass
          and policy.polcmd in ('r', '*')
      ),
      'writePolicies', (
        select pg_catalog.array_agg(policy.polname order by policy.polname)
        from pg_catalog.pg_policy as policy
        where policy.polrelid = 'storage.objects'::pg_catalog.regclass
          and policy.polcmd in ('a', 'w', 'd')
      )
    )::text;
  `));
  assert.deepEqual(catalog.selectPolicies, ["Read authorized exact Storage objects"]);
  assert.deepEqual(catalog.writePolicies, [
    "Batch 8 delete managed objects",
    "Batch 8 delete organization branding objects",
    "Batch 8 insert organization branding objects",
    "Batch 8 insert reserved managed objects",
    "Batch 8 manage organization branding objects",
  ]);
}

function collectPlans(plan) {
  return [plan, ...(plan.Plans ?? []).flatMap((child) => collectPlans(child))];
}

function printComparison({ actorLabel, current, legacy, shape }) {
  console.log([
    "STORAGE_OBJECTS_RLS_BENCH",
    shape.name,
    actorLabel,
    `rows=${current.rows}`,
    `legacy_median_ms=${legacy.medianMs.toFixed(3)}`,
    `current_median_ms=${current.medianMs.toFixed(3)}`,
    `cold_ms=${legacy.coldMs.toFixed(3)}/${current.coldMs.toFixed(3)}`,
    `relative=${(legacy.medianMs / current.medianMs).toFixed(2)}x`,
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
    maxBuffer: 64 * 1024 * 1024,
    windowsHide: true,
  });
  assert.equal(
    result.status,
    0,
    (result.stderr || result.stdout || "Storage RLS SQL command failed").trim(),
  );
  return result.stdout;
}

function read(relativePath) {
  return readFileSync(path.join(root, relativePath), "utf8");
}
