"use client";
import { readBoundedBytes } from "@/lib/bounded-text";
import { MUSICXML_MAX_BYTES } from "@/lib/musicxml-playback/resource-limits";

import {
  loadRemotePracticeAssetUrl,
  resolvePracticeAsset,
  retainDownloadedPracticeMedia,
  type ResolvedPracticeAsset,
} from "@/lib/offline/asset-resolver";
import type { OfflinePackageAssetDescriptor } from "@/lib/offline/types";

// A selector within an already-authorized page, never an authorization decision.
export function scoreAssetKey(asset: OfflinePackageAssetDescriptor) {
  return JSON.stringify([
    asset.userId, asset.organizationId, asset.membershipId, asset.ensembleId,
    asset.pieceId, asset.assetId, asset.remoteFingerprint, asset.assetType,
    asset.logicalGroupId, asset.downloadUrl,
  ]);
}

export type ScoreSourceSession = ReturnType<typeof createScoreSourceSession>;

// This broker owns URLs and in-flight work for one mounted Member page.
export function createScoreSourceSession(
  contextKey: string,
  {
    resolve = resolvePracticeAsset,
    fetcher = fetch,
    createObjectUrl = (blob: Blob) => URL.createObjectURL(blob),
    revokeObjectUrl = (url: string) => URL.revokeObjectURL(url),
  } = {},
) {
  const controller = new AbortController();
  const work = new Map<string, Promise<ResolvedPracticeAsset>>();
  const consumed = new Set<string>();
  const recovered = new Set<string>();
  const releases = new Set<() => void>();

  function keyFor(asset: OfflinePackageAssetDescriptor, allowRemote: boolean) {
    return JSON.stringify([contextKey, scoreAssetKey(asset), allowRemote]);
  }

  async function acquire(
    asset: OfflinePackageAssetDescriptor,
    initialUrl: string | null | undefined,
    allowRemote: boolean,
  ): Promise<ResolvedPracticeAsset> {
    const signal = controller.signal;
    signal.throwIfAborted();
    const resolved = await resolve(asset, {
      allowRemote, initialUrl, signal, memory: "reuse", createObjectUrl, revokeObjectUrl,
      loadRemoteUrl: (url, expectedRevision) => loadRemotePracticeAssetUrl(url, fetcher, signal, expectedRevision),
    });
    if (signal.aborted) {
      resolved.release();
      signal.throwIfAborted();
    }
    // PDF.js owns remote PDF acquisition, including its Range decisions.
    if (asset.assetType !== "musicxml" || resolved.source === "local") {
      releases.add(resolved.release);
      return resolved;
    }
    try {
      const response = await fetcher(resolved.url, { cache: "no-store", signal });
      if (!response.ok) throw new Error("score_source_unavailable");
      const blob = new Blob([await readBoundedBytes(response, MUSICXML_MAX_BYTES)], { type: "application/xml" });
      signal.throwIfAborted();
      await retainDownloadedPracticeMedia(asset, async () => blob, signal).catch(() => undefined);
      signal.throwIfAborted();
      const url = createObjectUrl(blob);
      const release = () => revokeObjectUrl(url);
      releases.add(release);
      return { url, source: "remote", release };
    } finally {
      resolved.release();
    }
  }

  function get(
    asset: OfflinePackageAssetDescriptor,
    initialUrl?: string | null,
    allowRemote = true,
  ): Promise<ResolvedPracticeAsset> {
    if (controller.signal.aborted) return Promise.reject(new Error("score_source_cancelled"));
    const key = keyFor(asset, allowRemote);
    const existing = work.get(key);
    if (existing) return existing;
    const first = !consumed.has(key);
    consumed.add(key);
    const promise = acquire(asset, first ? initialUrl : null, allowRemote).catch(async () => {
      controller.signal.throwIfAborted();
      // Only the supplied remote attempt earns one automatic authorized recovery.
      if (!first || !initialUrl || !allowRemote) throw new Error("score_source_unavailable");
      recovered.add(key);
      return acquire(asset, null, allowRemote);
    }).catch(() => {
      if (work.get(key) === promise) work.delete(key);
      throw new Error("score_source_unavailable");
    });
    work.set(key, promise);
    return promise;
  }

  function recover(asset: OfflinePackageAssetDescriptor, allowRemote = true) {
    const key = keyFor(asset, allowRemote);
    if (!allowRemote || recovered.has(key)) return Promise.reject(new Error("score_source_unavailable"));
    recovered.add(key);
    work.delete(key);
    consumed.add(key);
    return get(asset, null, allowRemote);
  }

  return {
    get,
    recover,
    retry(asset: OfflinePackageAssetDescriptor, allowRemote = true) {
      const key = keyFor(asset, allowRemote);
      work.delete(key);
      consumed.add(key);
      recovered.add(key);
      return get(asset, null, allowRemote);
    },
    dispose() {
      controller.abort();
      work.clear();
      consumed.clear();
      recovered.clear();
      releases.forEach((release) => release());
      releases.clear();
    },
  };
}
