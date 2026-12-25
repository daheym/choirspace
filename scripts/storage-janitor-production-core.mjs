import { createHash } from "node:crypto";
import { serviceRoleCredentialIssue } from "../lib/supabase/service-role-credential.mjs";
import {
  approvedWorkerProject,
  protectedProject,
} from "./lib/project-guard.mjs";

export const STORAGE_JANITOR_ALLOWED_MODES = Object.freeze([
  "dry-run",
  "observe",
  "delete",
]);
export class StorageJanitorTargetError extends Error {
  constructor(reason) {
    super(reason);
    this.name = "StorageJanitorTargetError";
    this.reason = reason;
  }
}

function refuse(reason) {
  throw new StorageJanitorTargetError(reason);
}

function configurationTextIssue(value) {
  if (typeof value !== "string" || value.length === 0) return "missing";
  if (/\r|\n/u.test(value)) return "contains_line_break";
  if (/\uFEFF/u.test(value)) return "contains_bom";
  if (value !== value.trim()) return "contains_surrounding_whitespace";
  return null;
}

export function resolveStorageJanitorTarget(environment = process.env) {
  const rawUrl = environment.SUPABASE_URL;
  const urlIssue = configurationTextIssue(rawUrl);
  if (urlIssue) refuse(`supabase_url_${urlIssue}`);

  const expectedProjectRef = environment.EXPECTED_SUPABASE_PROJECT_REF;
  const refIssue = configurationTextIssue(expectedProjectRef);
  if (refIssue) refuse(`expected_project_ref_${refIssue}`);
  if (protectedProject(expectedProjectRef)) {
    refuse("protected_legacy_project_refused");
  }
  if (!approvedWorkerProject(environment, expectedProjectRef)) {
    refuse("unapproved_expected_project_ref");
  }

  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    refuse("malformed_supabase_url");
  }
  if (
    parsed.protocol !== "https:"
    || parsed.hostname !== `${expectedProjectRef}.supabase.co`
    || parsed.port !== ""
    || parsed.pathname !== "/"
    || parsed.search !== ""
    || parsed.hash !== ""
    || parsed.username !== ""
    || parsed.password !== ""
  ) {
    refuse("supabase_url_project_ref_mismatch");
  }

  const keyIssue = serviceRoleCredentialIssue(
    environment.SUPABASE_SERVICE_ROLE_KEY,
  );
  if (keyIssue) refuse(keyIssue);

  const configuredMode = environment.STORAGE_JANITOR_MODE;
  if (!STORAGE_JANITOR_ALLOWED_MODES.includes(configuredMode)) {
    refuse("missing_or_invalid_storage_janitor_mode");
  }
  const deleteFlag = environment.STORAGE_JANITOR_DELETE_ENABLED;
  if (!new Set(["false", "true"]).has(deleteFlag)) {
    refuse("missing_or_invalid_storage_janitor_delete_flag");
  }

  return Object.freeze({
    configuredDeleteEnabled: deleteFlag === "true",
    configuredMode,
    host: parsed.hostname,
    projectRef: expectedProjectRef,
    url: parsed.origin,
  });
}

export function storageObjectIdentity(bucket, objectName) {
  return `${bucket}\0${objectName}`;
}

function sha256(source) {
  return createHash("sha256").update(source).digest("hex");
}

export function storageObjectIdentitySha256(bucket, objectName) {
  return sha256(storageObjectIdentity(bucket, objectName));
}

function identitySha256(entry) {
  if (typeof entry.identity_sha256 === "string") return entry.identity_sha256;
  return storageObjectIdentitySha256(entry.bucket_id, entry.object_name);
}

export function validateCurrentStorageReferences(snapshot) {
  if (
    snapshot?.format !== "storage-janitor-current-references-v1"
    || !Array.isArray(snapshot.references)
    || !Number.isSafeInteger(snapshot.reference_count)
    || snapshot.reference_count !== snapshot.references.length
    || snapshot.reference_count > 10_000
    || snapshot.references.some((entry) =>
      !entry || !/^[0-9a-f]{64}$/u.test(entry.identity_sha256 ?? "")
      || typeof entry.binding_matches !== "boolean")
  ) throw new Error("postgrest_current_references_invalid");
  return snapshot.references;
}

// New installations have no imported history or retired rollback set.
// Authorization is based on the fresh reference snapshot and live bindings.
// Any unclassified physical object is still a blocker.
export function loadProductionStorageBaseline() {
  return Object.freeze({ retiredSources: Object.freeze([]) });
}
function metadataSize(object) {
  const value = object.metadata?.size ?? object.object_size_bytes;
  if (typeof value !== "number" && !(typeof value === "string" && /^\d+$/u.test(value))) {
    return null;
  }
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

function sameInstant(left, right) {
  const leftTime = new Date(left).getTime();
  const rightTime = new Date(right).getTime();
  return Number.isFinite(leftTime) && leftTime === rightTime;
}

function candidateCategory(candidate, now, config) {
  if (candidate.lifecycle_class === "lifecycle_known_cleanup") {
    return "LEDGER_CLEANUP_ELIGIBLE";
  }
  if (candidate.lifecycle_class === "stale_reservation") {
    return "EXPIRED_RESERVATION_ELIGIBLE";
  }
  if (candidate.lifecycle_class !== "unbound_orphan") return "UNKNOWN_BLOCKER";
  if (candidate.automatic_delete_enabled !== false) return "UNKNOWN_BLOCKER";
  if (candidate.manual_gate_eligible === true) {
    return "UNBOUND_MANUAL_DELETE_ELIGIBLE";
  }
  const createdAt = new Date(candidate.storage_object_created_at).getTime();
  const minimumAgeMs = config.unboundMinimumAgeDays * 86_400_000;
  if (
    !Number.isFinite(createdAt)
    || createdAt > now.getTime() - minimumAgeMs
  ) {
    return "UNBOUND_REOBSERVATION_PENDING";
  }
  return Number(candidate.observation_count ?? 0) === 0
    ? "UNBOUND_FIRST_OBSERVATION"
    : "UNBOUND_REOBSERVATION_PENDING";
}

function countCategories(candidates, now, config) {
  const result = Object.fromEntries([
    "LEDGER_CLEANUP_ELIGIBLE",
    "EXPIRED_RESERVATION_ELIGIBLE",
    "UNBOUND_FIRST_OBSERVATION",
    "UNBOUND_REOBSERVATION_PENDING",
    "UNBOUND_MANUAL_DELETE_ELIGIBLE",
    "RETIRED_ROLLBACK_SOURCE",
    "RETIRED_ROLLBACK_CLOSED_OUT",
    "AUTHORITATIVE_KEEP",
    "UNKNOWN_BLOCKER",
  ].map((category) => [category, 0]));
  for (const candidate of candidates) {
    result[candidateCategory(candidate, now, config)] += 1;
  }
  return result;
}

export function reconcileProductionStorage({
  baseline,
  config,
  ledgerCandidates,
  now,
  objects,
  references,
  reservedBytes,
  unboundCandidates,
}) {
  const blockers = [];
  const objectMap = new Map();
  for (const object of objects) {
    const identity = identitySha256(object);
    if (objectMap.has(identity)) blockers.push("duplicate_physical_object_identity");
    objectMap.set(identity, object);
  }
  const referenceCounts = new Map();
  for (const reference of references) {
    const identity = identitySha256(reference);
    referenceCounts.set(identity, (referenceCounts.get(identity) ?? 0) + 1);
  }
  if ([...referenceCounts.values()].some((count) => count !== 1)) {
    blockers.push("duplicate_application_reference_identity");
  }

  const retiredExpected = new Map(baseline.retiredSources.map((entry) => [
    identitySha256(entry),
    entry,
  ]));
  const ledgerMap = new Map(ledgerCandidates.map((entry) => [
    identitySha256(entry),
    entry,
  ]));
  const unboundMap = new Map(unboundCandidates.map((entry) => [
    identitySha256(entry),
    entry,
  ]));

  const authoritative = [];
  for (const reference of references) {
    const identity = identitySha256(reference);
    const object = objectMap.get(identity);
    if (reference.binding_matches !== true) {
      blockers.push("reference_finalized_binding_mismatch");
    }
    if (!object) blockers.push("referenced_object_missing");
    else {
      if (metadataSize(reference) === null
        || metadataSize(object) !== metadataSize(reference)) {
        blockers.push("reference_binding_size_mismatch");
      }
      authoritative.push(object);
    }
  }
  const retired = [];
  const retiredClosedOut = [];
  for (const [identity, expected] of retiredExpected) {
    const object = objectMap.get(identity);
    if (referenceCounts.has(identity)) blockers.push("retired_source_is_referenced");
    if (ledgerMap.has(identity)) blockers.push("retired_source_in_ledger_cleanup");
    if (unboundMap.has(identity)) blockers.push("retired_source_classified_unbound");
    if (!object) {
      retiredClosedOut.push(expected);
      continue;
    }
    blockers.push("retired_rollback_source_reappeared_after_closeout");
    if (metadataSize(object) !== expected.object_size_bytes) {
      blockers.push("retired_rollback_source_size_changed");
    }
    retired.push(object);
  }

  for (const candidate of unboundCandidates) {
    const identity = identitySha256(candidate);
    const object = objectMap.get(identity);
    if (!object) {
      blockers.push("unbound_candidate_missing_from_storage_api");
      continue;
    }
    if (
      object.id !== candidate.storage_object_id
      || !sameInstant(object.created_at, candidate.storage_object_created_at)
      || !sameInstant(object.updated_at, candidate.storage_object_updated_at)
      || metadataSize(object) !== Number(candidate.object_size_bytes)
    ) {
      blockers.push("unbound_candidate_metadata_mismatch");
    }
    if (referenceCounts.has(identity)) {
      blockers.push("unbound_candidate_has_application_reference");
    }
  }
  for (const candidate of [...ledgerCandidates, ...unboundCandidates]) {
    if (ledgerMap.has(identitySha256(candidate)) && referenceCounts.has(identitySha256(candidate))) {
      blockers.push("ledger_candidate_has_application_reference");
    }
    if (candidateCategory(candidate, now, config) === "UNKNOWN_BLOCKER") {
      blockers.push("unknown_janitor_candidate_class");
    }
  }

  const classifiedIdentities = new Set([
    ...referenceCounts.keys(),
    ...retiredExpected.keys(),
    ...ledgerMap.keys(),
    ...unboundMap.keys(),
  ]);
  const unknownObjects = [...objectMap.entries()]
    .filter(([identity]) => !classifiedIdentities.has(identity))
    .map(([, object]) => object);
  if (unknownObjects.length > 0) blockers.push("unclassified_physical_object");
  if (!Number.isSafeInteger(reservedBytes) || reservedBytes < 0) {
    blockers.push("invalid_held_reservation_byte_total");
  }

  const categories = countCategories(
    [...ledgerCandidates, ...unboundCandidates],
    now,
    config,
  );
  categories.RETIRED_ROLLBACK_SOURCE = retired.length;
  categories.RETIRED_ROLLBACK_CLOSED_OUT = retiredClosedOut.length;
  categories.AUTHORITATIVE_KEEP = authoritative.length;
  categories.UNKNOWN_BLOCKER = unknownObjects.length
    + categories.UNKNOWN_BLOCKER
    + blockers.length;

  const sumBytes = (entries) => entries.reduce((total, entry) =>
    total + Number(metadataSize(entry) ?? 0), 0);
  const uniqueBlockers = [...new Set(blockers)].sort();
  return {
    blockers: uniqueBlockers,
    categories,
    inventory: {
      authoritative_bytes: sumBytes(authoritative),
      authoritative_objects: authoritative.length,
      held_reservation_bytes: reservedBytes,
      historical_unbound_bytes: sumBytes(unboundCandidates),
      historical_unbound_objects: unboundCandidates.length,
      ledger_candidates: ledgerCandidates.length,
      physical_protected_bytes: sumBytes(objects),
      physical_protected_objects: objects.length,
      retired_rollback_bytes: sumBytes(retired),
      retired_rollback_bytes_closed_out: sumBytes(retiredClosedOut),
      retired_rollback_sources_closed_out: retiredClosedOut.length,
      retired_rollback_sources: retired.length,
      unknown_objects: unknownObjects.length,
    },
    ok: uniqueBlockers.length === 0,
  };
}

export function storageInventoryFingerprint(objects) {
  return sha256(JSON.stringify([...objects]
    .map((object) => ({
      bucket_id: object.bucket_id,
      created_at: object.created_at,
      id: object.id,
      metadata: object.metadata ?? null,
      object_name: object.object_name,
      updated_at: object.updated_at,
      user_metadata: object.user_metadata ?? null,
      version: object.version ?? null,
    }))
    .sort((left, right) =>
      storageObjectIdentity(left.bucket_id, left.object_name)
        .localeCompare(storageObjectIdentity(right.bucket_id, right.object_name)))));
}
