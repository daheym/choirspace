"use client";

import { idbRequest, withOfflineTransaction } from "@/lib/offline/database";
import { offlineScopeKey, offlineStoreNames } from "@/lib/offline/types";
import { isOfflineSavingPaused } from "@/lib/offline/storage-pause";
import type { OfflinePartition } from "@/lib/pwa";

export type DownloadPreference = { mode: "automatic" | "manual"; paused: boolean };
export const downloadPreferenceEvent = "choirspace:download-preference";

export function dataSaver() {
  return typeof navigator !== "undefined" &&
    (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;
}

function key(partition: OfflinePartition) {
  return "downloads:" + offlineScopeKey(partition);
}

export function readDownloadPreference(partition: OfflinePartition): Promise<DownloadPreference> {
  return withOfflineTransaction([offlineStoreNames.settings], "readonly", async tx => {
    const store = tx.objectStore(offlineStoreNames.settings);
    const saved = await idbRequest(store.get(key(partition)));
    if (saved) return { mode: saved.mode === "automatic" ? "automatic" : "manual", paused: saved.paused !== false };
    // Previous installations only had a user-wide opt-out. Keep it as a
    // conservative default until this membership makes an explicit choice.
    const legacy = await idbRequest(store.get("user:" + partition.userId));
    return { mode: legacy?.keepActivePiecesOffline === false ? "manual" : "automatic", paused: false };
  });
}

export async function automaticDownloadsAllowed(partition: OfflinePartition) {
  if (isOfflineSavingPaused(partition) || dataSaver()) return false;
  const preference = await readDownloadPreference(partition);
  return preference.mode === "automatic" && !preference.paused;
}

export function requestDownloadCheck(partition: OfflinePartition) {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(downloadPreferenceEvent, { detail: offlineScopeKey(partition) }));
  }
}

export async function setDownloadPreference(partition: OfflinePartition, value: DownloadPreference) {
  await withOfflineTransaction([offlineStoreNames.settings], "readwrite", async tx => {
    await idbRequest(tx.objectStore(offlineStoreNames.settings).put({
      scopeKey: key(partition), mode: value.mode, paused: value.paused,
    }));
  });
  requestDownloadCheck(partition);
}
