import type { StorageResourceKind } from "@/types/database";

export type ManagedStorageBucket = "choir-files" | "concert-recordings";

export type ManagedFileIdentity = Readonly<{
  name: string;
  type: string;
  size: number;
  lastModified: number;
}>;

export type ManagedPreviousUpload = Readonly<{
  size: number | null;
  metadata: Record<string, string>;
  creationTime: string;
  urlStorageKey: string;
  uploadUrl: string | null;
  parallelUploadUrls: string[] | null;
}>;

export type ManagedObjectNameInput = Readonly<{
  fileName: string;
  fileType?: string;
  organizationId?: string;
  resourceKind: StorageResourceKind;
  slug?: string;
  timestamp?: number;
  uploadId?: string;
}>;

const maxObjectNameLength = 512;
const maxFileNameLength = 200;
const slugPattern = "[a-z0-9]+(?:-[a-z0-9]+)*";
const uploadPrefixPattern =
  "[0-9]{13}-[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";
const fileNamePattern = "[a-z0-9][a-z0-9._-]{0,199}";

const objectPatterns: Record<StorageResourceKind, RegExp> = {
  piece_file: new RegExp(
    `^pieces/${slugPattern}/(pdf|audio|musicxml|text|other)/${uploadPrefixPattern}-${fileNamePattern}$`,
    "u",
  ),
  piece_reference_recording: new RegExp(
    `^pieces/${slugPattern}/reference-recordings/${uploadPrefixPattern}-${fileNamePattern}$`,
    "u",
  ),
  learning_resource_pdf: new RegExp(
    `^learning/${slugPattern}/${uploadPrefixPattern}-pdf-${fileNamePattern}$`,
    "u",
  ),
  learning_resource_musicxml: new RegExp(
    `^learning/${slugPattern}/${uploadPrefixPattern}-musicxml-${fileNamePattern}$`,
    "u",
  ),
  learning_resource_audio: new RegExp(
    `^learning/${slugPattern}/${uploadPrefixPattern}-audio-${fileNamePattern}$`,
    "u",
  ),
  concert_recording: new RegExp(
    `^recordings/${uploadPrefixPattern}-${fileNamePattern}$`,
    "u",
  ),
};

export const managedBucketByResourceKind: Record<
  StorageResourceKind,
  ManagedStorageBucket
> = {
  piece_file: "choir-files",
  piece_reference_recording: "choir-files",
  learning_resource_pdf: "choir-files",
  learning_resource_musicxml: "choir-files",
  learning_resource_audio: "choir-files",
  concert_recording: "concert-recordings",
};

export function canonicalManagedFileName(value: string) {
  const ascii = value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/gu, "-")
    .replace(/\.{2,}/gu, "-")
    .replace(/-+/gu, "-")
    .replace(/^[^a-z0-9]+/gu, "")
    .replace(/[^a-z0-9]+$/gu, "");
  const fallback = ascii || "file";

  if (fallback.length <= maxFileNameLength) {
    return fallback;
  }

  const extensionMatch = fallback.match(/(\.[a-z0-9]{1,16})$/u);
  const extension = extensionMatch?.[1] ?? "";
  const baseLength = maxFileNameLength - extension.length;
  const base = fallback
    .slice(0, baseLength)
    .replace(/[^a-z0-9]+$/gu, "") || "file";

  return `${base.slice(0, baseLength)}${extension}`;
}

export function buildManagedStorageObjectName({
  fileName,
  fileType,
  resourceKind,
  slug,
  timestamp = Date.now(),
  uploadId = crypto.randomUUID(),
}: ManagedObjectNameInput) {
  if (!Number.isInteger(timestamp) || String(timestamp).length !== 13) {
    throw new Error("The managed upload timestamp is invalid.");
  }

  const canonicalFileName = canonicalManagedFileName(fileName);
  const uploadPrefix = `${timestamp}-${uploadId}`;
  let objectName: string;

  switch (resourceKind) {
    case "piece_file":
      assertSlug(slug);
      if (!fileType || !["pdf", "audio", "musicxml", "text", "other"].includes(fileType)) {
        throw new Error("The managed piece-file type is invalid.");
      }
      objectName = `pieces/${slug}/${fileType}/${uploadPrefix}-${canonicalFileName}`;
      break;
    case "piece_reference_recording":
      assertSlug(slug);
      objectName = `pieces/${slug}/reference-recordings/${uploadPrefix}-${canonicalFileName}`;
      break;
    case "learning_resource_pdf":
      assertSlug(slug);
      objectName = `learning/${slug}/${uploadPrefix}-pdf-${canonicalFileName}`;
      break;
    case "learning_resource_musicxml":
      assertSlug(slug);
      objectName = `learning/${slug}/${uploadPrefix}-musicxml-${canonicalFileName}`;
      break;
    case "learning_resource_audio":
      assertSlug(slug);
      objectName = `learning/${slug}/${uploadPrefix}-audio-${canonicalFileName}`;
      break;
    case "concert_recording":
      objectName = `recordings/${uploadPrefix}-${canonicalFileName}`;
      break;
  }

  const bucket = managedBucketByResourceKind[resourceKind];
  if (!isValidManagedStorageObjectName(bucket, objectName, resourceKind)) {
    throw new Error("The managed Storage object name is invalid.");
  }

  return objectName;
}

export async function resolveManagedUploadTarget({
  file,
  slot,
  ...objectInput
}: ManagedObjectNameInput & Readonly<{
  file: ManagedFileIdentity;
  slot: string;
}>) {
  const bucket = managedBucketByResourceKind[objectInput.resourceKind];
  const pageScope = typeof window === "undefined" ? "server" : window.location.pathname;
  const resumeStorageKey = `choirspace-managed-target-v1:${await sha256Hex(JSON.stringify({
    organizationId: objectInput.organizationId ?? null,
    pageScope,
    slot,
    bucket,
    resourceKind: objectInput.resourceKind,
    slug: objectInput.slug ?? null,
    fileType: objectInput.fileType ?? null,
    targetFileName: objectInput.fileName,
    file: {
      name: file.name,
      type: file.type,
      size: file.size,
      lastModified: file.lastModified,
    },
  }))}`;
  const storage = getSessionStorage();

  if (storage) {
    try {
      const saved = JSON.parse(storage.getItem(resumeStorageKey) ?? "null") as unknown;
      if (isSavedManagedTarget(saved)
          && saved.bucket === bucket
          && saved.resourceKind === objectInput.resourceKind
          && isValidManagedStorageObjectName(bucket, saved.objectName, objectInput.resourceKind)) {
        return { objectName: saved.objectName, resumeStorageKey };
      }
      storage.removeItem(resumeStorageKey);
    } catch {
      try {
        storage.removeItem(resumeStorageKey);
      } catch {}
    }
  }

  const objectName = buildManagedStorageObjectName(objectInput);
  try {
    storage?.setItem(resumeStorageKey, JSON.stringify({
      bucket,
      objectName,
      resourceKind: objectInput.resourceKind,
    }));
  } catch {}
  return { objectName, resumeStorageKey };
}

export function clearManagedUploadTarget(
  resumeStorageKey: string,
  expectedObjectName: string,
) {
  const storage = getSessionStorage();
  if (!storage) return;
  try {
    const saved = JSON.parse(storage.getItem(resumeStorageKey) ?? "null") as unknown;
    if (!isSavedManagedTarget(saved) || saved.objectName === expectedObjectName) {
      storage.removeItem(resumeStorageKey);
    }
  } catch {
    try {
      storage.removeItem(resumeStorageKey);
    } catch {}
  }
}

export function isValidManagedStorageObjectName(
  bucket: string,
  objectName: string,
  resourceKind: StorageResourceKind,
) {
  return bucket === managedBucketByResourceKind[resourceKind]
    && objectName.length >= 1
    && objectName.length <= maxObjectNameLength
    && objectName.trim() === objectName
    && /^[a-z0-9][a-z0-9._/-]*$/u.test(objectName)
    && !/(^|\/)\.{1,2}(\/|$)/u.test(objectName)
    && !objectName.includes("..")
    && !objectName.includes("//")
    && objectPatterns[resourceKind].test(objectName);
}

export async function buildManagedUploadFingerprint({
  bucket,
  endpoint,
  file,
  objectName,
  reservationToken,
  resourceKind,
}: Readonly<{
  bucket: ManagedStorageBucket;
  endpoint: string;
  file: ManagedFileIdentity;
  objectName: string;
  reservationToken: string;
  resourceKind: StorageResourceKind;
}>) {
  // The reservation service now creates choir UUID paths. Keep legacy keys
  // resumable as well, but validate both through the canonical classifier.
  // Load lazily because that classifier uses this module's filename helpers.
  const { classifyPrivateStorageKey } = await import("@/lib/supabase/private-storage-key");
  if (classifyPrivateStorageKey(bucket, objectName, resourceKind).namespace === "malformed") {
    throw new Error("Cannot fingerprint an invalid managed Storage target.");
  }

  return `choirspace-managed-v1:${await sha256Hex(JSON.stringify({
    endpoint,
    bucket,
    objectName,
    resourceKind,
    reservationIdentity: await sha256Hex(reservationToken),
    file: {
      name: file.name,
      type: file.type,
      size: file.size,
      lastModified: file.lastModified,
    },
  }))}`;
}

export function selectManagedPreviousUpload(
  previousUploads: readonly ManagedPreviousUpload[],
  target: Readonly<{
    bucket: ManagedStorageBucket;
    objectName: string;
    resourceKind: StorageResourceKind;
  }>,
) {
  const matches = previousUploads.filter(({ metadata }) =>
    metadata.bucketName === target.bucket
    && metadata.objectName === target.objectName
    && metadata.resourceKind === target.resourceKind
  );

  if (matches.length > 1) {
    throw new Error("Multiple resumable uploads match the exact reservation.");
  }

  return matches[0] ?? null;
}

async function sha256Hex(value: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");
}

function assertSlug(slug: string | undefined): asserts slug is string {
  if (!slug || !new RegExp(`^${slugPattern}$`, "u").test(slug)) {
    throw new Error("The managed Storage slug is invalid.");
  }
}

function getSessionStorage() {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function isSavedManagedTarget(value: unknown): value is Readonly<{
  bucket: ManagedStorageBucket;
  objectName: string;
  resourceKind: StorageResourceKind;
}> {
  return typeof value === "object"
    && value !== null
    && typeof (value as { bucket?: unknown }).bucket === "string"
    && typeof (value as { objectName?: unknown }).objectName === "string"
    && typeof (value as { resourceKind?: unknown }).resourceKind === "string";
}
