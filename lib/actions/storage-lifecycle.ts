"use server";

import { requireAdminMutationContext as requireWritableAdmin } from "@/lib/actions/admin-mutation-context";
import { buildManagedPrivateStorageKey } from "@/lib/supabase/private-storage-key";
import type { StorageResourceKind } from "@/types/database";

export type { StorageResourceKind } from "@/types/database";

type StorageUploadIdentity = Readonly<{
  bucket: "choir-files" | "concert-recordings";
  objectName: string;
}>;

export type PieceStorageUploadInput = Readonly<{
  fileName: string;
  pieceId: string;
  reservedSizeBytes: number;
  resourceId?: string;
  resourceKind: "piece_file" | "piece_reference_recording";
}>;

export type ConcertRecordingStorageUploadInput = Readonly<{
  fileName: string;
  projectId: string;
  reservedSizeBytes: number;
  resourceId?: string;
}>;

export type LearningResourceStorageUploadInput = Readonly<{
  fileName: string;
  reservedSizeBytes: number;
  resourceId?: string;
  resourceKind:
    | "learning_resource_pdf"
    | "learning_resource_musicxml"
    | "learning_resource_audio";
}>;

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

function assertReservedSizeBytes(value: number) {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error("invalid_upload_reservation");
  }
}

export async function reserveStorageUploadAction(
  input: StorageUploadIdentity & Readonly<{ resourceKind: StorageResourceKind }>,
) {
  await requireWritableAdmin();
  throw new Error(
    `Storage upload kind ${input.resourceKind} requires its exact piece, learning resource, or concert recording reservation.`,
  );
}

/**
 * Preallocates one stable Learning Resource identity and one independent object
 * generation per requested slot. A supplied identity is either the existing
 * row being edited or the preallocated identity returned for an earlier slot.
 */
export async function reserveLearningResourceStorageUploadAction(
  input: LearningResourceStorageUploadInput,
) {
  const { supabase } = await requireWritableAdmin();
  assertReservedSizeBytes(input.reservedSizeBytes);

  if (
    input.resourceKind !== "learning_resource_pdf"
    && input.resourceKind !== "learning_resource_musicxml"
    && input.resourceKind !== "learning_resource_audio"
  ) {
    throw new Error("Storage upload kind does not match its Learning Resource slot.");
  }
  if (input.resourceId && !uuidPattern.test(input.resourceId)) {
    throw new Error("Learning resource was not found.");
  }

  const resourceId = input.resourceId ?? crypto.randomUUID();
  const objectId = crypto.randomUUID();
  const target = buildManagedPrivateStorageKey({
    resourceKind: input.resourceKind,
    resourceId,
    objectId,
    fileName: input.fileName,
  });
  const { data, error } = await supabase.rpc(
    "reserve_learning_resource_storage_upload",
    {
      target_learning_resource_id: resourceId,
      target_resource_kind: input.resourceKind,
      target_object_name: target.objectName,
      target_reserved_size_bytes: input.reservedSizeBytes,
    },
  );

  if (error || !data) {
    throw new Error(error?.message ?? "The upload could not be reserved.");
  }

  return {
    objectId,
    objectName: target.objectName,
    reservationToken: data,
    resourceId,
  };
}

/**
 * Preallocates the stable recording identity and exact object generation only
 * after verifying admin access and the parent concert.
 */
export async function reserveConcertRecordingStorageUploadAction(
  input: ConcertRecordingStorageUploadInput,
) {
  const { supabase } = await requireWritableAdmin();
  assertReservedSizeBytes(input.reservedSizeBytes);

  if (!uuidPattern.test(input.projectId)) {
    throw new Error("Concert was not found.");
  }
  if (input.resourceId && !uuidPattern.test(input.resourceId)) {
    throw new Error("Recording was not found.");
  }

  const { data: project, error: projectError } = await supabase
    .from("projects")
    .select("id")
    .eq("id", input.projectId)
    .maybeSingle();
  if (projectError || !project) {
    throw new Error(projectError?.message ?? "Concert was not found.");
  }

  if (input.resourceId) {
    const { data: recording, error: recordingError } = await supabase
      .from("recordings")
      .select("id")
      .eq("id", input.resourceId)
      .maybeSingle();
    if (recordingError || !recording) {
      throw new Error(recordingError?.message ?? "Recording was not found.");
    }
  }

  const resourceId = input.resourceId ?? crypto.randomUUID();
  const objectId = crypto.randomUUID();
  const target = buildManagedPrivateStorageKey({
    resourceKind: "concert_recording",
    resourceId,
    objectId,
    fileName: input.fileName,
  });
  const { data, error } = await supabase.rpc(
    "reserve_concert_recording_storage_upload",
    {
      target_project_id: input.projectId,
      target_recording_id: resourceId,
      target_object_name: target.objectName,
      target_reserved_size_bytes: input.reservedSizeBytes,
    },
  );

  if (error || !data) {
    throw new Error(error?.message ?? "The upload could not be reserved.");
  }

  return {
    objectId,
    objectName: target.objectName,
    reservationToken: data,
    resourceId,
  };
}

/**
 * Establishes the complete authoritative parent/resource identity before a
 * browser can upload bytes for either piece-owned Storage domain.
 *
 * The browser supplies metadata and, for a replacement, the existing
 * reference-recording ID. It never supplies the destination key. The key is
 * built here only after the canonical mutation context and exact choir piece
 * have been proven.
 */
export async function reservePieceStorageUploadAction(
  input: PieceStorageUploadInput,
) {
  const { supabase } = await requireWritableAdmin();
  assertReservedSizeBytes(input.reservedSizeBytes);

  if (
    input.resourceKind !== "piece_file"
    && input.resourceKind !== "piece_reference_recording"
  ) {
    throw new Error("Storage upload kind does not match its reservation.");
  }
  if (!uuidPattern.test(input.pieceId)) {
    throw new Error("Piece was not found.");
  }
  if (input.resourceId && !uuidPattern.test(input.resourceId)) {
    throw new Error(
      input.resourceKind === "piece_file"
        ? "The selected Piece file was not found."
        : "Reference recording was not found.",
    );
  }

  const { data: piece, error: pieceError } = await supabase
    .from("pieces")
    .select("id")
    .eq("id", input.pieceId)
    .maybeSingle();
  if (pieceError || !piece) {
    throw new Error(pieceError?.message ?? "Piece was not found.");
  }

  if (input.resourceId) {
    const resourceTable = input.resourceKind === "piece_file"
      ? "piece_files"
      : "piece_reference_recordings";
    const { data: resource, error: resourceError } = await supabase
      .from(resourceTable)
      .select("id")
      .eq("piece_id", input.pieceId)
      .eq("id", input.resourceId)
      .maybeSingle();
    if (resourceError || !resource) {
      throw new Error(
        resourceError?.message ??
          (input.resourceKind === "piece_file"
            ? "The selected Piece file was not found."
            : "Reference recording was not found."),
      );
    }
  }

  const resourceId = input.resourceId ?? crypto.randomUUID();
  const objectId = crypto.randomUUID();
  const target = buildManagedPrivateStorageKey({
    resourceKind: input.resourceKind,
    pieceId: input.pieceId,
    resourceId,
    objectId,
    fileName: input.fileName,
  });
  const { data, error } = await supabase.rpc("reserve_storage_object_upload", {
    target_bucket_id: target.bucket,
    target_object_name: target.objectName,
    target_resource_kind: input.resourceKind,
    target_reserved_size_bytes: input.reservedSizeBytes,
  });

  if (error || !data) {
    throw new Error(error?.message ?? "The upload could not be reserved.");
  }

  return {
    objectId,
    objectName: target.objectName,
    reservationToken: data,
    resourceId,
  };
}

export async function releaseStorageUploadAction(
  input: StorageUploadIdentity & Readonly<{ reservationToken: string }>,
) {
  const { supabase } = await requireWritableAdmin();
  const { error } = await supabase.rpc("release_storage_object_upload", {
    target_bucket_id: input.bucket,
    target_object_name: input.objectName,
    target_reservation_token: input.reservationToken,
  });

  if (error) {
    throw new Error(error.message);
  }
}

export async function beginStorageUploadCleanupAction(
  input: StorageUploadIdentity & Readonly<{ reservationToken: string }>,
) {
  const { supabase } = await requireWritableAdmin();
  const { error } = await supabase.rpc("begin_storage_object_upload_cleanup", {
    target_bucket_id: input.bucket,
    target_object_name: input.objectName,
    target_reservation_token: input.reservationToken,
  });

  if (error) {
    throw new Error(error.message);
  }
}
