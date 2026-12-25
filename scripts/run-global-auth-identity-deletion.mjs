// Controlled local runner for the global Auth identity deletion service.
//
// Batch C owns daily reconciliation and enqueues only; Phase 4.5 added the
// production execution host, an external scheduled GitHub Action driving
// scripts/run-global-auth-identity-deletion-remote.mjs. This script is the
// *local* transport, kept for local testing and manual inspection: one batch,
// run by a human, against a local Supabase stack, over Docker and psql.
//
// The two runners share the worker module, the claim protocol, the
// authoritative SQL predicate and both gates. They differ only in transport and
// in how they protect their target: this one refuses everything that is not
// loopback, the production one refuses everything that is not the explicitly
// named Choirspace project.
//
// Three refusals stand between it and a hosted project, and all three must be
// satisfied every run:
//
//   1. the Supabase URL must be a loopback address. A hosted project URL is
//      refused outright, and .env* files are never read, so a linked
//      .env.local pointing at a real project cannot be picked up by accident;
//   2. GLOBAL_AUTH_IDENTITY_DELETION_ENABLED must be set to exactly "true" by
//      the operator, for this invocation;
//   3. the worker itself re-checks both gates before it claims anything.
//
// Usage:
//
//   GLOBAL_AUTH_IDENTITY_DELETION_ENABLED=true \
//   node scripts/run-global-auth-identity-deletion.mjs [--limit=10] [--dry-run]
//
// --dry-run reports what the queue currently holds and claims nothing.
import { spawnSync } from "node:child_process";
import { loadGlobalIdentityDeletionWorker } from "./global-auth-identity-deletion-worker-loader.mjs";

import { disposableAuthStack } from "./lib/disposable-target.mjs";
const { container: CONTAINER, status } = disposableAuthStack();
const LOCAL_API_URL = status.API_URL;
const LOCAL_SERVICE_ROLE_KEY = status.SERVICE_ROLE_KEY;

function argument(name, fallback) {
  const match = process.argv.find((value) => value.startsWith(`--${name}=`));
  return match ? match.slice(name.length + 3) : fallback;
}

const dryRun = process.argv.includes("--dry-run");
const limit = Number.parseInt(argument("limit", "10"), 10);
const url = LOCAL_API_URL;

if (!/^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/u.test(url)) {
  throw new Error(
    `Refusing to run against ${url}. This worker is local-only; Batch B has `
      + "not been enabled against any hosted project.",
  );
}

function psql(input) {
  const result = spawnSync(
    "docker",
    [
      "exec", "-i", CONTAINER, "psql", "-X", "-q",
      "-v", "ON_ERROR_STOP=1", "-U", "supabase_admin", "-d", "postgres", "-At",
    ],
    { encoding: "utf8", input, windowsHide: true },
  );
  if (result.status !== 0) {
    throw new Error((result.stderr || result.stdout || "psql failed").trim());
  }
  return result.stdout.trim();
}

// Counts only. Nothing here reads or prints an identifier.
const queueState = psql(`select
  status || ' ' || count(*)::text
from private.auth_identity_evaluation_queue
group by status
order by status;`);

console.log("queue:", queueState || "(empty)");
console.log(
  "claimable now:",
  psql(`select count(*)::text
    from private.auth_identity_evaluation_queue
    where status = 'pending'
      and eligible_after <= now()
      and attempt_count < private.auth_identity_deletion_max_attempts();`),
);

if (dryRun) {
  console.log("dry run: nothing was claimed and no identity was deleted");
  process.exit(0);
}

process.env.SUPABASE_URL = url;
process.env.NEXT_PUBLIC_SUPABASE_URL = url;
process.env.SUPABASE_SERVICE_ROLE_KEY ??= LOCAL_SERVICE_ROLE_KEY;

// The same module the production runner loads, loaded the same way. Local and
// remote differ in transport and in target protection; they must never differ
// in what they execute.
const worker = await loadGlobalIdentityDeletionWorker();

const summary = await worker.runGlobalAuthIdentityDeletionBatch({ limit });
console.log("summary:", JSON.stringify(summary));
