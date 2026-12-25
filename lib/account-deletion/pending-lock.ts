import "server-only";

import { cache } from "react";
import {
  classifyLockReadFailure,
  isMissingCapabilityError,
} from "@/lib/account-deletion/lock-outcome";
import { readCurrentAccountDeletionState } from "@/lib/account-deletion/read-state";
import { getRequestAuth } from "@/lib/supabase/request-auth";

/**
 * Server-authoritative deletion-pending lock.
 *
 * Between the moment a self-service deletion request commits and the moment the
 * Batch B worker actually deletes the Auth identity, the account is in a state
 * that has to be refused: every membership is gone, the personal data has been
 * cleaned, the identity is queued -- and the person still holds a valid access
 * token, on this device and possibly on others. Signing one browser out does not
 * address that, and neither does relying on "there are no memberships left",
 * because a request that creates state (accepting an invitation, onboarding
 * into an organization) would otherwise succeed against an account the deletion
 * pipeline has already decided about.
 *
 * So the lock is asked for at the points where a session becomes usable:
 * sign-in, the global entry destination, and organization access resolution.
 * `public.current_account_deletion_state()` takes no argument, so the only
 * answer it can give is about the caller.
 *
 * The lock is not the deletion pipeline and reveals nothing about it: no queue
 * state, no attempt count, no eligibility timestamp, no reason code. It answers
 * one question -- may this account be used -- and the honest answer while a
 * deletion is pending or stuck is no.
 */

export const ACCOUNT_DELETION_PENDING_PATH = "/account-deleted";

export type AccountDeletionLock = Readonly<{
  /** Whether this account is locked and must be refused. */
  pending: boolean;
  /**
   * Whether the deletion service exists in the database this deployment talks
   * to. False means the Privacy/User-Lifecycle migrations are not applied here,
   * so nothing can be locked and the account-deletion surface is not offered.
   */
  capabilityAvailable: boolean;
  requestedAt: string | null;
}>;

const notPending: AccountDeletionLock = Object.freeze({
  pending: false,
  capabilityAvailable: true,
  requestedAt: null,
});

const capabilityAbsent: AccountDeletionLock = Object.freeze({
  pending: false,
  capabilityAvailable: false,
  requestedAt: null,
});

const unreadable: AccountDeletionLock = Object.freeze({
  pending: true,
  capabilityAvailable: true,
  requestedAt: null,
});

/**
 * Reads the lock for the current session, once per request.
 *
 * Failure handling is split by `classifyLockReadFailure`, and the split is the
 * whole point: a database without the deletion service fails **open**, because
 * no deletion can have been requested against it and locking every account out
 * of a working application would be a self-inflicted outage; anything else fails
 * **closed**, because an account whose deletion state cannot be established must
 * not be usable.
 */
export const getAccountDeletionLock = cache(
  async (): Promise<AccountDeletionLock> => {
    const {
      error: claimsError,
      supabase,
      userId,
    } = await getRequestAuth();

    if (claimsError || !userId) {
      // No session at all: there is nothing to lock, and every caller below
      // already refuses an anonymous request on its own terms.
      return notPending;
    }

    const { data, error } = await readCurrentAccountDeletionState(supabase);

    if (error) {
      const outcome = classifyLockReadFailure(error);

      if (!outcome.capabilityAvailable) {
        // Not an error condition for this deployment: the account-deletion
        // service simply is not part of this database yet.
        return capabilityAbsent;
      }

      console.error("Failed to read the account deletion state.", {
        code: error.code,
      });
      return unreadable;
    }

    if (!data || typeof data.deletion_pending !== "boolean") {
      return unreadable;
    }

    if (!data.deletion_pending) {
      return notPending;
    }

    return Object.freeze({
      pending: true,
      capabilityAvailable: true,
      requestedAt: data.requested_at ?? null,
    });
  },
);

export async function isAccountDeletionPending() {
  return (await getAccountDeletionLock()).pending;
}

/**
 * Whether this deployment can offer self-service account deletion at all.
 *
 * The UI asks before advertising a destructive action: a "Delete account" entry
 * that leads to a form which cannot work is worse than no entry at all.
 */
export async function isAccountDeletionAvailable() {
  return (await getAccountDeletionLock()).capabilityAvailable;
}

export { isMissingCapabilityError };
