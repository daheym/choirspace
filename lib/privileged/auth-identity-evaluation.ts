import "server-only";

import { createPrivilegedDatabaseClient } from "@/lib/supabase/service-config";

/**
 * Privacy-safe deletion, Batch B: the enqueue-only half of the global identity
 * lifecycle.
 *
 * This module is deliberately separate from
 * `lib/privileged/global-identity-deletion.ts`. Enqueuing an identity for later
 * evaluation deletes nothing and discloses nothing, so it is safe to reach from
 * a privileged path that a choir request eventually drives — the failed
 * onboarding recovery below. The worker that actually calls
 * `auth.admin.deleteUser` is a different module with a different reachability
 * rule: nothing in the application may import it at all.
 *
 * Keeping the two apart is what lets the CI boundary guard be absolute rather
 * than case-by-case.
 */

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

/**
 * Records that an Auth identity left behind by a failed onboarding attempt
 * should be evaluated for global orphan status later.
 *
 * The concrete case: `createOnboardingRecord` throws after `createUser` or
 * `inviteUserByEmail` has already succeeded, leaving a real Auth identity with
 * no membership row and no invitation row pointing at it. No choir
 * transaction is in a position to enqueue it, because there is no choir row to
 * hang the enqueue off.
 *
 * Safe on its own terms, and narrower than the choir handoff Batch A added:
 * `private.enqueue_orphaned_auth_identity` re-runs the global predicate and
 * refuses to record anything that still holds a membership or an open
 * invitation, so this cannot be used to schedule an evaluation of a live
 * member. It also cannot delete anything — the execution gate and the claim
 * protocol are somewhere else entirely.
 *
 * Returns whether a job was recorded. Callers must treat both `false` and a
 * thrown error as nothing worth surfacing: the user-facing operation's outcome
 * never depends on the fate of the global identity.
 */
export async function enqueueOrphanedAuthIdentity(
  userId: string,
): Promise<boolean> {
  if (!UUID_PATTERN.test(userId)) return false;

  const database = createPrivilegedDatabaseClient();
  const { data, error } = await database.rpc("enqueue_orphaned_auth_identity", {
    target_user_id: userId,
  });
  if (error) {
    throw new Error("auth_identity_enqueue_failed", { cause: error });
  }
  return data === true;
}
