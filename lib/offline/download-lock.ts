"use client";

const pendingPackageWork = new Map<string, Promise<unknown>>();
const pendingScopeWork = new Map<string, Promise<unknown>>();

// Cleanup must not run between a package's readiness check and commit, or
// between reading an encrypted asset and recording its access.
export function withPieceCacheScopeLock<T>(scopeKey: string, work: () => Promise<T>): Promise<T> {
  const previous = pendingScopeWork.get(scopeKey) ?? Promise.resolve();
  const operation = previous.catch(() => undefined).then(async () => navigator.locks
    ? await navigator.locks.request(`choirspace-piece-cache:${scopeKey}`, work)
    : await work());
  pendingScopeWork.set(scopeKey, operation);
  void operation.finally(() => {
    if (pendingScopeWork.get(scopeKey) === operation) pendingScopeWork.delete(scopeKey);
  }).catch(() => undefined);
  return operation;
}

// Serialize package sync, manual save and on-open caching in this tab. Web
// Locks extend the same rule to other tabs when the browser supports them.
export function withPieceDownloadLock<T>(packageKey: string, work: () => Promise<T>): Promise<T> {
  const previous = pendingPackageWork.get(packageKey) ?? Promise.resolve();
  const operation = previous.catch(() => undefined).then(async () => navigator.locks
    ? await navigator.locks.request(`choirspace-piece-package:${packageKey}`,
      () => withPieceCacheScopeLock(packageKey.split(":").slice(0, 3).join(":"), work))
    : await withPieceCacheScopeLock(packageKey.split(":").slice(0, 3).join(":"), work));
  pendingPackageWork.set(packageKey, operation);
  void operation.finally(() => {
    if (pendingPackageWork.get(packageKey) === operation) pendingPackageWork.delete(packageKey);
  }).catch(() => undefined);
  return operation;
}
