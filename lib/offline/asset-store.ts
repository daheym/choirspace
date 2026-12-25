"use client";
import { MUSICXML_MAX_BYTES } from "@/lib/musicxml-playback/resource-limits";

import {
  decryptOfflineAsset,
  encryptOfflineAsset,
  offlineAssetAdditionalData,
  randomOfflineStorageKey,
  type OfflineCryptoRuntime,
} from "@/lib/offline/crypto";
import { idbRequest, withOfflineTransaction } from "@/lib/offline/database";
import { announceOfflineStorageChanged } from "@/lib/offline/runtime-events";
import { getOrCreateOfflineKey } from "@/lib/offline/keys";
import { withPieceCacheScopeLock } from "@/lib/offline/download-lock";
import {
  offlineManifestKey,
  offlineConcertPackageKey,
  offlinePackageKey,
  offlineScopeKey,
  offlineStoreNames,
  type OfflineAssetDescriptor,
  type OfflineAssetManifestEntry,
  type OfflineEncryptedAssetRecord,
    type OfflinePiecePackageManifest,
    type OfflinePiecePackageRecord,
  type OfflineStoredPackageRecord,
  type OfflineStagedAssetEntry,
} from "@/lib/offline/types";

export class OfflineAssetIntegrityError extends Error {
  constructor(message = "offline_asset_integrity_failed") {
    super(message);
    this.name = "OfflineAssetIntegrityError";
  }
}

export class OfflineAssetUnavailableError extends Error {
  constructor(message = "offline_asset_unavailable") {
    super(message);
    this.name = "OfflineAssetUnavailableError";
  }
}

export async function stageEncryptedOfflineAsset({
  descriptor,
  packageKeys,
  plaintext,
  runtime = crypto,
}: Readonly<{
  descriptor: OfflineAssetDescriptor;
  packageKeys: readonly string[];
  plaintext: ArrayBuffer;
  runtime?: OfflineCryptoRuntime;
}>) {
  validatePlaintextSize(descriptor.expectedSize, plaintext.byteLength);
  if (descriptor.assetType === "musicxml" && plaintext.byteLength > MUSICXML_MAX_BYTES) {
    throw new OfflineAssetIntegrityError("musicxml_resource_limit");
  }
  const { key } = await getOrCreateOfflineKey(descriptor, runtime);
  const encrypted = await encryptOfflineAsset(
    plaintext,
    key,
    offlineAssetAdditionalData(descriptor),
    runtime,
  );
  const createdAt = new Date().toISOString();
  const localStorageKey = randomOfflineStorageKey(runtime);
  const manifestKey = offlineManifestKey(descriptor);
  const stagingKey = `${manifestKey}:${descriptor.remoteFingerprint}:${randomOfflineStorageKey(runtime)}`;
  const asset: OfflineEncryptedAssetRecord = {
    ciphertext: new Blob([encrypted.ciphertext], {
      type: "application/octet-stream",
    }),
    createdAt,
    encryptedSize: encrypted.ciphertext.byteLength,
    localStorageKey,
  };
  const staged: OfflineStagedAssetEntry = {
    ...descriptor,
    createdAt,
    iv: encrypted.iv,
    localStorageKey,
    manifestKey,
    packageKeys: uniqueSorted(packageKeys),
    size: plaintext.byteLength,
    stagingKey,
  };

  await withOfflineTransaction(
    [offlineStoreNames.assets, offlineStoreNames.stagedAssets],
    "readwrite",
    async (transaction) => {
      await idbRequest(
        transaction.objectStore(offlineStoreNames.assets).add(asset),
      );
      await idbRequest(
        transaction.objectStore(offlineStoreNames.stagedAssets).add(staged),
      );
    },
  );

  return staged;
}

export async function activateStagedOfflineAssets(
  stagingKeys: readonly string[],
  requiredGroup?: Readonly<{
    logicalGroupId: string;
    manifestKeys: readonly string[];
  }> | readonly Readonly<{
    logicalGroupId: string;
    manifestKeys: readonly string[];
  }>[],
  reusedDescriptors: readonly OfflineAssetDescriptor[] = [],
) {
  if (stagingKeys.length === 0) {
    throw new TypeError("offline_asset_staging_empty");
  }

  const result = await withOfflineTransaction(
    [
      offlineStoreNames.assetManifest,
      offlineStoreNames.assets,
      offlineStoreNames.stagedAssets,
    ],
    "readwrite",
    async (transaction) => {
      const manifestStore = transaction.objectStore(offlineStoreNames.assetManifest);
      const assetStore = transaction.objectStore(offlineStoreNames.assets);
      const stagedStore = transaction.objectStore(offlineStoreNames.stagedAssets);
      const stagedEntries: OfflineStagedAssetEntry[] = [];

      for (const stagingKey of uniqueSorted(stagingKeys)) {
        const entry = await idbRequest(stagedStore.get(stagingKey));
        if (!entry) throw new OfflineAssetIntegrityError("offline_asset_stage_missing");
        stagedEntries.push(entry as OfflineStagedAssetEntry);
      }
      const allManifests = await idbRequest(manifestStore.getAll()) as
        OfflineAssetManifestEntry[];
      const reusedEntries = await Promise.all(reusedDescriptors.map(async (descriptor) => {
        const current = allManifests.find((entry) => entry.manifestKey === offlineManifestKey(descriptor));
        if (!current || !sameAssetRevision(current, descriptor)) {
          throw new OfflineAssetIntegrityError("offline_package_incomplete");
        }
        const encrypted = await idbRequest(assetStore.get(current.localStorageKey)) as
          OfflineEncryptedAssetRecord | undefined;
        if (!encrypted || encrypted.encryptedSize !== encrypted.ciphertext.size) {
          throw new OfflineAssetIntegrityError("offline_asset_ciphertext_missing");
        }
        return { ...current, logicalGroupId: descriptor.logicalGroupId };
      }));
      assertAtomicGroup([...stagedEntries, ...reusedEntries], requiredGroup);
      for (const entry of reusedEntries) await idbRequest(manifestStore.put(entry));

      const replacedBlobKeys = new Set<string>();
      const activated: OfflineAssetManifestEntry[] = [];
      const now = new Date().toISOString();

      for (const staged of stagedEntries) {
        const encrypted = await idbRequest(assetStore.get(staged.localStorageKey));
        if (!encrypted) {
          throw new OfflineAssetIntegrityError("offline_asset_ciphertext_missing");
        }
        const current = allManifests.find(
          (candidate) => candidate.manifestKey === staged.manifestKey,
        );
        if (current && current.localStorageKey !== staged.localStorageKey) {
          replacedBlobKeys.add(current.localStorageKey);
        }
        const manifest: OfflineAssetManifestEntry = {
          assetId: staged.assetId,
          assetType: staged.assetType,
          downloadedAt: now,
          ensembleId: staged.ensembleId,
          expectedSize: staged.expectedSize,
          iv: staged.iv,
          lastVerifiedAt: now,
          lastAccessedAt: current?.lastAccessedAt ?? now,
          localStorageKey: staged.localStorageKey,
          logicalGroupId: staged.logicalGroupId,
          manifestKey: staged.manifestKey,
          membershipId: staged.membershipId,
          mimeType: staged.mimeType,
          organizationId: staged.organizationId,
          packageKeys: uniqueSorted([
            ...(current?.packageKeys ?? []),
            ...staged.packageKeys,
          ]),
          pieceId: staged.pieceId,
          remoteFingerprint: staged.remoteFingerprint,
          size: staged.size,
          status: "ready",
          userId: staged.userId,
        };
        await idbRequest(manifestStore.put(manifest));
        await idbRequest(stagedStore.delete(staged.stagingKey));
        activated.push(manifest);
      }

      const activatedKeys = new Set(activated.map((entry) => entry.manifestKey));
      const retainedBlobKeys = new Set([
        ...allManifests
          .filter((entry) => !activatedKeys.has(entry.manifestKey))
          .map((entry) => entry.localStorageKey),
        ...activated.map((entry) => entry.localStorageKey),
      ]);
      for (const blobKey of replacedBlobKeys) {
        if (!retainedBlobKeys.has(blobKey)) {
          await idbRequest(assetStore.delete(blobKey));
        }
      }

      return activated;
    },
  );
  announceOfflineStorageChanged();
  return result;
}

export async function storeEncryptedOfflineAsset(
  input: Parameters<typeof stageEncryptedOfflineAsset>[0],
) {
  const staged = await stageEncryptedOfflineAsset(input);
  const [manifest] = await activateStagedOfflineAssets([staged.stagingKey]);
  return manifest;
}

export async function readEncryptedOfflineAsset(
  descriptor: OfflineAssetDescriptor,
  runtime: OfflineCryptoRuntime = crypto,
) {
  return withPieceCacheScopeLock(offlineScopeKey(descriptor), () =>
    readEncryptedOfflineAssetUnlocked(descriptor, runtime));
}

// The caller must already hold the package lock (and therefore its cache scope).
export async function readEncryptedOfflineAssetUnlocked(
  descriptor: OfflineAssetDescriptor,
  runtime: OfflineCryptoRuntime = crypto,
) {
  const manifestKey = offlineManifestKey(descriptor);
  const result = await withOfflineTransaction(
    [offlineStoreNames.assetManifest, offlineStoreNames.assets],
    "readonly",
    async (transaction) => {
      const manifest = await idbRequest(
        transaction.objectStore(offlineStoreNames.assetManifest).get(manifestKey),
      ) as OfflineAssetManifestEntry | undefined;
      if (
        !manifest ||
        manifest.status !== "ready" ||
        manifest.remoteFingerprint !== descriptor.remoteFingerprint
      ) {
        return null;
      }
      const asset = await idbRequest(
        transaction.objectStore(offlineStoreNames.assets).get(
          manifest.localStorageKey,
        ),
      ) as OfflineEncryptedAssetRecord | undefined;
      return asset ? { asset, manifest } : null;
    },
  );

  if (!result) return null;
  try {
    if (descriptor.assetType === "musicxml" &&
        (result.manifest.size > MUSICXML_MAX_BYTES || result.asset.ciphertext.size > MUSICXML_MAX_BYTES + 16)) {
      throw new OfflineAssetIntegrityError("musicxml_resource_limit");
    }
    const { key } = await getOrCreateOfflineKey(descriptor, runtime);
    const plaintext = await decryptOfflineAsset(
      await result.asset.ciphertext.arrayBuffer(),
      key,
      result.manifest.iv,
      offlineAssetAdditionalData(result.manifest),
      runtime,
    );
    if (plaintext.byteLength !== result.manifest.size) {
      throw new OfflineAssetIntegrityError();
    }
    await touchOfflineAsset(result.manifest).catch(() => undefined);
    return {
      manifest: result.manifest,
      plaintext,
    };
  } catch (error) {
    if (error instanceof OfflineAssetIntegrityError) throw error;
    throw new OfflineAssetIntegrityError();
  }
}

export async function touchOfflineAsset(entry: OfflineAssetManifestEntry, now = new Date().toISOString()) {
  await withOfflineTransaction([offlineStoreNames.assetManifest], "readwrite", async (transaction) => {
    const store = transaction.objectStore(offlineStoreNames.assetManifest);
    const current = await idbRequest(store.get(entry.manifestKey)) as OfflineAssetManifestEntry | undefined;
    if (current?.localStorageKey === entry.localStorageKey) {
      await idbRequest(store.put({ ...current, lastAccessedAt: now }));
    }
  });
}

export async function isOfflineAssetReady(descriptor: OfflineAssetDescriptor) {
  const value = await withOfflineTransaction(
    [offlineStoreNames.assetManifest, offlineStoreNames.assets],
    "readonly",
    async (transaction) => {
      const manifest = await idbRequest(
        transaction.objectStore(offlineStoreNames.assetManifest).get(
          offlineManifestKey(descriptor),
        ),
      ) as OfflineAssetManifestEntry | undefined;
      if (!manifest) return null;
      const asset = await idbRequest(
        transaction.objectStore(offlineStoreNames.assets).get(
          manifest.localStorageKey,
        ),
      ) as OfflineEncryptedAssetRecord | undefined;
      return { asset, manifest };
    },
  );
  return Boolean(
    value &&
    value.manifest.status === "ready" &&
    value.manifest.remoteFingerprint === descriptor.remoteFingerprint &&
    value.asset &&
    value.asset.encryptedSize === value.asset.ciphertext.size,
  );
}

export async function commitStagedOfflinePackage<
  TRecord extends OfflineStoredPackageRecord,
>({
  record,
  requiredGroups = [],
  stagingKeys,
}: Readonly<{
  record: TRecord;
  requiredGroups?: readonly Readonly<{
    logicalGroupId: string;
    manifestKeys: readonly string[];
  }>[];
  stagingKeys: readonly string[];
}>) {
  const expectedPackageKey = "packageKind" in record
    ? offlineConcertPackageKey(record)
    : offlinePackageKey(record);
  if (record.packageKey !== expectedPackageKey) {
    throw new TypeError("offline_package_invalid");
  }
  const desiredDescriptors = record.manifest.assets;
  const desiredKeys = new Set(desiredDescriptors.map(offlineManifestKey));

  const result = await withOfflineTransaction(
    [
      offlineStoreNames.assetManifest,
      offlineStoreNames.assets,
      offlineStoreNames.packages,
      offlineStoreNames.stagedAssets,
    ],
    "readwrite",
    async (transaction) => {
      const manifestStore = transaction.objectStore(offlineStoreNames.assetManifest);
      const assetStore = transaction.objectStore(offlineStoreNames.assets);
      const packageStore = transaction.objectStore(offlineStoreNames.packages);
      const stagedStore = transaction.objectStore(offlineStoreNames.stagedAssets);
      const manifests = await idbRequest(manifestStore.getAll()) as
        OfflineAssetManifestEntry[];
      const manifestsByKey = new Map(
        manifests.map((manifest) => [manifest.manifestKey, manifest]),
      );
      const stagedEntries: OfflineStagedAssetEntry[] = [];

      for (const stagingKey of uniqueSorted(stagingKeys)) {
        const staged = await idbRequest(stagedStore.get(stagingKey)) as
          OfflineStagedAssetEntry | undefined;
        if (!staged) {
          throw new OfflineAssetIntegrityError("offline_asset_stage_missing");
        }
        if (
          !desiredKeys.has(staged.manifestKey) ||
          !staged.packageKeys.includes(record.packageKey)
        ) {
          throw new OfflineAssetIntegrityError("offline_asset_stage_scope_invalid");
        }
        stagedEntries.push(staged);
      }
      // A package transaction may combine changed staged tracks with unchanged
      // encrypted tracks. Validate the complete group here; the loop below also
      // checks every reused ciphertext before this transaction can commit.
      const stagedKeys = new Set(stagedEntries.map((entry) => entry.manifestKey));
      const reusedEntries = desiredDescriptors.flatMap((descriptor) => {
        const current = manifestsByKey.get(offlineManifestKey(descriptor));
        return !stagedKeys.has(offlineManifestKey(descriptor)) && current &&
          sameAssetRevision(current, descriptor)
          ? [{ ...current, logicalGroupId: descriptor.logicalGroupId }] : [];
      });
      assertAtomicGroup([...stagedEntries, ...reusedEntries], requiredGroups);

      const stagedByManifestKey = new Map(
        stagedEntries.map((staged) => [staged.manifestKey, staged]),
      );
      const nextManifests = new Map<string, OfflineAssetManifestEntry>();
      const deletionCandidates = new Set<string>();
      const now = new Date().toISOString();

      for (const descriptor of desiredDescriptors) {
        const manifestKey = offlineManifestKey(descriptor);
        const staged = stagedByManifestKey.get(manifestKey);
        const current = manifestsByKey.get(manifestKey);
        let next: OfflineAssetManifestEntry;

        if (staged) {
          const encrypted = await idbRequest(assetStore.get(staged.localStorageKey)) as
            OfflineEncryptedAssetRecord | undefined;
          if (
            !encrypted ||
            encrypted.encryptedSize !== encrypted.ciphertext.size
          ) {
            throw new OfflineAssetIntegrityError("offline_asset_ciphertext_missing");
          }
          if (current && current.localStorageKey !== staged.localStorageKey) {
            deletionCandidates.add(current.localStorageKey);
          }
          next = {
            assetId: staged.assetId,
            assetType: staged.assetType,
            downloadedAt: now,
            ensembleId: staged.ensembleId,
            expectedSize: staged.expectedSize,
            iv: staged.iv,
            lastVerifiedAt: now,
            lastAccessedAt: current?.lastAccessedAt ?? now,
            localStorageKey: staged.localStorageKey,
            logicalGroupId: staged.logicalGroupId,
            manifestKey,
            membershipId: staged.membershipId,
            mimeType: staged.mimeType,
            organizationId: staged.organizationId,
            packageKeys: uniqueSorted([
              ...(current?.packageKeys ?? []),
              record.packageKey,
            ]),
            pieceId: staged.pieceId,
            remoteFingerprint: staged.remoteFingerprint,
            size: staged.size,
            status: "ready",
            userId: staged.userId,
          };
          await idbRequest(stagedStore.delete(staged.stagingKey));
        } else {
          if (!current || !sameAssetRevision(current, descriptor)) {
            throw new OfflineAssetIntegrityError("offline_package_incomplete");
          }
          const encrypted = await idbRequest(assetStore.get(current.localStorageKey)) as
            OfflineEncryptedAssetRecord | undefined;
          if (
            !encrypted ||
            encrypted.encryptedSize !== encrypted.ciphertext.size
          ) {
            throw new OfflineAssetIntegrityError("offline_asset_ciphertext_missing");
          }
          next = {
            ...current,
            logicalGroupId: descriptor.logicalGroupId,
            packageKeys: uniqueSorted([...current.packageKeys, record.packageKey]),
          };
        }
        await idbRequest(manifestStore.put(next));
        nextManifests.set(manifestKey, next);
      }

      for (const manifest of manifests) {
        if (
          !manifest.packageKeys.includes(record.packageKey) ||
          desiredKeys.has(manifest.manifestKey) ||
          (!("packageKind" in record) &&
            record.manifest.authorizedAssetRevisions?.[manifest.assetId] === manifest.remoteFingerprint)
        ) continue;
        const packageKeys = manifest.packageKeys.filter(
          (packageKey) => packageKey !== record.packageKey,
        );
        if (packageKeys.length > 0) {
          await idbRequest(manifestStore.put({ ...manifest, packageKeys }));
        } else {
          await idbRequest(manifestStore.delete(manifest.manifestKey));
          deletionCandidates.add(manifest.localStorageKey);
        }
      }

      const retainedBlobKeys = new Set([
        ...manifests
          .filter((manifest) =>
            !deletionCandidates.has(manifest.localStorageKey) &&
            !nextManifests.has(manifest.manifestKey)
          )
          .map((manifest) => manifest.localStorageKey),
        ...nextManifests.values().map((manifest) => manifest.localStorageKey),
      ]);
      for (const localStorageKey of deletionCandidates) {
        if (!retainedBlobKeys.has(localStorageKey)) {
          await idbRequest(assetStore.delete(localStorageKey));
        }
      }

      const committed = {
        ...record,
        size: [...nextManifests.values()].reduce(
          (total, manifest) => total + manifest.size,
          0,
        ),
      };
      await idbRequest(packageStore.put(committed));
      return committed as TRecord;
    },
  );
  announceOfflineStorageChanged();
  return result;
}

export async function discardStagedOfflineAssets(
  stagingKeys: readonly string[],
) {
  await withOfflineTransaction(
    [
      offlineStoreNames.assetManifest,
      offlineStoreNames.assets,
      offlineStoreNames.stagedAssets,
    ],
    "readwrite",
    async (transaction) => {
      const manifestStore = transaction.objectStore(offlineStoreNames.assetManifest);
      const assetStore = transaction.objectStore(offlineStoreNames.assets);
      const stagedStore = transaction.objectStore(offlineStoreNames.stagedAssets);
      const manifests = await idbRequest(manifestStore.getAll()) as
        OfflineAssetManifestEntry[];
      const activeBlobKeys = new Set(manifests.map((entry) => entry.localStorageKey));
      for (const stagingKey of uniqueSorted(stagingKeys)) {
        const staged = await idbRequest(stagedStore.get(stagingKey)) as
          OfflineStagedAssetEntry | undefined;
        if (!staged) continue;
        await idbRequest(stagedStore.delete(stagingKey));
        if (!activeBlobKeys.has(staged.localStorageKey)) {
          await idbRequest(assetStore.delete(staged.localStorageKey));
        }
      }
    },
  );
}

// The caller holds the Piece lock. Publish fresh metadata and discard obsolete
// ciphertext together before the partition can renew its offline grant.
export async function revalidateOfflinePieceAssets(
  packageKey: string,
  manifest: OfflinePiecePackageManifest,
  authorizedRevisions: Readonly<Record<string, string>>,
  authorizationValidatedAt: string,
) {
  await withOfflineTransaction(
    [
      offlineStoreNames.assetManifest,
      offlineStoreNames.assets,
      offlineStoreNames.packages,
      offlineStoreNames.stagedAssets,
    ],
    "readwrite",
    async (transaction) => {
      const packages = transaction.objectStore(offlineStoreNames.packages);
      const current = await idbRequest(packages.get(packageKey)) as OfflinePiecePackageRecord | undefined;
      if (!current ||
          (current.authorizationValidatedAt && current.authorizationValidatedAt > authorizationValidatedAt) ||
          current.manifest.generatedAt > manifest.generatedAt) return;

      const manifests = transaction.objectStore(offlineStoreNames.assetManifest);
      const stagedAssets = transaction.objectStore(offlineStoreNames.stagedAssets);
      const assets = transaction.objectStore(offlineStoreNames.assets);
      const scope = IDBKeyRange.bound(`${packageKey}:`, `${packageKey}:\uffff`);
      const selectedIds = new Set(manifest.assets.map(({ assetId }) => assetId));
      let size = 0;
      const noLongerAuthorized = (entry: OfflineAssetDescriptor) =>
        authorizedRevisions[entry.assetId] !== entry.remoteFingerprint;

      // Ciphertext is bound to this exact Piece scope and stored under a unique
      // key. Other package references to it are on this same asset entry.
      for (const entry of await idbRequest(manifests.getAll(scope)) as OfflineAssetManifestEntry[]) {
        if (noLongerAuthorized(entry)) {
          await idbRequest(manifests.delete(entry.manifestKey));
          await idbRequest(assets.delete(entry.localStorageKey));
        } else if (selectedIds.has(entry.assetId)) {
          size += entry.size;
        }
      }
      for (const entry of await idbRequest(stagedAssets.getAll(scope)) as OfflineStagedAssetEntry[]) {
        if (noLongerAuthorized(entry)) {
          await idbRequest(stagedAssets.delete(entry.stagingKey));
          await idbRequest(assets.delete(entry.localStorageKey));
        }
      }
      await idbRequest(packages.put({
        ...current,
        authorizationValidatedAt,
        manifest,
        pieceTitle: manifest.piece.title,
        size,
      } satisfies OfflinePiecePackageRecord));
    },
  );
  announceOfflineStorageChanged();
}

export async function deleteOfflinePackageAssets(packageKey: string) {
  await withOfflineTransaction(
    [
      offlineStoreNames.assetManifest,
      offlineStoreNames.assets,
      offlineStoreNames.packages,
      offlineStoreNames.stagedAssets,
    ],
    "readwrite",
    async (transaction) => {
      const manifestStore = transaction.objectStore(offlineStoreNames.assetManifest);
      const assetStore = transaction.objectStore(offlineStoreNames.assets);
      const stagedStore = transaction.objectStore(offlineStoreNames.stagedAssets);
      const manifests = await idbRequest(manifestStore.getAll()) as
        OfflineAssetManifestEntry[];
      const stagedEntries = await idbRequest(stagedStore.getAll()) as
        OfflineStagedAssetEntry[];
      const retainedBlobKeys = new Set<string>();
      const deletionCandidates = new Set<string>();

      for (const manifest of manifests) {
        if (!manifest.packageKeys.includes(packageKey)) {
          retainedBlobKeys.add(manifest.localStorageKey);
          continue;
        }
        const packageKeys = manifest.packageKeys.filter((key) => key !== packageKey);
        if (packageKeys.length > 0) {
          retainedBlobKeys.add(manifest.localStorageKey);
          await idbRequest(manifestStore.put({ ...manifest, packageKeys }));
        } else {
          deletionCandidates.add(manifest.localStorageKey);
          await idbRequest(manifestStore.delete(manifest.manifestKey));
        }
      }

      for (const staged of stagedEntries) {
        if (!staged.packageKeys.includes(packageKey)) {
          retainedBlobKeys.add(staged.localStorageKey);
          continue;
        }
        const packageKeys = staged.packageKeys.filter((key) => key !== packageKey);
        if (packageKeys.length > 0) {
          retainedBlobKeys.add(staged.localStorageKey);
          await idbRequest(stagedStore.put({ ...staged, packageKeys }));
        } else {
          deletionCandidates.add(staged.localStorageKey);
          await idbRequest(stagedStore.delete(staged.stagingKey));
        }
      }

      for (const localStorageKey of deletionCandidates) {
        if (!retainedBlobKeys.has(localStorageKey)) {
          await idbRequest(assetStore.delete(localStorageKey));
        }
      }
      await idbRequest(
        transaction.objectStore(offlineStoreNames.packages).delete(packageKey),
      );
    },
  );
  announceOfflineStorageChanged();
}

export async function listOfflineAssetManifest(userId: string) {
  const entries = await withOfflineTransaction(
    [offlineStoreNames.assetManifest],
    "readonly",
    async (transaction) => idbRequest(
      transaction.objectStore(offlineStoreNames.assetManifest).getAll(),
    ),
  );
  return (entries as OfflineAssetManifestEntry[]).filter(
    (entry) => entry.userId === userId,
  );
}

function assertAtomicGroup(
  stagedEntries: readonly Pick<OfflineStagedAssetEntry, "manifestKey" | "logicalGroupId">[],
  requiredGroup: Readonly<{
    logicalGroupId: string;
    manifestKeys: readonly string[];
  }> | readonly Readonly<{
    logicalGroupId: string;
    manifestKeys: readonly string[];
  }>[] | undefined,
) {
  const manifestKeys = new Set(stagedEntries.map((entry) => entry.manifestKey));
  if (manifestKeys.size !== stagedEntries.length) {
    throw new OfflineAssetIntegrityError("offline_asset_group_duplicate");
  }
  const requiredGroups = requiredGroup
    ? Array.isArray(requiredGroup) ? requiredGroup : [requiredGroup]
    : [];
  const requiredById = new Map(
    requiredGroups.map((group) => [group.logicalGroupId, group]),
  );
  const stagedGroupIds = new Set(
    stagedEntries
      .map((entry) => entry.logicalGroupId)
      .filter((id): id is string => id !== null),
  );
  for (const groupId of stagedGroupIds) {
    const required = requiredById.get(groupId);
    const stagedKeysForGroup = new Set(
      stagedEntries
        .filter((entry) => entry.logicalGroupId === groupId)
        .map((entry) => entry.manifestKey),
    );
    if (
      !required ||
      !sameSet(stagedKeysForGroup, new Set(required.manifestKeys))
    ) {
      throw new OfflineAssetIntegrityError("offline_asset_group_incomplete");
    }
  }
  if ([...requiredById.keys()].some((groupId) => !stagedGroupIds.has(groupId))) {
    throw new OfflineAssetIntegrityError("offline_asset_group_incomplete");
  }
}

function validatePlaintextSize(expected: number | null, actual: number) {
  if (!Number.isSafeInteger(actual) || actual <= 0) {
    throw new OfflineAssetIntegrityError("offline_asset_empty");
  }
  if (expected !== null && expected !== actual) {
    throw new OfflineAssetIntegrityError("offline_asset_size_mismatch");
  }
}

function uniqueSorted(values: readonly string[]) {
  return Array.from(new Set(values)).sort();
}

function sameSet<T>(left: ReadonlySet<T>, right: ReadonlySet<T>) {
  return left.size === right.size && [...left].every((value) => right.has(value));
}

function sameAssetRevision(
  manifest: OfflineAssetManifestEntry,
  descriptor: OfflineAssetDescriptor,
) {
  return (
    manifest.manifestKey === offlineManifestKey(descriptor) &&
    manifest.remoteFingerprint === descriptor.remoteFingerprint &&
    manifest.assetType === descriptor.assetType &&
    manifest.mimeType === descriptor.mimeType
  );
}
