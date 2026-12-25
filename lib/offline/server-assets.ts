import "server-only";

import { createHash } from "node:crypto";
import type {
  OfflineAssetDescriptor,
  OfflineAssetType,
  OfflinePackageAssetDescriptor,
} from "@/lib/offline/types";
import type { ChoirContext } from "@/lib/access/organization-access";
import type { PieceFile } from "@/types/database";

export type OfflinePieceFile = Pick<
  PieceFile,
  | "created_at"
  | "file_type"
  | "id"
  | "piece_id"
  | "storage_path"
  | "title"
>;

export function offlineAssetDescriptorForPieceFile({
  ensembleId,
  file,
  logicalGroupId = null,
  choirContext,
}: Readonly<{
  ensembleId: string;
  file: OfflinePieceFile;
  logicalGroupId?: string | null;
  choirContext: ChoirContext;
}>): OfflineAssetDescriptor {
  if (
    !file.piece_id
  ) {
    throw new TypeError("offline_asset_scope_invalid");
  }
  return {
    assetId: file.id,
    assetType: offlineAssetType(file.file_type),
    ensembleId,
    expectedSize: null,
    logicalGroupId,
    membershipId: choirContext.membershipId,
    mimeType: offlineAssetMimeType(file),
    organizationId: choirContext.organizationId,
    pieceId: file.piece_id,
    remoteFingerprint: offlineRemoteFingerprint(file),
    userId: choirContext.userId,
  };
}

export function offlinePackageAssetDescriptor({
  downloadUrl,
  ensembleId,
  file,
  logicalGroupId = null,
  choirContext,
}: Readonly<{
  downloadUrl: string;
  ensembleId: string;
  file: OfflinePieceFile;
  logicalGroupId?: string | null;
  choirContext: ChoirContext;
}>): OfflinePackageAssetDescriptor {
  return {
    ...offlineAssetDescriptorForPieceFile({
      ensembleId,
      file,
      logicalGroupId,
      choirContext,
    }),
    downloadUrl,
    title: file.title,
  };
}

export function offlineRemoteFingerprint(
  file: Pick<PieceFile, "created_at" | "file_type" | "id" | "storage_path">,
) {
  const digest = createHash("sha256")
    .update("choirspace-offline-asset-v1\0")
    .update(file.id)
    .update("\0")
    .update(file.file_type)
    .update("\0")
    .update(file.storage_path)
    .update("\0")
    .update(file.created_at ?? "")
    .digest("hex");
  return `sha256:${digest}`;
}

function offlineAssetType(fileType: string): OfflineAssetType {
  if (fileType === "audio" || fileType === "musicxml" || fileType === "pdf") {
    return fileType;
  }
  return "other";
}

function offlineAssetMimeType(file: Pick<PieceFile, "file_type" | "storage_path">) {
  if (file.file_type === "pdf") return "application/pdf";
  if (file.file_type === "musicxml") {
    return file.storage_path.toLowerCase().endsWith(".mxl")
      ? "application/vnd.recordare.musicxml"
      : "application/vnd.recordare.musicxml+xml";
  }
  if (file.file_type === "audio") {
    const path = file.storage_path.toLowerCase();
    if (path.endsWith(".m4a") || path.endsWith(".mp4")) return "audio/mp4";
    if (path.endsWith(".ogg")) return "audio/ogg";
    if (path.endsWith(".wav")) return "audio/wav";
    return "audio/mpeg";
  }
  return "application/octet-stream";
}
