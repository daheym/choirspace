"use client";

import {
  buildOfflineDataUrl,
  legacyOfflineDataCacheNames,
  offlineDataCacheName,
  pwaPrivateCleanupPendingStorageKey,
  pwaPrivateCleanupRequiredCookieName,
  type OfflinePartition,
} from "@/lib/pwa";
import { clearOfflineDatabaseContents } from "@/lib/offline/database";
import { clearOfflinePartitionData } from "@/lib/offline/cleanup";

const privateLocalStoragePrefixes = [
  "choirspace-pwa-",
  "tus::choirspace-managed-v1:",
];
const privateSessionStoragePrefixes = [
  "practice-recency:",
  "choirspace-managed-target-v1:",
];

export async function clearChoirspacePwaStorage() {
  if (typeof window === "undefined") {
    return;
  }

  const localStorage = getWindowStorage("localStorage");
  clearStorageByPrefix(localStorage, privateLocalStoragePrefixes);
  clearStorageByPrefix(getWindowStorage("sessionStorage"), privateSessionStoragePrefixes);
  setCleanupPending(localStorage);
  await clearOfflineDatabaseContents({ preserveDeviceSettings: true });
  await clearPrivateOfflineCaches();
  removeCleanupPending(localStorage);
  clearServerCleanupRequest();
}

export function hasPendingChoirspacePwaCleanup() {
  try {
    return (
      getWindowStorage("localStorage")?.getItem(
        pwaPrivateCleanupPendingStorageKey,
      ) === "1" || hasServerCleanupRequest()
    );
  } catch {
    return false;
  }
}

function hasServerCleanupRequest() {
  return document.cookie.split(";").some(
    (cookie) => cookie.trim() === `${pwaPrivateCleanupRequiredCookieName}=1`,
  );
}

function clearServerCleanupRequest() {
  if (typeof document === "undefined") return;
  document.cookie =
    `${pwaPrivateCleanupRequiredCookieName}=; Max-Age=0; Path=/; SameSite=Lax`;
}

export async function clearChoirspaceOfflinePartition(
  partition: OfflinePartition,
) {
  if (typeof window === "undefined") {
    return;
  }

  clearStorageByPrefix(getWindowStorage("sessionStorage"), [`practice-recency:${partition.userId}:${partition.organizationId}:`]);
  clearPrivateUploadRecordsForOrganization(partition.organizationId);
  await clearOfflinePartitionData(partition);

  if ("serviceWorker" in navigator) {
    const registrations = await navigator.serviceWorker.getRegistrations();
    registrations.forEach((registration) => {
      registration.active?.postMessage({
        type: "CHOIRSPACE_DELETE_PWA_PARTITION",
        organizationId: partition.organizationId,
        membershipId: partition.membershipId,
        userId: partition.userId,
      });
    });
  }

  if ("caches" in window) {
    const cache = await caches.open(offlineDataCacheName);
    await cache.delete(new URL(buildOfflineDataUrl(partition), window.location.origin));
  }
}

function clearPrivateUploadRecordsForOrganization(organizationId: string) {
  clearStorageByPrefix(
    getWindowStorage("localStorage"),
    ["tus::choirspace-managed-v1:"],
    (value) => isPrivateUploadRecordForOrganization(value, organizationId),
  );
  clearStorageByPrefix(
    getWindowStorage("sessionStorage"),
    ["choirspace-managed-target-v1:"],
    (value) => isPrivateUploadRecordForOrganization(value, organizationId),
  );
}

async function clearPrivateOfflineCaches() {
  if (typeof window === "undefined") {
    return;
  }

  if ("serviceWorker" in navigator) {
    const registrations = await navigator.serviceWorker.getRegistrations();
    await Promise.all(
      registrations.map((registration) =>
        registration.active?.postMessage({
          type: "CHOIRSPACE_CLEAR_PRIVATE_PWA_STATE",
        }),
      ),
    );
  }

  if (!("caches" in window)) {
    return;
  }

  const cacheNames = await caches.keys();
  const privateCacheNames = new Set([
    offlineDataCacheName,
    ...legacyOfflineDataCacheNames,
  ]);
  await Promise.all(
    cacheNames
      .filter((cacheName) => privateCacheNames.has(cacheName))
      .map((cacheName) => caches.delete(cacheName)),
  );
}

function clearStorageByPrefix(
  storage: Storage | undefined,
  prefixes: readonly string[],
  shouldRemove: (value: string | null) => boolean = () => true,
) {
  if (!storage) {
    return;
  }

  const keys = Array.from(
    { length: storage.length },
    (_, index) => storage.key(index),
  ).filter((key): key is string => Boolean(key));

  keys
    .filter((key) =>
      prefixes.some((prefix) => key.startsWith(prefix)),
    )
    .forEach((key) => {
      try {
        if (shouldRemove(storage.getItem(key))) {
          storage.removeItem(key);
        }
      } catch {
        // An unreadable registry is rejected by the partition reader, so a
        // storage failure cannot make an old partition authoritative.
      }
    });
}

function isPrivateUploadRecordForOrganization(
  serialized: string | null,
  organizationId: string,
) {
  try {
    const value: unknown = JSON.parse(serialized ?? "null");
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      return false;
    }

    const record = value as {
      metadata?: { objectName?: unknown };
      objectName?: unknown;
    };
    const objectName = record.metadata?.objectName ?? record.objectName;
    return typeof objectName === "string" &&
      objectName.startsWith(`${organizationId}/`);
  } catch {
    return false;
  }
}

function getWindowStorage(name: "localStorage" | "sessionStorage") {
  try {
    return window[name];
  } catch {
    return undefined;
  }
}

function setCleanupPending(storage: Storage | undefined) {
  try {
    storage?.setItem(pwaPrivateCleanupPendingStorageKey, "1");
  } catch {}
}

function removeCleanupPending(storage: Storage | undefined) {
  try {
    storage?.removeItem(pwaPrivateCleanupPendingStorageKey);
  } catch {}
}
