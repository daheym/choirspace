"use client";
import { readBoundedBytes } from "@/lib/bounded-text";
import { MUSICXML_MAX_BYTES } from "@/lib/musicxml-playback/resource-limits";
import { offlineAssetBatchLimit } from "@/lib/offline/asset-batch";

import {
  OfflineAssetUnavailableError,
  readEncryptedOfflineAsset,
  readEncryptedOfflineAssetUnlocked,
  isOfflineAssetReady,
  stageEncryptedOfflineAsset,
  activateStagedOfflineAssets,
  discardStagedOfflineAssets,
  storeEncryptedOfflineAsset,
} from "@/lib/offline/asset-store";
import { readOfflinePackage, storeOfflineSnapshot } from "@/lib/offline/metadata-store";
import { refreshRetainedOfflinePiece } from "@/lib/offline/manual-piece-retention";
import { readOfflineAuthorization } from "@/lib/offline/authorization";
import { verifyOfflinePartition } from "@/lib/offline/verification";
import { isOfflineSavingPaused } from "@/lib/offline/storage-pause";
import { withPieceDownloadLock } from "@/lib/offline/download-lock";
import {
  forgetPracticeMediaMemory,
  practiceMediaMemoryFileLimit,
  practiceMediaMemoryObjectUrl,
  practiceMediaMemorySignal,
  readPracticeMediaMemory,
  retainPracticeMediaInMemory,
} from "@/lib/offline/practice-media-memory";
import { offlineManifestKey, offlinePackageKey } from "@/lib/offline/types";
import type {
  OfflineAssetDescriptor,
  OfflinePackageAssetDescriptor,
  OfflineMixerSetDescriptor,
} from "@/lib/offline/types";

export type ResolvedPracticeAsset = Readonly<{
  release: () => void;
  source: "local" | "remote";
  url: string;
}>;

const openedAssetDownloads = new Map<string, Promise<ArrayBuffer>>();
const openedMixerDownloads = new Map<string, Promise<void>>();

export async function resolvePracticeAsset(
  descriptor: OfflinePackageAssetDescriptor,
  {
    allowRemote = true,
    fetcher = fetch,
    initialUrl,
    memory,
    signal,
    createObjectUrl = (blob: Blob) => URL.createObjectURL(blob),
    loadRemoteUrl = (url, expectedRevision) => defaultRemoteUrlLoader(url, fetcher, signal, expectedRevision),
    revokeObjectUrl = (url: string) => URL.revokeObjectURL(url),
  }: Readonly<{
    allowRemote?: boolean;
    fetcher?: typeof fetch;
    initialUrl?: string | null;
    memory?: "reuse" | "download";
    signal?: AbortSignal;
    createObjectUrl?: (blob: Blob) => string;
    loadRemoteUrl?: (downloadUrl: string, expectedRevision?: string) => Promise<string>;
    revokeObjectUrl?: (url: string) => void;
  }> = {},
): Promise<ResolvedPracticeAsset> {
  const local = await readEncryptedOfflineAsset(descriptor);
  signal?.throwIfAborted();
  if (local) {
    const url = createObjectUrl(
      new Blob([local.plaintext], { type: descriptor.mimeType }),
    );
    return {
      release: () => revokeObjectUrl(url),
      source: "local",
      url,
    };
  }

  if (!allowRemote) throw new OfflineAssetUnavailableError();
  let useMemory = false;
  // Opened files join the same encrypted store as package downloads. After
  // a profile clear, the open page can reuse media in memory until reload.
  try {
    const retained = await readOfflinePackage(offlinePackageKey(descriptor));
    if (retained?.sources.includes("manual")) {
      // A file opened during a retained revision change must use the complete
      // package transaction, never replace one asset of the old valid package.
      await refreshRetainedOfflinePiece(retained.manifest);
      return await resolvePracticeAsset(descriptor, {
        allowRemote: false, signal, createObjectUrl, revokeObjectUrl,
      });
    } else if (!isOfflineSavingPaused(descriptor)) {
      const plaintext = await cacheOpenedPracticeAsset(descriptor, initialUrl, loadRemoteUrl);
      signal?.throwIfAborted();
      const objectUrl = createObjectUrl(new Blob([plaintext], { type: descriptor.mimeType }));
      return { release: () => revokeObjectUrl(objectUrl), source: "local", url: objectUrl };
    } else {
      useMemory = memory !== undefined;
    }
  } catch {
    // The authorized remote path remains usable when browser storage fails.
  }
  let url = initialUrl && isAllowedSignedAssetUrl(initialUrl) ? initialUrl : undefined;
  if (useMemory) {
    const memorySignal = practiceMediaMemorySignal();
    const cached = readPracticeMediaMemory(descriptor);
    if (cached) {
      try {
        // Authorize again before handing a previous page's private bytes to
        // this consumer. The small JSON response avoids another object GET.
        url = await loadRemoteUrl(descriptor.downloadUrl, descriptor.remoteFingerprint);
      } catch (error) {
        forgetPracticeMediaMemory(descriptor);
        throw error;
      }
      memorySignal.throwIfAborted();
      signal?.throwIfAborted();
      if (readPracticeMediaMemory(descriptor) === cached) {
        return { ...practiceMediaMemoryObjectUrl(cached, createObjectUrl, revokeObjectUrl), source: "local" };
      }
    }
    if (memory === "download") {
      const blob = await retainPracticeMediaInMemory(descriptor, async (downloadSignal) => {
        try {
          url ??= await loadRemoteUrl(descriptor.downloadUrl, descriptor.remoteFingerprint);
          const response = await fetcher(url, { cache: "no-store", signal: downloadSignal });
          if (response.status !== 200) {
            await response.body?.cancel();
            return null;
          }
          const limit = descriptor.assetType === "musicxml" ? MUSICXML_MAX_BYTES : practiceMediaMemoryFileLimit;
          return new Blob([await readBoundedBytes(response, limit)], { type: descriptor.mimeType });
        } catch {
          // A large object or unsupported CORS response can still use the
          // usual media element or transport without a retained copy.
          return null;
        }
      });
      memorySignal.throwIfAborted();
      signal?.throwIfAborted();
      if (blob) return { ...practiceMediaMemoryObjectUrl(blob, createObjectUrl, revokeObjectUrl), source: "local" };
    }
  }
  url ??= await loadRemoteUrl(descriptor.downloadUrl);
  signal?.throwIfAborted();
  return { release: () => undefined, source: "remote", url };
}

export async function retainDownloadedPracticeMedia(
  descriptor: OfflinePackageAssetDescriptor,
  read: (maxBytes: number) => Promise<Blob | null>,
  signal?: AbortSignal,
) {
  const memorySignal = practiceMediaMemorySignal();
  if (!isOfflineSavingPaused(descriptor) || signal?.aborted || memorySignal.aborted) return;
  // The consumer owns this download. It can unmount or be invalidated while
  // the PDF worker or notation reader finishes handing over its bytes.
  const blob = await read(practiceMediaMemoryFileLimit);
  if (!blob || signal?.aborted || memorySignal.aborted) return;
  await retainPracticeMediaInMemory(descriptor, async () => blob);
}

async function cacheOpenedPracticeAsset(
  descriptor: OfflinePackageAssetDescriptor,
  initialUrl: string | null | undefined,
  loadRemoteUrl: (downloadUrl: string) => Promise<string>,
) {
  const key = `${offlineManifestKey(descriptor)}:${descriptor.remoteFingerprint}`;
  const existing = openedAssetDownloads.get(key);
  if (existing) return existing;
  const download = async () => {
    if ((await readOfflinePackage(offlinePackageKey(descriptor)))?.sources.includes("manual")) {
      throw new Error("offline_retained_package_requires_atomic_sync");
    }
    if (isOfflineSavingPaused(descriptor)) throw new Error("offline_saving_paused");
    const local = await readEncryptedOfflineAssetUnlocked(descriptor);
    if (local) return local.plaintext;
    await ensureLocalAssetAuthorization(descriptor);
    const signedUrl = initialUrl && isAllowedSignedAssetUrl(initialUrl)
      ? initialUrl : await loadRemoteUrl(descriptor.downloadUrl);
    const response = await fetch(signedUrl, { cache: "no-store" });
    if (!response.ok) throw new Error("offline_asset_download_failed");
    const plaintext = descriptor.assetType === "musicxml"
      ? await readBoundedBytes(response, MUSICXML_MAX_BYTES) : await response.arrayBuffer();
    await storeEncryptedOfflineAsset({
      descriptor: { ...descriptor, expectedSize: descriptor.expectedSize ?? plaintext.byteLength },
      packageKeys: [offlinePackageKey(descriptor)],
      plaintext,
    });
    return plaintext;
  };
  const operation = withPieceDownloadLock(offlinePackageKey(descriptor), download);
  openedAssetDownloads.set(key, operation);
  void operation.finally(() => {
    if (openedAssetDownloads.get(key) === operation) openedAssetDownloads.delete(key);
  }).catch(() => undefined);
  return operation;
}

export async function cacheOpenedMixerGroup(
  group: OfflineMixerSetDescriptor,
  assets: readonly OfflinePackageAssetDescriptor[],
) {
  const members = group.assetIds.map((id) => assets.find((asset) => asset.assetId === id));
  if (members.some((asset) => !asset)) throw new Error("offline_mixer_group_invalid");
  const descriptors = members as OfflinePackageAssetDescriptor[];
  if (descriptors.length === 0 || isOfflineSavingPaused(descriptors[0])) return;
  const retained = await readOfflinePackage(offlinePackageKey(descriptors[0]));
  if (retained?.sources.includes("manual")) {
    await refreshRetainedOfflinePiece(retained.manifest);
    return;
  }
  const key = `${offlinePackageKey(descriptors[0])}:${group.id}`;
  const existing = openedMixerDownloads.get(key);
  if (existing) return existing;
  const download = async () => {
    if ((await readOfflinePackage(offlinePackageKey(descriptors[0])))?.sources.includes("manual")) return;
    if (isOfflineSavingPaused(descriptors[0])) return;
    const ready = await Promise.all(descriptors.map(isOfflineAssetReady));
    if (ready.every(Boolean)) return;
    await ensureLocalAssetAuthorization(descriptors[0]);
    const stagingKeys: string[] = [];
    try {
      const missing = descriptors.filter((_, index) => !ready[index]);
      for await (const { descriptor, expectedSize, plaintext } of downloadPieceAssets(missing)) {
        const staged = await stageEncryptedOfflineAsset({
          descriptor: { ...descriptor, expectedSize },
          packageKeys: [offlinePackageKey(descriptor)],
          plaintext,
        });
        stagingKeys.push(staged.stagingKey);
      }
      await activateStagedOfflineAssets(stagingKeys, {
        logicalGroupId: group.id,
        manifestKeys: descriptors.map(offlineManifestKey),
      }, descriptors.filter((_, index) => ready[index]));
    } catch (error) {
      await discardStagedOfflineAssets(stagingKeys).catch(() => undefined);
      throw error;
    }
  };
  const operation = withPieceDownloadLock(offlinePackageKey(descriptors[0]), download);
  openedMixerDownloads.set(key, operation);
  void operation.finally(() => {
    if (openedMixerDownloads.get(key) === operation) openedMixerDownloads.delete(key);
  }).catch(() => undefined);
  return operation;
}

async function ensureLocalAssetAuthorization(descriptor: OfflinePackageAssetDescriptor) {
  const authorization = await readOfflineAuthorization(descriptor);
  if (authorization.status === "valid") return;
  const verification = await verifyOfflinePartition(descriptor);
  if (verification.kind !== "verified") throw new Error("offline_authorization_unavailable");
  await storeOfflineSnapshot(verification.envelope, descriptor);
}

export async function downloadPracticeAsset({
  descriptor,
  fetcher = fetch,
  packageKeys,
}: Readonly<{
  descriptor: OfflinePackageAssetDescriptor;
  fetcher?: typeof fetch;
  packageKeys: readonly string[];
}>) {
  const { expectedSize, plaintext } = await downloadPracticeAssetBytes(
    descriptor,
    fetcher,
  );
  const verifiedDescriptor: OfflineAssetDescriptor = {
    ...descriptor,
    expectedSize,
  };
  return storeEncryptedOfflineAsset({
    descriptor: verifiedDescriptor,
    packageKeys,
    plaintext,
  });
}

export async function downloadPracticeAssetBytes(
  descriptor: OfflinePackageAssetDescriptor,
  fetcher: typeof fetch = fetch,
) {
  const signedUrl = await loadRemotePracticeAssetUrl(
    descriptor.downloadUrl,
    fetcher,
    undefined,
    descriptor.remoteFingerprint,
  );
  return readPracticeAssetBytes(descriptor, signedUrl, fetcher);
}

// Sign a bounded group at a time, then stream one file at a time into the
// caller's encrypted staging area. URLs never become part of a manifest.
export async function* downloadPieceAssets(
  missing: readonly OfflinePackageAssetDescriptor[],
  fetcher: typeof fetch = fetch,
) {
  if (!missing.length) return;
  const first = missing[0];
  const key = offlinePackageKey(first);
  if (missing.some((asset) => offlinePackageKey(asset) !== key) ||
      new Set(missing.map((asset) => asset.assetId)).size !== missing.length) {
    throw new Error("offline_asset_scope_invalid");
  }
  for (let offset = 0; offset < missing.length; offset += offlineAssetBatchLimit) {
    const assets = missing.slice(offset, offset + offlineAssetBatchLimit);
    if (assets.length === 1) {
      yield { descriptor: assets[0], ...await downloadPracticeAssetBytes(assets[0], fetcher) };
      continue;
    }
    const url = `/api/o/${first.organizationId}/e/${first.ensembleId}/pieces/${first.pieceId}/offline-assets/batch`;
    const response = await fetcher(url, {
      method: "POST",
      cache: "no-store",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        userId: first.userId,
        membershipId: first.membershipId,
        assets: assets.map(({ assetId, remoteFingerprint }) => ({ assetId, remoteFingerprint })),
      }),
    });
    if (!response.ok) throw new Error("offline_asset_url_failed");
    const value: unknown = await response.json();
    if (!value || typeof value !== "object" || !("assets" in value) ||
        !Array.isArray(value.assets) || value.assets.length !== assets.length) {
      throw new Error("offline_asset_url_invalid");
    }
    const urls = value.assets.map((item, index): string => {
      if (item?.assetId !== assets[index].assetId ||
          item.remoteFingerprint !== assets[index].remoteFingerprint ||
          typeof item.signedUrl !== "string" || !isAllowedSignedAssetUrl(item.signedUrl)) {
        throw new Error("offline_asset_url_invalid");
      }
      return item.signedUrl;
    });
    for (const [index, descriptor] of assets.entries()) {
      yield { descriptor, ...await readPracticeAssetBytes(descriptor, urls[index], fetcher) };
    }
  }
}

async function readPracticeAssetBytes(
  descriptor: OfflinePackageAssetDescriptor,
  signedUrl: string,
  fetcher: typeof fetch,
) {
  const response = await fetcher(signedUrl, { cache: "no-store" });
  if (!response.ok) {
    throw new Error("offline_asset_download_failed");
  }
  const plaintext = descriptor.assetType === "musicxml"
    ? await readBoundedBytes(response, MUSICXML_MAX_BYTES) : await response.arrayBuffer();
  const responseSize = parseContentLength(response.headers.get("content-length"));
  return {
    expectedSize: descriptor.expectedSize ?? responseSize,
    plaintext,
  };
}

export const loadRemotePracticeAssetUrl = defaultRemoteUrlLoader;

async function defaultRemoteUrlLoader(
  downloadUrl: string,
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal,
  expectedRevision?: string,
) {
  const response = await fetcher(downloadUrl, {
    cache: "no-store",
    credentials: "same-origin",
    signal,
  });
  if (!response.ok) throw new Error("offline_asset_url_failed");
  const value: unknown = await response.json();
  if (
    typeof value !== "object" ||
    value === null ||
    !("signedUrl" in value) ||
    typeof value.signedUrl !== "string" ||
    !isAllowedSignedAssetUrl(value.signedUrl)
  ) {
    throw new Error("offline_asset_url_invalid");
  }
  if (expectedRevision !== undefined &&
      (!("remoteFingerprint" in value) || value.remoteFingerprint !== expectedRevision)) {
    throw new Error("offline_asset_revision_changed");
  }
  return value.signedUrl;
}

function isAllowedSignedAssetUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || (
      url.protocol === "http:" &&
      ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)
    );
  } catch {
    return false;
  }
}

function parseContentLength(value: string | null) {
  if (!value) return null;
  const size = Number(value);
  return Number.isSafeInteger(size) && size > 0 ? size : null;
}
