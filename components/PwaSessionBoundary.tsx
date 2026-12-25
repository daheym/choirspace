"use client";

import { useEffect } from "react";
import {
  getStoredOfflinePartition,
  getStoredPwaUserId,
  rememberPwaUserId,
  removeOfflinePartitionMetadata,
} from "@/lib/pwa-client-partitions";
import {
  clearChoirspaceOfflinePartition,
  clearChoirspacePwaStorage,
  hasPendingChoirspacePwaCleanup,
} from "@/lib/pwa-cleanup";
import { createClient } from "@/lib/supabase/client";
import { storeOfflineSnapshot } from "@/lib/offline/metadata-store";
import {
  beginPwaSessionInspection,
  completePwaSessionInspection,
  createPwaSessionBoundaryState,
  failPwaSessionInspection,
  handlePwaAuthStateChange,
  requiresPrivateOfflineCleanup,
  sessionExpiredLoginPath,
  type PwaSessionBoundaryAction,
} from "@/lib/offline/session-boundary-state";
import { classifySupabaseSessionResult } from "@/lib/offline/session-classification";
import { invalidateOfflineVerifications, verifyOfflinePartition } from "@/lib/offline/verification";

export function PwaSessionBoundary() {
  useEffect(() => {
    const supabase = createClient();
    let active = true;
    let cleanupPromise: Promise<void> | null = null;
    let inspectionPromise: Promise<void> | null = null;
    let redirectingForReauthentication = false;
    let receivedInitialSession = false;
    let sessionBoundaryState = createPwaSessionBoundaryState();

    const retryPrivateCleanup = async () => {
      cleanupPromise ??= clearChoirspacePwaStorage().finally(() => {
        cleanupPromise = null;
      });
      try {
        await cleanupPromise;
        return !hasPendingChoirspacePwaCleanup();
      } catch {
        return false;
      }
    };

    const reconcileAuthenticatedUser = async (userId: string) => {
      if (
        hasPendingChoirspacePwaCleanup() &&
        !(await retryPrivateCleanup())
      ) {
        return;
      }

      const storedUserId = getStoredPwaUserId();
      if (!storedUserId) {
        rememberPwaUserId(userId);
        return;
      }

      if (requiresPrivateOfflineCleanup(storedUserId, userId)) {
        if (!(await retryPrivateCleanup())) {
          return;
        }
        rememberPwaUserId(userId);
        return;
      }

      rememberPwaUserId(userId);

      const partition = getStoredOfflinePartition(userId);
      if (!partition) return;
      const result = await verifyOfflinePartition(partition);
      if (result.kind === "rejected") {
        removeOfflinePartitionMetadata(partition);
        await clearChoirspaceOfflinePartition(partition);
      } else if (result.kind === "verified") {
        await storeOfflineSnapshot(result.envelope, partition);
      }
    };

    const requireReauthentication = () => {
      invalidateOfflineVerifications();
      if (redirectingForReauthentication) return;

      const loginPath = sessionExpiredLoginPath(
        window.location.pathname,
        window.location.search,
      );
      if (!loginPath) return;
      redirectingForReauthentication = true;
      window.location.replace(loginPath);
    };

    const runBoundaryActions = (
      actions: readonly PwaSessionBoundaryAction[],
    ) => {
      for (const action of actions) {
        if (action.kind === "cleanup_private_storage") {
          void retryPrivateCleanup();
        } else if (action.kind === "reconcile_authenticated_user") {
          void reconcileAuthenticatedUser(action.userId);
        } else {
          requireReauthentication();
        }
      }
    };

    const inspectSession = () => {
      if (inspectionPromise) return;
      sessionBoundaryState = beginPwaSessionInspection(sessionBoundaryState);
      inspectionPromise = supabase.auth.getSession().then(
        ({ data, error }) => {
          if (!active) return;
          const result = classifySupabaseSessionResult(data.session, error);
          const transition = completePwaSessionInspection(
            sessionBoundaryState,
            result,
          );
          sessionBoundaryState = transition.state;
          runBoundaryActions(transition.actions);
        },
        () => {
          // A thrown fetch failure is unavailable auth, not confirmed logout.
          if (!active) return;
          const transition = failPwaSessionInspection(sessionBoundaryState);
          sessionBoundaryState = transition.state;
          runBoundaryActions(transition.actions);
        },
      ).finally(() => {
        inspectionPromise = null;
      });
    };

    if (hasPendingChoirspacePwaCleanup()) {
      void retryPrivateCleanup().then(() => {
        if (active) inspectSession();
      });
    } else {
      inspectSession();
    }

    const { data: subscription } = supabase.auth.onAuthStateChange(
      (event, session) => {
        if (!active) return;
        // The SDK can announce the initial sign-in before INITIAL_SESSION.
        // Subsequent sign-ins (including the same user) start a new scope.
        if (event !== "INITIAL_SESSION" && (event !== "SIGNED_IN" || receivedInitialSession)) {
          invalidateOfflineVerifications();
        }
        receivedInitialSession = true;
        const transition = handlePwaAuthStateChange(
          sessionBoundaryState,
          event,
          session,
        );
        sessionBoundaryState = transition.state;
        runBoundaryActions(transition.actions);
      },
    );

    const revalidateAfterReconnect = () => {
      inspectSession();
    };
    window.addEventListener("online", revalidateAfterReconnect);

    return () => {
      active = false;
      invalidateOfflineVerifications();
      window.removeEventListener("online", revalidateAfterReconnect);
      subscription.subscription.unsubscribe();
    };
  }, []);

  return null;
}
