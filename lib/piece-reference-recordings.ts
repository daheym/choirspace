import "server-only";

import { ORGANIZATION_SETTINGS_ID } from "@/lib/organization/constants";
import { createCorrelatedPrivateSignedUrlMap } from "@/lib/supabase/private-storage-read";
import type { createClient } from "@/lib/supabase/server";
import type { ChoirContext } from "@/lib/access/choir-context";
import type { PieceReferenceRecording } from "@/types/database";

type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>;

export type PieceReferenceRecordingWithUrl = PieceReferenceRecording & {
  signedUrl?: string | null;
};

export async function withPieceReferenceRecordingSignedUrls(
  supabase: SupabaseServerClient,
  recordings: PieceReferenceRecording[],
  choirContext: Pick<
    ChoirContext,
    "organizationId" | "role" | "status" | "guestAccessExpiresAt"
  >,
) {
  const storageRecordings = recordings.filter(
    (recording) => recording.storage_path !== null,
  );

  if (storageRecordings.length === 0) {
    return recordings;
  }

  const signedUrlByPath = await createCorrelatedPrivateSignedUrlMap(
    supabase,
    choirContext,
    storageRecordings.map((recording) => ({
      organizationId: ORGANIZATION_SETTINGS_ID,
      parentResourceId: recording.piece_id,
      persistedObjectName: recording.storage_path!,
      resourceId: recording.id,
      resourceKind: "piece_reference_recording" as const,
    })),
  );

  return recordings.map((recording) => ({
    ...recording,
    signedUrl: recording.storage_path
      ? signedUrlByPath.get(recording.storage_path) ?? null
      : null,
  }));
}
