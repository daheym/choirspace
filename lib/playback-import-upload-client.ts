"use client";

import {
  beginScopedStorageUploadCleanupAction,
  releaseScopedStorageUploadAction,
  reserveScopedPieceStorageUploadAction,
} from "@/lib/actions/scoped-admin-mutations";
import { SUPABASE_BUCKET } from "@/lib/supabase/config";
import {
  clearManagedUploadTarget,
} from "@/lib/supabase/managed-storage";
import {
  clearManagedResumeRecordsForTarget,
  removeUploadedPaths,
  uploadToSupabaseBucket,
} from "@/lib/supabase/resumable-upload";

export type ReservedBulkPlaybackUpload = Readonly<{
  objectId: string;
  objectName: string;
  reservationToken: string;
  resourceId: string;
  resumeStorageKey: string;
  organizationId: string;
}>;

const maxChoirFileBytes = 50 * 1024 * 1024;
const audioExtensions = new Set([".mp3", ".wav", ".m4a", ".aac", ".ogg"]);

export function validateBulkPlaybackAudioFile(file: File) {
  if (!file.name.trim() || file.name.length > 255) {
    throw new Error("invalid_audio_filename");
  }
  const name = file.name.toLowerCase();
  const dotIndex = name.lastIndexOf(".");
  const extension = dotIndex >= 0 ? name.slice(dotIndex) : "";
  if (!audioExtensions.has(extension)) {
    throw new Error("unsupported_audio_extension");
  }
  if (file.size <= 0 || file.size > maxChoirFileBytes) {
    throw new Error("invalid_audio_size");
  }
}

export async function reserveAndUploadBulkPlaybackFile(
  file: File,
  pieceId: string,
  organizationId: string,
  onProgress: (progress: number) => void,
) {
  validateBulkPlaybackAudioFile(file);
  const prepared = await reserveScopedPieceStorageUploadAction(
    organizationId,
    {
      fileName: file.name,
      pieceId,
      reservedSizeBytes: file.size,
      resourceKind: "piece_file",
    },
  );
  const reservation: ReservedBulkPlaybackUpload = {
    ...prepared,
    organizationId,
    resumeStorageKey: `choirspace-piece-write-v1:${prepared.objectName}`,
  };

  try {
    await uploadToSupabaseBucket({
      bucket: SUPABASE_BUCKET,
      file,
      onProgress,
      reservationToken: prepared.reservationToken,
      resourceKind: "piece_file",
      storagePath: prepared.objectName,
    });
    return reservation;
  } catch (error) {
    await cleanupBulkPlaybackUploads([reservation]);
    throw error;
  }
}

export async function cleanupBulkPlaybackUploads(
  reservations: readonly ReservedBulkPlaybackUpload[],
) {
  for (const reservation of reservations.toReversed()) {
    try {
      await beginScopedStorageUploadCleanupAction(reservation.organizationId, {
        bucket: SUPABASE_BUCKET,
        objectName: reservation.objectName,
        reservationToken: reservation.reservationToken,
      });
      await removeUploadedPaths(SUPABASE_BUCKET, [reservation.objectName]);
      await releaseScopedStorageUploadAction(reservation.organizationId, {
        bucket: SUPABASE_BUCKET,
        objectName: reservation.objectName,
        reservationToken: reservation.reservationToken,
      });
    } catch {
      // Reservations expire fail-closed and remain recoverable by the janitor.
    } finally {
      await clearManagedResumeRecordsForTarget({
        bucket: SUPABASE_BUCKET,
        objectName: reservation.objectName,
        resourceKind: "piece_file",
      });
      clearManagedUploadTarget(
        reservation.resumeStorageKey,
        reservation.objectName,
      );
    }
  }
}

export function completeBulkPlaybackUploads(
  reservations: readonly ReservedBulkPlaybackUpload[],
) {
  for (const reservation of reservations) {
    clearManagedUploadTarget(
      reservation.resumeStorageKey,
      reservation.objectName,
    );
  }
}
