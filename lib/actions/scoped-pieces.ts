"use server";

import { createClient } from "@/lib/supabase/server";
import {
  type ChoirContext,
} from "@/lib/access/organization-access";
import {
  EnsembleRouteContextError,
  getEnsembleRouteContext,
} from "@/lib/access/ensemble-route-context";
import { parseEnsembleRouteId } from "@/lib/access/ensemble-route";
import { parseOrganizationRouteId } from "@/lib/access/organization-route";
import { assertWritesEnabled } from "@/lib/write-freeze";
import { isMemberPieceAvailableInEnsemble } from "@/lib/pieces";

const canonicalUuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type ScopedPiecesActivityResult = Readonly<
  | { ok: true }
  | { ok: false; error: "pieces_activity_failed" }
>;

const activityFailed = Object.freeze({
  ok: false,
  error: "pieces_activity_failed",
} as const);
const activitySucceeded = Object.freeze({ ok: true } as const);

export async function recordScopedPieceOpenedAction(
  organizationId: string,
  ensembleId: string,
  pieceId: string,
): Promise<ScopedPiecesActivityResult> {
  return recordScopedPiecesActivity(organizationId, ensembleId, pieceId, {
    activityType: "practice_piece_opened",
    resourceId: pieceId,
    resourceType: "piece",
    target: "piece",
  });
}

export async function recordScopedPieceAssignmentOpenedAction(
  organizationId: string,
  ensembleId: string,
  pieceId: string,
  assignmentId: string,
): Promise<ScopedPiecesActivityResult> {
  return recordScopedPiecesActivity(organizationId, ensembleId, pieceId, {
    activityType: "assignment_opened",
    resourceId: assignmentId,
    resourceType: "practice_assignment",
    target: "assignment",
  });
}

export async function recordScopedReferenceRecordingPlayedAction(
  organizationId: string,
  ensembleId: string,
  pieceId: string,
  recordingId: string,
): Promise<ScopedPiecesActivityResult> {
  return recordScopedPiecesActivity(organizationId, ensembleId, pieceId, {
    activityType: "reference_recording_played",
    resourceId: recordingId,
    resourceType: "audio_reference",
    target: "reference_recording",
  });
}

export async function recordScopedInteractiveScoreOpenedAction(
  organizationId: string,
  ensembleId: string,
  pieceId: string,
): Promise<ScopedPiecesActivityResult> {
  return recordScopedPiecesActivity(organizationId, ensembleId, pieceId, {
    activityType: "interactive_score_opened",
    resourceId: pieceId,
    resourceType: "interactive_score",
    target: "piece",
  });
}

export async function recordScopedSheetMusicOpenedAction(
  organizationId: string,
  ensembleId: string,
  pieceId: string,
  fileId: string,
): Promise<ScopedPiecesActivityResult> {
  return recordScopedPiecesActivity(organizationId, ensembleId, pieceId, {
    activityType: "sheet_music_opened",
    resourceId: fileId,
    resourceType: "sheet_music",
    target: "piece_file",
  });
}

type AuthenticatedSupabaseClient = Awaited<ReturnType<typeof createClient>>;

type ScopedPiecesBoundary = Readonly<{
  ensembleId: string;
  organizationId: string;
  supabase: AuthenticatedSupabaseClient;
  choirContext: ChoirContext;
}>;

type ScopedPiecesActivity = Readonly<
  | {
      activityType: "practice_piece_opened";
      resourceId: string;
      resourceType: "piece";
      target: "piece";
    }
  | {
      activityType: "interactive_score_opened";
      resourceId: string;
      resourceType: "interactive_score";
      target: "piece";
    }
  | {
      activityType: "assignment_opened";
      resourceId: string;
      resourceType: "practice_assignment";
      target: "assignment";
    }
  | {
      activityType: "reference_recording_played";
      resourceId: string;
      resourceType: "audio_reference";
      target: "reference_recording";
    }
  | {
      activityType: "sheet_music_opened";
      resourceId: string;
      resourceType: "sheet_music";
      target: "piece_file";
    }
>;

async function recordScopedPiecesActivity(
  submittedOrganizationId: string,
  submittedEnsembleId: string,
  submittedPieceId: string,
  activity: ScopedPiecesActivity,
): Promise<ScopedPiecesActivityResult> {
  assertWritesEnabled();

  const boundary = await resolveScopedPiecesBoundary(
    submittedOrganizationId,
    submittedEnsembleId,
    submittedPieceId,
    activity.resourceId,
  );
  if (!boundary) {
    return activityFailed;
  }

  const { ensembleId, supabase } = boundary;
  const piece = await resolveVisiblePiece(
    supabase,
    ensembleId,
    submittedPieceId,
  );

  if (!piece) {
    return activityFailed;
  }

  const targetIsAuthorized = await resolvePiecesActivityTarget(
    supabase,
    piece.id,
    activity,
  );
  if (!targetIsAuthorized) {
    return activityFailed;
  }

  const { error } = await supabase.rpc("record_meaningful_activity", {
    target_activity_type: activity.activityType,
    target_resource_type: activity.resourceType,
    target_resource_id: activity.resourceId,
  });

  if (error) {
    console.error("Failed to record scoped Pieces activity.", {
      activityType: activity.activityType,
      code: error.code,
      message: error.message,
    });
    return activityFailed;
  }

  return activitySucceeded;
}

async function resolveScopedPiecesBoundary(
  submittedOrganizationId: string,
  submittedEnsembleId: string,
  submittedPieceId: string,
  submittedResourceId: string,
): Promise<ScopedPiecesBoundary | null> {
  if (typeof submittedOrganizationId !== "string") {
    return null;
  }

  const parsedOrganizationId = parseOrganizationRouteId(
    submittedOrganizationId,
  );
  const parsedEnsembleId = parseEnsembleRouteId(submittedEnsembleId);
  if (
    !parsedOrganizationId.ok ||
    !parsedEnsembleId.ok ||
    typeof submittedPieceId !== "string" ||
    !canonicalUuidPattern.test(submittedPieceId) ||
    typeof submittedResourceId !== "string" ||
    !canonicalUuidPattern.test(submittedResourceId)
  ) {
    return null;
  }

  let routeContext: Awaited<ReturnType<typeof getEnsembleRouteContext>>;
  try {
    routeContext = await getEnsembleRouteContext(
      parsedOrganizationId.organizationId,
      parsedEnsembleId.ensembleId,
    );
  } catch (error) {
    if (error instanceof EnsembleRouteContextError) {
      return null;
    }
    throw error;
  }

  const choirContext = routeContext.organizationContext.choirContext;
  if (
    choirContext.organizationId !== parsedOrganizationId.organizationId ||
    routeContext.ensembleId !== parsedEnsembleId.ensembleId
  ) {
    return null;
  }

  const supabase = await createClient();
  const { data: claimsData, error: claimsError } =
    await supabase.auth.getClaims();

  if (
    claimsError ||
    !claimsData?.claims.sub ||
    claimsData.claims.sub !== choirContext.userId
  ) {
    return null;
  }

  return {
    ensembleId: parsedEnsembleId.ensembleId,
    organizationId: parsedOrganizationId.organizationId,
    supabase,
    choirContext,
  };
}

async function resolveVisiblePiece(
  supabase: AuthenticatedSupabaseClient,
  ensembleId: string,
  pieceId: string,
) {
  const { data: piece, error } = await supabase
    .from("pieces")
    .select("id, is_visible, status, ensemble_pieces!inner(ensemble_id, status)")
    .eq("id", pieceId)
    .eq("is_visible", true)
    .eq("ensemble_pieces.ensemble_id", ensembleId)
    .maybeSingle();

  if (
    error ||
    !piece ||
    piece.id !== pieceId ||
    piece.is_visible !== true ||
    !isMemberPieceAvailableInEnsemble(
      piece.status,
      (piece.ensemble_pieces ?? []).map((association) => association.status),
    )
  ) {
    return null;
  }

  return piece;
}

async function resolvePiecesActivityTarget(
  supabase: AuthenticatedSupabaseClient,
  pieceId: string,
  activity: ScopedPiecesActivity,
) {
  if (activity.target === "piece") {
    return activity.resourceId === pieceId;
  }

  if (activity.target === "assignment") {
    const { data: assignment, error } = await supabase
      .from("practice_assignments")
      .select(
        "id, piece_id, is_active",
      )
      .eq("piece_id", pieceId)
      .eq("id", activity.resourceId)
      .eq("is_active", true)
      .maybeSingle();

    return Boolean(
      !error &&
        assignment &&
        assignment.id === activity.resourceId &&
        assignment.piece_id === pieceId &&
        assignment.is_active === true,
    );
  }

  if (activity.target === "piece_file") {
    const { data: file, error } = await supabase
      .from("piece_files")
      .select(
        "id, piece_id, file_type, is_sheet_music",
      )
      .eq("piece_id", pieceId)
      .eq("id", activity.resourceId)
      .eq("is_sheet_music", true)
      .maybeSingle();

    return Boolean(
      !error &&
        file &&
        file.id === activity.resourceId &&
        file.piece_id === pieceId &&
        file.is_sheet_music === true &&
        ["pdf", "musicxml"].includes(file.file_type),
    );
  }

  const { data: recording, error } = await supabase
    .from("piece_reference_recordings")
    .select("id, piece_id, is_published, recording_type")
    .eq("piece_id", pieceId)
    .eq("id", activity.resourceId)
    .eq("is_published", true)
    .eq("recording_type", "audio")
    .maybeSingle();

  return Boolean(
    !error &&
      recording &&
      recording.id === activity.resourceId &&
      recording.piece_id === pieceId &&
      recording.is_published === true &&
      recording.recording_type === "audio",
  );
}
