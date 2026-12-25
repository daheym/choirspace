import "server-only";

import { ORGANIZATION_SETTINGS_ID } from "@/lib/organization/constants";
import { getPrivateAssetSignedUrlTtl } from "@/lib/signed-url-ttl";
import { managedBucketByResourceKind } from "@/lib/supabase/managed-storage";
import {
  classifyPrivateStorageKey,
  type PrivateStorageKeyClassification,
} from "@/lib/supabase/private-storage-key";
import type { createClient } from "@/lib/supabase/server";
import type { ChoirContext } from "@/lib/access/choir-context";
import type { StorageResourceKind } from "@/types/database";

type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>;

export type AuthoritativePrivateStorageReadTarget = Readonly<{
  organizationId: string;
  resourceKind: StorageResourceKind;
  resourceId: string;
  parentResourceId: string | null;
  persistedObjectName: string;
}>;

export class PrivateStorageReadCorrelationError extends Error {
  constructor() {
    super("The private Storage target is not correlated to the requested resource.");
    this.name = "PrivateStorageReadCorrelationError";
  }
}

export function validatePrivateStorageReadCandidate({
  authoritativeResource,
  requestedObjectName,
  requestedOrganizationId,
}: Readonly<{
  authoritativeResource: AuthoritativePrivateStorageReadTarget;
  requestedObjectName: string;
  requestedOrganizationId: string;
}>): PrivateStorageKeyClassification {
  if (
    requestedOrganizationId !== ORGANIZATION_SETTINGS_ID
    || requestedOrganizationId !== authoritativeResource.organizationId
    || requestedObjectName !== authoritativeResource.persistedObjectName
  ) {
    throw new PrivateStorageReadCorrelationError();
  }

  const bucket = managedBucketByResourceKind[authoritativeResource.resourceKind];
  const classification = classifyPrivateStorageKey(
    bucket,
    authoritativeResource.persistedObjectName,
    authoritativeResource.resourceKind,
  );

  if (classification.namespace === "malformed") {
    throw new PrivateStorageReadCorrelationError();
  }

  if (
    classification.namespace === "managed"
    && (
      classification.organizationId !== requestedOrganizationId
      || classification.resourceId !== authoritativeResource.resourceId
      || classification.parentResourceId
        !== authoritativeResource.parentResourceId
    )
  ) {
    throw new PrivateStorageReadCorrelationError();
  }

  return classification;
}

export async function createCorrelatedPrivateSignedUrlMap(
  supabase: SupabaseServerClient,
  choirContext: Pick<
    ChoirContext,
    | "organizationId"
    | "role"
    | "status"
    | "guestAccessExpiresAt"
  >,
  authoritativeResources: readonly AuthoritativePrivateStorageReadTarget[],
) {
  if (authoritativeResources.length === 0) {
    return new Map<string, string>();
  }

  if (choirContext.status !== "active") {
    throw new PrivateStorageReadCorrelationError();
  }

  const validated = authoritativeResources.map((authoritativeResource) => {
    validatePrivateStorageReadCandidate({
      authoritativeResource,
      requestedObjectName: authoritativeResource.persistedObjectName,
      requestedOrganizationId: choirContext.organizationId,
    });
    return {
      bucket: managedBucketByResourceKind[authoritativeResource.resourceKind],
      authoritativeResource,
    };
  });
  const buckets = new Set(validated.map((target) => target.bucket));

  if (buckets.size !== 1) {
    throw new PrivateStorageReadCorrelationError();
  }

  const bindingResults = await Promise.all(
    validated.map(({ authoritativeResource, bucket }) =>
      supabase.rpc("authorize_private_storage_read", {
        target_bucket_id: bucket,
        target_object_name: authoritativeResource.persistedObjectName,
        target_resource_id: authoritativeResource.resourceId,
        target_resource_kind: authoritativeResource.resourceKind,
      })
    ),
  );

  if (bindingResults.some(({ data, error }) => error || data !== true)) {
    throw new PrivateStorageReadCorrelationError();
  }

  const signedUrlTtl = await getPrivateAssetSignedUrlTtl(choirContext);
  if (signedUrlTtl <= 0) {
    return new Map<string, string>();
  }

  const bucket = validated[0]?.bucket;
  if (!bucket) {
    return new Map<string, string>();
  }

  const uniquePaths = Array.from(
    new Set(
      validated.map(
        ({ authoritativeResource }) => authoritativeResource.persistedObjectName,
      ),
    ),
  );
  const { data } = await supabase.storage
    .from(bucket)
    .createSignedUrls(uniquePaths, signedUrlTtl);

  return new Map(
    (data ?? [])
      .filter((item) => item.signedUrl)
      .map((item) => [item.path, item.signedUrl]),
  );
}
