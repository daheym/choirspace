import { ORGANIZATION_SETTINGS_ID } from "@/lib/organization/constants";
import type { StorageResourceKind } from "@/types/database";
import {
  canonicalManagedFileName,
  managedBucketByResourceKind,
  type ManagedStorageBucket,
} from "@/lib/supabase/managed-storage";

export type PrivateStorageKeyInput =
  | Readonly<{
      resourceKind: "piece_file";
      pieceId: string;
      resourceId: string;
      objectId: string;
      fileName: string;
    }>
  | Readonly<{
      resourceKind: "piece_reference_recording";
      pieceId: string;
      resourceId: string;
      objectId: string;
      fileName: string;
    }>
  | Readonly<{
      resourceKind:
        | "learning_resource_pdf"
        | "learning_resource_musicxml"
        | "learning_resource_audio";
      resourceId: string;
      objectId: string;
      fileName: string;
    }>
  | Readonly<{
      resourceKind: "concert_recording";
      resourceId: string;
      objectId: string;
      fileName: string;
    }>;

export type ManagedPrivateStorageKey = Readonly<{
  namespace: "managed";
  bucket: ManagedStorageBucket;
  objectName: string;
  organizationId: string;
  resourceKind: StorageResourceKind;
  resourceId: string;
  parentResourceId: string | null;
  objectId: string;
  fileName: string;
}>;

export type PrivateStorageKeyClassification =
  | ManagedPrivateStorageKey
  | Readonly<{ namespace: "legacy" }>
  | Readonly<{ namespace: "malformed" }>;

const canonicalUuidPattern =
  "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const safeFileNamePattern = "[a-z0-9][a-z0-9._-]{0,199}";
const objectLeafPattern = `(${canonicalUuidPattern})-(${safeFileNamePattern})`;
const maxObjectNameLength = 512;

const managedPatterns: Record<StorageResourceKind, RegExp> = {
  piece_file: new RegExp(
    `^(${canonicalUuidPattern})/pieces/(${canonicalUuidPattern})/files/(${canonicalUuidPattern})/${objectLeafPattern}$`,
    "u",
  ),
  piece_reference_recording: new RegExp(
    `^(${canonicalUuidPattern})/pieces/(${canonicalUuidPattern})/reference-recordings/(${canonicalUuidPattern})/${objectLeafPattern}$`,
    "u",
  ),
  learning_resource_pdf: learningPattern("pdf"),
  learning_resource_musicxml: learningPattern("musicxml"),
  learning_resource_audio: learningPattern("audio"),
  concert_recording: new RegExp(
    `^(${canonicalUuidPattern})/concert-recordings/(${canonicalUuidPattern})/${objectLeafPattern}$`,
    "u",
  ),
};

const legacySlugPattern = "[a-z0-9]+(?:-[a-z0-9]+)*";
const legacyUploadPrefixPattern =
  "[0-9]{13}-[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";
const legacyPatterns: Record<StorageResourceKind, RegExp> = {
  piece_file: new RegExp(
    `^pieces/${legacySlugPattern}/(pdf|audio|musicxml|text|other)/${legacyUploadPrefixPattern}-${safeFileNamePattern}$`,
    "u",
  ),
  piece_reference_recording: new RegExp(
    `^pieces/${legacySlugPattern}/reference-recordings/${legacyUploadPrefixPattern}-${safeFileNamePattern}$`,
    "u",
  ),
  learning_resource_pdf: new RegExp(
    `^learning/${legacySlugPattern}/${legacyUploadPrefixPattern}-pdf-${safeFileNamePattern}$`,
    "u",
  ),
  learning_resource_musicxml: new RegExp(
    `^learning/${legacySlugPattern}/${legacyUploadPrefixPattern}-musicxml-${safeFileNamePattern}$`,
    "u",
  ),
  learning_resource_audio: new RegExp(
    `^learning/${legacySlugPattern}/${legacyUploadPrefixPattern}-audio-${safeFileNamePattern}$`,
    "u",
  ),
  concert_recording: new RegExp(
    `^recordings/${legacyUploadPrefixPattern}-${safeFileNamePattern}$`,
    "u",
  ),
};

export function buildManagedPrivateStorageKey(
  input: PrivateStorageKeyInput,
): ManagedPrivateStorageKey {
  assertCanonicalUuid(input.resourceId, "resource");
  assertCanonicalUuid(input.objectId, "object");
  if ("pieceId" in input) {
    assertCanonicalUuid(input.pieceId, "piece");
  }

  const fileName = canonicalManagedFileName(input.fileName);
  const objectLeaf = `${input.objectId}-${fileName}`;
  let objectName: string;

  switch (input.resourceKind) {
    case "piece_file":
      objectName = `${ORGANIZATION_SETTINGS_ID}/pieces/${input.pieceId}/files/${input.resourceId}/${objectLeaf}`;
      break;
    case "piece_reference_recording":
      objectName = `${ORGANIZATION_SETTINGS_ID}/pieces/${input.pieceId}/reference-recordings/${input.resourceId}/${objectLeaf}`;
      break;
    case "learning_resource_pdf":
      objectName = `${ORGANIZATION_SETTINGS_ID}/learning-resources/${input.resourceId}/pdf/${objectLeaf}`;
      break;
    case "learning_resource_musicxml":
      objectName = `${ORGANIZATION_SETTINGS_ID}/learning-resources/${input.resourceId}/musicxml/${objectLeaf}`;
      break;
    case "learning_resource_audio":
      objectName = `${ORGANIZATION_SETTINGS_ID}/learning-resources/${input.resourceId}/audio/${objectLeaf}`;
      break;
    case "concert_recording":
      objectName = `${ORGANIZATION_SETTINGS_ID}/concert-recordings/${input.resourceId}/${objectLeaf}`;
      break;
  }

  const bucket = managedBucketByResourceKind[input.resourceKind];
  const classified = classifyPrivateStorageKey(
    bucket,
    objectName,
    input.resourceKind,
  );
  if (classified.namespace !== "managed") {
    throw new Error("The managed private Storage key is invalid.");
  }
  return classified;
}

export function classifyPrivateStorageKey(
  bucket: string,
  objectName: string,
  resourceKind: StorageResourceKind,
): PrivateStorageKeyClassification {
  if (
    bucket !== managedBucketByResourceKind[resourceKind]
    || !isSafeObjectName(objectName)
  ) {
    return { namespace: "malformed" };
  }

  const match = managedPatterns[resourceKind].exec(objectName);
  if (match) {
    const organizationId = match[1];
    const pieceScoped = resourceKind === "piece_file"
      || resourceKind === "piece_reference_recording";
    const resourceId = match[pieceScoped ? 3 : 2];
    const objectId = match[pieceScoped ? 4 : 3];
    const fileName = match[pieceScoped ? 5 : 4];
    if (organizationId !== ORGANIZATION_SETTINGS_ID || !resourceId || !objectId || !fileName) {
      return { namespace: "malformed" };
    }

    return Object.freeze({
      namespace: "managed" as const,
      bucket: managedBucketByResourceKind[resourceKind],
      objectName,
      organizationId,
      resourceKind,
      resourceId,
      parentResourceId: pieceScoped ? match[2] ?? null : null,
      objectId,
      fileName,
    });
  }

  if (legacyPatterns[resourceKind].test(objectName)) {
    return { namespace: "legacy" };
  }

  return { namespace: "malformed" };
}

function learningPattern(slot: "pdf" | "musicxml" | "audio") {
  return new RegExp(
    `^(${canonicalUuidPattern})/learning-resources/(${canonicalUuidPattern})/${slot}/${objectLeafPattern}$`,
    "u",
  );
}

function assertCanonicalUuid(value: string, label: string) {
  if (
    typeof value !== "string"
    || !new RegExp(`^${canonicalUuidPattern}$`, "u").test(value)
  ) {
    throw new TypeError(`A canonical ${label} UUID is required.`);
  }
}

function isSafeObjectName(value: string) {
  return typeof value === "string"
    && value.length >= 1
    && value.length <= maxObjectNameLength
    && value.trim() === value
    && /^[a-z0-9][a-z0-9._/-]*$/u.test(value)
    && !/(^|\/)\.{1,2}(\/|$)/u.test(value)
    && !value.includes("..")
    && !value.includes("//");
}
