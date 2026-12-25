// Production execution host for one bounded Storage janitor/observer pass.
// It checks the pinned Choirspace target, uses the existing service-only RPCs,
// and never loops. Dry-run performs genuine Storage API and PostgREST reads;
// observe mode may write only unbound-observation metadata; delete mode remains
// independently gated by two exact production environment values.
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { createStorageJanitorProbeFetch } from "./storage-janitor-probe-fetch.mjs";
import {
  parseStorageJanitorConfig,
  runStorageJanitor,
} from "./storage-janitor-core.mjs";
import {
  createStorageJanitorControl,
  createStorageJanitorStorage,
} from "./storage-janitor.mjs";
import {
  loadProductionStorageBaseline,
  reconcileProductionStorage,
  resolveStorageJanitorTarget,
  storageInventoryFingerprint,
  STORAGE_JANITOR_ALLOWED_MODES,
  StorageJanitorTargetError,
  validateCurrentStorageReferences,
} from "./storage-janitor-production-core.mjs";

const MANAGED_BUCKETS = Object.freeze([
  "choir-files",
  "concert-recordings",
  "organization-branding",
]);
const PAGE_SIZE = 100;
const MAX_OBJECTS = 10_000;
const MAX_DIRECTORIES = 10_000;

function report(event, payload = {}) {
  process.stdout.write(`${JSON.stringify({ event, ...payload })}\n`);
}

// A manual run can reduce the configured permissions. It cannot turn a
// dry run into a metadata write or implicitly inherit delete mode.
export function resolveRemoteMode(argv, target) {
  if (argv.length === 0) return "dry-run";
  const [flag, mode] = argv;
  if (argv.length !== 2 || flag !== "--mode" || !STORAGE_JANITOR_ALLOWED_MODES.includes(mode)) {
    throw new Error("invalid_storage_janitor_arguments");
  }
  if (mode === "observe" && !["observe", "delete"].includes(target.configuredMode)) {
    throw new Error("production_observation_disabled");
  }
  if (mode === "delete" && (target.configuredMode !== "delete" || !target.configuredDeleteEnabled)) {
    throw new Error("production_delete_gates_closed");
  }
  return mode;
}

function joinObjectName(prefix, name) {
  return prefix ? `${prefix}/${name}` : name;
}

async function listBucketObjects(client, bucketId) {
  const result = [];
  const pending = [""];
  const visited = new Set();
  while (pending.length > 0) {
    const prefix = pending.shift();
    if (visited.has(prefix)) throw new Error("storage_directory_cycle");
    visited.add(prefix);
    if (visited.size > MAX_DIRECTORIES) throw new Error("storage_directory_bound_exceeded");

    for (let offset = 0; ; offset += PAGE_SIZE) {
      const { data, error } = await client.storage.from(bucketId).list(prefix, {
        limit: PAGE_SIZE,
        offset,
        sortBy: { column: "name", order: "asc" },
      });
      if (error) throw new Error("storage_api_list_failed");
      for (const item of data ?? []) {
        const objectName = joinObjectName(prefix, item.name);
        if (item.id === null && item.metadata === null) {
          pending.push(objectName);
          continue;
        }
        if (!item.id || !item.created_at || !item.updated_at || !item.metadata) {
          throw new Error("storage_api_object_metadata_incomplete");
        }
        result.push({
          bucket_id: bucketId,
          created_at: item.created_at,
          id: item.id,
          metadata: item.metadata,
          object_name: objectName,
          updated_at: item.updated_at,
          user_metadata: item.user_metadata ?? null,
          version: item.version ?? null,
        });
        if (result.length > MAX_OBJECTS) throw new Error("storage_object_bound_exceeded");
      }
      if ((data?.length ?? 0) < PAGE_SIZE) break;
    }
  }
  return result;
}

async function listManagedStorage(client) {
  const { data: buckets, error } = await client.storage.listBuckets();
  if (error) throw new Error("storage_api_credential_probe_failed");
  const available = new Set((buckets ?? []).map((bucket) => bucket.id));
  for (const bucket of MANAGED_BUCKETS) {
    if (!available.has(bucket)) throw new Error("managed_storage_bucket_missing");
  }
  const objects = [];
  for (const bucket of MANAGED_BUCKETS) {
    objects.push(...await listBucketObjects(client, bucket));
  }
  return { bucketCount: MANAGED_BUCKETS.length, objects };
}

export async function collectPreflight({ baseline, client, config, control, now }) {
  const [storage, ledgerCandidates, unboundCandidates, snapshot] =
    await Promise.all([
      listManagedStorage(client),
      control.discoverLedgerCandidates({ config, now: now.toISOString() }),
      control.discoverUnboundCandidates({ config, now: now.toISOString() }),
      readCurrentReferences(client),
    ]);
  const { references, reservedBytes, finalizedBytes } = snapshot;
  const reconciliation = reconcileProductionStorage({
    baseline,
    config,
    ledgerCandidates,
    now,
    objects: storage.objects,
    references,
    reservedBytes,
    unboundCandidates,
  });
  if (reconciliation.inventory.authoritative_bytes !== finalizedBytes) {
    reconciliation.blockers.push("authoritative_binding_byte_mismatch");
    reconciliation.ok = false;
  }
  return {
    ...reconciliation,
    bucketCount: storage.bucketCount,
    fingerprint: storageInventoryFingerprint(storage.objects),
    ledgerCandidates,
    objects: storage.objects,
    finalizedBytes,
    reservedBytes,
    unboundCandidates,
  };
}

async function readCurrentReferences(client) {
  const { data, error } = await client.rpc("storage_janitor_current_references");
  if (error) throw new Error("postgrest_current_references_probe_failed");
  const references = validateCurrentStorageReferences(data);
  const { reserved_size_bytes: reservedBytes, finalized_size_bytes: finalizedBytes } = data;
  if (![reservedBytes, finalizedBytes].every((value) => Number.isSafeInteger(value) && value >= 0)) {
    throw new Error("storage_ledger_size_invalid");
  }
  return { references, reservedBytes, finalizedBytes };
}

export async function main(argv = process.argv.slice(2)) {
  const target = resolveStorageJanitorTarget(process.env);
  const requestedMode = resolveRemoteMode(argv[0] === "--" ? argv.slice(1) : argv, target);
  const config = parseStorageJanitorConfig(process.env, requestedMode);
  const client = createClient(target.url, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: createStorageJanitorProbeFetch({ origin: target.url, report }) },
  });
  const baseline = loadProductionStorageBaseline();
  const control = createStorageJanitorControl(client);
  const now = new Date();

  report("target", {
    configured_delete_enabled: target.configuredDeleteEnabled,
    configured_mode: target.configuredMode,
    host: target.host,
    project_ref: target.projectRef,
    requested_mode: requestedMode,
  });
  const before = await collectPreflight({ baseline, client, config, control, now });
  report("preflight", {
    blockers: before.blockers,
    categories: before.categories,
    inventory: before.inventory,
    storage_api_bucket_probe: before.bucketCount,
  });
  if (!before.ok) throw new Error("production_storage_reconciliation_blocked");

  const storage = requestedMode === "delete"
    ? createStorageJanitorStorage(client)
    : Object.freeze({
        async removeExact() {
          throw new Error("storage_delete_port_unavailable_outside_delete_mode");
        },
      });
  const result = await runStorageJanitor({
    config,
    control,
    now,
    storage,
  });
  if (
    (requestedMode !== "delete" && result.metrics.deleted !== 0)
    || result.metrics.unbound_orphan_candidates_deleted !== 0
  ) {
    throw new Error("unexpected_storage_deletion");
  }

  const after = await collectPreflight({ baseline, client, config, control, now });
  const storageFingerprintUnchanged = before.fingerprint === after.fingerprint;
  if (requestedMode !== "delete" && !storageFingerprintUnchanged) {
    throw new Error("physical_storage_changed_during_run");
  }
  report("postflight", {
    blockers: after.blockers,
    categories: after.categories,
    inventory: after.inventory,
  });
  if (!after.ok) throw new Error("production_storage_postflight_blocked");

  report("summary", {
    after_categories: after.categories,
    before_categories: before.categories,
    cleanup_candidates: before.categories.LEDGER_CLEANUP_ELIGIBLE,
    deletions: result.metrics.deleted,
    expired_reservations: before.categories.EXPIRED_RESERVATION_ELIGIBLE,
    held_reservation_bytes: before.inventory.held_reservation_bytes,
    historical_orphan_bytes: before.inventory.historical_unbound_bytes,
    unbound_objects: before.inventory.historical_unbound_objects,
    janitor: result.metrics,
    mode: requestedMode,
    physical_objects_after: after.inventory.physical_protected_objects,
    physical_objects_before: before.inventory.physical_protected_objects,
    project_ref: target.projectRef,
    storage_fingerprint_unchanged: storageFingerprintUnchanged,
    would_delete_count: before.categories.LEDGER_CLEANUP_ELIGIBLE,
  });
  return { after, before, result };
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  main().catch((error) => {
    const reason = error instanceof StorageJanitorTargetError
      ? error.reason
      : /^[a-z][a-z0-9_]{0,99}$/u.test(error?.message ?? "")
        ? error.message
        : "storage_janitor_remote_failed";
    report("failed", { reason });
    process.exitCode = 1;
  });
}
