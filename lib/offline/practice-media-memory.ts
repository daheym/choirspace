"use client";

import { scoreSourcesInvalidatedEvent } from "./score-source-events";
import { offlineManifestKey, type OfflineAssetDescriptor } from "./types";

export const practiceMediaMemoryFileLimit = 16 * 1024 * 1024;
const memoryLimit = 64 * 1024 * 1024;
const lifetimeMs = 3 * 60 * 60 * 1000;

type Entry = { blob: Blob; expiresAt: number };
const entries = new Map<string, Entry>();
const pending = new Map<string, Promise<Blob | null>>();
const objectUrls = new Set<() => void>();
let lifetime = new AbortController();
let expiryTimer: ReturnType<typeof setTimeout> | undefined;
let totalBytes = 0;

if (typeof window !== "undefined") {
  window.addEventListener(scoreSourcesInvalidatedEvent, clearPracticeMediaMemory);
}

function keyFor(asset: OfflineAssetDescriptor) {
  return `${offlineManifestKey(asset)}:${asset.remoteFingerprint}`;
}

export function practiceMediaMemorySignal() {
  return lifetime.signal;
}

export function readPracticeMediaMemory(asset: OfflineAssetDescriptor) {
  const key = keyFor(asset);
  const entry = entries.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    remove(key, entry);
    return null;
  }
  // Keep the eviction order separate from the original expiry time.
  entries.delete(key);
  entries.set(key, entry);
  return entry.blob;
}

export function forgetPracticeMediaMemory(asset: OfflineAssetDescriptor) {
  const key = keyFor(asset);
  const entry = entries.get(key);
  if (entry) remove(key, entry);
}

export function retainPracticeMediaInMemory(
  asset: OfflineAssetDescriptor,
  load: (signal: AbortSignal) => Promise<Blob | null>,
) {
  const cached = readPracticeMediaMemory(asset);
  if (cached) return Promise.resolve(cached);
  const key = keyFor(asset);
  const existing = pending.get(key);
  if (existing) return existing;
  const signal = lifetime.signal;
  const operation = (async () => {
    const blob = await load(signal);
    signal.throwIfAborted();
    if (!blob || blob.size === 0 || blob.size > practiceMediaMemoryFileLimit) return null;
    for (const [oldestKey, oldest] of entries) {
      if (totalBytes + blob.size <= memoryLimit) break;
      remove(oldestKey, oldest);
    }
    entries.set(key, { blob, expiresAt: Date.now() + lifetimeMs });
    totalBytes += blob.size;
    scheduleExpiry();
    return blob;
  })();
  pending.set(key, operation);
  void operation.finally(() => {
    if (pending.get(key) === operation) pending.delete(key);
  }).catch(() => undefined);
  return operation;
}

export function practiceMediaMemoryObjectUrl(
  blob: Blob,
  create: (blob: Blob) => string,
  revoke: (url: string) => void,
) {
  const url = create(blob);
  const release = () => {
    if (objectUrls.delete(release)) revoke(url);
  };
  objectUrls.add(release);
  return { url, release };
}

function remove(key: string, entry: Entry) {
  entries.delete(key);
  totalBytes -= entry.blob.size;
}

function scheduleExpiry() {
  if (expiryTimer !== undefined) clearTimeout(expiryTimer);
  const now = Date.now();
  let next = Infinity;
  for (const [key, entry] of entries) {
    if (entry.expiresAt <= now) remove(key, entry);
    else next = Math.min(next, entry.expiresAt);
  }
  expiryTimer = Number.isFinite(next) ? setTimeout(scheduleExpiry, next - now) : undefined;
}

export function clearPracticeMediaMemory() {
  lifetime.abort();
  lifetime = new AbortController();
  pending.clear();
  entries.clear();
  totalBytes = 0;
  objectUrls.forEach((release) => release());
  scheduleExpiry();
}
