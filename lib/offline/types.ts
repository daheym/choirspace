import type { OfflinePartition, OfflineSnapshotEnvelope } from "@/lib/pwa";
import type { MeasureMapEntry } from "@/lib/measure-maps";
import type { MusicXmlPlaybackTempoSettings } from "@/lib/musicxml-playback/tempo";
import type { PdfAnnotation } from "@/lib/pdf-annotations/model";
import type { MusicXmlPartMapping } from "@/lib/musicxml-playback/types";

export const offlineDatabaseName = "choirspace-offline-v1";
export const offlineDatabaseVersion = 2;
export const offlineAuthorizationSchemaVersion = 1 as const;

export const offlineStoreNames = {
  authorizations: "authorizations",
  assetManifest: "assetManifest",
  assets: "assets",
  keys: "keys",
  packages: "packages",
  settings: "settings",
  snapshots: "snapshots",
  stagedAssets: "stagedAssets",
} as const;

export type OfflineStoreName =
  (typeof offlineStoreNames)[keyof typeof offlineStoreNames];

export type OfflineAssetType = "audio" | "musicxml" | "other" | "pdf";
export type OfflinePackageSource = "automatic" | "manual" | "recent";
export type OfflinePackageStatus =
  | "downloading"
  | "error"
  | "incomplete"
  | "not_downloaded"
  | "ready"
  | "stale";

export type OfflineAssetScope = OfflinePartition &
  Readonly<{
    assetId: string;
    ensembleId: string;
    pieceId: string;
  }>;

export type OfflineAssetDescriptor = OfflineAssetScope &
  Readonly<{
    assetType: OfflineAssetType;
    expectedSize: number | null;
    logicalGroupId: string | null;
    mimeType: string;
    remoteFingerprint: string;
  }>;

export type OfflinePackageAssetDescriptor = OfflineAssetDescriptor &
  Readonly<{
    downloadUrl: string;
    title: string;
  }>;

export type OfflineMixerSetDescriptor = Readonly<{
  assetIds: readonly string[];
  id: string;
  mapEntries: readonly MeasureMapEntry[];
  measureMapId: string | null;
  name: string;
  tracks: readonly Readonly<{
    assetId: string;
    durationSeconds: number;
    id: string;
    label: string;
    role: "accompaniment" | "voice";
    voiceGroupId: string | null;
    voiceGroupLabel?: string | null;
  }>[];
}>;

export type OfflinePracticeSectionDescriptor = Readonly<{
  isStandalone?: boolean;
  audioAssetId: string | null;
  audioEndSeconds: number | null;
  audioStartSeconds: number | null;
  defaultTempoPercent: number | null;
  description: string | null;
  endMeasure: number | null;
  id: string;
  musicXmlAssetId: string | null;
  musicXmlDefaultTempoBpm?: number | null;
  startMeasure: number | null;
  title: string;
}>;

export type OfflineMeasureMapDescriptor = Readonly<{
  audioAssetId: string;
  entries: readonly MeasureMapEntry[];
  loopEndTrimMs: number | null;
}>;

export type OfflinePiecePackageManifest = OfflinePartition &
  Readonly<{
    canEditSharedAnnotations?: boolean;
    annotations?: readonly PdfAnnotation[];
    assets: readonly OfflinePackageAssetDescriptor[];
    authorizedAssetRevisions?: Readonly<Record<string, string>>;
    entitlementFingerprint?: string;
    ensembleId: string;
    generatedAt: string;
    guidedPractice?: Readonly<{
      assetIds: readonly string[];
      sectionIds: readonly string[];
    }>;
    measureMaps: readonly OfflineMeasureMapDescriptor[];
    memberVoiceGroupId?: string | null;
    mixerSets: readonly OfflineMixerSetDescriptor[];
    musicXmlPlaybackAssetIds?: readonly string[];
    musicXmlPlaybackTempoSettings?: Readonly<Record<string, MusicXmlPlaybackTempoSettings>>;
    musicXmlPlaybackMappings?: Readonly<
      Record<string, Readonly<Record<string, MusicXmlPartMapping>>>
    >;
    musicXmlScoreFollowingEnabled?: boolean;
    musicXmlScoreFollowingAssetIds?: readonly string[];
    packageVersion: 1;
    piece: {
      composer: string | null;
      id: string;
      practiceNote: string | null;
      slug: string;
      status: string | null;
      title: string;
    };
    practiceSections: readonly OfflinePracticeSectionDescriptor[];
  }>;

export type OfflineConcertProgramItem = Readonly<{
  id: string;
  isEncore?: boolean;
  itemType: "break" | "piece" | "song";
  piece: Readonly<{
    composer: string | null;
    id: string;
    slug: string;
    title: string;
  }> | null;
  score: Readonly<{
    canEditSharedAnnotations?: boolean;
    annotations: readonly PdfAnnotation[];
    descriptor: OfflinePackageAssetDescriptor;
    fileId: string;
    kind: "musicxml" | "pdf";
    pieceId: string;
    title: string;
  }> | null;
  sortOrder: number;
  title: string;
}>;

export type OfflineConcertPackageManifest = OfflinePartition & Readonly<{
  assets: readonly OfflinePackageAssetDescriptor[];
  concert: Readonly<{ id: string; title: string }>;
  ensemble: Readonly<{ id: string; name: string }>;
  generatedAt: string;
  packageVersion: 1;
  program: readonly OfflineConcertProgramItem[];
  programFingerprint: string;
}>;

export type OfflineAssetManifestEntry = OfflineAssetDescriptor &
  Readonly<{
    downloadedAt: string;
    iv: Uint8Array;
    lastVerifiedAt: string;
    lastAccessedAt?: string;
    localStorageKey: string;
    manifestKey: string;
    packageKeys: readonly string[];
    size: number;
    status: "ready";
  }>;

export type OfflineStagedAssetEntry = OfflineAssetDescriptor &
  Readonly<{
    createdAt: string;
    iv: Uint8Array;
    localStorageKey: string;
    manifestKey: string;
    packageKeys: readonly string[];
    size: number;
    stagingKey: string;
  }>;

export type OfflineEncryptedAssetRecord = Readonly<{
  ciphertext: Blob;
  createdAt: string;
  encryptedSize: number;
  localStorageKey: string;
}>;

export type OfflineKeyRecord = Readonly<{
  createdAt: string;
  keyId: string;
  keyMaterial: CryptoKey | Uint8Array;
  mode: "crypto_key" | "raw_fallback";
  userId: string;
}>;

export type OfflineAuthorizationGrant = OfflinePartition &
  Readonly<{
    issuedAt: string;
    lastOnlineVerifiedAt: string;
    lastSeenAt: string;
    offlineValidUntil: string;
    schemaVersion: typeof offlineAuthorizationSchemaVersion;
    scopeKey: string;
  }>;

export type OfflineSnapshotRecord = Readonly<{
  envelope: OfflineSnapshotEnvelope;
  scopeKey: string;
  updatedAt: string;
}>;

export type OfflinePiecePackageRecord = OfflinePartition &
  Readonly<{
    downloadRetry?: Readonly<{ revisions: string; delayMs: number; failedAt: number }>;
    authorizationValidatedAt?: string;
    ensembleId: string;
    error: string | null;
    inactiveSince?: string | null;
    manifest: OfflinePiecePackageManifest;
    packageKey: string;
    pieceId: string;
    pieceTitle: string;
    size: number;
    sources: readonly OfflinePackageSource[];
    status: OfflinePackageStatus;
    updatedAt: string;
  }>;

export type OfflineConcertPackageRecord = OfflinePartition & Readonly<{
  authorizationValidatedAt?: string;
  concertId: string;
  concertTitle: string;
  ensembleId: string;
  error: string | null;
  manifest: OfflineConcertPackageManifest;
  packageKey: string;
  packageKind: "concert";
  size: number;
  status: OfflinePackageStatus;
  updatedAt: string;
}>;

export type OfflineStoredPackageRecord =
  | OfflinePiecePackageRecord
  | OfflineConcertPackageRecord;

export type OfflineDeviceSettings = Readonly<{
  lastSyncAt: string | null;
  lastLocalPieceCacheCleanup?: Readonly<Record<string, string>>;
  persistence: "granted" | "not_granted" | "unknown";
  scopeKey: string;
  userId: string;
}>;

export function offlineScopeKey(partition: OfflinePartition) {
  return `${partition.userId}:${partition.organizationId}:${partition.membershipId}`;
}

export function offlinePackageKey(
  scope: OfflinePartition & { ensembleId: string; pieceId: string },
) {
  return `${offlineScopeKey(scope)}:${scope.ensembleId}:${scope.pieceId}`;
}

export function offlineConcertPackageKey(
  scope: OfflinePartition & { concertId: string; ensembleId: string },
) {
  return `${offlineScopeKey(scope)}:concert:${scope.ensembleId}:${scope.concertId}`;
}

export function offlineManifestKey(scope: OfflineAssetScope) {
  return `${offlinePackageKey(scope)}:${scope.assetId}`;
}

export function offlineKeyId(userId: string) {
  return `user:${userId}`;
}
