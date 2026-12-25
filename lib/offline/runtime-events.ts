"use client";

export const offlineRuntimeStateEvent = "choirspace:offline-runtime-state";
export const offlineStorageChangedEvent = "choirspace:offline-storage-changed";
export const offlinePieceRefreshEvent = "choirspace:offline-piece-refresh";
const pieceRefreshes = new Map<string, number>();

export function announceOfflinePieceRefresh(packageKey: string, running: boolean) {
  const count = Math.max(0, (pieceRefreshes.get(packageKey) ?? 0) + (running ? 1 : -1));
  if (count) pieceRefreshes.set(packageKey, count);
  else pieceRefreshes.delete(packageKey);
  if (typeof window !== "undefined") window.dispatchEvent(new Event(offlinePieceRefreshEvent));
}

export function isOfflinePieceRefreshing(packageKey: string) {
  return pieceRefreshes.has(packageKey);
}

export function announceOfflineStorageChanged() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(offlineStorageChangedEvent));
  }
}
export const automaticOfflineSyncProgressEvent =
  "choirspace:automatic-offline-sync-progress";

export type AutomaticOfflineSyncProgress = Readonly<{
  completedAssets: number;
  completedPieces: number;
  failedPieces?: number;
  currentPieceTitle: string | null;
  membershipId: string;
  organizationId: string;
  status: "complete" | "error" | "running";
  totalAssets: number;
  totalPieces: number;
  userId: string;
}>;

const automaticSyncProgress = new Map<string, AutomaticOfflineSyncProgress>();

export function announceOfflineRuntime(active: boolean) {
  window.dispatchEvent(
    new CustomEvent<{ active: boolean }>(offlineRuntimeStateEvent, {
      detail: { active },
    }),
  );
}

export function announceAutomaticOfflineSyncProgress(
  progress: AutomaticOfflineSyncProgress,
) {
  const key = automaticOfflineSyncKey(progress);
  if (progress.status !== "complete") automaticSyncProgress.set(key, progress);
  else automaticSyncProgress.delete(key);

  window.dispatchEvent(
    new CustomEvent<AutomaticOfflineSyncProgress>(
      automaticOfflineSyncProgressEvent,
      { detail: progress },
    ),
  );
}

export function readAutomaticOfflineSyncProgress(
  partition: Pick<
    AutomaticOfflineSyncProgress,
    "membershipId" | "organizationId" | "userId"
  >,
) {
  return automaticSyncProgress.get(automaticOfflineSyncKey(partition)) ?? null;
}

function automaticOfflineSyncKey(
  partition: Pick<
    AutomaticOfflineSyncProgress,
    "membershipId" | "organizationId" | "userId"
  >,
) {
  return `${partition.userId}:${partition.organizationId}:${partition.membershipId}`;
}
