import type { OfflineSnapshotEnvelope } from "@/lib/pwa";

// Keep the nearest rehearsal on either side of the snapshot's time boundary.
// Do not renew authorization or alter dates when trimming an older snapshot.
export function trimOfflineRehearsals(envelope: OfflineSnapshotEnvelope): OfflineSnapshotEnvelope {
  return {
    ...envelope,
    data: {
      ...envelope.data,
      upcomingRehearsals: [...envelope.data.upcomingRehearsals]
        .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt)).slice(0, 1),
      recentRehearsals: [...envelope.data.recentRehearsals]
        .sort((a, b) => Date.parse(b.startsAt) - Date.parse(a.startsAt)).slice(0, 1),
    },
  };
}
