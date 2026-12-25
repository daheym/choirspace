"use client";

import { invalidateScoreSources } from "@/lib/offline/score-source-events";
import { invalidateOfflineVerifications } from "@/lib/offline/verification";

import {
  offlineDatabaseName,
  offlineDatabaseVersion,
  offlineStoreNames,
  type OfflineStoreName,
} from "@/lib/offline/types";

let databasePromise: Promise<IDBDatabase> | null = null;

export function openOfflineDatabase() {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("offline_storage_unavailable"));
  }

  databasePromise ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(offlineDatabaseName, offlineDatabaseVersion);
    request.onerror = () => reject(request.error ?? new Error("offline_database_open_failed"));
    request.onblocked = () => reject(new Error("offline_database_blocked"));
    request.onupgradeneeded = () => upgradeOfflineDatabase(request.result);
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => {
        database.close();
        databasePromise = null;
      };
      resolve(database);
    };
  }).catch((error) => {
    databasePromise = null;
    throw error;
  });

  return databasePromise;
}

export async function withOfflineTransaction<T>(
  storeNames: readonly OfflineStoreName[],
  mode: IDBTransactionMode,
  operation: (transaction: IDBTransaction) => Promise<T>,
) {
  const database = await openOfflineDatabase();
  const transaction = database.transaction([...storeNames], mode);
  const completion = transactionCompletion(transaction);
  try {
    const value = await operation(transaction);
    await completion;
    return value;
  } catch (error) {
    try {
      transaction.abort();
    } catch {}
    await completion.catch(() => undefined);
    throw error;
  }
}

export function idbRequest<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("offline_database_request_failed"));
  });
}

export async function deleteOfflineDatabase() {
  if (typeof indexedDB === "undefined") return;

  const database = await databasePromise?.catch(() => null);
  database?.close();
  databasePromise = null;

  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(offlineDatabaseName);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error ?? new Error("offline_database_delete_failed"));
    request.onblocked = () => reject(new Error("offline_database_delete_blocked"));
  });
}

export async function clearOfflineDatabaseContents({ preserveDeviceSettings = false } = {}) {
  invalidateOfflineVerifications();
  invalidateScoreSources();
  if (typeof indexedDB === "undefined") return;
  const stores = Object.values(offlineStoreNames) as OfflineStoreName[];
  await withOfflineTransaction(stores, "readwrite", async (transaction) => {
    for (const storeName of stores) {
      if (preserveDeviceSettings && storeName === offlineStoreNames.settings) continue;
      await idbRequest(transaction.objectStore(storeName).clear());
    }
  });
}

function upgradeOfflineDatabase(database: IDBDatabase) {
  createStore(database, offlineStoreNames.authorizations, "scopeKey");
  createStore(database, offlineStoreNames.snapshots, "scopeKey");
  createStore(database, offlineStoreNames.packages, "packageKey");
  createStore(database, offlineStoreNames.assetManifest, "manifestKey");
  createStore(database, offlineStoreNames.assets, "localStorageKey");
  createStore(database, offlineStoreNames.stagedAssets, "stagingKey");
  createStore(database, offlineStoreNames.keys, "keyId");
  createStore(database, offlineStoreNames.settings, "scopeKey");
}

function createStore(
  database: IDBDatabase,
  storeName: OfflineStoreName,
  keyPath: string,
) {
  if (!database.objectStoreNames.contains(storeName)) {
    database.createObjectStore(storeName, { keyPath });
  }
}

function transactionCompletion(transaction: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(
      transaction.error ?? new Error("offline_database_transaction_failed"),
    );
    transaction.onabort = () => reject(
      transaction.error ?? new Error("offline_database_transaction_aborted"),
    );
  });
}
