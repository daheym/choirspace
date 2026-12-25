// Operator-run, bounded Auth cleanup. See docs/operations/MAINTENANCE.md.
// No route or scheduler in the application can invoke this entry point.
// Postgres reconciliation enqueues candidates. Only an explicitly approved
// worker may claim, revalidate and delete an eligible identity.
//
// --dry-run probes Auth and the aggregate queue without claiming anything.
// --execute additionally requires the execution flag AND the independent
// project confirmation. --limit=N may reduce the configured batch size.
// Invalid arguments never default to deletion. Results contain counts only.
import {
  DeletionWorkerTargetError,
  EXECUTION_FLAG,
  MAX_BATCH_SIZE,
  resolveDeletionWorkerTarget,
} from "./global-auth-identity-deletion-target.mjs";
import { loadGlobalIdentityDeletionWorker } from "./global-auth-identity-deletion-worker-loader.mjs";

const args = process.argv.slice(2);
if (args[0] === "--") args.shift();
const modes = args.filter((arg) => arg === "--dry-run" || arg === "--execute");
const limits = args.filter((arg) => arg.startsWith("--limit="));
const dryRun = modes[0] === "--dry-run";

// Everything this process writes goes through here. Structured, aggregate, and
// free of identifiers by construction: the worker's summary is counters only,
// and the target description carries a host and a project ref but never a
// credential.
function report(event, payload = {}) {
  process.stdout.write(`${JSON.stringify({ event, ...payload })}\n`);
}

function fail(reason) {
  process.stdout.write(JSON.stringify({ event: "failed", reason }) + "\n");
  process.exitCode = 1;
}
let target;
try {
  if (modes.length !== 1 || limits.length > 1 || args.length !== modes.length + limits.length) {
    throw new DeletionWorkerTargetError("explicit_dry_run_or_execute_required");
  }
  const candidate = resolveDeletionWorkerTarget(process.env, { requireExecutionFlag: false });
  if (!dryRun && candidate.executionEnabled && candidate.mode === "test") {
    const { disposableAuthStack } = await import("./lib/disposable-target.mjs");
    const { status } = disposableAuthStack();
    if (candidate.url !== status.API_URL || process.env.SUPABASE_SERVICE_ROLE_KEY !== status.SERVICE_ROLE_KEY) {
      throw new DeletionWorkerTargetError("disposable_target_required");
    }
  }
  target = candidate;
} catch (error) {
  if (error instanceof DeletionWorkerTargetError) {
    fail(error.reason);
  } else {
    fail("target_resolution_failed");
  }
}

if (target) {
  const requestedLimit = limits[0]?.slice("--limit=".length);
  let limit = target.batchSize;
  if (requestedLimit !== undefined) {
    if (!/^[1-9][0-9]{0,2}$/u.test(requestedLimit)) {
      fail("malformed_batch_size");
      limit = null;
    } else {
      limit = Math.min(
        Math.max(Number.parseInt(requestedLimit, 10), 1),
        target.batchSize, MAX_BATCH_SIZE,
      );
    }
  }

  if (limit !== null) {
    report("target", {
      batchSize: limit,
      executionEnabled: target.executionEnabled,
      host: target.host,
      mode: target.mode,
      projectRef: target.projectRef,
    });

    if (dryRun) {
      try {
        const worker = await loadGlobalIdentityDeletionWorker();
        const summary = await worker.runGlobalAuthIdentityDeletionDryRun();
        report("dry_run", {
          auth_admin_probe: summary.authAdminProbe,
          blocked_rows: summary.blockedRows,
          claims: 0,
          deletions: 0,
          due_rows: summary.dueRows,
          eligible_rows: summary.eligibleRows,
          execution_enabled: target.executionEnabled,
          pending_rows: summary.pendingRows,
          queue_probe: summary.queueProbe,
          queue_rows: summary.queueRows,
          requested_batch_size: limit,
          target_ref: target.projectRef,
          within_attempt_budget_rows: summary.withinAttemptBudgetRows,
        });
      } catch (error) {
        const name = error && typeof error === "object" && "message" in error
          ? String(error.message)
          : "dry_run_failed";
        fail(/^[a-z][a-z0-9_]{0,79}$/u.test(name) ? name : "dry_run_failed");
      }
    } else if (!target.executionEnabled) {
      // The first of three gates. The runner refuses before it loads the worker,
      // the worker refuses before it claims, and the delete port refuses again
      // immediately before the Auth Admin call.
      report("refused", {
        claimed: 0,
        deleted: 0,
        reason: "global_auth_identity_deletion_disabled",
        variable: EXECUTION_FLAG,
      });
    } else {
      try {
        const worker = await loadGlobalIdentityDeletionWorker();
        // One bounded pass. No loop, no retry controller, no "drain until
        // empty": attempts, backoff, claim TTL, terminal failure, exhaustion and
        // operator reset all belong to the database, and a second retry system
        // here would fight the first one.
        const summary = await worker.runGlobalAuthIdentityDeletionBatch({ limit });
        report("summary", {
          claimed: summary.claimed,
          deleted: summary.deleted,
          failed: summary.failed,
          reasonCodes: summary.reasonCodes,
          skipped: summary.skipped,
          unrecorded: summary.unrecorded,
        });
      } catch (error) {
        // Deliberately never the provider's message: a GoTrue error body can
        // quote an address back, and this output is a workflow log.
        const name = error && typeof error === "object" && "message" in error
          ? String(error.message)
          : "worker_execution_failed";
        fail(/^[a-z][a-z0-9_]{0,79}$/u.test(name) ? name : "worker_execution_failed");
      }
    }
  }
}
