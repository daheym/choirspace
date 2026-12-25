import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { disposableAuthStack } from "./lib/disposable-target.mjs";
import {
  parseStorageJanitorConfig,
  runStorageJanitor,
} from "./storage-janitor-core.mjs";

function interval(value, unit) {
  return `${value} ${unit}`;
}

function assertRpc(data, error, name) {
  if (error) throw new Error(`${name} failed: ${error.message}`);
  return data;
}

export function createStorageJanitorControl(client) {
  return {
    async discoverLedgerCandidates({ config, now }) {
      const { data, error } = await client.rpc("storage_janitor_discover_ledger_candidates", {
        target_batch_size: config.batchSize,
        target_now: now,
        target_cleanup_delay: interval(config.cleanupDelayMinutes, "minutes"),
        target_reservation_grace: interval(config.reservationGraceHours, "hours"),
      });
      return assertRpc(data, error, "ledger discovery") ?? [];
    },
    async discoverUnboundCandidates({ config, now }) {
      const { data, error } = await client.rpc("storage_janitor_discover_unbound_candidates", {
        target_batch_size: config.batchSize,
        target_now: now,
        target_unbound_minimum_age: interval(config.unboundMinimumAgeDays, "days"),
        target_reobservation_interval: interval(config.unboundReobservationHours, "hours"),
      });
      return assertRpc(data, error, "unbound discovery") ?? [];
    },
    async revalidateCandidate({ candidate, config, now }) {
      const { data, error } = await client.rpc("storage_janitor_revalidate_candidate", {
        target_bucket_id: candidate.bucket_id,
        target_object_name: candidate.object_name,
        target_lifecycle_class: candidate.lifecycle_class,
        target_cleanup_token: candidate.cleanup_token,
        target_cleanup_generation: candidate.cleanup_generation,
        target_storage_object_id: candidate.storage_object_id,
        target_storage_object_updated_at: candidate.storage_object_updated_at,
        target_now: now,
        target_cleanup_delay: interval(config.cleanupDelayMinutes, "minutes"),
        target_reservation_grace: interval(config.reservationGraceHours, "hours"),
      });
      return assertRpc(data, error, "candidate revalidation");
    },
    async completeCandidate({ revalidated, result, now }) {
      const { data, error } = await client.rpc("storage_janitor_complete_candidate", {
        target_bucket_id: revalidated.bucket,
        target_object_name: revalidated.objectName,
        target_cleanup_token: revalidated.cleanupToken,
        target_cleanup_generation: revalidated.cleanupGeneration,
        target_storage_object_id: revalidated.storageObjectId,
        target_result: result,
        target_bytes_reclaimed: result === "deleted"
          ? Number(revalidated.objectSizeBytes ?? 0)
          : 0,
        target_now: now,
      });
      return assertRpc(data, error, "candidate completion");
    },
    async recordDeleteFailure({ revalidated, detail, now }) {
      const { data, error } = await client.rpc("storage_janitor_record_delete_failure", {
        target_bucket_id: revalidated.bucket,
        target_object_name: revalidated.objectName,
        target_cleanup_token: revalidated.cleanupToken,
        target_cleanup_generation: revalidated.cleanupGeneration,
        target_storage_object_id: revalidated.storageObjectId,
        target_detail: detail,
        target_now: now,
      });
      return assertRpc(data, error, "delete failure recording");
    },
    async observeUnboundCandidate({ candidate, config, now }) {
      const { data, error } = await client.rpc("storage_janitor_observe_unbound_candidate", {
        target_bucket_id: candidate.bucket_id,
        target_object_name: candidate.object_name,
        target_storage_object_id: candidate.storage_object_id,
        target_storage_object_created_at: candidate.storage_object_created_at,
        target_storage_object_updated_at: candidate.storage_object_updated_at,
        target_object_size_bytes: candidate.object_size_bytes,
        target_now: now,
        target_reobservation_interval: interval(config.unboundReobservationHours, "hours"),
      });
      return assertRpc(data, error, "unbound observation");
    },
  };
}

export function createStorageJanitorStorage(client) {
  return {
    async removeExact(bucket, objectName) {
      const { error } = await client.storage.from(bucket).remove([objectName]);
      if (error) throw new Error(`Storage API removal failed: ${error.message}`);
    },
  };
}

function parseArgs(argv) {
  let mode;
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === "--mode") mode = argv[++index];
    else throw new Error(`Unknown argument: ${argv[index]}`);
  }
  return { mode };
}

export async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  const config = parseStorageJanitorConfig(process.env, args.mode);
  const { status } = disposableAuthStack();
  const client = createClient(status.API_URL, status.SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const result = await runStorageJanitor({
    control: createStorageJanitorControl(client),
    storage: createStorageJanitorStorage(client),
    config,
  });
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  return result;
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  main().catch((error) => {
    process.stderr.write(`Storage janitor failed: ${error.message}\n`);
    process.exitCode = 1;
  });
}
