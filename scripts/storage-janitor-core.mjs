import { createHash } from "node:crypto";

export const STORAGE_JANITOR_DEFAULTS = Object.freeze({
  batchSize: 25,
  cleanupDelayMinutes: 15,
  reservationGraceHours: 24,
  unboundMinimumAgeDays: 30,
  unboundReobservationHours: 24,
});

const MAX_BATCH_SIZE = 50;

function boundedInteger(value, fallback, name, minimum, maximum) {
  if (value === undefined || value === null || value === "") return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new Error(`${name} must be an integer between ${minimum} and ${maximum}.`);
  }
  return parsed;
}

export function parseStorageJanitorConfig(environment = process.env, modeOverride) {
  const mode = modeOverride ?? environment.STORAGE_JANITOR_MODE ?? "dry-run";
  if (!["dry-run", "observe", "delete"].includes(mode)) {
    throw new Error("STORAGE_JANITOR_MODE must be dry-run, observe, or delete.");
  }
  const deleteEnabled = environment.STORAGE_JANITOR_DELETE_ENABLED === "true";
  if (mode === "delete" && !deleteEnabled) {
    throw new Error(
      "Storage janitor delete mode requires STORAGE_JANITOR_DELETE_ENABLED=true.",
    );
  }

  return Object.freeze({
    mode,
    deleteEnabled,
    batchSize: boundedInteger(
      environment.STORAGE_JANITOR_BATCH_SIZE,
      STORAGE_JANITOR_DEFAULTS.batchSize,
      "STORAGE_JANITOR_BATCH_SIZE",
      1,
      MAX_BATCH_SIZE,
    ),
    cleanupDelayMinutes: boundedInteger(
      environment.STORAGE_JANITOR_CLEANUP_DELAY_MINUTES,
      STORAGE_JANITOR_DEFAULTS.cleanupDelayMinutes,
      "STORAGE_JANITOR_CLEANUP_DELAY_MINUTES",
      15,
      7 * 24 * 60,
    ),
    reservationGraceHours: boundedInteger(
      environment.STORAGE_JANITOR_RESERVATION_GRACE_HOURS,
      STORAGE_JANITOR_DEFAULTS.reservationGraceHours,
      "STORAGE_JANITOR_RESERVATION_GRACE_HOURS",
      24,
      30 * 24,
    ),
    unboundMinimumAgeDays: boundedInteger(
      environment.STORAGE_JANITOR_UNBOUND_MINIMUM_AGE_DAYS,
      STORAGE_JANITOR_DEFAULTS.unboundMinimumAgeDays,
      "STORAGE_JANITOR_UNBOUND_MINIMUM_AGE_DAYS",
      30,
      365,
    ),
    unboundReobservationHours: boundedInteger(
      environment.STORAGE_JANITOR_UNBOUND_REOBSERVATION_HOURS,
      STORAGE_JANITOR_DEFAULTS.unboundReobservationHours,
      "STORAGE_JANITOR_UNBOUND_REOBSERVATION_HOURS",
      24,
      30 * 24,
    ),
  });
}

export function redactedStorageIdentity(bucket, objectName) {
  return createHash("sha256")
    .update(`${bucket}\0${objectName}`)
    .digest("hex")
    .slice(0, 16);
}

function sanitizedCandidate(candidate, now) {
  const createdAt = candidate.storage_object_created_at
    ? new Date(candidate.storage_object_created_at)
    : null;
  return {
    id: redactedStorageIdentity(candidate.bucket_id, candidate.object_name),
    bucket: candidate.bucket_id,
    lifecycle_class: candidate.lifecycle_class,
    resource_kind: candidate.resource_kind ?? null,
    resource_id: candidate.resource_id ?? null,
    object_size_bytes: candidate.object_size_bytes ?? null,
    object_created_at: candidate.storage_object_created_at ?? null,
    age_seconds: createdAt && Number.isFinite(createdAt.getTime())
      ? Math.max(0, Math.floor((now.getTime() - createdAt.getTime()) / 1000))
      : null,
    eligible_at: candidate.eligible_at ?? null,
    reason: candidate.reason,
    object_exists: candidate.object_exists ?? true,
    observation_count: candidate.observation_count ?? null,
    manual_gate_eligible: candidate.manual_gate_eligible ?? false,
    automatic_delete_enabled: candidate.automatic_delete_enabled ?? false,
  };
}

function emptyMetrics() {
  return {
    scanned_candidates: 0,
    eligible: 0,
    skipped_revalidated: 0,
    deferred: 0,
    deleted: 0,
    already_missing: 0,
    failed: 0,
    bytes_reclaimed: 0,
    by_lifecycle_class: {},
    unbound_orphan_candidates_observed: 0,
    unbound_first_observations_recorded: 0,
    unbound_reobservations_recorded: 0,
    unbound_observations_unchanged: 0,
    unbound_orphan_candidates_deleted: 0,
  };
}

function incrementClass(metrics, lifecycleClass) {
  metrics.by_lifecycle_class[lifecycleClass] =
    (metrics.by_lifecycle_class[lifecycleClass] ?? 0) + 1;
}

function assertRevalidatedIdentity(discovered, revalidated) {
  for (const [discoveredKey, revalidatedKey] of [
    ["bucket_id", "bucket"],
    ["object_name", "objectName"],
  ]) {
    if (discovered[discoveredKey] !== revalidated[revalidatedKey]) {
      throw new Error("Storage janitor revalidation returned a different exact identity.");
    }
  }
  if (revalidated.lifecycleClass !== "lifecycle_known_cleanup") {
    throw new Error("Storage janitor revalidation returned an unauthorized lifecycle class.");
  }
}

function boundedError(error) {
  const message = error instanceof Error ? error.message : String(error);
  return message.slice(0, 512);
}

function candidateObservationDue(candidate, config, now) {
  const createdAt = new Date(candidate.storage_object_created_at);
  if (!Number.isFinite(createdAt.getTime())) {
    return { due: false, reason: "Storage object creation time is invalid" };
  }
  const minimumAgeMs = config.unboundMinimumAgeDays * 24 * 60 * 60 * 1000;
  if (createdAt.getTime() > now.getTime() - minimumAgeMs) {
    return { due: false, reason: "object has not reached the unbound quarantine age" };
  }

  const observationCount = Number(candidate.observation_count ?? 0);
  if (observationCount === 0) return { due: true, kind: "first" };

  const lastObservedAt = new Date(candidate.last_observed_at);
  if (!Number.isFinite(lastObservedAt.getTime())) {
    return { due: false, reason: "Unbound observation time is invalid" };
  }
  const reobservationMs = config.unboundReobservationHours * 60 * 60 * 1000;
  if (lastObservedAt.getTime() > now.getTime() - reobservationMs) {
    return { due: false, reason: "re-observation interval has not elapsed" };
  }
  return { due: true, kind: "reobservation" };
}

export async function runStorageJanitor({
  control,
  storage,
  config,
  now = new Date(),
  beforeLedgerRevalidation,
  beforeUnboundObservation,
}) {
  const nowIso = now.toISOString();
  const ledger = await control.discoverLedgerCandidates({ config, now: nowIso });
  const remaining = Math.max(0, config.batchSize - ledger.length);
  const unbound = remaining === 0
    ? []
    : await control.discoverUnboundCandidates({
      config: { ...config, batchSize: remaining },
      now: nowIso,
    });
  const metrics = emptyMetrics();
  const report = [...ledger, ...unbound].map((candidate) =>
    sanitizedCandidate(candidate, now)
  );
  const outcomes = [];

  metrics.scanned_candidates = report.length;
  metrics.eligible = ledger.length;
  for (const candidate of [...ledger, ...unbound]) {
    incrementClass(metrics, candidate.lifecycle_class);
  }

  if (config.mode === "dry-run") {
    return {
      mode: config.mode,
      batch_size: config.batchSize,
      metrics,
      candidates: report,
      outcomes,
    };
  }
  if (config.mode === "delete" && !config.deleteEnabled) {
    throw new Error("Storage janitor mutation was not explicitly enabled.");
  }

  for (const candidate of config.mode === "delete" ? ledger : []) {
    try {
      await beforeLedgerRevalidation?.(candidate);
      const revalidated = await control.revalidateCandidate({ candidate, config, now: nowIso });
      if (revalidated.status === "deferred") {
        metrics.deferred += 1;
        outcomes.push({
          id: redactedStorageIdentity(candidate.bucket_id, candidate.object_name),
          result: "deferred",
          reason: revalidated.reason,
        });
        continue;
      }
      if (revalidated.status !== "ready") {
        metrics.skipped_revalidated += 1;
        outcomes.push({
          id: redactedStorageIdentity(candidate.bucket_id, candidate.object_name),
          result: "blocked",
          reason: revalidated.reason ?? "candidate failed closed",
        });
        continue;
      }
      assertRevalidatedIdentity(candidate, revalidated);

      if (revalidated.objectExists) {
        try {
          await storage.removeExact(revalidated.bucket, revalidated.objectName);
        } catch (error) {
          metrics.failed += 1;
          await control.recordDeleteFailure({
            revalidated,
            detail: boundedError(error),
            now: nowIso,
          });
          outcomes.push({
            id: redactedStorageIdentity(candidate.bucket_id, candidate.object_name),
            result: "delete_failed",
            reason: boundedError(error),
          });
          continue;
        }
        await control.completeCandidate({
          revalidated,
          result: "deleted",
          now: nowIso,
        });
        metrics.deleted += 1;
        metrics.bytes_reclaimed += Number(revalidated.objectSizeBytes ?? 0);
        outcomes.push({
          id: redactedStorageIdentity(candidate.bucket_id, candidate.object_name),
          result: "deleted",
        });
      } else {
        await control.completeCandidate({
          revalidated,
          result: "already_missing",
          now: nowIso,
        });
        metrics.already_missing += 1;
        outcomes.push({
          id: redactedStorageIdentity(candidate.bucket_id, candidate.object_name),
          result: "already_missing",
        });
      }
    } catch (error) {
      metrics.skipped_revalidated += 1;
      outcomes.push({
        id: redactedStorageIdentity(candidate.bucket_id, candidate.object_name),
        result: "blocked",
        reason: boundedError(error),
      });
    }
  }

  for (const candidate of unbound) {
    const observationDue = candidateObservationDue(candidate, config, now);
    if (!observationDue.due) {
      metrics.unbound_observations_unchanged += 1;
      outcomes.push({
        id: redactedStorageIdentity(candidate.bucket_id, candidate.object_name),
        result: "observation_pending",
        reason: observationDue.reason,
      });
      continue;
    }
    await beforeUnboundObservation?.(candidate);
    const observation = await control.observeUnboundCandidate({
      candidate,
      config,
      now: nowIso,
    });
    if (observation.status === "quarantined") {
      metrics.unbound_orphan_candidates_observed += 1;
      if (observationDue.kind === "first") {
        metrics.unbound_first_observations_recorded += 1;
      } else {
        metrics.unbound_reobservations_recorded += 1;
      }
      outcomes.push({
        id: redactedStorageIdentity(candidate.bucket_id, candidate.object_name),
        result: "quarantined",
        reason: "automatic unbound deletion is disabled",
        observation_count: observation.observationCount,
        first_observed_at: observation.firstObservedAt,
        last_observed_at: observation.lastObservedAt,
      });
    } else {
      metrics.skipped_revalidated += 1;
      outcomes.push({
        id: redactedStorageIdentity(candidate.bucket_id, candidate.object_name),
        result: "blocked",
        reason: observation.reason ?? "unbound candidate failed closed",
      });
    }
  }

  return {
    mode: config.mode,
    batch_size: config.batchSize,
    metrics,
    candidates: report,
    outcomes,
  };
}
