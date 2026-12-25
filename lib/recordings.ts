import "server-only";

import { ORGANIZATION_SETTINGS_ID } from "@/lib/organization/constants";
import { createCorrelatedPrivateSignedUrlMap } from "@/lib/supabase/private-storage-read";
import type { createClient } from "@/lib/supabase/server";
import type { ChoirContext } from "@/lib/access/choir-context";
import type { OrganizationRouteContext } from "@/lib/access/organization-route-context";
import type { Recording } from "@/types/database";

type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>;

export const RECORDING_RELATIONS_SELECT =
  "*, projects(title, slug, is_published), pieces(title, slug, is_visible)";

export type RecordingWithRelations = Recording & {
  projects?: {
    title: string;
    slug: string;

    is_published: boolean;
  } | null;
  pieces?: {
    title: string;
    slug: string;

    is_visible: boolean | null;
  } | null;
};

export type RecordingWithUrl = RecordingWithRelations & {
  signedUrl?: string | null;
};

export type RecordingsReadContext = Pick<
  OrganizationRouteContext,
  "supabase" | "choirContext"
>;

export async function loadPublishedRecordings(
  context: RecordingsReadContext,
): Promise<RecordingWithUrl[]> {
  const { supabase, choirContext } = context;
  const { data } = await supabase
    .from("recordings")
    .select(RECORDING_RELATIONS_SELECT)
    .eq("projects.is_published", true)
    .eq("is_published", true)
    .order("recording_date", { ascending: false, nullsFirst: false })
    .order("title", { ascending: true })
    .order("created_at", { ascending: false })
    .order("id", { ascending: true });
  const authorizedRecordings = ((data ?? []) as RecordingWithRelations[])
    .filter(
      (recording) =>
        recording.projects &&
        recording.projects.is_published,
    );

  return withRecordingSignedUrls(
    supabase,
    authorizedRecordings,
    choirContext,
  );
}

export async function withRecordingSignedUrls(
  supabase: SupabaseServerClient,
  recordings: RecordingWithRelations[],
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
      parentResourceId: null,
      persistedObjectName: recording.storage_path!,
      resourceId: recording.id,
      resourceKind: "concert_recording" as const,
    })),
  );

  return recordings.map((recording) => ({
    ...recording,
    signedUrl: recording.storage_path
      ? signedUrlByPath.get(recording.storage_path) ?? null
      : null,
  }));
}
