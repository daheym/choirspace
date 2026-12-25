import { ORGANIZATION_SETTINGS_ID } from "@/lib/organization/constants";
import { DEFAULT_ASSIGNMENT_RETENTION, isAssignmentWithinRetention, parseAssignmentRetentionPolicy, type AssignmentRetentionPolicy } from "@/lib/practice/assignment-retention";

export const pwaLocalStoragePrefix = "choirspace-pwa-";
export const offlineSnapshotSchemaVersion = 7 as const;
export const OFFLINE_AUTH_GRACE_DAYS = 30;
export const offlineAuthorityMaxAgeMs =
  OFFLINE_AUTH_GRACE_DAYS * 24 * 60 * 60 * 1000;
export const offlineDataCacheName = "choirspace-pwa-v7-offline-data";
export const legacyOfflineDataCacheNames = [
  "choirspace-pwa-v6-offline-data",
  "choirspace-pwa-v5-offline-data",
  "choirspace-pwa-v4-offline-data",
  "choirspace-pwa-v3-offline-data",
  "choirspace-pwa-v2-offline-data",
  "choirspace-pwa-v1-offline-data",
] as const;
export const offlinePartitionRegistryStorageKey =
  `${pwaLocalStoragePrefix}partition-registry-v7`;
export const pwaPrivateIdentityStorageKey =
  `${pwaLocalStoragePrefix}private-identity-v1`;
export const pwaPrivateCleanupPendingStorageKey =
  `${pwaLocalStoragePrefix}private-cleanup-pending-v1`;
export const pwaPrivateCleanupRequiredCookieName =
  "choirspace-private-cleanup-required";
export const legacyOfflinePartitionRegistryStorageKeys = [
  `${pwaLocalStoragePrefix}partition-registry-v6`,
  `${pwaLocalStoragePrefix}partition-registry-v5`,
  `${pwaLocalStoragePrefix}partition-registry-v4`,
  `${pwaLocalStoragePrefix}partition-registry-v3`,
  `${pwaLocalStoragePrefix}partition-registry-v2`,
] as const;

const canonicalUuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type OfflineRehearsalPiece = {
  note: string | null;
  workedOnNote: string | null;
  title: string;
};

export type OfflinePracticeSection = {
  audienceNames: string[];
  audienceScope: "all" | "selected";
  endMeasure: number | null;
  pieceTitle: string;
  startMeasure: number | null;
  title: string;
};

export type OfflineRehearsal = {
  archiveSummary: string | null;
  audienceNames: string[];
  audienceScope: "all" | "selected";
  correctionNotes: string | null;
  endsAt: string | null;
  homeworkNotes: string | null;
  ensembleId: string;
  id: string;
  isCancelled: boolean;
  location: string | null;
  pieces: OfflineRehearsalPiece[];
  plannedNotes: string | null;
  practiceSections: OfflinePracticeSection[];
  startsAt: string;
  type: string;
  workedOnNotes: string | null;
};

export type OfflinePracticeAssignment = {
  retentionPolicy?: AssignmentRetentionPolicy;
  audienceNames: string[];
  audienceScope: "all" | "selected";
  description: string | null;
  dueAt: string | null;
  ensembleId: string;
  id: string;
  pieceTitle: string | null;
  title: string;
  workedOn: boolean;
};

export type OfflinePiece = {
  composer: string | null;
  ensembleIds: string[];
  id: string;
  status: string | null;
  tags: string[];
  title: string;
};

export type OfflineCalendarItem = {
  description: string | null;
  endsAt: string | null;
  id: string;
  isCancelled: boolean;
  location: string | null;
  startsAt: string;
  title: string;
  type: "concert" | "event";
};

export type OfflineChoirData = {
  calendarItems: OfflineCalendarItem[];
  generatedAt: string;
  pieces: OfflinePiece[];
  practiceAssignments: OfflinePracticeAssignment[];
  recentRehearsals: OfflineRehearsal[];
  upcomingRehearsals: OfflineRehearsal[];
};

export type OfflineSnapshotEnvelope = {
  schemaVersion: typeof offlineSnapshotSchemaVersion;
  organizationId: string;
  partition: {
    membershipId: string;
    userId: string;
  };
  authority: {
    expiresAt: string;
    validatedAt: string;
  };
  generatedAt: string;
  data: OfflineChoirData;
};

export type OfflinePartition = Readonly<{
  organizationId: string;
  membershipId: string;
  userId: string;
}>;

export function isCanonicalPwaUuid(value: unknown): value is string {
  return typeof value === "string" && canonicalUuidPattern.test(value);
}

export function isOfflinePracticeAssignmentVisible(
  assignment: Pick<OfflinePracticeAssignment, "dueAt" | "workedOn" | "retentionPolicy">,
  now = Date.now(),
) {
  const policy = assignment.retentionPolicy ?? DEFAULT_ASSIGNMENT_RETENTION;
  return isAssignmentWithinRetention(assignment.dueAt,
    assignment.workedOn ? policy.completed_visible_days : policy.member_visible_days, now);
}

export function buildOfflineDataUrl(partition: OfflinePartition) {
  if (
    partition.organizationId !== ORGANIZATION_SETTINGS_ID ||
    !isCanonicalPwaUuid(partition.membershipId) ||
    !isCanonicalPwaUuid(partition.userId)
  ) {
    throw new TypeError("A canonical offline partition is required.");
  }

  return `/api/o/${partition.organizationId}/pwa/offline-data?user=${partition.userId}&partition=${partition.membershipId}`;
}

export function parseOfflineDataUrl(
  input: string | URL,
  expectedOrigin?: string,
): OfflinePartition | null {
  let url: URL;
  try {
    url = input instanceof URL
      ? input
      : new URL(input, expectedOrigin ?? "https://choirspace.invalid");
  } catch {
    return null;
  }

  if (expectedOrigin && url.origin !== expectedOrigin) {
    return null;
  }

  const match = url.pathname.match(
    /^\/api\/o\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/pwa\/offline-data$/,
  );
  if (!match || match[1] !== ORGANIZATION_SETTINGS_ID) {
    return null;
  }

  const userId = url.searchParams.get("user");
  const membershipId = url.searchParams.get("partition");
  const expectedSearch = `?user=${userId ?? ""}&partition=${membershipId ?? ""}`;
  if (
    url.search !== expectedSearch ||
    !isCanonicalPwaUuid(userId) ||
    !isCanonicalPwaUuid(membershipId) ||
    url.hash !== ""
  ) {
    return null;
  }

  return {
    organizationId: match[1],
    membershipId,
    userId,
  };
}

export function parseOrganizationIdFromOfflinePathname(pathname: string) {
  const match = pathname.match(
    /^\/o\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\/|$)/,
  );

  return match?.[1] === ORGANIZATION_SETTINGS_ID ? ORGANIZATION_SETTINGS_ID : null;
}

export function isOfflineSnapshotEnvelope(
  value: unknown,
  expected?: Partial<OfflinePartition>,
): value is OfflineSnapshotEnvelope {
  if (!isRecordWithExactKeys(value, [
    "schemaVersion",
    "organizationId",
    "partition",
    "authority",
    "generatedAt",
    "data",
  ])) {
    return false;
  }

  if (
    value.schemaVersion !== offlineSnapshotSchemaVersion ||
    value.organizationId !== ORGANIZATION_SETTINGS_ID ||
    !isIsoDateTime(value.generatedAt) ||
    !isRecordWithExactKeys(value.partition, ["membershipId", "userId"]) ||
    !isCanonicalPwaUuid(value.partition.membershipId) ||
    !isCanonicalPwaUuid(value.partition.userId) ||
    !isValidOfflineAuthority(value.authority, value.generatedAt) ||
    (expected?.organizationId !== undefined &&
      value.organizationId !== expected.organizationId) ||
    (expected?.membershipId !== undefined &&
      value.partition.membershipId !== expected.membershipId) ||
    (expected?.userId !== undefined &&
      value.partition.userId !== expected.userId)
  ) {
    return false;
  }

  return isOfflineChoirData(value.data);
}

export function offlineAuthorityExpiresAt(
  validatedAt: string,
  knownAuthorityExpiresAt?: string | null,
) {
  const validatedTime = Date.parse(validatedAt);
  if (!Number.isFinite(validatedTime)) {
    throw new TypeError("A valid authority validation time is required.");
  }

  const maximumExpiry = validatedTime + offlineAuthorityMaxAgeMs;
  if (!knownAuthorityExpiresAt) {
    return new Date(maximumExpiry).toISOString();
  }

  const knownExpiry = Date.parse(knownAuthorityExpiresAt);
  if (!Number.isFinite(knownExpiry) || knownExpiry <= validatedTime) {
    throw new TypeError("The known authority expiry must follow validation.");
  }

  return new Date(Math.min(maximumExpiry, knownExpiry)).toISOString();
}

export function isOfflineAuthorityFresh(
  envelope: OfflineSnapshotEnvelope,
  now = Date.now(),
) {
  return now <= Date.parse(envelope.authority.expiresAt);
}

function isValidOfflineAuthority(value: unknown, generatedAt: string) {
  if (
    !isRecordWithExactKeys(value, ["expiresAt", "validatedAt"]) ||
    !isIsoDateTime(value.expiresAt) ||
    !isIsoDateTime(value.validatedAt) ||
    value.validatedAt !== generatedAt
  ) {
    return false;
  }

  const validatedTime = Date.parse(value.validatedAt);
  const expiryTime = Date.parse(value.expiresAt);
  return expiryTime > validatedTime &&
    expiryTime <= validatedTime + offlineAuthorityMaxAgeMs;
}

function isOfflineChoirData(value: unknown): value is OfflineChoirData {
  return isRecordWithExactKeys(value, [
    "calendarItems",
    "generatedAt",
    "pieces",
    "practiceAssignments",
    "recentRehearsals",
    "upcomingRehearsals",
  ]) &&
    isArrayOf(value.calendarItems, isOfflineCalendarItem) &&
    isIsoDateTime(value.generatedAt) &&
    isArrayOf(value.pieces, isOfflinePiece) &&
    isArrayOf(value.practiceAssignments, isOfflinePracticeAssignment) &&
    isArrayOf(value.recentRehearsals, isOfflineRehearsal) &&
    isArrayOf(value.upcomingRehearsals, isOfflineRehearsal);
}

function isOfflineCalendarItem(value: unknown): value is OfflineCalendarItem {
  return isRecordWithExactKeys(value, [
    "description",
    "endsAt",
    "id",
    "isCancelled",
    "location",
    "startsAt",
    "title",
    "type",
  ]) &&
    isStringOrNull(value.description) &&
    isDateTimeOrNull(value.endsAt) &&
    typeof value.id === "string" &&
    typeof value.isCancelled === "boolean" &&
    isStringOrNull(value.location) &&
    isIsoDateTime(value.startsAt) &&
    typeof value.title === "string" &&
    (value.type === "concert" || value.type === "event");
}

function isOfflinePiece(value: unknown): value is OfflinePiece {
  return isRecordWithExactKeys(value, ["composer", "ensembleIds", "id", "status", "tags", "title"]) &&
    isStringOrNull(value.composer) &&
    isArrayOf(value.ensembleIds, isCanonicalPwaUuid) &&
    value.ensembleIds.length > 0 &&
    typeof value.id === "string" &&
    isStringOrNull(value.status) &&
    isArrayOf(value.tags, (tag): tag is string => typeof tag === "string") &&
    typeof value.title === "string";
}

function isOfflinePracticeAssignment(
  value: unknown,
): value is OfflinePracticeAssignment {
  const isObject = (candidate: unknown): candidate is Record<string, unknown> => typeof candidate === "object" && candidate !== null && !Array.isArray(candidate);
  return isRecordWithExactKeys(value, [
    "audienceNames",
    "audienceScope",
    "description",
    "dueAt",
    "ensembleId",
    "id",
    "pieceTitle",
    "title",
    "workedOn",
    ...(isObject(value) && "retentionPolicy" in value ? ["retentionPolicy"] : []),
  ]) &&
    (value.retentionPolicy === undefined || (isObject(value.retentionPolicy) &&
      Object.keys(value.retentionPolicy).length === 3 && Object.values(value.retentionPolicy).every(days => typeof days === "number") &&
      parseAssignmentRetentionPolicy(value.retentionPolicy) !== null)) &&
    isArrayOf(value.audienceNames, (name): name is string => typeof name === "string") &&
    isAudienceScope(value.audienceScope) &&
    isStringOrNull(value.description) &&
    isDateTimeOrNull(value.dueAt) &&
    isCanonicalPwaUuid(value.ensembleId) &&
    typeof value.id === "string" &&
    isStringOrNull(value.pieceTitle) &&
    typeof value.title === "string" &&
    typeof value.workedOn === "boolean";
}

function isOfflineRehearsal(value: unknown): value is OfflineRehearsal {
  return isRecordWithExactKeys(value, [
    "archiveSummary",
    "audienceNames",
    "audienceScope",
    "correctionNotes",
    "endsAt",
    "homeworkNotes",
    "ensembleId",
    "id",
    "isCancelled",
    "location",
    "pieces",
    "plannedNotes",
    "practiceSections",
    "startsAt",
    "type",
    "workedOnNotes",
  ]) &&
    isStringOrNull(value.archiveSummary) &&
    isArrayOf(value.audienceNames, (name): name is string => typeof name === "string") &&
    isAudienceScope(value.audienceScope) &&
    isStringOrNull(value.correctionNotes) &&
    isDateTimeOrNull(value.endsAt) &&
    isStringOrNull(value.homeworkNotes) &&
    isCanonicalPwaUuid(value.ensembleId) &&
    typeof value.id === "string" &&
    typeof value.isCancelled === "boolean" &&
    isStringOrNull(value.location) &&
    isArrayOf(value.pieces, isOfflineRehearsalPiece) &&
    isStringOrNull(value.plannedNotes) &&
    isArrayOf(value.practiceSections, isOfflinePracticeSection) &&
    isIsoDateTime(value.startsAt) &&
    typeof value.type === "string" &&
    isStringOrNull(value.workedOnNotes);
}

function isOfflineRehearsalPiece(value: unknown): value is OfflineRehearsalPiece {
  return isRecordWithExactKeys(value, ["note", "workedOnNote", "title"]) &&
    isStringOrNull(value.note) &&
    isStringOrNull(value.workedOnNote) &&
    typeof value.title === "string";
}

function isOfflinePracticeSection(value: unknown): value is OfflinePracticeSection {
  return isRecordWithExactKeys(value, [
    "audienceNames",
    "audienceScope",
    "endMeasure",
    "pieceTitle",
    "startMeasure",
    "title",
  ]) &&
    isArrayOf(value.audienceNames, (name): name is string => typeof name === "string") &&
    isAudienceScope(value.audienceScope) &&
    isNumberOrNull(value.endMeasure) &&
    typeof value.pieceTitle === "string" &&
    isNumberOrNull(value.startMeasure) &&
    typeof value.title === "string";
}

function isRecordWithExactKeys(
  value: unknown,
  keys: readonly string[],
): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }

  const actualKeys = Object.keys(value).sort();
  const expectedKeys = [...keys].sort();
  return actualKeys.length === expectedKeys.length &&
    actualKeys.every((key, index) => key === expectedKeys[index]);
}

function isArrayOf<T>(
  value: unknown,
  predicate: (item: unknown) => item is T,
): value is T[] {
  return Array.isArray(value) && value.every(predicate);
}

function isStringOrNull(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function isNumberOrNull(value: unknown): value is number | null {
  return value === null || (typeof value === "number" && Number.isFinite(value));
}

function isAudienceScope(value: unknown): value is "all" | "selected" {
  return value === "all" || value === "selected";
}

function isDateTimeOrNull(value: unknown): value is string | null {
  return value === null || isIsoDateTime(value);
}

function isIsoDateTime(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}
