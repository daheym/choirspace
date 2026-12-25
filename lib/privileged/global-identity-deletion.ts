import "server-only";

import { assertGlobalAuthDeletionAllowed } from "@/lib/privileged/global-auth-deletion-gate";
import { createAuthAdminClient } from "@/lib/supabase/privileged-client";
import { createPrivilegedDatabaseClient } from "@/lib/supabase/service-config";

/**
 * Only the identity cleanup worker may call the GoTrue Admin deletion API.
 * The application can queue an identity for evaluation, with no deletion
 * rights. The database checks membership, profile and invitation references
 * atomically with the claim and checks them again immediately before deletion.
 * Claims carry only a user ID, token and attempt number. The database records
 * the attempt before the API call so a crash still leaves an audit trail.
 *
 * Two gates must both be open before anything happens:
 *
 *   - the classification gate in `global-auth-deletion-gate.ts`, which records
 *     that every `auth.users` dependency has an approved disposition;
 *   - the deployment gate below, a server-only environment variable that is
 *     off unless explicitly set, so shipping this code enables nothing.
 */

/**
 * Server-only deployment gate.
 *
 * Deliberately not `NEXT_PUBLIC_`: the browser must never learn whether global
 * identity deletion is running, and a public flag would also be inlined into
 * client bundles at build time. Unset, empty, and every value other than the
 * exact string `"true"` fail closed.
 */
export const GLOBAL_AUTH_IDENTITY_DELETION_FLAG =
  "GLOBAL_AUTH_IDENTITY_DELETION_ENABLED";

export class GlobalAuthIdentityDeletionDisabledError extends Error {
  constructor(readonly reason: string) {
    super("global_auth_identity_deletion_disabled");
    this.name = "GlobalAuthIdentityDeletionDisabledError";
  }
}

/**
 * Throws rather than returning a boolean, for the same reason the
 * classification gate does: a gate that can be ignored by not reading its
 * result is not a gate.
 */
export function assertGlobalAuthIdentityDeletionExecutionEnabled(): void {
  if (process.env[GLOBAL_AUTH_IDENTITY_DELETION_FLAG] !== "true") {
    throw new GlobalAuthIdentityDeletionDisabledError(
      `${GLOBAL_AUTH_IDENTITY_DELETION_FLAG} is not enabled for this deployment`,
    );
  }
}

export type ClaimedAuthIdentity = Readonly<{
  attempt: number;
  claimToken: string;
  userId: string;
}>;

export type AuthIdentityDeletionOutcome = "deleted" | "skipped" | "failed";

/**
 * Every code this worker can produce, and every one of them fits the closed
 * vocabulary the queue column and the result recorder both enforce
 * (`^[a-z][a-z0-9_]{0,59}$`). A raw provider message never becomes one: it can
 * quote the address back, and `record_auth_identity_deletion_result` rejects
 * anything outside the pattern as an argument error rather than storing it.
 */
export const AUTH_IDENTITY_DELETION_REASON_CODES = [
  "already_absent",
  "claim_lost",
  "claim_malformed",
  "deleted",
  "provider_conflict",
  "provider_error",
  "provider_rate_limited",
  "provider_unauthorized",
  "provider_unavailable",
] as const;

export type GlobalAuthIdentityDeletionSummary = Readonly<{
  claimed: number;
  deleted: number;
  failed: number;
  /** Counts per reason code. Never contains an identifier of any kind. */
  reasonCodes: Readonly<Record<string, number>>;
  /** Results the database refused to accept, e.g. because the claim expired. */
  unrecorded: number;
  skipped: number;
}>;

export type GlobalAuthIdentityDeletionDryRunSummary = Readonly<{
  authAdminProbe: "pass";
  blockedRows: number;
  dueRows: number;
  eligibleRows: number;
  pendingRows: number;
  queueProbe: "pass";
  queueRows: number;
  withinAttemptBudgetRows: number;
}>;

export type AuthIdentityDeletionAttempt =
  | Readonly<{ status: "deleted" }>
  | Readonly<{ status: "already_absent" }>
  | Readonly<{ reasonCode: string; status: "failed" }>;

/**
 * The three database operations and the one Auth operation this worker
 * performs, as an injectable surface so the protocol can be exercised without a
 * real GoTrue and without a real Supabase project.
 */
export type GlobalAuthIdentityDeletionPorts = Readonly<{
  claimBatch: (limit: number) => Promise<ClaimedAuthIdentity[]>;
  deleteAuthIdentity: (userId: string) => Promise<AuthIdentityDeletionAttempt>;
  recordResult: (result: {
    claimToken: string;
    outcome: AuthIdentityDeletionOutcome;
    reasonCode: string | null;
    userId: string;
  }) => Promise<boolean>;
  revalidateClaim: (
    userId: string,
    claimToken: string,
  ) => Promise<string | null>;
}>;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const REASON_CODE_PATTERN = /^[a-z][a-z0-9_]{0,59}$/u;

const DEFAULT_BATCH_LIMIT = 10;
const MAX_BATCH_LIMIT = 100;
const RESULT_RECORDING_ATTEMPTS = 3;

function isClaimWellFormed(claim: ClaimedAuthIdentity): boolean {
  return (
    UUID_PATTERN.test(claim.userId)
    && UUID_PATTERN.test(claim.claimToken)
    && Number.isInteger(claim.attempt)
    && claim.attempt > 0
  );
}

function readErrorStatus(error: unknown): number | null {
  if (!error || typeof error !== "object") return null;
  const candidate = error as { status?: unknown; statusCode?: unknown };
  if (typeof candidate.status === "number") return candidate.status;
  if (typeof candidate.statusCode === "number") return candidate.statusCode;
  return null;
}

function readErrorCode(error: unknown): string | null {
  if (!error || typeof error !== "object") return null;
  const candidate = error as { code?: unknown };
  return typeof candidate.code === "string" ? candidate.code : null;
}

/**
 * Maps a GoTrue failure onto a safe code.
 *
 * "User not found" is not a failure. The goal — this identity no longer exists
 * — is already achieved, so it is completion, and treating it that way is what
 * makes a worker that crashed after a successful delete safe to re-run.
 *
 * Everything else is classified by transport status only. The provider's own
 * message is never read, never stored, and never logged: it can contain the
 * address of the person this whole design exists to stop naming.
 */
export function classifyAuthAdminDeletionError(
  error: unknown,
): "already_absent" | string {
  const code = readErrorCode(error);
  const status = readErrorStatus(error);

  if (code === "user_not_found" || status === 404) return "already_absent";
  if (status === 429) return "provider_rate_limited";
  if (status === 401 || status === 403) return "provider_unauthorized";
  if (status === 409 || status === 422) return "provider_conflict";
  if (status !== null && status >= 500) return "provider_unavailable";
  if (status === null) return "provider_unavailable";
  return "provider_error";
}

function toSafeReasonCode(candidate: string | null): string {
  if (candidate && REASON_CODE_PATTERN.test(candidate)) return candidate;
  return "provider_error";
}

function createDatabasePorts(): Omit<
  GlobalAuthIdentityDeletionPorts,
  "deleteAuthIdentity"
> {
  const database = createPrivilegedDatabaseClient();

  return {
    async claimBatch(limit) {
      const { data, error } = await database.rpc(
        "claim_auth_identity_deletion_batch",
        { batch_limit: limit },
      );
      if (error) {
        throw new Error("auth_identity_claim_failed", { cause: error });
      }
      return (data ?? []).map((row) => ({
        attempt: row.claimed_attempt_count,
        claimToken: row.claimed_claim_token,
        userId: row.claimed_user_id,
      }));
    },
    async revalidateClaim(userId, claimToken) {
      const { data, error } = await database.rpc(
        "revalidate_auth_identity_deletion_claim",
        { target_claim_token: claimToken, target_user_id: userId },
      );
      if (error) {
        throw new Error("auth_identity_revalidation_failed", { cause: error });
      }
      return data ?? null;
    },
    async recordResult({ claimToken, outcome, reasonCode, userId }) {
      const { data, error } = await database.rpc(
        "record_auth_identity_deletion_result",
        {
          target_claim_token: claimToken,
          target_outcome: outcome,
          // Omitted rather than sent as null so the SQL default applies, which
          // is what the generated argument type expects.
          ...(reasonCode === null ? {} : { target_reason_code: reasonCode }),
          target_user_id: userId,
        },
      );
      if (error) {
        throw new Error("auth_identity_result_recording_failed", {
          cause: error,
        });
      }
      return data === true;
    },
  };
}

const DRY_RUN_COUNT_FIELDS = [
  "blocked_rows",
  "due_rows",
  "eligible_rows",
  "pending_rows",
  "queue_rows",
  "within_attempt_budget_rows",
] as const;

type AuthIdentityDeletionDryRunRow = Readonly<
  Record<(typeof DRY_RUN_COUNT_FIELDS)[number], number>
  & { dependency_release_gate_green: boolean }
>;

export function validateAuthIdentityDeletionDryRunRow(
  value: unknown,
): AuthIdentityDeletionDryRunRow {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("auth_identity_dry_run_response_invalid");
  }

  const row = value as Record<string, unknown>;
  for (const field of DRY_RUN_COUNT_FIELDS) {
    if (
      !Number.isSafeInteger(row[field])
      || (row[field] as number) < 0
    ) {
      throw new Error("auth_identity_dry_run_response_invalid");
    }
  }
  if (typeof row.dependency_release_gate_green !== "boolean") {
    throw new Error("auth_identity_dry_run_response_invalid");
  }

  const result = row as AuthIdentityDeletionDryRunRow;
  if (
    result.pending_rows > result.queue_rows
    || result.due_rows > result.pending_rows
    || result.within_attempt_budget_rows > result.due_rows
    || result.eligible_rows + result.blocked_rows
      !== result.within_attempt_budget_rows
  ) {
    throw new Error("auth_identity_dry_run_response_invalid");
  }
  return result;
}

export type GlobalAuthIdentityDeletionDryRunPorts = Readonly<{
  probeAuthAdmin: () => Promise<void>;
  readEligibilitySummary: () => Promise<unknown>;
}>;

function createDryRunPorts(): GlobalAuthIdentityDeletionDryRunPorts {
  return {
    async probeAuthAdmin() {
      const auth = createAuthAdminClient();
      const authProbe = await auth.auth.admin.listUsers({ page: 1, perPage: 1 });
      if (authProbe.error) {
        throw new Error("auth_admin_probe_failed", { cause: authProbe.error });
      }
    },
    async readEligibilitySummary() {
      const database = createPrivilegedDatabaseClient();
      const { data, error } = await database
        .rpc("get_auth_identity_deletion_dry_run_summary")
        .single();
      if (error) {
        throw new Error("auth_identity_dry_run_rpc_failed", { cause: error });
      }
      return data;
    },
  };
}

/**
 * Genuine no-write production preflight.
 *
 * It uses the same raw service-role configuration and client factories as the
 * destructive worker, but never constructs or invokes a claim/delete/result
 * port. The Auth result is discarded, and the database returns aggregates
 * only. This snapshot reserves nothing; a later destructive run must still
 * claim and revalidate normally.
 */
export async function runGlobalAuthIdentityDeletionDryRun(
  options: { ports?: GlobalAuthIdentityDeletionDryRunPorts } = {},
): Promise<GlobalAuthIdentityDeletionDryRunSummary> {
  assertGlobalAuthDeletionAllowed();

  const ports = options.ports ?? createDryRunPorts();
  await ports.probeAuthAdmin();
  const data = await ports.readEligibilitySummary();

  const row = validateAuthIdentityDeletionDryRunRow(data);
  if (!row.dependency_release_gate_green) {
    throw new Error("auth_deletion_dependency_release_gate_not_green");
  }

  return Object.freeze({
    authAdminProbe: "pass",
    blockedRows: row.blocked_rows,
    dueRows: row.due_rows,
    eligibleRows: row.eligible_rows,
    pendingRows: row.pending_rows,
    queueProbe: "pass",
    queueRows: row.queue_rows,
    withinAttemptBudgetRows: row.within_attempt_budget_rows,
  });
}

/**
 * The production wiring. `deleteUser` appears exactly once in the application,
 * here, behind both gates.
 *
 * The gates are re-asserted inside the port rather than only in
 * `runGlobalAuthIdentityDeletionBatch`, so that "behind both gates" is a
 * property of the call site itself. This factory is exported for the worker
 * script, and an exported factory whose result deletes identities without
 * consulting a gate would make the batch function's assertions bypassable by
 * anything that reached the port directly.
 */
export function createGlobalAuthIdentityDeletionPorts(): GlobalAuthIdentityDeletionPorts {
  return {
    ...createDatabasePorts(),
    async deleteAuthIdentity(userId) {
      assertGlobalAuthIdentityDeletionExecutionEnabled();
      assertGlobalAuthDeletionAllowed();
      try {
        const { error } = await createAuthAdminClient().auth.admin.deleteUser(
          userId,
        );
        if (error) throw error;
        return { status: "deleted" };
      } catch (error) {
        const reasonCode = classifyAuthAdminDeletionError(error);
        if (reasonCode === "already_absent") return { status: "already_absent" };
        return { reasonCode, status: "failed" };
      }
    },
  };
}

async function recordResultWithRetry(
  ports: GlobalAuthIdentityDeletionPorts,
  result: {
    claimToken: string;
    outcome: AuthIdentityDeletionOutcome;
    reasonCode: string | null;
    userId: string;
  },
): Promise<boolean> {
  // A successful deletion that never gets recorded is the one lossy outcome in
  // the protocol: the queue row has already cascaded away with the identity, so
  // nothing re-drives it. Recording is therefore retried in-process, and it is
  // safe to retry because the recorder verifies the deletion against the Auth
  // directory and writes its audit event at most once.
  let lastError: unknown;
  for (let attempt = 1; attempt <= RESULT_RECORDING_ATTEMPTS; attempt += 1) {
    try {
      return await ports.recordResult(result);
    } catch (error) {
      lastError = error;
    }
  }
  throw new Error("auth_identity_result_recording_exhausted", {
    cause: lastError,
  });
}

/**
 * Runs one batch: claim, revalidate, delete, record.
 *
 * Returns counters only. There is no identifier in the summary, so a caller
 * that logs it cannot accidentally publish who was deleted; the durable,
 * inspectable record is `private.identity_audit_events`, where the Auth user id
 * survives deliberately as opaque technical evidence.
 */
export async function runGlobalAuthIdentityDeletionBatch(
  options: {
    limit?: number;
    ports?: GlobalAuthIdentityDeletionPorts;
  } = {},
): Promise<GlobalAuthIdentityDeletionSummary> {
  // Both gates, before anything is claimed. Claiming first and refusing later
  // would increment attempt counts and emit audit events for work that was
  // never permitted to happen.
  assertGlobalAuthIdentityDeletionExecutionEnabled();
  assertGlobalAuthDeletionAllowed();

  const limit = Math.min(
    Math.max(Math.trunc(options.limit ?? DEFAULT_BATCH_LIMIT), 0),
    MAX_BATCH_LIMIT,
  );
  const ports = options.ports ?? createGlobalAuthIdentityDeletionPorts();

  const reasonCodes: Record<string, number> = {};
  const countReason = (code: string) => {
    reasonCodes[code] = (reasonCodes[code] ?? 0) + 1;
  };

  let deleted = 0;
  let skipped = 0;
  let failed = 0;
  let unrecorded = 0;

  const claims = limit === 0 ? [] : await ports.claimBatch(limit);

  for (const claim of claims) {
    // A malformed claim is not something to send to the Auth Admin API. It
    // cannot be recorded either — recording needs a well-formed token — so it
    // is counted and left for its claim TTL to release.
    if (!isClaimWellFormed(claim)) {
      failed += 1;
      unrecorded += 1;
      countReason("claim_malformed");
      continue;
    }

    const blocker = await ports.revalidateClaim(claim.userId, claim.claimToken);
    if (blocker !== null) {
      const reasonCode = blocker === "claim_lost"
        ? "claim_lost"
        : `skipped_${blocker}`;
      skipped += 1;
      countReason(reasonCode);

      if (blocker === "claim_lost") {
        // Somebody else holds this job now. Recording anything would be an
        // attempt to overwrite their claim, which the recorder refuses anyway.
        unrecorded += 1;
        continue;
      }

      const recorded = await recordResultWithRetry(ports, {
        claimToken: claim.claimToken,
        outcome: "skipped",
        reasonCode: REASON_CODE_PATTERN.test(reasonCode) ? reasonCode : null,
        userId: claim.userId,
      });
      if (!recorded) unrecorded += 1;
      continue;
    }

    const attempt = await ports.deleteAuthIdentity(claim.userId);

    if (attempt.status === "failed") {
      const reasonCode = toSafeReasonCode(attempt.reasonCode);
      failed += 1;
      countReason(reasonCode);
      const recorded = await recordResultWithRetry(ports, {
        claimToken: claim.claimToken,
        outcome: "failed",
        reasonCode,
        userId: claim.userId,
      });
      if (!recorded) unrecorded += 1;
      continue;
    }

    const reasonCode = attempt.status === "already_absent"
      ? "already_absent"
      : "deleted";
    countReason(reasonCode);

    const recorded = await recordResultWithRetry(ports, {
      claimToken: claim.claimToken,
      outcome: "deleted",
      reasonCode,
      userId: claim.userId,
    });

    if (recorded) {
      deleted += 1;
      continue;
    }

    // The recorder verified against the Auth directory and found the identity
    // still present, so this is not a completed deletion however it looked from
    // here. Never counted as success.
    failed += 1;
    unrecorded += 1;
    countReason("provider_error");
  }

  return Object.freeze({
    claimed: claims.length,
    deleted,
    failed,
    reasonCodes: Object.freeze(reasonCodes),
    skipped,
    unrecorded,
  });
}
