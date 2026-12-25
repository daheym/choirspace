"use client";

import { useCallback } from "react";
import { AudioPlayer } from "@/components/AudioPlayer";
import {
  MeaningfulActivityEffect,
  recordActivityWithOneOnlineRetry,
  type ActivityRecordResult,
  type MeaningfulActivity,
} from "@/components/MeaningfulActivityBehavior";
import {
  recordScopedInteractiveScoreOpenedAction,
  recordScopedPieceAssignmentOpenedAction,
  recordScopedPieceOpenedAction,
  recordScopedReferenceRecordingPlayedAction,
  recordScopedSheetMusicOpenedAction,
  type ScopedPiecesActivityResult,
} from "@/lib/actions/scoped-pieces";

type ScopedPieceVisitActivity = Readonly<
  | {
      activityType: "practice_piece_opened";
      resourceId: string;
      resourceType: "piece";
    }
  | {
      activityType: "assignment_opened";
      resourceId: string;
      resourceType: "practice_assignment";
    }
  | {
      activityType: "interactive_score_opened";
      resourceId: string;
      resourceType: "interactive_score";
    }
  | {
      activityType: "sheet_music_opened";
      resourceId: string;
      resourceType: "sheet_music";
    }
>;

export function ScopedPiecesActivityTracker({
  activity,
  ensembleId,
  organizationId,
  pieceId,
}: Readonly<{
  activity: ScopedPieceVisitActivity;
  ensembleId: string;
  organizationId: string;
  pieceId: string;
}>) {
  const recordActivity = useScopedPiecesActivityRecorder(
    organizationId,
    ensembleId,
    pieceId,
  );

  return (
    <MeaningfulActivityEffect
      activity={activity}
      recordActivity={recordActivity}
    />
  );
}

export function ScopedReferenceRecordingAudioPlayer({
  ensembleId,
  organizationId,
  pieceId,
  recordingId,
  src,
}: Readonly<{
  ensembleId: string;
  organizationId: string;
  pieceId: string;
  recordingId: string;
  src: string;
}>) {
  const recordActivity = useScopedPiecesActivityRecorder(
    organizationId,
    ensembleId,
    pieceId,
  );

  return (
    <AudioPlayer
      meaningfulActivity={{
        activityType: "reference_recording_played",
        resourceId: recordingId,
        resourceType: "audio_reference",
      }}
      recordActivity={recordActivity}
      src={src}
    />
  );
}

function useScopedPiecesActivityRecorder(
  organizationId: string,
  ensembleId: string,
  pieceId: string,
) {
  return useCallback(
    async (activity: MeaningfulActivity): Promise<ActivityRecordResult> => {
      const invoke = toScopedPiecesActivityInvocation(
        organizationId,
        ensembleId,
        pieceId,
        activity,
      );
      if (!invoke) {
        return { error: "Invalid scoped Pieces activity." };
      }

      return recordActivityWithOneOnlineRetry(
        invoke,
        "Pieces activity could not be recorded.",
      );
    },
    [ensembleId, organizationId, pieceId],
  );
}

type ScopedPiecesActivityInvocation = () => Promise<ScopedPiecesActivityResult>;

function toScopedPiecesActivityInvocation(
  organizationId: string,
  ensembleId: string,
  pieceId: string,
  activity: MeaningfulActivity,
): ScopedPiecesActivityInvocation | null {
  if (
    activity.activityType === "practice_piece_opened" &&
    activity.resourceType === "piece" &&
    activity.resourceId === pieceId
  ) {
    return () =>
      recordScopedPieceOpenedAction(organizationId, ensembleId, pieceId);
  }

  if (
    activity.activityType === "interactive_score_opened" &&
    activity.resourceType === "interactive_score" &&
    activity.resourceId === pieceId
  ) {
    return () =>
      recordScopedInteractiveScoreOpenedAction(
        organizationId,
        ensembleId,
        pieceId,
      );
  }

  if (
    activity.activityType === "sheet_music_opened" &&
    activity.resourceType === "sheet_music" &&
    activity.resourceId
  ) {
    const fileId = activity.resourceId;
    return () =>
      recordScopedSheetMusicOpenedAction(
        organizationId,
        ensembleId,
        pieceId,
        fileId,
      );
  }

  if (
    activity.activityType === "assignment_opened" &&
    activity.resourceType === "practice_assignment" &&
    activity.resourceId
  ) {
    const assignmentId = activity.resourceId;
    return () =>
      recordScopedPieceAssignmentOpenedAction(
        organizationId,
        ensembleId,
        pieceId,
        assignmentId,
      );
  }

  if (
    activity.activityType === "reference_recording_played" &&
    activity.resourceType === "audio_reference" &&
    activity.resourceId
  ) {
    const recordingId = activity.resourceId;
    return () =>
      recordScopedReferenceRecordingPlayedAction(
        organizationId,
        ensembleId,
        pieceId,
        recordingId,
      );
  }

  return null;
}
