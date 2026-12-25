"use client";

import { useEffect, useRef } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import {
  activateOfflinePartition,
  removeOfflinePartitionMetadata,
} from "@/lib/pwa-client-partitions";
import {
  clearChoirspaceOfflinePartition,
  clearChoirspacePwaStorage,
} from "@/lib/pwa-cleanup";
import { refreshAndSyncAutomaticOfflinePieces } from "@/lib/offline/automatic-sync";
import { isOfflineSavingPaused } from "@/lib/offline/storage-pause";
import { announceAutomaticOfflineSyncProgress } from "@/lib/offline/runtime-events";
import { downloadPreferenceEvent } from "@/lib/offline/download-preference";
import { offlineScopeKey } from "@/lib/offline/types";
import { verifyOfflinePartition } from "@/lib/offline/verification";

const automaticWarmUpMinimumIntervalMs = 60_000;

type WarmupProps = {
  enabled?: boolean;
  membershipId: string;
  organizationId: string;
  userId: string;
};

export function OfflineDataWarmup(props: WarmupProps) {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  return <OfflinePartitionWarmup {...props} navigationKey={`${pathname}?${search}`} />;
}

// The cached shell shares lifecycle synchronization directly; only the normal
// routed shell needs URL hooks to request work on client navigation.
export function OfflinePartitionWarmup({
  enabled = true,
  membershipId,
  organizationId,
  userId,
  navigationKey = "",
}: WarmupProps & { navigationKey?: string }) {
  const requestWarmUpRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!enabled) {
      requestWarmUpRef.current = null;
      return;
    }

    const controller = new AbortController();
    const partition = { membershipId, organizationId, userId };
    let running = false;
    let rerunRequested = false;
    let lastStartedAt = 0;
    let scheduledWarmUp: ReturnType<typeof setTimeout> | null = null;

    async function warmUp() {
      if (controller.signal.aborted || !navigator.onLine) return;
      running = true;
      lastStartedAt = Date.now();
      try {
        if (!activateOfflinePartition(partition)) {
          await clearChoirspacePwaStorage();
          if (controller.signal.aborted) {
            return;
          }
          activateOfflinePartition(partition);
        }

        const result = await verifyOfflinePartition(partition, {
          signal: controller.signal,
        });
        if (result.kind === "rejected") {
          removeOfflinePartitionMetadata(partition);
          await clearChoirspaceOfflinePartition(partition);
          return;
        }
        if (result.kind === "verified") {
          await refreshAndSyncAutomaticOfflinePieces(result.envelope, partition, controller.signal);
          return;
        }
        reportUnavailable();
      } catch {
        // Keep the last snapshot on failed reconciliation or storage access.
        reportUnavailable();
      } finally {
        running = false;
        if (rerunRequested && !controller.signal.aborted) {
          rerunRequested = false;
          requestWarmUp(true);
        }
      }
    }

    function reportUnavailable() {
      // An unreachable verification endpoint or incomplete selection is retryable.
      if (!controller.signal.aborted && !isOfflineSavingPaused(partition)) {
        announceAutomaticOfflineSyncProgress({
          ...partition,
          completedAssets: 0,
          completedPieces: 0,
          currentPieceTitle: null,
          status: "error",
          totalAssets: 0,
          totalPieces: 0,
        });
      }
    }

    function requestWarmUp(queueIfRunning = false) {
      if (controller.signal.aborted || !navigator.onLine) return;
      if (running) {
        if (queueIfRunning) rerunRequested = true;
        return;
      }
      const waitMs = automaticWarmUpMinimumIntervalMs - (Date.now() - lastStartedAt);
      if (waitMs > 0) {
        scheduledWarmUp ??= globalThis.setTimeout(() => {
          scheduledWarmUp = null;
          void warmUp();
        }, waitMs);
        return;
      }
      void warmUp();
    }

    const requestWarmUpFromLifecycle = () => requestWarmUp();
    const requestWarmUpAfterReconnect = () => {
      // Reconnection is a new opportunity, including when the last verification
      // was unavailable or its cached snapshot could not refresh package files.
      lastStartedAt = 0;
      if (scheduledWarmUp !== null) globalThis.clearTimeout(scheduledWarmUp);
      scheduledWarmUp = null;
      requestWarmUp(true);
    };
    const preferenceChanged = (event: Event) => {
      if ((event as CustomEvent).detail === offlineScopeKey(partition)) requestWarmUpAfterReconnect();
    };
    requestWarmUpRef.current = () => requestWarmUp(true);
    const warmUpWhenVisible = () => {
      if (document.visibilityState === "visible") requestWarmUpFromLifecycle();
    };
    window.addEventListener(downloadPreferenceEvent, preferenceChanged);
    window.addEventListener("online", requestWarmUpAfterReconnect);
    window.addEventListener("focus", requestWarmUpFromLifecycle);
    window.addEventListener("pageshow", requestWarmUpFromLifecycle);
    document.addEventListener("visibilitychange", warmUpWhenVisible);

    return () => {
      controller.abort();
      requestWarmUpRef.current = null;
      if (scheduledWarmUp !== null) globalThis.clearTimeout(scheduledWarmUp);
      window.removeEventListener(downloadPreferenceEvent, preferenceChanged);
      window.removeEventListener("online", requestWarmUpAfterReconnect);
      window.removeEventListener("focus", requestWarmUpFromLifecycle);
      window.removeEventListener("pageshow", requestWarmUpFromLifecycle);
      document.removeEventListener("visibilitychange", warmUpWhenVisible);
    };
  }, [enabled, membershipId, organizationId, userId]);

  useEffect(() => {
    requestWarmUpRef.current?.();
  }, [enabled, membershipId, navigationKey, organizationId, userId]);

  return null;
}
