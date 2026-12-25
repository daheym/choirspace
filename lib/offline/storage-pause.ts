"use client";

import { offlineScopeKey } from "@/lib/offline/types";
import type { OfflinePartition } from "@/lib/pwa";

const pausedScopes = new Set<string>();
let channel: BroadcastChannel | undefined;

function clearChannel() {
  if (typeof window !== "undefined" && typeof BroadcastChannel !== "undefined") {
    if (!channel) {
      channel = new BroadcastChannel("choirspace:offline-data-cleared");
      channel.onmessage = ({ data }) => {
        if (typeof data === "string") pausedScopes.add(data);
      };
    }
  }
  return channel;
}

export function pauseOfflineSaving(partition: OfflinePartition) {
  const scopeKey = offlineScopeKey(partition);
  pausedScopes.add(scopeKey);
  clearChannel()?.postMessage(scopeKey);
}

export function isOfflineSavingPaused(partition: OfflinePartition) {
  clearChannel();
  return pausedScopes.has(offlineScopeKey(partition));
}
