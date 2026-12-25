import "server-only";

import { ORGANIZATION_SETTINGS_ID } from "@/lib/organization/constants";
import { createCorrelatedPrivateSignedUrlMap } from "@/lib/supabase/private-storage-read";
import type { createClient } from "@/lib/supabase/server";
import type { ChoirContext } from "@/lib/access/choir-context";
import type { PieceFile } from "@/types/database";

type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>;

type SignablePieceFile = Pick<
  PieceFile,
  "id" | "piece_id" | "storage_path"
>;

export async function withSignedUrls<TFile extends SignablePieceFile>(
  supabase: SupabaseServerClient,
  files: TFile[],
  choirContext: Pick<
    ChoirContext,
    "organizationId" | "role" | "status" | "guestAccessExpiresAt"
  >,
) {
  if (files.length === 0) {
    return [];
  }

  const signedUrlByPath = await createCorrelatedPrivateSignedUrlMap(
    supabase,
    choirContext,
    files.map((file) => ({
      organizationId: ORGANIZATION_SETTINGS_ID,
      parentResourceId: file.piece_id,
      persistedObjectName: file.storage_path,
      resourceId: file.id,
      resourceKind: "piece_file" as const,
    })),
  );

  return files.map((file) => ({
    ...file,
    signedUrl: signedUrlByPath.get(file.storage_path) ?? null,
  }));
}
