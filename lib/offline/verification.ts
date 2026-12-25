"use client";

import { ORGANIZATION_SETTINGS_ID } from "@/lib/organization/constants";
import {
  buildOfflineDataUrl,
  isOfflineSnapshotEnvelope,
  type OfflinePartition,
  type OfflineSnapshotEnvelope,
} from "@/lib/pwa";
import { offlineScopeKey } from "@/lib/offline/types";

export const offlineAuthorizationLossStatuses = new Set([
  400,
  401,
  403,
  404,
  409,
  410,
]);

export type OfflineVerificationResult =
  | Readonly<{
      envelope: OfflineSnapshotEnvelope;
      kind: "verified";
    }>
  | Readonly<{
      kind: "rejected";
      status: number;
    }>
  | Readonly<{
      kind: "unreachable";
      status: number | null;
    }>;

type PendingVerification = {
  scope: string;
  fetcher: typeof fetch;
  controller: AbortController;
  listeners: Set<(result: OfflineVerificationResult) => void>;
};

// Only unfinished network reads are shared. Each consumer still owns its
// timeout, denial cleanup and any subsequent entitlement checks.
const pending = new Set<PendingVerification>();
const unavailable = { kind: "unreachable", status: null } as const;

function finish(request: PendingVerification, result: OfflineVerificationResult) {
  pending.delete(request);
  for (const listener of request.listeners) listener(result);
}

export function invalidateOfflineVerifications(partition?: OfflinePartition) {
  for (const request of pending) {
    if (partition && request.scope !== offlineScopeKey(partition)) continue;
    finish(request, unavailable);
    request.controller.abort();
  }
}

export function verifyOfflinePartition(
  partition: OfflinePartition,
  {
    fetcher = fetch,
    signal,
    timeoutMs = 8_000,
  }: Readonly<{
    fetcher?: typeof fetch;
    signal?: AbortSignal;
    timeoutMs?: number;
  }> = {},
): Promise<OfflineVerificationResult> {
  if (partition.organizationId !== ORGANIZATION_SETTINGS_ID) {
    return Promise.resolve({ kind: "rejected", status: 404 });
  }
  if (signal?.aborted) return Promise.resolve(unavailable);
  const scope = offlineScopeKey(partition);
  const existing = Array.from(pending).find(
    (item) => item.scope === scope && item.fetcher === fetcher,
  );
  const request: PendingVerification = existing ?? {
    scope, fetcher, controller: new AbortController(), listeners: new Set(),
  };
  return new Promise((resolve) => {
    const complete = (result: OfflineVerificationResult) => {
      globalThis.clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
      request.listeners.delete(complete);
      resolve(result);
    };
    const cancel = () => {
      complete(unavailable);
      if (!request.listeners.size) {
        pending.delete(request);
        request.controller.abort();
      }
    };
    const timer = globalThis.setTimeout(cancel, timeoutMs);
    signal?.addEventListener("abort", cancel, { once: true });
    request.listeners.add(complete);
    if (!existing) {
      pending.add(request);
      void fetchVerification(partition, fetcher, request.controller.signal)
        .then((result) => finish(request, result));
    }
  });
}

async function fetchVerification(
  partition: OfflinePartition,
  fetcher: typeof fetch,
  signal: AbortSignal,
): Promise<OfflineVerificationResult> {
  try {
    const response = await fetcher(buildOfflineDataUrl(partition), {
      cache: "no-store",
      credentials: "same-origin",
      signal,
    });
    if (offlineAuthorizationLossStatuses.has(response.status)) {
      return { kind: "rejected", status: response.status };
    }
    if (!response.ok) {
      return { kind: "unreachable", status: response.status };
    }
    if (!response.headers.get("content-type")?.includes("application/json")) {
      return { kind: "unreachable", status: response.status };
    }

    const envelope: unknown = await response.json();
    if (!isOfflineSnapshotEnvelope(envelope, partition)) {
      return { kind: "unreachable", status: response.status };
    }
    return { envelope, kind: "verified" };
  } catch {
    return unavailable;
  }
}
