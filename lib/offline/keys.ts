"use client";

import { idbRequest, withOfflineTransaction } from "@/lib/offline/database";
import { requireOfflineAuthorization } from "@/lib/offline/authorization";
import {
  assertOfflineAssetKey,
  generateOfflineRawKey,
  importOfflineAssetKey,
  type OfflineCryptoRuntime,
} from "@/lib/offline/crypto";
import {
  offlineKeyId,
  offlineStoreNames,
  type OfflineKeyRecord,
} from "@/lib/offline/types";
import type { OfflinePartition } from "@/lib/pwa";

export type ResolvedOfflineKey = Readonly<{
  key: CryptoKey;
  mode: OfflineKeyRecord["mode"];
}>;

export async function getOrCreateOfflineKey(
  partition: OfflinePartition,
  runtime: OfflineCryptoRuntime = crypto,
): Promise<ResolvedOfflineKey> {
  await requireOfflineAuthorization(partition);
  const { userId } = partition;

  const stored = await readOfflineKeyRecord(userId);
  if (stored) {
    try {
      return await resolveStoredKey(stored, runtime);
    } catch {
      await deleteOfflineKeyRecord(userId);
    }
  }

  const rawKey = generateOfflineRawKey(runtime);
  const key = await importOfflineAssetKey(rawKey, runtime);
  const createdAt = new Date().toISOString();
  const keyId = offlineKeyId(userId);

  try {
    await writeOfflineKeyRecord({
      createdAt,
      keyId,
      keyMaterial: key,
      mode: "crypto_key",
      userId,
    });
    rawKey.fill(0);
    return { key, mode: "crypto_key" };
  } catch {
    const fallbackMaterial = rawKey.slice();
    rawKey.fill(0);
    await writeOfflineKeyRecord({
      createdAt,
      keyId,
      keyMaterial: fallbackMaterial,
      mode: "raw_fallback",
      userId,
    });
    return {
      key: await importOfflineAssetKey(fallbackMaterial, runtime),
      mode: "raw_fallback",
    };
  }
}

export function readOfflineKeyRecord(userId: string) {
  return withOfflineTransaction(
    [offlineStoreNames.keys],
    "readonly",
    async (transaction) => {
      const record = await idbRequest(
        transaction.objectStore(offlineStoreNames.keys).get(offlineKeyId(userId)),
      );
      return (record as OfflineKeyRecord | undefined) ?? null;
    },
  );
}

export function deleteOfflineKeyRecord(userId: string) {
  return withOfflineTransaction(
    [offlineStoreNames.keys],
    "readwrite",
    async (transaction) => {
      await idbRequest(
        transaction.objectStore(offlineStoreNames.keys).delete(offlineKeyId(userId)),
      );
    },
  );
}

async function resolveStoredKey(
  record: OfflineKeyRecord,
  runtime: OfflineCryptoRuntime,
): Promise<ResolvedOfflineKey> {
  if (record.mode === "crypto_key" && isCryptoKey(record.keyMaterial)) {
    assertOfflineAssetKey(record.keyMaterial);
    return { key: record.keyMaterial, mode: record.mode };
  }

  if (
    record.mode === "raw_fallback" &&
    record.keyMaterial instanceof Uint8Array &&
    record.keyMaterial.byteLength === 32
  ) {
    return {
      key: await importOfflineAssetKey(record.keyMaterial, runtime),
      mode: record.mode,
    };
  }

  throw new TypeError("offline_key_record_invalid");
}

function writeOfflineKeyRecord(record: OfflineKeyRecord) {
  return withOfflineTransaction(
    [offlineStoreNames.keys],
    "readwrite",
    async (transaction) => {
      await idbRequest(
        transaction.objectStore(offlineStoreNames.keys).put(record),
      );
    },
  );
}

function isCryptoKey(value: unknown): value is CryptoKey {
  return typeof value === "object" &&
    value !== null &&
    "algorithm" in value &&
    "extractable" in value &&
    "type" in value &&
    "usages" in value;
}
