/**
 * How a failed deletion-lock read is classified.
 *
 * Deliberately a pure module with no imports: the distinction below is the one
 * that decides whether every signed-in person keeps access, so it is exercised
 * directly by `scripts/self-service-account-deletion-check.mjs` rather than
 * inferred from the behaviour of the code around it.
 *
 * There are two very different reasons the lock cannot be read, and treating
 * them the same way is a bug in either direction:
 *
 *   - **the capability is not deployed in this database.** The Privacy/User-
 *     Lifecycle migration series is applied to a local stack only, so an
 *     application pointed at a database without it gets "function not found"
 *     from PostgREST. No self-service deletion can ever have been requested
 *     against such a database, because `private.account_deletion_requests` does
 *     not exist there either — so there is nothing to lock, and locking anyway
 *     would deny every account access to a working application. This is also
 *     the state during any rollout where the application ships before the
 *     migration.
 *   - **the lock exists and could not be read right now.** A transient failure,
 *     a timeout, a revoked grant. Here the account's deletion state is genuinely
 *     unknown, and an unknown state must not be treated as usable.
 *
 * So: absent capability fails **open**, everything else fails **closed**.
 */

export type LockReadFailure = Readonly<{
  code?: string | null;
  message?: string | null;
}>;

export type LockOutcome = Readonly<{
  pending: boolean;
  capabilityAvailable: boolean;
}>;

/**
 * PostgREST reports an RPC that is not in its schema cache as `PGRST202`, and
 * PostgreSQL reports a call to a function that does not exist as `42883`. Both
 * mean the same thing here: this database has never had the deletion service.
 *
 * `42501` is deliberately **not** in this list. Insufficient privilege is
 * reported only for a function that exists, which means the capability is
 * deployed and the read failed — the fail-closed case.
 */
const MISSING_CAPABILITY_CODES = new Set(["PGRST202", "42883"]);

export function isMissingCapabilityError(
  error: LockReadFailure,
  routineName = "current_account_deletion_state",
): boolean {
  const code = typeof error.code === "string" ? error.code : "";
  if (MISSING_CAPABILITY_CODES.has(code)) {
    return true;
  }

  // Some PostgREST versions report the schema-cache miss without a code but
  // with an unambiguous message. Matched narrowly, and only alongside the
  // function's own name, so no generic failure can be mistaken for it.
  const message = typeof error.message === "string" ? error.message : "";
  return (
    /could not find the function/iu.test(message)
    && message.includes(routineName)
  );
}

export function classifyLockReadFailure(error: LockReadFailure): LockOutcome {
  return isMissingCapabilityError(error)
    ? { pending: false, capabilityAvailable: false }
    : { pending: true, capabilityAvailable: true };
}
