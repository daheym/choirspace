import "server-only";

import { ORGANIZATION_SETTINGS_ID } from "@/lib/organization/constants";
import {
  learningResourceIsMusicXmlExercise,
  learningResourceSupportsPdf,
} from "@/lib/learning-resources";
import { createCorrelatedPrivateSignedUrlMap } from "@/lib/supabase/private-storage-read";
import type { OrganizationRouteContext } from "@/lib/access/organization-route-context";
import type { AdminRouteContext } from "@/lib/access/admin-route-context";
import { requireValidatedAdminReadContext } from "@/lib/admin/read-context";
import type { LearningResource } from "@/types/database";

export type LearningReadContext = Pick<
  OrganizationRouteContext,
  "organizationId" | "supabase" | "choirContext"
>;

export type LearningResourceDetail = Readonly<{
  resource: LearningResource;
  signedAudioUrl: string | null;
  signedMusicXmlUrl: string | null;
  signedPdfUrl: string | null;
}>;

export async function loadVisibleLearningResources(
  context: LearningReadContext,
  { strict = false }: { strict?: boolean } = {},
) {
  const { supabase } = context;
  const { data, error } = await supabase
    .from("learning_resources")
    .select("*")
    .eq("is_visible", true)
    .order("category", { ascending: true })
    .order("sort_order", { ascending: true })
    .order("title", { ascending: true })
    .order("id", { ascending: true });

  if (strict && error) throw error;
  return ((data ?? []) as LearningResource[]);
}

export async function loadVisibleLearningResourceDetail(
  context: LearningReadContext,
  resourceSlug: string,
): Promise<LearningResourceDetail | null> {
  return loadLearningResourceDetail(context, resourceSlug, false);
}

export async function loadAdminLearningResourceDetail(
  context: AdminRouteContext,
  resourceSlug: string,
): Promise<LearningResourceDetail | null> {
  requireValidatedAdminReadContext(context);
  return loadLearningResourceDetail(context, resourceSlug, true);
}

async function loadLearningResourceDetail(
  context: LearningReadContext,
  resourceSlug: string,
  includeHidden: boolean,
): Promise<LearningResourceDetail | null> {
  const { supabase } = context;
  let query = supabase
    .from("learning_resources")
    .select("*")
    .eq("slug", resourceSlug);

  if (!includeHidden) {
    query = query.eq("is_visible", true);
  }

  const { data } = await query.maybeSingle();
  const resource = data as LearningResource | null;

  if (!resource) {
    return null;
  }

  const isMusicXmlExercise = learningResourceIsMusicXmlExercise(
    resource.resource_type,
  );
  const targets = [
    learningResourceSupportsPdf(resource.resource_type)
      && resource.file_path
      ? {
          organizationId: ORGANIZATION_SETTINGS_ID,
          parentResourceId: null,
          persistedObjectName: resource.file_path,
          resourceId: resource.id,
          resourceKind: "learning_resource_pdf" as const,
        }
      : null,
    isMusicXmlExercise && resource.musicxml_file_path
      ? {
          organizationId: ORGANIZATION_SETTINGS_ID,
          parentResourceId: null,
          persistedObjectName: resource.musicxml_file_path,
          resourceId: resource.id,
          resourceKind: "learning_resource_musicxml" as const,
        }
      : null,
    isMusicXmlExercise && resource.audio_file_path
      ? {
          organizationId: ORGANIZATION_SETTINGS_ID,
          parentResourceId: null,
          persistedObjectName: resource.audio_file_path,
          resourceId: resource.id,
          resourceKind: "learning_resource_audio" as const,
        }
      : null,
  ].filter((target): target is NonNullable<typeof target> => target !== null);
  const signedUrlByPath = await createCorrelatedPrivateSignedUrlMap(
    context.supabase,
    context.choirContext,
    targets,
  );

  return Object.freeze({
    resource,
    signedAudioUrl: resource.audio_file_path
      ? signedUrlByPath.get(resource.audio_file_path) ?? null
      : null,
    signedMusicXmlUrl: resource.musicxml_file_path
      ? signedUrlByPath.get(resource.musicxml_file_path) ?? null
      : null,
    signedPdfUrl: resource.file_path
      ? signedUrlByPath.get(resource.file_path) ?? null
      : null,
  });
}
