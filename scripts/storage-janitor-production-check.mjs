import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  parseStorageJanitorConfig,
  runStorageJanitor,
} from "./storage-janitor-core.mjs";
import {
  loadProductionStorageBaseline,
  reconcileProductionStorage,
  resolveStorageJanitorTarget,
  validateCurrentStorageReferences,
} from "./storage-janitor-production-core.mjs";
import { createStorageJanitorProbeFetch } from "./storage-janitor-probe-fetch.mjs";
import { collectPreflight, resolveRemoteMode } from "./run-storage-janitor-remote.mjs";
import { createClient } from "@supabase/supabase-js";
import { storageObjectIdentitySha256 } from "./storage-janitor-production-core.mjs";

import { exampleProjectRef as STORAGE_JANITOR_PROTECTED_PROJECT_REF, placeholderProjectRef } from "./lib/project-guard.mjs";

const STORAGE_JANITOR_EXPECTED_PROJECT_REF = "zzzzzzzzzzzzzzzzzzzz";
const now = new Date("2026-09-04T12:00:00.000Z");

function validEnvironment(overrides = {}) {
  return {
    CHOIRSPACE_WORKER_PROJECT_REF: STORAGE_JANITOR_EXPECTED_PROJECT_REF,
    EXPECTED_SUPABASE_PROJECT_REF: STORAGE_JANITOR_EXPECTED_PROJECT_REF,
    STORAGE_JANITOR_BATCH_SIZE: "25",
    STORAGE_JANITOR_CLEANUP_DELAY_MINUTES: "15",
    STORAGE_JANITOR_DELETE_ENABLED: "false",
    STORAGE_JANITOR_MODE: "dry-run",
    STORAGE_JANITOR_RESERVATION_GRACE_HOURS: "24",
    STORAGE_JANITOR_UNBOUND_MINIMUM_AGE_DAYS: "30",
    STORAGE_JANITOR_UNBOUND_REOBSERVATION_HOURS: "24",
    SUPABASE_SERVICE_ROLE_KEY: "byte-exact-service-role-key",
    SUPABASE_URL: `https://${STORAGE_JANITOR_EXPECTED_PROJECT_REF}.supabase.co`,
    ...overrides,
  };
}

function assertTargetGuards() {
  const target = resolveStorageJanitorTarget(validEnvironment());
  assert.equal(target.projectRef, STORAGE_JANITOR_EXPECTED_PROJECT_REF);
  for (const pin of [undefined, "different"]) {
    assert.throws(() => resolveStorageJanitorTarget(validEnvironment({
      CHOIRSPACE_WORKER_PROJECT_REF: pin,
    })), /unapproved_expected_project_ref/u);
  }
  assert.throws(() => resolveStorageJanitorTarget(validEnvironment({
    CHOIRSPACE_WORKER_PROJECT_REF: placeholderProjectRef,
    EXPECTED_SUPABASE_PROJECT_REF: placeholderProjectRef,
    SUPABASE_URL: `https://${placeholderProjectRef}.supabase.co`,
  })), /protected_legacy_project_refused/u);
  assert.equal(target.configuredMode, "dry-run");
  assert.equal(target.configuredDeleteEnabled, false);
  for (const malformed of ["key\r", "key\n", "key\r\n", "\uFEFFkey", "key\uFEFF"]) {
    assert.throws(() => resolveStorageJanitorTarget(validEnvironment({
      SUPABASE_SERVICE_ROLE_KEY: malformed,
    })), /service_role_key_contains_(?:line_break|bom)/u);
  }
  for (const malformed of [
    `https://${STORAGE_JANITOR_EXPECTED_PROJECT_REF}.supabase.co\r`,
    `\uFEFFhttps://${STORAGE_JANITOR_EXPECTED_PROJECT_REF}.supabase.co`,
  ]) {
    assert.throws(() => resolveStorageJanitorTarget(validEnvironment({
      SUPABASE_URL: malformed,
    })), /supabase_url_contains_(?:line_break|bom)/u);
  }
  assert.throws(() => resolveStorageJanitorTarget(validEnvironment({
    EXPECTED_SUPABASE_PROJECT_REF: STORAGE_JANITOR_PROTECTED_PROJECT_REF,
    SUPABASE_URL: `https://${STORAGE_JANITOR_PROTECTED_PROJECT_REF}.supabase.co`,
  })), /protected_legacy_project_refused/u);
  assert.throws(() => resolveStorageJanitorTarget(validEnvironment({
    SUPABASE_URL: "https://example.supabase.co",
  })), /supabase_url_project_ref_mismatch/u);
  assert.throws(() => resolveStorageJanitorTarget(validEnvironment({
    STORAGE_JANITOR_DELETE_ENABLED: undefined,
  })), /missing_or_invalid_storage_janitor_delete_flag/u);
  assert.throws(() => resolveStorageJanitorTarget(validEnvironment({
    STORAGE_JANITOR_DELETE_ENABLED: "TRUE",
  })), /missing_or_invalid_storage_janitor_delete_flag/u);
  assert.throws(() => parseStorageJanitorConfig(validEnvironment(), "delete"),
    /requires STORAGE_JANITOR_DELETE_ENABLED=true/u);
  assert.equal(parseStorageJanitorConfig(validEnvironment(), "observe").mode, "observe");
}

function candidateFromOrphan(entry, observation = {}) {
  const bucketId = entry.bucket_id ?? "choir-files";
  const objectName = entry.object_name
    ?? `hashed-test/${entry.identity_sha256}.${entry.extension}`;
  return {
    automatic_delete_enabled: false,
    bucket_id: bucketId,
    first_observed_at: observation.firstObservedAt ?? null,
    identity_sha256: entry.identity_sha256,
    last_observed_at: observation.lastObservedAt ?? null,
    lifecycle_class: "unbound_orphan",
    manual_gate_eligible: observation.manualGateEligible ?? false,
    object_name: objectName,
    object_size_bytes: entry.object_size_bytes,
    observation_count: observation.count ?? 0,
    reason: "test",
    storage_object_created_at: entry.created_at ?? "2026-05-30T00:00:00.000Z",
    storage_object_id: `orphan-${objectName.length}-${entry.object_size_bytes}`,
    storage_object_updated_at: entry.created_at ?? "2026-05-30T00:00:00.000Z",
  };
}

function fakeControl(candidates, observationCount, calls) {
  return {
    async discoverLedgerCandidates() { return []; },
    async discoverUnboundCandidates() { return candidates; },
    async observeUnboundCandidate({ candidate, now: observedAt }) {
      calls.push(candidate.object_name);
      return {
        automaticDeleteEnabled: false,
        firstObservedAt: candidate.first_observed_at ?? observedAt,
        lastObservedAt: observedAt,
        observationCount,
        status: "quarantined",
      };
    },
  };
}

async function assertObservationModes(baseline) {
  const firstCandidates = baseline.originalOrphans.map(candidateFromOrphan);
  const storage = Object.freeze({
    async removeExact() { assert.fail("observation mode reached the delete port"); },
  });
  const config = parseStorageJanitorConfig(validEnvironment(), "observe");

  const dryCalls = [];
  const dry = await runStorageJanitor({
    config: parseStorageJanitorConfig(validEnvironment(), "dry-run"),
    control: fakeControl(firstCandidates, 1, dryCalls),
    now,
    storage,
  });
  assert.equal(dry.mode, "dry-run");
  assert.deepEqual(dryCalls, []);

  const firstCalls = [];
  const first = await runStorageJanitor({
    config,
    control: fakeControl(firstCandidates, 1, firstCalls),
    now,
    storage,
  });
  assert.equal(first.metrics.unbound_first_observations_recorded, 7);
  assert.equal(first.metrics.unbound_reobservations_recorded, 0);
  assert.equal(first.metrics.deleted, 0);
  assert.equal(firstCalls.length, 7);

  const firstObservedAt = now.toISOString();
  const pendingCandidates = baseline.originalOrphans.map((entry) =>
    candidateFromOrphan(entry, {
      count: 1,
      firstObservedAt,
      lastObservedAt: firstObservedAt,
    }));
  const earlyCalls = [];
  const early = await runStorageJanitor({
    config,
    control: fakeControl(pendingCandidates, 2, earlyCalls),
    now: new Date(now.getTime() + 23 * 60 * 60 * 1000),
    storage,
  });
  assert.equal(early.metrics.unbound_reobservations_recorded, 0);
  assert.equal(early.metrics.unbound_observations_unchanged, 7);
  assert.deepEqual(earlyCalls, []);

  const dueCalls = [];
  const due = await runStorageJanitor({
    config,
    control: fakeControl(pendingCandidates, 2, dueCalls),
    now: new Date(now.getTime() + 24 * 60 * 60 * 1000),
    storage,
  });
  assert.equal(due.metrics.unbound_reobservations_recorded, 7);
  assert.equal(due.metrics.unbound_orphan_candidates_deleted, 0);
  assert.equal(dueCalls.length, 7);

  // The same seven historical identities remain manual-only even with both
  // Production deletion gates open and Observation #2 already complete.
  const deleteCalls = [];
  const manualOnly = await runStorageJanitor({
    config: parseStorageJanitorConfig(validEnvironment({
      STORAGE_JANITOR_MODE: "delete",
      STORAGE_JANITOR_DELETE_ENABLED: "true",
    })),
    control: fakeControl(pendingCandidates.map((candidate) => ({
      ...candidate,
      observation_count: 2,
      manual_gate_eligible: true,
    })), 3, deleteCalls),
    now: new Date(now.getTime() + 48 * 60 * 60 * 1000),
    storage,
  });
  assert.equal(manualOnly.metrics.eligible, 0);
  assert.equal(manualOnly.metrics.deleted, 0);
  assert.equal(manualOnly.metrics.unbound_orphan_candidates_deleted, 0);
  assert.equal(deleteCalls.length, 7);

  const youngCalls = [];
  const youngCandidate = {
    ...firstCandidates[0],
    storage_object_created_at: new Date(
      now.getTime() - 29 * 24 * 60 * 60 * 1000,
    ).toISOString(),
  };
  const young = await runStorageJanitor({
    config,
    control: fakeControl([youngCandidate], 1, youngCalls),
    now,
    storage,
  });
  assert.equal(young.metrics.unbound_first_observations_recorded, 0);
  assert.equal(young.metrics.unbound_observations_unchanged, 1);
  assert.deepEqual(youngCalls, []);
}

function runtimeObject(entry, index, prefix) {
  return {
    bucket_id: entry.bucket_id ?? "choir-files",
    created_at: entry.created_at ?? "2026-05-30T00:00:00.000Z",
    id: `${prefix}-${index}`,
    identity_sha256: entry.identity_sha256,
    metadata: { size: entry.object_size_bytes },
    object_name: entry.object_name ?? `${prefix}/${index}`,
    updated_at: entry.created_at ?? "2026-05-30T00:00:00.000Z",
    user_metadata: null,
    version: null,
  };
}

function assertSyntheticShape(baseline) {
  const authoritative = baseline.authoritativeTargets.map((entry, index) =>
    runtimeObject(entry, index, "authoritative"));
  const unboundObjects = baseline.originalOrphans.map((entry, index) =>
    runtimeObject(entry, index, "unbound"));
  const unboundCandidates = baseline.originalOrphans.map((entry, index) => ({
    ...candidateFromOrphan(entry),
    storage_object_id: unboundObjects[index].id,
    storage_object_updated_at: unboundObjects[index].updated_at,
  }));
  const config = parseStorageJanitorConfig(validEnvironment(), "dry-run");
  const shaped = reconcileProductionStorage({
    baseline,
    config,
    ledgerCandidates: [],
    now,
    objects: [...authoritative, ...unboundObjects],
    references: baseline.authoritativeTargets.map((entry) => ({ ...entry, binding_matches: true })),
    reservedBytes: 0,
    unboundCandidates,
  });
  assert.equal(shaped.ok, true, shaped.blockers.join(","));
  assert.deepEqual(shaped.categories, {
    AUTHORITATIVE_KEEP: 12,
    EXPIRED_RESERVATION_ELIGIBLE: 0,
    LEDGER_CLEANUP_ELIGIBLE: 0,
    RETIRED_ROLLBACK_CLOSED_OUT: 12,
    RETIRED_ROLLBACK_SOURCE: 0,
    UNBOUND_FIRST_OBSERVATION: 7,
    UNBOUND_MANUAL_DELETE_ELIGIBLE: 0,
    UNBOUND_REOBSERVATION_PENDING: 0,
    UNKNOWN_BLOCKER: 0,
  });
  assert.deepEqual(shaped.inventory, {
    authoritative_bytes: 2400,
    authoritative_objects: 12,
    held_reservation_bytes: 0,
    historical_unbound_bytes: 28,
    historical_unbound_objects: 7,
    ledger_candidates: 0,
    physical_protected_bytes: 2428,
    physical_protected_objects: 19,
    retired_rollback_bytes: 0,
    retired_rollback_bytes_closed_out: 2400,
    retired_rollback_sources: 0,
    retired_rollback_sources_closed_out: 12,
    unknown_objects: 0,
  });

  const manuallyEligible = reconcileProductionStorage({
    baseline,
    config,
    ledgerCandidates: [],
    now,
    objects: [...authoritative, ...unboundObjects],
    references: baseline.authoritativeTargets.map((entry) => ({ ...entry, binding_matches: true })),
    reservedBytes: 0,
    unboundCandidates: unboundCandidates.map((candidate) => ({
      ...candidate,
      first_observed_at: "2026-09-02T12:00:00.000Z",
      last_observed_at: "2026-09-03T12:00:00.000Z",
      manual_gate_eligible: true,
      observation_count: 2,
    })),
  });
  assert.equal(manuallyEligible.ok, true);
  assert.equal(manuallyEligible.categories.UNBOUND_MANUAL_DELETE_ELIGIBLE, 7);
  assert.equal(manuallyEligible.categories.UNKNOWN_BLOCKER, 0);

  const unknown = reconcileProductionStorage({
    baseline,
    config,
    ledgerCandidates: [],
    now,
    objects: [
      ...authoritative,
      ...unboundObjects,
      runtimeObject({
        bucket_id: "choir-files",
        object_name: "unknown/object.bin",
        object_size_bytes: 1,
      }, 0, "unknown"),
    ],
    references: baseline.authoritativeTargets.map((entry) => ({ ...entry, binding_matches: true })),
    reservedBytes: 0,
    unboundCandidates,
  });
  assert.equal(unknown.ok, false);
  assert.ok(unknown.categories.UNKNOWN_BLOCKER > 0);
  assert.ok(unknown.blockers.includes("unclassified_physical_object"));
}

function assertLiveReferences(baseline) {
  const original = baseline.authoritativeTargets.map((entry, i) => runtimeObject(entry, i, "original"));
  const retired = baseline.retiredSources.map((entry, i) => runtimeObject(entry, i, "retired"));
  const replacements = Array.from({ length: 5 }, (_, i) => runtimeObject({
    identity_sha256: String(i + 1).padStart(64, "0"), object_size_bytes: 100 + i,
  }, i, "replacement"));
  const current = [...original.slice(5), ...replacements];
  const references = current.map((object) => ({
    identity_sha256: object.identity_sha256, object_size_bytes: object.metadata.size, binding_matches: true,
  }));
  const base = {
    baseline, config: parseStorageJanitorConfig(validEnvironment(), "dry-run"), now,
    objects: current, references, reservedBytes: 0,
    ledgerCandidates: [], unboundCandidates: [],
  };
  const check = (overrides, blocker) => {
    const result = reconcileProductionStorage({ ...base, ...overrides });
    if (blocker) assert.ok(result.blockers.includes(blocker), JSON.stringify(result.blockers));
    else assert.equal(result.ok, true, result.blockers.join(","));
    return result;
  };
  assert.equal(check({}).categories.AUTHORITATIVE_KEEP, 12);
  assert.equal(check({}).categories.RETIRED_ROLLBACK_CLOSED_OUT, 12);
  // A valid addition/removal changes the population; no fixed cardinality remains.
  check({ objects: current.slice(1), references: references.slice(1) });
  check({ objects: current.slice(1) }, "referenced_object_missing");
  check({ objects: current, references: references.slice(1) }, "unclassified_physical_object");
  check({ references: [...references, references[0]] }, "duplicate_application_reference_identity");
  for (const value of [false, undefined]) {
    check({ references: references.map((r, i) => i ? r : { ...r, binding_matches: value }) },
      "reference_finalized_binding_mismatch");
  }
  for (const value of [null, "", -1, "bad", 123456]) {
    check({ references: references.map((r, i) => i ? r : { ...r, object_size_bytes: value }) },
      "reference_binding_size_mismatch");
  }
  check({ objects: [...current, retired[0]] }, "retired_rollback_source_reappeared_after_closeout");
  const changedRetired = { ...retired[0], metadata: { size: 1 } };
  check({ objects: [...current, changedRetired] }, "retired_rollback_source_size_changed");
  check({ references: [...references, { ...baseline.retiredSources[0], binding_matches: true }] },
    "retired_source_is_referenced");
  check({ ledgerCandidates: [{ ...references[0], lifecycle_class: "lifecycle_known_cleanup" }] },
    "ledger_candidate_has_application_reference");
  check({ ledgerCandidates: [{ ...baseline.retiredSources[0], lifecycle_class: "lifecycle_known_cleanup" }] },
    "retired_source_in_ledger_cleanup");
  const snapshot = { format: "storage-janitor-current-references-v1", reference_count: references.length, references };
  assert.deepEqual(validateCurrentStorageReferences(snapshot), references);
  for (const invalid of [null, {}, { ...snapshot, reference_count: 11 },
    { ...snapshot, references: [null], reference_count: 1 },
    { ...snapshot, references: [{ identity_sha256: "key" }], reference_count: 1 },
    { ...snapshot, reference_count: 10001, references: Array(10001).fill(references[0]) }]) {
    assert.throws(() => validateCurrentStorageReferences(invalid), /current_references_invalid/u);
  }
  assert.equal(validateCurrentStorageReferences({ ...snapshot, reference_count: 0, references: [] }).length, 0);
}

async function assertProbeRetries() {
  const origin = `https://${STORAGE_JANITOR_EXPECTED_PROJECT_REF}.supabase.co`;
  const secretText = "private-key-and-object-name-never-log-this";
  const response = (status, code) => new Response(JSON.stringify({ code, message: secretText }), { status });
  const exercise = async (path, method, responses, expectedCalls, expectedCode) => {
    const events = [];
    const delays = [];
    let calls = 0;
    const fetchProbe = createStorageJanitorProbeFetch({
      origin, report: (event, detail) => events.push({ event, ...detail }),
      sleep: async (ms) => delays.push(ms),
      fetchImpl: async () => {
        const result = responses[Math.min(calls++, responses.length - 1)];
        if (result instanceof Error) throw result;
        return result.clone();
      },
    });
    const result = await fetchProbe(`${origin}${path}`, { method });
    assert.equal(calls, expectedCalls, `${method} ${path}`);
    assert.equal(JSON.stringify(events).includes(secretText), false);
    assert.equal(JSON.stringify(events).includes(origin), false);
    if (expectedCode) assert.equal(events.at(-1).error_code, expectedCode);
    assert.ok(delays.length <= 2);
    return { result, events, delays };
  };
  const recovered = await exercise("/storage/v1/bucket", "GET",
    [response(401, "PGRST303"), response(200)], 2, "PGRST303");
  assert.equal(recovered.result.status, 200);
  assert.deepEqual(recovered.delays, [500]);
  const persistent = await exercise("/rest/v1/rpc/storage_janitor_current_references", "POST",
    [response(401, "PGRST303")], 3, "PGRST303");
  assert.equal(persistent.result.status, 401);
  assert.equal(persistent.events.at(-1).event, "probe_failed");
  assert.deepEqual(persistent.delays, [500, 1500]);
  for (const status of [429, 502, 503, 504]) {
    await exercise("/storage/v1/object/list/choir-files", "POST", [response(status), response(200)], 2);
  }
  await exercise("/storage/v1/bucket", "GET", [response(401, "PGRST301")], 1, "PGRST301");
  await exercise("/storage/v1/bucket", "GET", [response(403, "42501")], 1, "42501");
  await exercise("/storage/v1/bucket", "GET", [response(400, secretText)], 1, "http_error");
  await exercise("/storage/v1/bucket", "GET",
    [new TypeError(secretText, { cause: { code: "ECONNRESET" } }), response(200)], 2, "ECONNRESET");
  for (const path of ["storage_janitor_revalidate_candidate", "storage_janitor_complete_candidate",
    "storage_janitor_record_delete_failure", "storage_janitor_observe_unbound_candidate", "unknown"]) {
    const result = await exercise(`/rest/v1/rpc/${path}`, "POST", [response(503, "PGRST303")], 1);
    assert.deepEqual(result.events, []);
  }
  await exercise("/storage/v1/object/choir-files", "DELETE", [response(503)], 1);
  await exercise("/storage/v1/bucket", "PATCH", [response(503)], 1);
  let foreignCalls = 0;
  const foreign = createStorageJanitorProbeFetch({ origin,
    fetchImpl: async () => { foreignCalls++; return response(503); } });
  await foreign("https://example.invalid/storage/v1/bucket");
  assert.equal(foreignCalls, 1);
}

async function assertPreflightTransport() {
  const origin = validEnvironment().SUPABASE_URL;
  const objects = [{ name: "replacement.pdf", id: "new-id", metadata: { size: 123 },
    created_at: now.toISOString(), updated_at: now.toISOString() }];
  let calls = 0;
  let missingReader = false;
  const client = createClient(origin, "synthetic-key", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: createStorageJanitorProbeFetch({ origin, sleep: async () => {},
      fetchImpl: async (url, init) => {
        const path = new URL(url).pathname;
        let data;
        if (path === "/rest/v1/rpc/storage_janitor_current_references") {
          calls++;
          if (missingReader) return new Response(JSON.stringify({ code: "PGRST202" }), { status: 404 });
          const references = objects.map(o => ({
            identity_sha256: storageObjectIdentitySha256("choir-files", o.name),
            binding_matches: true, object_size_bytes: o.metadata.size,
          }));
          data = { format: "storage-janitor-current-references-v1", reference_count: references.length, references,
            finalized_size_bytes: objects.reduce((n, o) => n + o.metadata.size, 0), reserved_size_bytes: 0 };
        } else if (path === "/storage/v1/bucket") {
          data = ["choir-files", "concert-recordings", "organization-branding"].map(id => ({ id }));
        } else if (path.startsWith("/storage/v1/object/list/")) {
          assert.equal(JSON.parse(init.body).prefix, "");
          data = path.endsWith("/choir-files") ? objects : [];
        } else assert.fail(`Unexpected transport operation: ${path}`);
        return new Response(JSON.stringify(data), { status: 200, headers: { "Content-Type": "application/json" } });
      },
    }) },
  });
  const options = { baseline: {
    authoritativeTargets: [{ identity_sha256: storageObjectIdentitySha256("choir-files", "removed.pdf"), object_size_bytes: 999 }],
    retiredSources: [{ identity_sha256: storageObjectIdentitySha256("choir-files", "rollback.pdf"), object_size_bytes: 50 }],
  }, client, config: parseStorageJanitorConfig(validEnvironment(), "dry-run"), now,
  control: { discoverLedgerCandidates: async () => [], discoverUnboundCandidates: async () => [] } };
  const before = await collectPreflight(options);
  assert.equal(before.ok, true, before.blockers.join(","));
  assert.equal(before.inventory.authoritative_objects, 1);
  assert.equal(before.inventory.authoritative_bytes, 123);
  objects.push({ ...objects[0], id: "added-id", name: "addition.pdf", metadata: { size: 321 } });
  const after = await collectPreflight(options);
  assert.equal(after.ok, true, after.blockers.join(","));
  assert.equal(after.inventory.authoritative_objects, 2);
  assert.equal(after.inventory.authoritative_bytes, 444);
  assert.equal(calls, 2, "preflight and postflight must each request fresh references");
  missingReader = true;
  await assert.rejects(() => collectPreflight(options), /postgrest_current_references_probe_failed/u);
}

function assertRemoteModes() {
  const readOnly = resolveStorageJanitorTarget(validEnvironment());
  const observing = resolveStorageJanitorTarget(validEnvironment({ STORAGE_JANITOR_MODE: "observe" }));
  const disabled = resolveStorageJanitorTarget(validEnvironment({ STORAGE_JANITOR_MODE: "delete" }));
  const deleting = resolveStorageJanitorTarget(validEnvironment({
    STORAGE_JANITOR_MODE: "delete", STORAGE_JANITOR_DELETE_ENABLED: "true",
  }));
  for (const target of [readOnly, observing, disabled, deleting]) {
    assert.equal(resolveRemoteMode([], target), "dry-run");
    assert.equal(resolveRemoteMode(["--mode", "dry-run"], target), "dry-run");
    for (const args of [["--mode"], ["--mode", ""], ["--historical-baseline-only"], ["--mode", "dry-run", "--mode", "delete"]]) {
      assert.throws(() => resolveRemoteMode(args, target), /invalid_storage_janitor_arguments/u);
    }
  }
  assert.throws(() => resolveRemoteMode(["--mode", "observe"], readOnly), /production_observation_disabled/u);
  for (const target of [readOnly, observing, disabled]) {
    assert.throws(() => resolveRemoteMode(["--mode", "delete"], target), /production_delete_gates_closed/u);
  }
  assert.equal(resolveRemoteMode(["--mode", "observe"], observing), "observe");
  assert.equal(resolveRemoteMode(["--mode", "observe"], deleting), "observe");
  assert.equal(resolveRemoteMode(["--mode", "delete"], deleting), "delete");
}

function assertWorkflowContract() {
  const workflow = readFileSync(".github/workflows/database-rls-regression.yml", "utf8");
  assert.doesNotMatch(workflow, /storage:janitor:production|run-storage-janitor-remote|secrets\.|schedule:|pull_request_target/u);
  assert.match(workflow, /permissions:\s+contents: read/u);
  const example = readFileSync(".env.example", "utf8");
  assert.match(example, /^STORAGE_JANITOR_MODE=dry-run$/mu);
  assert.match(example, /^STORAGE_JANITOR_DELETE_ENABLED=false$/mu);
  assert.doesNotMatch(example, /^STORAGE_JANITOR_DELETE_ENABLED=true$/mu);
}

assertTargetGuards();
assert.deepEqual(loadProductionStorageBaseline().retiredSources, []);
const samples = (prefix, length, size) => Array.from({ length }, (_, i) => {
  const extension = ["mp3", "musicxml", "pdf"][i % 3];
  const object_name = prefix + "/sample-" + i + "." + extension;
  return { object_name, extension, object_size_bytes: size ?? i + 1,
    identity_sha256: storageObjectIdentitySha256("choir-files", object_name) };
});
const baseline = {
  authoritativeTargets: samples("active", 12, 200),
  originalOrphans: samples("unbound", 7),
  retiredSources: samples("retired", 12, 200),
};
await assertObservationModes(baseline);
assertSyntheticShape(baseline);
assertLiveReferences(baseline);
await assertProbeRetries();
await assertPreflightTransport();
assertRemoteModes();
assertWorkflowContract();

process.stdout.write(`${JSON.stringify({
  status: "PASS",
  checks: {
    credential_cr_lf_bom_rejection: true,
    delete_gate_default_false: true,
    first_observation: true,
    live_reference_replacement_and_removal: true,
    live_binding_and_rollback_guards: true,
    bounded_read_only_retries_and_redaction: true,
    actual_sdk_preflight_uses_fresh_live_references: true,
    synthetic_inventory: "authoritative live set / 12 retired closed out / 0 unknown",
    reobservation_at_24h_manual_only: true,
    seven_manual_orphans_excluded_with_delete_enabled: true,
    reobservation_before_24h_blocked: true,
    target_guard: STORAGE_JANITOR_EXPECTED_PROJECT_REF,
    workflow_permissions: "contents: read",
  },
}, null, 2)}\n`);
