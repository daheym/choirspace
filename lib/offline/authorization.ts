"use client";

import { ORGANIZATION_SETTINGS_ID } from "@/lib/organization/constants";
import { idbRequest, withOfflineTransaction } from "@/lib/offline/database";
import {
  offlineAuthorizationSchemaVersion,
  offlineScopeKey,
  offlineStoreNames,
  type OfflineAuthorizationGrant,
} from "@/lib/offline/types";
import {
  isCanonicalPwaUuid,
  isOfflineSnapshotEnvelope,
  type OfflinePartition,
  type OfflineSnapshotEnvelope,
} from "@/lib/pwa";

const clockRollbackToleranceMs = 5 * 60 * 1000;

export type OfflineAuthorizationStatus =
  | Readonly<{ grant: OfflineAuthorizationGrant; status: "valid" }>
  | Readonly<{
      grant: OfflineAuthorizationGrant;
      status: "expired" | "clock_invalid";
    }>
  | Readonly<{ grant: null; status: "missing" }>;

export class OfflineAuthorizationError extends Error {
  constructor(
    public readonly reason: Exclude<
      OfflineAuthorizationStatus["status"],
      "valid"
    >,
  ) {
    super(`offline_authorization_${reason}`);
    this.name = "OfflineAuthorizationError";
  }
}

export function offlineAuthorizationGrantFromEnvelope(
  envelope: OfflineSnapshotEnvelope,
  previous?: OfflineAuthorizationGrant | null,
): OfflineAuthorizationGrant {
  const partition = envelopePartition(envelope);
  if (!isOfflineSnapshotEnvelope(envelope, partition)) {
    throw new TypeError("offline_authorization_envelope_invalid");
  }

  const previousGrant = previous &&
      evaluateOfflineAuthorizationGrant(
        previous,
        partition,
        Date.parse(envelope.authority.validatedAt),
        { allowExpired: true, allowClockRollback: true },
      ).grant
    ? previous
    : null;

  return Object.freeze({
    ...partition,
    issuedAt: previousGrant?.issuedAt ?? envelope.authority.validatedAt,
    lastOnlineVerifiedAt: envelope.authority.validatedAt,
    lastSeenAt: envelope.authority.validatedAt,
    offlineValidUntil: envelope.authority.expiresAt,
    schemaVersion: offlineAuthorizationSchemaVersion,
    scopeKey: offlineScopeKey(partition),
  });
}

export async function readOfflineAuthorization(
  partition: OfflinePartition,
  now = Date.now(),
): Promise<OfflineAuthorizationStatus> {
  return withOfflineTransaction(
    [offlineStoreNames.authorizations],
    "readwrite",
    async (transaction) => {
      const store = transaction.objectStore(offlineStoreNames.authorizations);
      const record: unknown = await idbRequest(store.get(offlineScopeKey(partition)));
      const status = evaluateOfflineAuthorizationGrant(record, partition, now);
      if (status.status !== "valid" || now <= Date.parse(status.grant.lastSeenAt)) return status;
      // Keep the read and clock update atomic with partition deletion.
      const grant = { ...status.grant, lastSeenAt: new Date(now).toISOString() };
      await idbRequest(store.put(grant));
      return { grant, status: "valid" };
    },
  );
}

export async function requireOfflineAuthorization(
  partition: OfflinePartition,
  now = Date.now(),
) {
  const status = await readOfflineAuthorization(partition, now);
  if (status.status !== "valid") {
    throw new OfflineAuthorizationError(status.status);
  }
  return status.grant;
}

export function revokeOfflineAuthorization(partition: OfflinePartition) {
  return withOfflineTransaction(
    [offlineStoreNames.authorizations],
    "readwrite",
    async (transaction) => {
      await idbRequest(
        transaction.objectStore(offlineStoreNames.authorizations).delete(
          offlineScopeKey(partition),
        ),
      );
    },
  );
}

export function evaluateOfflineAuthorizationGrant(
  value: unknown,
  partition: OfflinePartition,
  now = Date.now(),
  options: Readonly<{
    allowClockRollback?: boolean;
    allowExpired?: boolean;
  }> = {},
): OfflineAuthorizationStatus {
  if (!isOfflineAuthorizationGrant(value, partition)) {
    return { grant: null, status: "missing" };
  }
  if (
    !options.allowClockRollback &&
    now + clockRollbackToleranceMs < Date.parse(value.lastSeenAt)
  ) {
    return { grant: value, status: "clock_invalid" };
  }
  if (!options.allowExpired && now > Date.parse(value.offlineValidUntil)) {
    return { grant: value, status: "expired" };
  }
  return { grant: value, status: "valid" };
}

export function isOfflineAuthorizationGrant(
  value: unknown,
  expected?: Partial<OfflinePartition>,
): value is OfflineAuthorizationGrant {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const grant = value as Partial<OfflineAuthorizationGrant>;
  const expectedKeys = [
    "issuedAt",
    "lastOnlineVerifiedAt",
    "lastSeenAt",
    "membershipId",
    "offlineValidUntil",
    "organizationId",
    "schemaVersion",
    "scopeKey",
    "userId",
  ].sort();
  const actualKeys = Object.keys(grant).sort();
  if (
    actualKeys.length !== expectedKeys.length ||
    !actualKeys.every((key, index) => key === expectedKeys[index]) ||
    grant.schemaVersion !== offlineAuthorizationSchemaVersion ||
    !isCanonicalPwaUuid(grant.userId) ||
    grant.organizationId !== ORGANIZATION_SETTINGS_ID ||
    !isCanonicalPwaUuid(grant.membershipId) ||
    grant.scopeKey !== offlineScopeKey(grant as OfflinePartition) ||
    !isFiniteDate(grant.issuedAt) ||
    !isFiniteDate(grant.lastOnlineVerifiedAt) ||
    !isFiniteDate(grant.lastSeenAt) ||
    !isFiniteDate(grant.offlineValidUntil) ||
    Date.parse(grant.issuedAt) > Date.parse(grant.lastOnlineVerifiedAt) ||
    Date.parse(grant.lastOnlineVerifiedAt) > Date.parse(grant.lastSeenAt) ||
    Date.parse(grant.lastOnlineVerifiedAt) >= Date.parse(grant.offlineValidUntil) ||
    (expected?.userId !== undefined && grant.userId !== expected.userId) ||
    (expected?.organizationId !== undefined &&
      grant.organizationId !== expected.organizationId) ||
    (expected?.membershipId !== undefined &&
      grant.membershipId !== expected.membershipId)
  ) {
    return false;
  }
  return true;
}

function envelopePartition(envelope: OfflineSnapshotEnvelope): OfflinePartition {
  return {
    membershipId: envelope.partition.membershipId,
    organizationId: envelope.organizationId,
    userId: envelope.partition.userId,
  };
}

function isFiniteDate(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}
