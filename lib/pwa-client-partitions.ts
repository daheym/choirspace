"use client";

import { ORGANIZATION_SETTINGS_ID } from "@/lib/organization/constants";
import {
  isCanonicalPwaUuid,
  legacyOfflinePartitionRegistryStorageKeys,
  offlinePartitionRegistryStorageKey,
  offlineSnapshotSchemaVersion,
  parseOrganizationIdFromOfflinePathname,
  pwaPrivateIdentityStorageKey,
  type OfflinePartition,
} from "@/lib/pwa";

export function getStoredPwaUserId() {
  const identityUserId = readStoredIdentityUserId();
  const registryUserId = readRegistry()?.userId ?? null;
  return identityUserId ?? registryUserId;
}

export function rememberPwaUserId(userId: string) {
  if (!isCanonicalPwaUuid(userId)) {
    throw new TypeError("A canonical authenticated user ID is required.");
  }

  const storedUserId = getStoredPwaUserId();
  if (storedUserId && storedUserId !== userId) {
    return false;
  }

  try {
    window.localStorage.setItem(pwaPrivateIdentityStorageKey, userId);
    return true;
  } catch {
    return false;
  }
}

export function activateOfflinePartition(partition: OfflinePartition) {
  if (
    partition.organizationId !== ORGANIZATION_SETTINGS_ID ||
    !isCanonicalPwaUuid(partition.membershipId) ||
    !isCanonicalPwaUuid(partition.userId)
  ) {
    throw new TypeError("A canonical server-derived PWA partition is required.");
  }

  const current = readRegistry();
  if (current && current.userId !== partition.userId) return false;
  if (!rememberPwaUserId(partition.userId)) return false;
  writeRegistry(partition);
  return true;
}

export function resolveStoredOfflinePartitionForPathname(
  pathname: string,
): OfflinePartition | null {
  if (
    pathname !== "/" &&
    pathname !== "/offline" &&
    parseOrganizationIdFromOfflinePathname(pathname) !== ORGANIZATION_SETTINGS_ID
  ) return null;

  const stored = readRegistry();
  const identity = readStoredIdentityUserId();
  return stored && (!identity || identity === stored.userId) ? stored : null;
}

export function getStoredOfflinePartition(userId: string) {
  const stored = readRegistry();
  return stored?.userId === userId ? stored : null;
}

export function removeOfflinePartitionMetadata(partition: OfflinePartition) {
  if (partition.organizationId !== ORGANIZATION_SETTINGS_ID) return;
  const stored = getStoredOfflinePartition(partition.userId);
  if (stored?.membershipId === partition.membershipId) removeRegistry();
}

function readRegistry(): OfflinePartition | null {
  if (typeof window === "undefined") return null;
  try {
    for (const key of legacyOfflinePartitionRegistryStorageKeys) {
      window.localStorage.removeItem(key);
    }
    const value: unknown = JSON.parse(
      window.localStorage.getItem(offlinePartitionRegistryStorageKey) ?? "null",
    );
    const partition = readChoirPartition(value);
    if (!partition) {
      removeRegistry();
      return null;
    }
    // Upgrade the old directory once. Ignore a previously selected choir
    // and keep only the membership pointer for this installation.
    if (isRecord(value) && "partitions" in value) writeRegistry(partition);
    return partition;
  } catch {
    removeRegistry();
    return null;
  }
}

function readChoirPartition(value: unknown): OfflinePartition | null {
  if (!isRecord(value) || value.schemaVersion !== offlineSnapshotSchemaVersion ||
      !isCanonicalPwaUuid(value.userId)) return null;

  let membershipId: unknown;
  if (hasExactKeys(value, ["schemaVersion", "organizationId", "userId", "membershipId"])) {
    if (value.organizationId !== ORGANIZATION_SETTINGS_ID) return null;
    membershipId = value.membershipId;
  } else {
    if (!hasExactKeys(value, ["schemaVersion", "activeOrganizationId", "userId", "partitions"]) ||
        !isCanonicalPwaUuid(value.activeOrganizationId) || !isRecord(value.partitions) ||
        !Object.hasOwn(value.partitions, value.activeOrganizationId)) return null;
    const choir = value.partitions[ORGANIZATION_SETTINGS_ID];
    if (!isRecord(choir) || !hasExactKeys(choir, ["membershipId"])) return null;
    membershipId = choir.membershipId;
  }
  return isCanonicalPwaUuid(membershipId)
    ? { userId: value.userId, organizationId: ORGANIZATION_SETTINGS_ID, membershipId }
    : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readStoredIdentityUserId() {
  if (typeof window === "undefined") {
    return null;
  }

  try {
    const userId = window.localStorage.getItem(pwaPrivateIdentityStorageKey);
    if (!userId) {
      return null;
    }
    if (!isCanonicalPwaUuid(userId)) {
      window.localStorage.removeItem(pwaPrivateIdentityStorageKey);
      return null;
    }
    return userId;
  } catch {
    return null;
  }
}

function writeRegistry({ userId, membershipId }: OfflinePartition) {
  window.localStorage.setItem(
    offlinePartitionRegistryStorageKey,
    JSON.stringify({ schemaVersion: offlineSnapshotSchemaVersion, organizationId: ORGANIZATION_SETTINGS_ID, userId, membershipId }),
  );
}

function removeRegistry() {
  try {
    window.localStorage.removeItem(offlinePartitionRegistryStorageKey);
  } catch {}
}

function hasExactKeys(value: object, keys: readonly string[]) {
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  return actual.length === expected.length &&
    actual.every((key, index) => key === expected[index]);
}
