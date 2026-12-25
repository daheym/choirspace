"use client";

import { isOfflineSavingPaused } from "@/lib/offline/storage-pause";
import { announceOfflineStorageChanged } from "@/lib/offline/runtime-events";
import { trimOfflineRehearsals } from "@/lib/offline/rehearsal-retention";
import { idbRequest, withOfflineTransaction } from "@/lib/offline/database";
import {
  evaluateOfflineAuthorizationGrant,
  offlineAuthorizationGrantFromEnvelope,
  readOfflineAuthorization,
} from "@/lib/offline/authorization";
import {
  offlineConcertPackageKey,
  offlinePackageKey,
  offlineScopeKey,
  offlineStoreNames,
  type OfflineDeviceSettings,
  type OfflineAuthorizationGrant,
  type OfflineConcertPackageRecord,
  type OfflinePiecePackageRecord,
  type OfflineSnapshotRecord,
} from "@/lib/offline/types";
import {
  isOfflineAuthorityFresh,
  isOfflineSnapshotEnvelope,
  type OfflinePartition,
  type OfflineSnapshotEnvelope,
} from "@/lib/pwa";

export async function storeOfflineSnapshot(
  envelope: OfflineSnapshotEnvelope,
  partition: OfflinePartition,
  { explicitSave = false } = {},
) {
  if (!isOfflineSnapshotEnvelope(envelope, partition)) {
    throw new TypeError("offline_snapshot_invalid");
  }

  const record: OfflineSnapshotRecord = {
    envelope: trimOfflineRehearsals(envelope),
    scopeKey: offlineScopeKey(partition),
    updatedAt: new Date().toISOString(),
  };
  await withOfflineTransaction(
    [offlineStoreNames.authorizations, offlineStoreNames.snapshots],
    "readwrite",
    async (transaction) => {
      if (!explicitSave && isOfflineSavingPaused(partition)) return;
      const authorizationStore = transaction.objectStore(
        offlineStoreNames.authorizations,
      );
      const previous = await idbRequest(
        authorizationStore.get(offlineScopeKey(partition)),
      ) as OfflineAuthorizationGrant | undefined;
      await idbRequest(
        authorizationStore.put(
          offlineAuthorizationGrantFromEnvelope(envelope, previous),
        ),
      );
      await idbRequest(
        transaction.objectStore(offlineStoreNames.snapshots).put(record),
      );
    },
  );
}

export async function readOfflineSnapshot(
  partition: OfflinePartition,
  now = Date.now(),
) {
  const scopeKey = offlineScopeKey(partition);
  const record = await withOfflineTransaction(
    [offlineStoreNames.authorizations, offlineStoreNames.snapshots],
    "readwrite",
    async (transaction) => {
      const [authorization, value] = await Promise.all([
        idbRequest(
          transaction.objectStore(offlineStoreNames.authorizations).get(scopeKey),
        ),
        idbRequest(
        transaction.objectStore(offlineStoreNames.snapshots).get(scopeKey),
        ),
      ]);
      let saved = (value as OfflineSnapshotRecord | undefined) ?? null;
      if (saved &&
        evaluateOfflineAuthorizationGrant(authorization, partition, now).status === "valid" &&
        isOfflineSnapshotEnvelope(saved.envelope, partition) &&
        isOfflineAuthorityFresh(saved.envelope, now) &&
        (saved.envelope.data.upcomingRehearsals.length > 1 || saved.envelope.data.recentRehearsals.length > 1)) {
        saved = { ...saved, envelope: trimOfflineRehearsals(saved.envelope) };
        await idbRequest(transaction.objectStore(offlineStoreNames.snapshots).put(saved));
      }
      return { authorization, record: saved };
    },
  );

  if (
    record.record &&
    evaluateOfflineAuthorizationGrant(record.authorization, partition, now)
      .status === "valid" &&
    isOfflineSnapshotEnvelope(record.record.envelope, partition) &&
    isOfflineAuthorityFresh(record.record.envelope, now)
  ) {
    return record.record.envelope;
  }

  return null;
}

export function deleteOfflineSnapshot(partition: OfflinePartition) {
  return withOfflineTransaction(
    [offlineStoreNames.snapshots],
    "readwrite",
    async (transaction) => {
      await idbRequest(
        transaction.objectStore(offlineStoreNames.snapshots).delete(
          offlineScopeKey(partition),
        ),
      );
    },
  );
}

export async function storeOfflinePackage(record: OfflinePiecePackageRecord) {
  if (record.packageKey !== offlinePackageKey(record)) {
    throw new TypeError("offline_package_invalid");
  }
  await withOfflineTransaction(
    [offlineStoreNames.packages],
    "readwrite",
    async (transaction) => {
      await idbRequest(
        transaction.objectStore(offlineStoreNames.packages).put(record),
      );
    },
  );
  announceOfflineStorageChanged();
}

export async function readOfflinePackage(packageKey: string) {
  const value = await withOfflineTransaction(
    [offlineStoreNames.packages],
    "readonly",
    async (transaction) => idbRequest(
      transaction.objectStore(offlineStoreNames.packages).get(packageKey),
    ),
  );
  const record = value as OfflinePiecePackageRecord | OfflineConcertPackageRecord | undefined;
  return record && !("packageKind" in record) ? record : null;
}

export async function listOfflinePackages(userId: string) {
  const records = await withOfflineTransaction(
    [offlineStoreNames.packages],
    "readonly",
    async (transaction) => idbRequest(
      transaction.objectStore(offlineStoreNames.packages).getAll(),
    ),
  );
  return (records as Array<OfflinePiecePackageRecord | OfflineConcertPackageRecord>)
    .filter((record): record is OfflinePiecePackageRecord =>
      record.userId === userId && !("packageKind" in record)
    )
    .sort((a, b) => a.pieceTitle.localeCompare(b.pieceTitle));
}

export function storeOfflineConcertPackage(record: OfflineConcertPackageRecord) {
  if (record.packageKey !== offlineConcertPackageKey(record)) {
    throw new TypeError("offline_concert_package_invalid");
  }
  return withOfflineTransaction(
    [offlineStoreNames.packages],
    "readwrite",
    async (transaction) => {
      await idbRequest(
        transaction.objectStore(offlineStoreNames.packages).put(record),
      );
    },
  );
}

export async function readOfflineConcertPackage(packageKey: string) {
  const value = await withOfflineTransaction(
    [offlineStoreNames.packages],
    "readonly",
    async (transaction) => idbRequest(
      transaction.objectStore(offlineStoreNames.packages).get(packageKey),
    ),
  );
  const record = value as OfflinePiecePackageRecord | OfflineConcertPackageRecord | undefined;
  return record && "packageKind" in record && record.packageKind === "concert"
    ? record
    : null;
}

export async function listOfflineConcertPackages(userId: string) {
  const records = await withOfflineTransaction(
    [offlineStoreNames.packages],
    "readonly",
    async (transaction) => idbRequest(
      transaction.objectStore(offlineStoreNames.packages).getAll(),
    ),
  );
  return (records as Array<OfflinePiecePackageRecord | OfflineConcertPackageRecord>)
    .filter((record): record is OfflineConcertPackageRecord =>
      record.userId === userId &&
      "packageKind" in record &&
      record.packageKind === "concert"
    )
    .sort((a, b) => a.concertTitle.localeCompare(b.concertTitle));
}

export async function readOfflineDeviceSettings(userId: string) {
  const value = await withOfflineTransaction(
    [offlineStoreNames.settings],
    "readonly",
    async (transaction) => idbRequest(
      transaction.objectStore(offlineStoreNames.settings).get(userSettingsKey(userId)),
    ),
  );
  return (value as OfflineDeviceSettings | undefined) ?? defaultSettings(userId);
}

export async function rememberOpenedPiece(manifest: OfflinePiecePackageRecord["manifest"]) {
  const packageKey = offlinePackageKey({ ...manifest, pieceId: manifest.piece.id });
  const authorization = await readOfflineAuthorization(manifest);
  const authorizationValidatedAt = authorization.status === "valid"
    ? authorization.grant.lastOnlineVerifiedAt
    : undefined;
  await withOfflineTransaction([offlineStoreNames.packages], "readwrite", async (transaction) => {
    if (isOfflineSavingPaused(manifest)) return;
    const store = transaction.objectStore(offlineStoreNames.packages);
    const existing = await idbRequest(store.get(packageKey)) as OfflinePiecePackageRecord | undefined;
    if (existing) {
      if (existing.sources.includes("recent") && !existing.sources.includes("manual") &&
        !existing.sources.includes("automatic")) {
        await idbRequest(store.put({ ...existing, manifest }));
      }
      return;
    }
    await idbRequest(store.put({
      ensembleId: manifest.ensembleId,
      error: null,
      inactiveSince: null,
      manifest,
      membershipId: manifest.membershipId,
      organizationId: manifest.organizationId,
      packageKey,
      pieceId: manifest.piece.id,
      pieceTitle: manifest.piece.title,
      size: 0,
      sources: ["recent"],
      status: "incomplete",
      authorizationValidatedAt,
      updatedAt: new Date().toISOString(),
      userId: manifest.userId,
    } satisfies OfflinePiecePackageRecord));
  });
}

export function storeOfflineLastSyncAt(userId: string, at = new Date().toISOString()) {
  return withOfflineTransaction([offlineStoreNames.settings], "readwrite", async (transaction) => {
    const store = transaction.objectStore(offlineStoreNames.settings);
    const previous = await idbRequest(store.get(userSettingsKey(userId))) as OfflineDeviceSettings | undefined;
    await idbRequest(store.put({ ...(previous ?? defaultSettings(userId)), lastSyncAt: at }));
  });
}

function defaultSettings(userId: string): OfflineDeviceSettings {
  return {
    lastSyncAt: null,
    persistence: "unknown",
    scopeKey: userSettingsKey(userId),
    userId,
  };
}

function userSettingsKey(userId: string) {
  return `user:${userId}`;
}
