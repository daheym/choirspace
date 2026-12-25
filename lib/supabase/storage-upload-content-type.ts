import type { StorageResourceKind } from "@/types/database";

export const canonicalMusicXmlMimeType =
  "application/vnd.recordare.musicxml+xml";
export const canonicalCompressedMusicXmlMimeType =
  "application/vnd.recordare.musicxml";

export function storageUploadContentType({
  browserMimeType,
  declaredFileType,
  fileName,
  resourceKind,
}: Readonly<{
  browserMimeType: string;
  declaredFileType?: string;
  fileName: string;
  resourceKind: StorageResourceKind;
}>) {
  const isMusicXml = declaredFileType === "musicxml"
    || resourceKind === "learning_resource_musicxml";

  if (isMusicXml) {
    return fileName.toLowerCase().endsWith(".mxl")
      ? canonicalCompressedMusicXmlMimeType
      : canonicalMusicXmlMimeType;
  }

  return browserMimeType || "application/octet-stream";
}
