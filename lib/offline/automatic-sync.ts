"use client";

import { storeOfflineSnapshot } from "@/lib/offline/metadata-store";
import {
  syncAutomaticOfflinePieces,
  type AutomaticOfflineSyncResult,
} from "@/lib/offline/sync-manager";
import { reconcileOfflinePackageEntitlements } from "@/lib/offline/entitlement-reconciliation";
import type { OfflinePartition, OfflineSnapshotEnvelope } from "@/lib/pwa";

export async function refreshAndSyncAutomaticOfflinePieces(
  envelope: OfflineSnapshotEnvelope,
  partition: OfflinePartition,
  signal?: AbortSignal,
  fetcher: typeof fetch = fetch,
): Promise<AutomaticOfflineSyncResult | null> {
  const scopedFetch: typeof fetch = signal
    ? (url, init) => fetcher(url, { ...init, signal })
    : fetcher;
  const reconciled = await reconcileOfflinePackageEntitlements(envelope, scopedFetch);
  if (signal?.aborted) return null;
  await storeOfflineSnapshot(envelope, partition);
  if (signal?.aborted) return null;
  return syncAutomaticOfflinePieces(envelope, scopedFetch, reconciled);
}
