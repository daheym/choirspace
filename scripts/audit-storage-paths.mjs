import assert from "node:assert/strict";
import { localDatabaseContainer, runLocalPsql } from "./local-database-check.mjs";
import { spawnSync } from "node:child_process";

const root = process.cwd();
const args = process.argv.slice(2).filter((value) => value !== '--');
const mode = args[0] ?? "--audit";
const reportingFixtureCase = mode === "--reporting-fixture" ? args[1] : null;

const referenceUnion = `
  select 'choir-files'::text bucket_id, storage_path object_name,
    'piece_file'::text resource_kind, id resource_id,
    'piece_files.storage_path'::text source
  from public.piece_files
  union all
  select 'choir-files', storage_path,
    'piece_reference_recording', id, 'piece_reference_recordings.storage_path'
  from public.piece_reference_recordings where storage_path is not null
  union all
  select 'choir-files', file_path,
    'learning_resource_pdf', id, 'learning_resources.file_path'
  from public.learning_resources where file_path is not null
  union all
  select 'choir-files', musicxml_file_path,
    'learning_resource_musicxml', id, 'learning_resources.musicxml_file_path'
  from public.learning_resources where musicxml_file_path is not null
  union all
  select 'choir-files', audio_file_path,
    'learning_resource_audio', id, 'learning_resources.audio_file_path'
  from public.learning_resources where audio_file_path is not null
  union all
  select 'concert-recordings', storage_path,
    'concert_recording', id, 'recordings.storage_path'
  from public.recordings where storage_path is not null
`;

// One set-based inventory resolves every allowlisted resource kind through its
// canonical table and parent graph. A binding ID is never trusted through a
// generic cross-table UUID lookup.
const resourceUnion = `
  select file.id resource_id,
    'piece_file'::text resource_kind, 'choir-files'::text expected_bucket_id,
    file.storage_path current_object_name,
    file.piece_id is not null and piece.id is not null parent_graph_valid,
    case when piece.id is not null
      then 'pieces/' || piece.slug || '/' || file.file_type || '/'
      else null end expected_path_prefix,
    'piece_files'::text resource_source
  from public.piece_files file
  left join public.pieces piece
    on piece.id=file.piece_id
  union all
  select recording.id,
    'piece_reference_recording', 'choir-files', recording.storage_path,
    recording.piece_id is not null and piece.id is not null,
    case when piece.id is not null
      then 'pieces/' || piece.slug || '/reference-recordings/'
      else null end,
    'piece_reference_recordings'
  from public.piece_reference_recordings recording
  left join public.pieces piece
    on piece.id=recording.piece_id
  union all
  select resource.id,
    'learning_resource_pdf', 'choir-files', resource.file_path,
    true, 'learning/' || resource.slug || '/', 'learning_resources.file_path'
  from public.learning_resources resource
  union all
  select resource.id,
    'learning_resource_musicxml', 'choir-files', resource.musicxml_file_path,
    true, 'learning/' || resource.slug || '/', 'learning_resources.musicxml_file_path'
  from public.learning_resources resource
  union all
  select resource.id,
    'learning_resource_audio', 'choir-files', resource.audio_file_path,
    true, 'learning/' || resource.slug || '/', 'learning_resources.audio_file_path'
  from public.learning_resources resource
  union all
  select recording.id,
    'concert_recording', 'concert-recordings', recording.storage_path,
    (recording.project_id is null or project.id is not null)
      and (recording.piece_id is null or piece.id is not null),
    'recordings/', 'recordings'
  from public.recordings recording
  left join public.projects project
    on project.id=recording.project_id
  left join public.pieces piece
    on piece.id=recording.piece_id
`;

if (mode === "--classifier-self-test" || mode === "--self-test") {
  runBindingClassifierSelfTest();
  runRedactionSelfTest();
  runAuditReportingSelfTest();
  console.log("Storage audit classifier, redaction, and reporting self-tests passed");
} else if (mode === "--reporting-self-test") {
  runAuditReportingSelfTest();
  console.log("Storage audit reporting self-test passed");
} else if (mode === "--reporting-fixture" && reportingFixtureCase) {
  runReportingFixtureCase(reportingFixtureCase);
} else if (mode === "--query-failure-fixture") {
  runQueryFailureFixture();
} else if (mode === "--populated-regression") {
  runPopulatedAuditRegression();
} else if (mode === "--audit") {
  runAudit();
} else {
  throw new Error("Usage: audit-storage-paths.mjs [--audit|--classifier-self-test|--reporting-self-test|--populated-regression]");
}

function readInventory(container) {
  return JSON.parse(runLocalPsql(`begin read only; ${completeAuditSql()} rollback;`, container));
}

// Use the real schema and an isolated copy of the inventory. No fixture
// transaction, disabled triggers or intentionally invalid rows in the database.
function runPopulatedAuditRegression() {
  const { references, bindings } = readInventory(localDatabaseContainer([]));
  const reference = references.find((row) => row.object_exists && row.exact_name_valid && row.binding_state === "finalized");
  assert.ok(reference, "A finalized reference with a physical object is required");
  const binding = bindings.find((row) => row.bucket_id === reference.bucket_id && row.object_name === reference.object_name);
  assert.ok(binding);
  const check = (refs, rows, unbound = []) => evaluateAudit(refs, rows, unbound).exitCode;
  assert.equal(check([reference], [binding]), 0);
  assert.equal(check([reference, reference], [binding]), 1);
  assert.equal(check([{ ...reference, resource_id: null }], [binding]), 1);
  assert.equal(check([reference], [{ ...binding, object_exists: false }]), 1);
  assert.equal(check([reference], [{ ...binding, exact_reference_count: 0 }]), 1);
  assert.equal(check([reference], [binding], [reference]), 1);
  runBindingClassifierSelfTest();
  console.log("Storage audit verified a finalized reference, identity checks, duplicates and missing files.");
}

function runAudit({
  resolveConnection = () => localDatabaseContainer([]),
  loadInventory = readInventory,
} = {}) {
  const connection = resolveConnection();
  const inventory = loadInventory(connection);
  const auditResult = auditInventory(inventory);

  console.log(`Checked ${inventory.references.length} local managed Storage path reference(s).`);
  console.log(`Checked ${inventory.bindings.length} canonical binding(s) and ${inventory.managedObjects.length} unbound managed object(s).`);
  console.log("Authentication mode: credential-independent local PostgreSQL catalog audit.");

  reportAuditResult(inventory, auditResult);
  applyAuditExitCode(auditResult);
}

function auditInventory(inventory) {
  assertCompleteInventory(inventory);
  return evaluateAudit(inventory.references, inventory.bindings, inventory.managedObjects);
}

function assertCompleteInventory(inventory) {
  assert.ok(inventory && typeof inventory === "object", "Storage audit inventory was not returned.");
  for (const key of ["references", "bindings", "managedObjects"]) {
    assert.ok(Array.isArray(inventory[key]), `Storage audit inventory is incomplete: ${key}.`);
  }
}

function inventoryCounts(inventory) {
  assertCompleteInventory(inventory);
  return {
    references: inventory.references.length,
    bindings: inventory.bindings.length,
    managedObjects: inventory.managedObjects.length,
  };
}

function completeInventoryIsEmpty(inventory) {
  const counts = inventoryCounts(inventory);
  return counts.references === 0
    && counts.bindings === 0
    && counts.managedObjects === 0;
}

function applyAuditExitCode(auditResult) {
  process.exitCode = auditResult.exitCode;
}

function completeAuditSql() {
  const scalar = (sql) => sql.trim().replace(/;$/u, "");
  return `
    select pg_catalog.jsonb_build_object(
      'references', (${scalar(referencesAuditSql())}),
      'bindings', (${scalar(bindingsAuditSql())}),
      'managedObjects', (${scalar(managedObjectsAuditSql())})
    )::text;
  `;
}

function referencesAuditSql() {
  return `
    with refs as (${referenceUnion})
    select coalesce(jsonb_agg(to_jsonb(audit) order by bucket_id,object_name,source),'[]'::jsonb)
    from (
      select refs.*,
        binding.resource_kind binding_resource_kind,
        binding.resource_id binding_resource_id,
        binding.state binding_state,
        binding.is_legacy binding_is_legacy,
        private.storage_binding_identity_is_consistent(
          refs.bucket_id,refs.object_name,refs.resource_kind,refs.resource_id
        ) exact_name_valid,
        exists(select 1 from storage.objects object where object.bucket_id=refs.bucket_id and object.name=refs.object_name) object_exists
      from refs
      left join private.storage_object_bindings binding
        on binding.bucket_id=refs.bucket_id and binding.object_name=refs.object_name
    ) audit;
  `;
}

function bindingsAuditSql() {
  return `
    with refs as (${referenceUnion}),
    resources as (${resourceUnion}),
    audit_clock as (
      select (pg_catalog.clock_timestamp())::timestamptz audit_timestamp
    ),
    selected_bindings as (
      select binding.*
      from private.storage_object_bindings binding
    ),
    reference_facts as (
      select binding.bucket_id,binding.object_name,
        count(refs.*)::integer reference_count,
        count(refs.*) filter (
          where refs.resource_kind=binding.resource_kind
            and refs.resource_id=binding.resource_id
        )::integer exact_reference_count,
        count(refs.*) filter (
          where refs.resource_kind=binding.resource_kind
        )::integer kind_reference_count,
        count(refs.*) filter (
          where refs.resource_id=binding.resource_id
        )::integer resource_id_reference_count
      from selected_bindings binding
      left join refs
        on refs.bucket_id=binding.bucket_id and refs.object_name=binding.object_name
      group by binding.bucket_id,binding.object_name
    ),
    resource_facts as (
      select binding.bucket_id,binding.object_name,
        count(resource.*)::integer resource_id_match_count,
        count(resource.*) filter (
          where resource.resource_kind=binding.resource_kind
        )::integer resource_kind_match_count,
        count(resource.*) filter (
          where resource.resource_kind=binding.resource_kind
        )::integer resource_mapping_candidate_count,
        count(resource.*) filter (
          where resource.resource_kind=binding.resource_kind
            and resource.parent_graph_valid
        )::integer resource_parent_match_count,
        count(resource.*) filter (
          where resource.resource_kind=binding.resource_kind
            and resource.parent_graph_valid
            and resource.expected_bucket_id=binding.bucket_id
            and resource.expected_path_prefix is not null
            and binding.object_name like resource.expected_path_prefix || '%'
        )::integer resource_bucket_path_match_count
        ,count(resource.*) filter (
          where resource.resource_kind=binding.resource_kind
            and resource.parent_graph_valid
            and resource.expected_bucket_id=binding.bucket_id
            and resource.expected_path_prefix is not null
            and binding.object_name like resource.expected_path_prefix || '%'
        )::integer resource_exact_identity_count
      from selected_bindings binding
      left join resources resource on resource.resource_id=binding.resource_id
      group by binding.bucket_id,binding.object_name
    )
    select coalesce(jsonb_agg(to_jsonb(audit) order by bucket_id,object_name),'[]'::jsonb)
    from (
      select binding.*,
        reference_facts.reference_count,
        reference_facts.exact_reference_count,
        reference_facts.kind_reference_count,
        reference_facts.resource_id_reference_count,
        resource_facts.resource_id_match_count,
        resource_facts.resource_kind_match_count,
        resource_facts.resource_mapping_candidate_count,
        resource_facts.resource_exact_identity_count,
        resource_facts.resource_parent_match_count,
        resource_facts.resource_bucket_path_match_count,
        exists(select 1 from storage.objects object where object.bucket_id=binding.bucket_id and object.name=binding.object_name) object_exists,
        private.storage_binding_identity_is_consistent(
          binding.bucket_id,binding.object_name,binding.resource_kind,binding.resource_id
        ) exact_name_valid,
        audit_clock.audit_timestamp,
        exists (
          select 1
          from public.organization_memberships membership
          where membership.user_id=binding.reserved_by
            and membership.status='active'
            and membership.role in ('owner','admin')
        ) reservation_actor_valid
      from selected_bindings binding
      join reference_facts using (bucket_id,object_name)
      join resource_facts using (bucket_id,object_name)
      cross join audit_clock
    ) audit;
  `;
}

function managedObjectsAuditSql() {
  return `
    select coalesce(jsonb_agg(jsonb_build_object('bucket_id',object.bucket_id,'object_name',object.name) order by object.bucket_id,object.name),'[]'::jsonb)
    from storage.objects object
    left join private.storage_object_bindings binding
      on binding.bucket_id=object.bucket_id and binding.object_name=object.name
    where object.bucket_id in ('choir-files','concert-recordings')
      and binding.bucket_id is null;
  `;
}

function evaluateAudit(references, bindings, managedObjects) {
  const referenceCounts = new Map();
  for (const reference of references) {
    const key = `${reference.bucket_id}/${reference.object_name}`;
    referenceCounts.set(key, (referenceCounts.get(key) ?? 0) + 1);
  }

  const invalidReferences = references.filter((reference) =>
    !isSafeObjectName(reference.object_name)
    || reference.binding_resource_kind !== reference.resource_kind
    || reference.binding_resource_id !== reference.resource_id
    || reference.binding_state !== "finalized"
    || (!reference.binding_is_legacy && !reference.exact_name_valid)
    || !reference.object_exists
  );
  const collisions = [...referenceCounts].filter(([, count]) => count !== 1);
  const invalidBindings = bindings
    .map((binding) => ({ binding, issues: bindingAuditIssues(binding) }))
    .filter(({ issues }) => issues.length > 0);
  const exitCode = collisions.length > 0
      || invalidReferences.length > 0
      || invalidBindings.length > 0
      || managedObjects.length > 0
    ? 1
    : 0;

  return { collisions, invalidReferences, invalidBindings, managedObjects, exitCode };
}

function bindingAuditIssues(binding) {
  const issues = [];
  if (!isSupportedBinding(binding)) issues.push("unsupported_bucket_resource_kind");
  if (!binding.is_legacy && !binding.exact_name_valid) issues.push("invalid_managed_object_name");

  const cleanupIdentityIsPaired = Boolean(binding.cleanup_token)
    === (number(binding.cleanup_generation) > 0 && Boolean(binding.cleanup_requested_at));
  const cleanupAuthorizationIsPaired = [
    binding.cleanup_authorized_by,
    binding.cleanup_authorized_generation,
    binding.cleanup_authorized_at,
    binding.cleanup_authorization_expires_at,
  ].every(Boolean) || [
    binding.cleanup_authorized_by,
    binding.cleanup_authorized_generation,
    binding.cleanup_authorized_at,
    binding.cleanup_authorization_expires_at,
  ].every((value) => !value);
  if (!cleanupIdentityIsPaired) issues.push("cleanup_identity_mismatch");
  if (!cleanupAuthorizationIsPaired) issues.push("cleanup_authorization_incomplete");

  if (binding.state === "finalized" || binding.state === "claimed") {
    if (number(binding.reference_count) !== 1) issues.push(`${binding.state}_invalid_reference_count`);
    if (number(binding.exact_reference_count) !== 1) issues.push(`${binding.state}_reference_identity_mismatch`);
    if (!binding.object_exists) issues.push(`${binding.state}_missing_object`);
    return issues;
  }

  if (binding.state === "ready") {
    if (number(binding.reference_count) !== 0) issues.push("ready_invalid_reference_count");
    if (!binding.object_exists) issues.push("ready_missing_object");
    if (!isUuid(binding.reservation_token)) issues.push("ready_missing_reservation_token");
    if (!isUuid(binding.reserved_by)) issues.push("ready_missing_reserving_actor");
    if (isUuid(binding.reserved_by) && !binding.reservation_actor_valid) {
      issues.push("ready_reserving_actor_invalid");
    }
    if (!timestampIsStrictlyAfter(binding.expires_at, binding.audit_timestamp)) issues.push("ready_stale");
    if (number(binding.resource_exact_identity_count) === 0) issues.push("ready_missing_exact_resource");
    if (
      number(binding.resource_exact_identity_count) > 1
      || number(binding.resource_mapping_candidate_count) > 1
    ) issues.push("ready_ambiguous_resource_candidates");
    if (number(binding.resource_id_match_count) === 0) issues.push("ready_missing_resource_id");
    if (
      number(binding.resource_id_match_count) > 0
      && number(binding.resource_kind_match_count) === 0
    ) issues.push("ready_wrong_resource_table_kind");
    if (
      number(binding.resource_kind_match_count) > 0
      && number(binding.resource_parent_match_count) === 0
    ) issues.push("ready_resource_parent_mismatch");
    if (
      number(binding.resource_parent_match_count) > 0
      && number(binding.resource_bucket_path_match_count) === 0
    ) issues.push("ready_bucket_path_mismatch");
    if (
      number(binding.reference_count) > 0
      && number(binding.kind_reference_count) > 0
      && number(binding.resource_id_reference_count) === 0
    ) issues.push("ready_resource_id_mismatch");
    return issues;
  }

  if (binding.state === "cleanup") {
    if (number(binding.reference_count) !== 0) issues.push("cleanup_live_reference");
    if (
      !isUuid(binding.cleanup_token)
      || number(binding.cleanup_generation) <= 0
      || !binding.cleanup_requested_at
    ) issues.push("cleanup_identity_mismatch");
    if (
      !isUuid(binding.cleanup_authorized_by)
      || !binding.cleanup_authorized_at
      || !binding.cleanup_authorization_expires_at
      || number(binding.cleanup_authorized_generation) <= 0
    ) {
      issues.push("cleanup_authorization_missing");
    } else {
      if (number(binding.cleanup_authorized_generation) !== number(binding.cleanup_generation)) {
        issues.push("cleanup_authorized_generation_mismatch");
      }
      if (number(binding.cleanup_authorized_generation) > number(binding.cleanup_generation)) {
        issues.push("cleanup_authorized_generation_future");
      }
      if (!timestampIsAtOrAfter(binding.cleanup_authorized_at, binding.cleanup_requested_at)) {
        issues.push("cleanup_authorization_predates_request");
      }
      if (!cleanupAuthorizationExpiryIsExact(binding)) {
        issues.push("cleanup_authorization_expiry_mismatch");
      }
      if (!cleanupAuthorizationIsFresh(binding)) issues.push("stale_cleanup_authorization");
    }
    return [...new Set(issues)];
  }

  if (["released", "expired", "retired"].includes(binding.state)) {
    if (number(binding.reference_count) !== 0) issues.push(`${binding.state}_live_reference`);
    if (binding.object_exists) issues.push(`${binding.state}_object_present`);
    if (binding.state === "expired" && binding.cleanup_token) issues.push("expired_cleanup_identity_present");
    if (
      binding.cleanup_authorized_by
      || binding.cleanup_authorized_generation
      || binding.cleanup_authorized_at
      || binding.cleanup_authorization_expires_at
    ) issues.push(`${binding.state}_cleanup_authorization_present`);
    return issues;
  }

  if (binding.state !== "reserved") issues.push("unsupported_lifecycle_state");
  if (number(binding.reference_count) !== 0) issues.push("reserved_live_reference");
  return issues;
}

function cleanupAuthorizationIsFresh(binding) {
  return timestampIsStrictlyAfter(
    binding.cleanup_authorization_expires_at,
    binding.audit_timestamp,
  );
}

function cleanupAuthorizationExpiryIsExact(binding) {
  const authorizedAt = Date.parse(binding.cleanup_authorized_at);
  const expiresAt = Date.parse(binding.cleanup_authorization_expires_at);
  return Number.isFinite(authorizedAt)
    && Number.isFinite(expiresAt)
    && expiresAt - authorizedAt === 15 * 60 * 1000;
}

function timestampIsAtOrAfter(candidate, baseline) {
  const candidateTimestamp = Date.parse(candidate);
  const baselineTimestamp = Date.parse(baseline);
  return Number.isFinite(candidateTimestamp)
    && Number.isFinite(baselineTimestamp)
    && candidateTimestamp >= baselineTimestamp;
}

function timestampIsStrictlyAfter(candidate, baseline) {
  const candidateTimestamp = Date.parse(candidate);
  const baselineTimestamp = Date.parse(baseline);
  return Number.isFinite(candidateTimestamp)
    && Number.isFinite(baselineTimestamp)
    && candidateTimestamp > baselineTimestamp;
}

function reportAuditResult(inventory, auditResult) {
  if (auditResult.exitCode === 0) {
    if (completeInventoryIsEmpty(inventory)) {
      console.log("STORAGE_AUDIT_RESULT=empty_non_substantive");
      console.log("Database connectivity succeeded and required catalog/table access succeeded.");
      console.log("No persistent managed references, bindings, or Storage objects were available for inspection.");
      console.log("No substantive Storage lifecycle evidence was available from this empty persistent inventory.");
      console.log("Use --populated-regression against a disposable project with the media fixture.");
      console.log("No remote or credential-dependent evidence is implied.");
      return;
    }
    console.log("STORAGE_AUDIT_RESULT=populated_consistent");
    console.log("Populated managed Storage references, bindings, lifecycle states, and objects are bidirectionally consistent.");
    return;
  }

  for (const [key, count] of auditResult.collisions) {
    console.error(`Collision: ${key} has ${count} references.`);
  }
  for (const reference of auditResult.invalidReferences) {
    console.error(`Invalid reference: ${reference.source} ${reference.resource_id} -> ${reference.bucket_id}/${reference.object_name}.`);
  }
  for (const { binding, issues } of auditResult.invalidBindings) {
    console.error(`Invalid binding: ${binding.bucket_id}/${binding.object_name} state=${binding.state} issues=${issues.join(",")}.`);
  }
  for (const object of auditResult.managedObjects) {
    console.error(`Unbound managed object: ${object.bucket_id}/${object.object_name}.`);
  }
}

function runBindingClassifierSelfTest() {
  const auditTimestamp = "2026-08-13T12:00:00.000Z";
  const healthyReady = {
    bucket_id: "choir-files",
    object_name: "pieces/audit/audio/1700000000000-89000000-0000-4000-8000-000000000001-file.wav",
    resource_kind: "piece_file",
    state: "ready",
    is_legacy: false,
    exact_name_valid: true,
    reference_count: 0,
    exact_reference_count: 0,
    kind_reference_count: 0,
    resource_id_reference_count: 0,
    resource_id_match_count: 1,
    resource_kind_match_count: 1,
    resource_mapping_candidate_count: 1,
    resource_exact_identity_count: 1,
    resource_parent_match_count: 1,
    resource_bucket_path_match_count: 1,
    object_exists: true,
    expires_at: "2026-08-13T13:00:00.000Z",
    reservation_token: "89000000-0000-4000-8000-000000000010",
    reserved_by: "89000000-0000-4000-8000-000000000011",
    reservation_actor_valid: true,
    cleanup_token: null,
    cleanup_generation: 0,
    cleanup_requested_at: null,
    cleanup_authorized_by: null,
    cleanup_authorized_generation: null,
    cleanup_authorized_at: null,
    cleanup_authorization_expires_at: null,
    audit_timestamp: auditTimestamp,
  };
  const healthyCleanup = {
    ...healthyReady,
    state: "cleanup",
    resource_id_match_count: 0,
    resource_kind_match_count: 0,
    resource_mapping_candidate_count: 0,
    resource_exact_identity_count: 0,
    resource_parent_match_count: 0,
    resource_bucket_path_match_count: 0,
    cleanup_token: "89000000-0000-4000-8000-000000000002",
    cleanup_generation: 2,
    cleanup_requested_at: "2026-08-13T11:58:00.000Z",
    cleanup_authorized_by: "89000000-0000-4000-8000-000000000003",
    cleanup_authorized_generation: 2,
    cleanup_authorized_at: "2026-08-13T11:59:00.000Z",
    cleanup_authorization_expires_at: "2026-08-13T12:14:00.000Z",
  };

  assertIssues("valid_ready", healthyReady, []);
  assertIssues("ready_missing_exact_resource", {
    ...healthyReady,
    resource_id_match_count: 0,
    resource_kind_match_count: 0,
    resource_mapping_candidate_count: 0,
    resource_exact_identity_count: 0,
    resource_parent_match_count: 0,
    resource_bucket_path_match_count: 0,
  }, ["ready_missing_exact_resource", "ready_missing_resource_id"]);
  assertIssues("ready_wrong_kind", {
    ...healthyReady,
    resource_kind_match_count: 0,
    resource_mapping_candidate_count: 0,
    resource_exact_identity_count: 0,
    resource_parent_match_count: 0,
    resource_bucket_path_match_count: 0,
  }, ["ready_missing_exact_resource", "ready_wrong_resource_table_kind"]);
  assertIssues("ready_ambiguous_exact_identity", {
    ...healthyReady,
    resource_id_match_count: 2,
    resource_kind_match_count: 2,
    resource_mapping_candidate_count: 2,
    resource_exact_identity_count: 2,
    resource_parent_match_count: 2,
    resource_bucket_path_match_count: 2,
  }, ["ready_ambiguous_resource_candidates"]);
  assertIssues("ready_wrong_resource_id", {
    ...healthyReady,
    reference_count: 1,
    kind_reference_count: 1,
    resource_id_reference_count: 0,
  }, ["ready_invalid_reference_count", "ready_resource_id_mismatch"]);
  assertIssues("ready_wrong_bucket_path", {
    ...healthyReady,
    resource_exact_identity_count: 0,
    resource_bucket_path_match_count: 0,
  }, ["ready_bucket_path_mismatch", "ready_missing_exact_resource"]);
  assertIssues("ready_wrong_parent", {
    ...healthyReady,
    resource_exact_identity_count: 0,
    resource_parent_match_count: 0,
    resource_bucket_path_match_count: 0,
  }, ["ready_missing_exact_resource", "ready_resource_parent_mismatch"]);
  assertIssues("ready_missing_reservation_token", {
    ...healthyReady,
    reservation_token: null,
  }, ["ready_missing_reservation_token"]);
  assertIssues("ready_missing_reserving_actor", {
    ...healthyReady,
    reserved_by: null,
    reservation_actor_valid: false,
  }, ["ready_missing_reserving_actor"]);
  assertIssues("ready_foreign_reserving_actor", {
    ...healthyReady,
    reservation_actor_valid: false,
  }, ["ready_reserving_actor_invalid"]);
  assertIssues("ready_missing_object", {
    ...healthyReady,
    object_exists: false,
  }, ["ready_missing_object"]);
  assertIssues("ready_stale", {
    ...healthyReady,
    expires_at: auditTimestamp,
  }, ["ready_stale"]);
  assertIssues("ready_invalid_reference_count", {
    ...healthyReady,
    reference_count: 1,
    exact_reference_count: 1,
    kind_reference_count: 1,
    resource_id_reference_count: 1,
  }, ["ready_invalid_reference_count"]);
  assertIssues("finalized_orphan", {
    ...healthyReady,
    state: "finalized",
  }, ["finalized_invalid_reference_count", "finalized_reference_identity_mismatch"]);
  assertIssues("valid_cleanup", healthyCleanup, []);
  assertIssues("stale_cleanup_authorization", {
    ...healthyCleanup,
    cleanup_requested_at: "2026-08-13T11:44:00.000Z",
    cleanup_authorized_at: "2026-08-13T11:45:00.000Z",
    cleanup_authorization_expires_at: auditTimestamp,
  }, ["stale_cleanup_authorization"]);
  assertIssues("previous_cleanup_generation", {
    ...healthyCleanup,
    cleanup_authorized_generation: 1,
  }, ["cleanup_authorized_generation_mismatch"]);
  assertIssues("future_cleanup_generation", {
    ...healthyCleanup,
    cleanup_authorized_generation: 3,
  }, ["cleanup_authorized_generation_future", "cleanup_authorized_generation_mismatch"]);
  assertIssues("missing_cleanup_authorization", {
    ...healthyCleanup,
    cleanup_authorized_by: null,
    cleanup_authorized_generation: null,
    cleanup_authorized_at: null,
    cleanup_authorization_expires_at: null,
  }, ["cleanup_authorization_missing"]);
  assertIssues("missing_authorized_generation", {
    ...healthyCleanup,
    cleanup_authorized_generation: null,
  }, ["cleanup_authorization_incomplete", "cleanup_authorization_missing"]);
  assertIssues("authorization_predates_request", {
    ...healthyCleanup,
    cleanup_requested_at: "2026-08-13T11:59:00.000Z",
    cleanup_authorized_at: "2026-08-13T11:58:00.000Z",
    cleanup_authorization_expires_at: "2026-08-13T12:13:00.000Z",
  }, ["cleanup_authorization_predates_request"]);
  assertIssues("cleanup_live_reference", {
    ...healthyCleanup,
    reference_count: 1,
  }, ["cleanup_live_reference"]);
  assertIssues("retired_cleanup_not_stale", {
    ...healthyCleanup,
    state: "retired",
    object_exists: false,
    cleanup_authorized_by: null,
    cleanup_authorized_generation: null,
    cleanup_authorized_at: null,
    cleanup_authorization_expires_at: null,
  }, []);
}

function assertIssues(label, binding, expected) {
  assert.deepEqual(
    bindingAuditIssues(binding).sort(),
    [...expected].sort(),
    `Storage audit classifier drifted for ${label}`,
  );
}

function runAuditReportingSelfTest() {
  const runCase = (caseName) => executeProcess(process.execPath, [
    "scripts/audit-storage-paths.mjs",
    "--reporting-fixture",
    caseName,
  ], {
    description: `Storage audit reporting fixture ${caseName}`,
    allowedStatuses: [0, 1],
    returnStatus: true,
  });

  const empty = runCase("empty");
  assert.equal(empty.status, 0, "Empty Storage audit reporting fixture must exit zero");
  assert.match(empty.stdout, /STORAGE_AUDIT_RESULT=empty_non_substantive/u);
  assert.match(empty.stdout, /Database connectivity succeeded and required catalog\/table access succeeded/u);
  assert.match(empty.stdout, /No persistent managed references, bindings, or Storage objects were available for inspection/u);
  assert.match(empty.stdout, /No substantive Storage lifecycle evidence was available/u);
  assert.match(empty.stdout, /Use --populated-regression against a disposable project with the media fixture/u);
  assert.match(empty.stdout, /No remote or credential-dependent evidence is implied/u);
  assert.doesNotMatch(empty.stdout, /STORAGE_AUDIT_RESULT=populated_consistent|bidirectionally consistent/u);

  const populated = runCase("populated-valid");
  assert.equal(populated.status, 0, "Valid populated Storage audit reporting fixture must exit zero");
  assert.match(populated.stdout, /STORAGE_AUDIT_RESULT=populated_consistent/u);
  assert.doesNotMatch(populated.stdout, /STORAGE_AUDIT_RESULT=empty_non_substantive/u);

  const invalid = runCase("populated-invalid");
  const invalidOutput = `${invalid.stdout}\n${invalid.stderr}`;
  assert.equal(invalid.status, 1, "Invalid populated Storage audit reporting fixture must exit nonzero");
  assert.doesNotMatch(invalidOutput, /STORAGE_AUDIT_RESULT=(?:empty_non_substantive|populated_consistent)/u);
  assert.match(invalidOutput, /ready_missing_reservation_token/u);

  const queryFailure = executeProcess(process.execPath, [
    "scripts/audit-storage-paths.mjs",
    "--query-failure-fixture",
  ], {
    description: "Storage audit query failure reporting fixture",
    allowedStatuses: [1],
    returnStatus: true,
  });
  const queryFailureOutput = `${queryFailure.stdout}\n${queryFailure.stderr}`;
  assert.equal(queryFailure.status, 1, "Storage audit query failure fixture must exit nonzero");
  assert.doesNotMatch(queryFailureOutput, /STORAGE_AUDIT_RESULT=(?:empty_non_substantive|populated_consistent)/u);
  assert.doesNotMatch(queryFailureOutput, /FAKE_EMPTY_AUDIT_PASSWORD|postgresql:\/\/audit:/u);
  assert.match(queryFailureOutput, /permission denied while reading managed Storage inventory/u);
}

function runReportingFixtureCase(caseName) {
  const inventory = reportingFixtureInventory(caseName);
  runAudit({
    resolveConnection: () => ({}),
    loadInventory: () => inventory,
  });
}

function reportingFixtureInventory(caseName) {
  if (caseName === "empty") {
    return { references: [], bindings: [], managedObjects: [] };
  }
  const validReady = {
    bucket_id: "choir-files",
    object_name: "pieces/audit/audio/1700000000000-89000000-0000-4000-8000-000000000001-file.wav",
    resource_kind: "piece_file",
    state: "ready",
    is_legacy: false,
    exact_name_valid: true,
    reference_count: 0,
    exact_reference_count: 0,
    kind_reference_count: 0,
    resource_id_reference_count: 0,
    resource_id_match_count: 1,
    resource_kind_match_count: 1,
    resource_mapping_candidate_count: 1,
    resource_exact_identity_count: 1,
    resource_parent_match_count: 1,
    resource_bucket_path_match_count: 1,
    object_exists: true,
    expires_at: "2026-08-13T13:00:00.000Z",
    reservation_token: "89000000-0000-4000-8000-000000000010",
    reserved_by: "89000000-0000-4000-8000-000000000011",
    reservation_actor_valid: true,
    cleanup_token: null,
    cleanup_generation: 0,
    cleanup_requested_at: null,
    cleanup_authorized_by: null,
    cleanup_authorized_generation: null,
    cleanup_authorized_at: null,
    cleanup_authorization_expires_at: null,
    audit_timestamp: "2026-08-13T12:00:00.000Z",
  };
  if (caseName === "populated-valid") {
    return { references: [], bindings: [validReady], managedObjects: [] };
  }
  if (caseName === "populated-invalid") {
    return {
      references: [],
      bindings: [{ ...validReady, reservation_token: null }],
      managedObjects: [],
    };
  }
  throw new Error(`Unknown Storage audit reporting fixture: ${caseName}`);
}

function runQueryFailureFixture() {
  const marker = "FAKE_EMPTY_AUDIT_PASSWORD";
  const fakeUrl = `postgresql://audit:${marker}@127.0.0.1:5432/database`;
  runAudit({
    resolveConnection: () => ({}),
    loadInventory: () => {
      throw redactedError(
        `permission denied while reading managed Storage inventory from ${fakeUrl}`,
        new Error(`query failed with ${marker}`),
        [marker, fakeUrl],
      );
    },
  });
}

function isSupportedBinding(binding) {
  return binding.bucket_id === "concert-recordings"
    ? binding.resource_kind === "concert_recording"
    : binding.bucket_id === "choir-files"
      && [
        "piece_file",
        "piece_reference_recording",
        "learning_resource_pdf",
        "learning_resource_musicxml",
        "learning_resource_audio",
      ].includes(binding.resource_kind);
}

function isSafeObjectName(objectName) {
  return typeof objectName === "string"
    && objectName.length >= 1
    && objectName.length <= 512
    && objectName.trim() === objectName
    && /^[a-z0-9][a-z0-9._/-]*$/u.test(objectName)
    && !/(^|\/)\.{1,2}(\/|$)/u.test(objectName)
    && !objectName.includes("..")
    && !objectName.includes("//");
}

function number(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function isUuid(value) {
  return typeof value === "string"
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(value);
}

function executeProcess(command, processArgs, {
  description = command,
  env = process.env,
  secrets = [],
  timeout = 30_000,
  allowSensitiveCapture = false,
  allowedStatuses = [0],
  returnStatus = false,
  spawn = spawnSync,
} = {}) {
  if (process.env.AUDIT_STORAGE_DEBUG === "1") {
    console.error(`Storage audit debug: ${redactText(description, secrets)}`);
  }
  const result = spawn(command, processArgs, {
    cwd: root,
    encoding: "utf8",
    shell: false,
    env,
    timeout,
  });
  const stdout = String(result.stdout ?? "");
  const stderr = String(result.stderr ?? "");
  if (!allowSensitiveCapture && containsSecret(stdout + stderr, secrets)) {
    throw redactedError(`${description} produced credential-bearing output.`);
  }
  if (result.error) {
    const kind = result.error.code === "ETIMEDOUT" ? "timed out" : "failed to start";
    throw redactedError(`${description} ${kind}.`, result.error, secrets);
  }
  if (!allowedStatuses.includes(result.status)) {
    const detail = redactText(stderr || stdout || "no child output", secrets);
    throw redactedError(`${description} exited ${result.status}: ${detail}`, undefined, secrets);
  }
  return returnStatus ? { stdout, stderr, status: result.status } : stdout;
}

function redactedError(message, cause, secrets = []) {
  const safeCause = cause
    ? new Error(redactText(`${cause.name ?? "Error"}: ${cause.message ?? "child process failure"}`, secrets))
    : undefined;
  return new Error(redactText(message, secrets), safeCause ? { cause: safeCause } : undefined);
}

function containsSecret(value, secrets = []) {
  return secrets.filter(Boolean).some((secret) => String(value).includes(secret))
    || /(?:postgresql|postgres):\/\/[^\s"']+/iu.test(String(value))
    || /(?:DB_URL|PGPASSWORD)\s*=\s*[^\s"']+/iu.test(String(value));
}

function redactText(value, secrets = []) {
  let safe = String(value ?? "");
  for (const secret of secrets.filter(Boolean)) safe = safe.split(secret).join("[REDACTED]");
  return safe
    .replace(/(?:postgresql|postgres):\/\/[^\s"']+/giu, "[REDACTED_DB_URL]")
    .replace(/((?:DB_URL|PGPASSWORD)\s*=\s*)[^\s"']+/giu, "$1[REDACTED]");
}

function runRedactionSelfTest() {
  const marker = "FAKE_STORAGE_AUDIT_PASSWORD_7f31";
  const fakeUrl = `postgresql://audit:${marker}@127.0.0.1:5432/database`;
  const collect = (callback) => {
    try {
      return String(callback());
    } catch (error) {
      const messages = [];
      let current = error;
      while (current) {
        messages.push(String(current.message ?? current));
        current = current.cause;
      }
      return messages.join(" | ");
    }
  };
  const fakeResult = (overrides = {}) => ({
    status: 0, stdout: "safe output", stderr: "", error: undefined, ...overrides,
  });
  const probes = [
    collect(() => executeProcess("probe", [fakeUrl], {
      description: `successful probe ${fakeUrl}`,
      secrets: [marker, fakeUrl],
      spawn: () => fakeResult({ stdout: marker }),
    })),
    collect(() => executeProcess("probe", [fakeUrl], {
      description: `nonzero probe ${fakeUrl}`,
      secrets: [marker, fakeUrl],
      spawn: () => fakeResult({ status: 7, stderr: "safe failure" }),
    })),
    collect(() => executeProcess("probe", [fakeUrl], {
      description: `spawn probe ${fakeUrl}`,
      secrets: [marker, fakeUrl],
      spawn: () => fakeResult({ status: null, error: Object.assign(new Error(`spawn ${marker}`), { code: "ENOENT" }) }),
    })),
    collect(() => executeProcess("probe", [fakeUrl], {
      description: `timeout probe ${fakeUrl}`,
      secrets: [marker, fakeUrl],
      spawn: () => fakeResult({ status: null, error: Object.assign(new Error(`timeout ${marker}`), { code: "ETIMEDOUT" }) }),
    })),
    redactText(`debug ${fakeUrl} ${marker}`, [marker, fakeUrl]),
    collect(() => { throw redactedError(`outer ${marker}`, new Error(`inner ${fakeUrl}`), [marker, fakeUrl]); }),
  ];
  for (const output of probes) {
    assert.ok(!output.includes(marker), "Storage audit redaction leaked the fake password marker");
    assert.ok(!output.includes(fakeUrl), "Storage audit redaction leaked the fake database URL");
  }
}
