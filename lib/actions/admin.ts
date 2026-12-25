"use server";
import { emptyTaskRange, parsePracticeTaskRange, taskRangePayload, type PracticeTaskRange } from "@/lib/practice/task";

import { revalidatePath as nextRevalidatePath } from "next/cache";
import { redirect as nextRedirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import {
  adminFeedbackUrl,
  adminLifecycleFeedbackKey,
} from "@/lib/admin-feedback";
import {
  requireAdminMutationContext as requireAdmin,
  requireEnsembleAdminMutationContext as requireEnsembleAdmin,
  resolveAdminMutationPath,
} from "@/lib/actions/admin-mutation-context";
import { hasCalendarPeriodEnded } from "@/lib/calendar-period";
import { localDateTimeToIso, slugify } from "@/lib/format";
import {
  canManuallyApproveMembership,
  ensembleAssignmentsRpcPayload,
  parseEnsembleAssignments,
  type EnsembleAssignmentInput,
} from "@/lib/member-onboarding";
import {
  learningResourceHasYouTube,
  learningResourceIsMusicXmlExercise,
  learningResourceRequiresYouTube,
  learningResourceSupportsPdf,
} from "@/lib/learning-resources";
import { nextManualPosition } from "@/lib/ordering";
import { isPieceCategory, isPieceStatus } from "@/lib/pieces";
import {
  eligibleArchivePracticeSectionIds,
  isRehearsalType,
} from "@/lib/rehearsals";
import {
  loadRehearsalAttendanceModel,
  prepareRehearsalAttendanceRows,
} from "@/lib/rehearsal-attendance-server";
import { SUPABASE_BUCKET } from "@/lib/supabase/config";
import { classifyPrivateStorageKey } from "@/lib/supabase/private-storage-key";
import { membershipLifecycleMessageKey } from "@/lib/access/membership-lifecycle-errors";
import {
  isAudienceScope,
  validateVoiceAudience,
} from "@/lib/voice-groups";
import { extractYouTubeVideoId } from "@/lib/youtube";
import { analyzeAndPersistMusicXmlPieceFile } from "@/lib/musicxml-playback/server-analysis";
import type { AudienceScope, Json, RehearsalType } from "@/types/database";

type AdminSupabase = Awaited<ReturnType<typeof requireAdmin>>["supabase"];

const revalidatePath: typeof nextRevalidatePath = (path, type) =>
  nextRevalidatePath(resolveAdminMutationPath(path), type);
const redirect: typeof nextRedirect = (path, type) =>
  nextRedirect(resolveAdminMutationPath(path), type);

async function localizedLifecycleFailure(error: unknown) {
  const messageKey = membershipLifecycleMessageKey(error);
  if (!messageKey) return null;

  const t = await getTranslations("admin.memberOnboarding.messages");
  return t(messageKey);
}

const allowedMemberRoles = new Set(["member", "guest", "admin"]);
const allowedMemberTransitions = new Set([
  "reject",
  "withdraw",
  "deactivate",
  "reactivate",
  "block",
  "unblock",
]);
const allowedLearningResourceTypes = new Set([
  "pdf",
  "youtube",
  "pdf_youtube",
  "external_link",
  "article",
  "exercise",
  "musicxml_exercise",
]);
const allowedMusicXmlRenderers = new Set(["osmd", "alphatab"]);
const allowedWarmupDirections = new Set(["up", "down"]);
const allowedPieceFileTypes = new Set(["pdf", "audio", "musicxml", "text", "other"]);
const allowedPieceReferenceRecordingTypes = new Set([
  "audio",
  "youtube",
  "external_link",
]);
const minMusicXmlTempoBpm = 40;
const maxMusicXmlTempoBpm = 200;
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

type ManagedStorageKind =
  | "piece_file"
  | "piece_reference_recording"
  | "learning_resource_pdf"
  | "learning_resource_musicxml"
  | "learning_resource_audio";

type ManagedUpload = Readonly<{
  objectName: string;
  reservationToken: string;
  resourceKind: ManagedStorageKind;
}>;

type PieceUpload = ManagedUpload & Readonly<{
  objectId: string;
  resourceId: string;
  resourceKind: "piece_file" | "piece_reference_recording";
}>;

type LearningResourceUpload = ManagedUpload & Readonly<{
  objectId: string;
  resourceId: string;
  resourceKind:
    | "learning_resource_pdf"
    | "learning_resource_musicxml"
    | "learning_resource_audio";
}>;

function nullableText(formData: FormData, name: string) {
  const value = String(formData.get(name) ?? "").trim();
  return value || null;
}

function numberValue(formData: FormData, name: string) {
  const value = Number(formData.get(name) ?? 0);
  return Number.isFinite(value) ? value : 0;
}

async function nextLearningResourcePosition(
  supabase: AdminSupabase,
  category: string,
) {
  const { data, error } = await supabase
    .from("learning_resources")
    .select("sort_order")
    .eq("category", category)
    .order("sort_order", { ascending: false, nullsFirst: false })
    .order("id", { ascending: true })
    .limit(1);

  if (error) {
    throw new Error(error.message);
  }

  return nextManualPosition(data ?? []);
}

async function nextPieceFilePosition(
  supabase: AdminSupabase,
  pieceId: string,
  fileType: string,
) {
  const { data, error } = await supabase
    .from("piece_files")
    .select("sort_order")
    .eq("piece_id", pieceId)
    .eq("file_type", fileType)
    .order("sort_order", { ascending: false, nullsFirst: false })
    .order("id", { ascending: true })
    .limit(1);

  if (error) {
    throw new Error(error.message);
  }

  return nextManualPosition(data ?? []);
}

async function nextReferenceRecordingPosition(
  supabase: AdminSupabase,
  pieceId: string,
) {
  const { data, error } = await supabase
    .from("piece_reference_recordings")
    .select("sort_order")
    .eq("piece_id", pieceId)
    .order("sort_order", { ascending: false, nullsFirst: false })
    .order("id", { ascending: true })
    .limit(1);

  if (error) {
    throw new Error(error.message);
  }

  return nextManualPosition(data ?? []);
}

function musicXmlPlaybackTempoSettings(formData: FormData) {
  const defaultTempo = numberValue(formData, "musicxml_default_tempo_bpm") || 100;
  const minTempo = numberValue(formData, "musicxml_min_tempo_bpm") || minMusicXmlTempoBpm;
  const maxTempo = numberValue(formData, "musicxml_max_tempo_bpm") || maxMusicXmlTempoBpm;

  if (
    defaultTempo < minMusicXmlTempoBpm ||
    defaultTempo > maxMusicXmlTempoBpm ||
    minTempo < minMusicXmlTempoBpm ||
    minTempo > maxMusicXmlTempoBpm ||
    maxTempo < minMusicXmlTempoBpm ||
    maxTempo > maxMusicXmlTempoBpm
  ) {
    throw new Error("MusicXML playback tempo values must be between 40 and 200 BPM.");
  }

  if (minTempo > maxTempo) {
    throw new Error("MusicXML playback minimum tempo cannot be higher than maximum tempo.");
  }

  if (defaultTempo < minTempo || defaultTempo > maxTempo) {
    throw new Error("MusicXML playback initial tempo must be within the low and high limits.");
  }

  return {
    musicxml_default_tempo_bpm: defaultTempo,
    musicxml_min_tempo_bpm: minTempo,
    musicxml_max_tempo_bpm: maxTempo,
  };
}

function optionalNumber(formData: FormData, name: string) {
  const rawValue = String(formData.get(name) ?? "").trim();
  if (!rawValue) {
    return null;
  }

  const value = Number(rawValue);
  return Number.isFinite(value) ? value : null;
}

function optionalHalfMeasure(formData: FormData, name: string) {
  const rawValue = String(formData.get(name) ?? "").trim();
  if (!rawValue) {
    return null;
  }

  const value = Number(rawValue);
  if (!Number.isFinite(value) || value <= 0 || !Number.isInteger(value * 2)) {
    throw new Error("Bar values must be whole bars or half bars such as 4.5.");
  }

  return value;
}

function optionalUuid(formData: FormData, name: string) {
  const value = String(formData.get(name) ?? "").trim();
  if (value && !uuidPattern.test(value)) {
    throw new Error("The selected item is invalid.");
  }
  return value || null;
}

function requiredUuid(formData: FormData, name: string) {
  const value = String(formData.get(name) ?? "").trim();
  if (!uuidPattern.test(value)) {
    throw new Error("The selected item is invalid.");
  }
  return value;
}

function optionalDateTime(formData: FormData, name: string) {
  const value = String(formData.get(name) ?? "").trim();
  return value ? localDateTimeToIso(value) : null;
}

function rehearsalType(formData: FormData) {
  const value = String(formData.get("type") ?? "regular").trim();

  if (!isRehearsalType(value)) {
    throw new Error("Please choose a valid rehearsal type.");
  }

  return value;
}

function pieceCategory(formData: FormData) {
  const category = String(formData.get("category") ?? "Popular Songs").trim();

  if (!isPieceCategory(category)) {
    throw new Error("Please choose a valid piece category.");
  }

  return category;
}

function pieceStatus(formData: FormData) {
  const status = String(formData.get("status") ?? "in_progress").trim();

  if (!isPieceStatus(status)) {
    throw new Error("Please choose a valid piece status.");
  }

  return status;
}

function selectedProjectIds(formData: FormData) {
  return Array.from(
    new Set(
      formData
        .getAll("project_ids")
        .map(String)
        .map((value) => value.trim())
        .filter(Boolean),
    ),
  );
}

function selectedIds(formData: FormData, name: string) {
  return Array.from(
    new Set(
      formData
        .getAll(name)
        .map(String)
        .map((value) => value.trim())
        .filter(Boolean),
    ),
  );
}

function selectedEnsembleIds(formData: FormData) {
  return selectedIds(formData, "ensemble_ids");
}

async function validateActiveEnsembleIds(
  supabase: AdminSupabase,
  ensembleIds: string[],
) {
  if (ensembleIds.length === 0) return;

  const { data, error } = await supabase
    .from("ensembles")
    .select("id")
    .eq("status", "active")
    .in("id", ensembleIds);

  if (error || data?.length !== ensembleIds.length) {
    throw new Error("A selected ensemble is not active in this organization.");
  }
}

async function syncPieceEnsembles(
  supabase: AdminSupabase,
  pieceId: string,
  ensembleIds: string[],
) {
  await validateActiveEnsembleIds(supabase, ensembleIds);

  const { data: current, error: currentError } = await supabase
    .from("ensemble_pieces")
    .select("ensemble_id, status")
    .eq("piece_id", pieceId);

  if (currentError) throw new Error(currentError.message);

  const selected = new Set(ensembleIds);
  const active = new Set(
    (current ?? [])
      .filter((association) => association.status === "active")
      .map((association) => association.ensemble_id),
  );

  for (const ensembleId of ensembleIds) {
    const { error } = await supabase.rpc("associate_piece_with_ensemble", {
      target_ensemble_id: ensembleId,
      target_piece_id: pieceId,
    });
    if (error) throw new Error(error.message);
  }

  for (const ensembleId of active) {
    if (selected.has(ensembleId)) continue;
    const { error } = await supabase.rpc("archive_ensemble_piece", {
      target_ensemble_id: ensembleId,
      target_piece_id: pieceId,
    });
    if (error) throw new Error(error.message);
  }
}

async function voiceAudience(
  formData: FormData,
  rehearsalTypeValue?: RehearsalType,
  fieldNames: Readonly<{
    audienceScope: string;
    voiceGroupIds: string;
  }> = {
    audienceScope: "audience_scope",
    voiceGroupIds: "voice_group_ids",
  },
) {
  const t = await getTranslations("voiceGroups.validation");
  const rawScope = String(
    formData.get(fieldNames.audienceScope) ?? "all",
  ).trim();

  if (!isAudienceScope(rawScope)) {
    throw new Error(t("invalidAudience"));
  }

  const result = validateVoiceAudience({
    audienceScope: rawScope,
    rehearsalType: rehearsalTypeValue,
    voiceGroupIds: selectedIds(formData, fieldNames.voiceGroupIds),
  });

  if ("error" in result) {
    throw new Error(
      result.error === "sectional_requires_selected"
        ? t("sectionalRequiresSelected")
        : t("chooseOne"),
    );
  }

  return result;
}

async function activePieceEnsembleIds(
  supabase: AdminSupabase,
  pieceId: string,
) {
  const { data, error } = await supabase
    .from("ensemble_pieces")
    .select("ensemble_id")
    .eq("piece_id", pieceId)
    .eq("status", "active")
    .order("sort_order", { ascending: true })
    .order("ensemble_id", { ascending: true });

  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => row.ensemble_id);
}

async function setCanonicalPieceFileAudience(
  supabase: AdminSupabase,
  ensembleId: string,
  pieceId: string,
  fileId: string,
  audienceScope: AudienceScope,
  selectedVoiceGroupIds: string[],
) {
  const { error } = await supabase.rpc("set_ensemble_piece_file_audience", {
    target_ensemble_id: ensembleId,
    target_piece_id: pieceId,
    target_piece_file_id: fileId,
    target_audience_scope: audienceScope,
    target_voice_group_ids: selectedVoiceGroupIds,
  });
  if (error) throw new Error(error.message);
}

async function syncPieceProjects(
  supabase: AdminSupabase,
  pieceId: string,
  projectIds: string[],
) {
  const { data: currentLinks, error: currentLinksError } = await supabase
    .from("project_pieces")
    .select("project_id")
    .eq("piece_id", pieceId);

  if (currentLinksError) {
    throw new Error(currentLinksError.message);
  }

  const selectedProjectIdSet = new Set(projectIds);
  const currentProjectIds = new Set((currentLinks ?? []).map((link) => link.project_id));
  const projectIdsToRemove = Array.from(currentProjectIds).filter(
    (projectId) => !selectedProjectIdSet.has(projectId),
  );
  const projectIdsToAdd = projectIds.filter((projectId) => !currentProjectIds.has(projectId));

  if (projectIdsToRemove.length > 0) {
    const { error: deleteLinksError } = await supabase
      .from("project_pieces")
      .delete()
      .eq("piece_id", pieceId)
      .in("project_id", projectIdsToRemove);

    if (deleteLinksError) {
      throw new Error(deleteLinksError.message);
    }
  }

  if (projectIdsToAdd.length === 0) {
    return Array.from(new Set([...projectIds, ...projectIdsToRemove]));
  }

  const { data: projectProgramRows, error: projectProgramError } = await supabase
    .from("project_pieces")
    .select("project_id, sort_order")
    .in("project_id", projectIdsToAdd);

  if (projectProgramError) {
    throw new Error(projectProgramError.message);
  }

  const nextSortOrderByProjectId = new Map(
    projectIdsToAdd.map((projectId) => [projectId, 10]),
  );

  for (const row of projectProgramRows ?? []) {
    const currentNextSortOrder = nextSortOrderByProjectId.get(row.project_id) ?? 0;
    const rowNextSortOrder = (row.sort_order ?? 0) + 10;
    nextSortOrderByProjectId.set(
      row.project_id,
      Math.max(currentNextSortOrder, rowNextSortOrder),
    );
  }

  const { error: insertLinksError } = await supabase.from("project_pieces").insert(
    projectIdsToAdd.map((projectId) => ({
      project_id: projectId,
      piece_id: pieceId,
      sort_order: nextSortOrderByProjectId.get(projectId) ?? 10,
    })),
  );

  if (insertLinksError) {
    throw new Error(insertLinksError.message);
  }

  return Array.from(new Set([...projectIds, ...projectIdsToRemove]));
}

async function revalidateProjectPages(
  supabase: AdminSupabase,
  projectIds: string[],
) {
  await validateProjectIds(supabase, projectIds);

  if (projectIds.length === 0) {
    return;
  }

  const { data: projects } = await supabase
    .from("projects")
    .select("id, slug")
    .in("id", projectIds);

  for (const project of projects ?? []) {
    revalidatePath("/concerts");
    revalidatePath("/concerts/archive");
    revalidatePath(`admin:/projects/${project.id}`);
  }
}

function uploadedPieceStorage(
  formData: FormData,
  pathField: string,
  reservationTokenField: string,
  resourceIdField: string,
  organizationId: string,
  pieceId: string,
  resourceKind: "piece_file" | "piece_reference_recording",
): PieceUpload | null {
  const objectName = nullableText(formData, pathField);
  if (!objectName) return null;

  const resourceId = nullableText(formData, resourceIdField);
  const classified = classifyPrivateStorageKey(
    SUPABASE_BUCKET,
    objectName,
    resourceKind,
  );

  if (
    !resourceId
    || !uuidPattern.test(resourceId)
    || classified.namespace !== "managed"
    || classified.organizationId !== organizationId
    || classified.parentResourceId !== pieceId
    || classified.resourceId !== resourceId
  ) {
    throw new Error("The uploaded file path is invalid.");
  }

  return {
    objectId: classified.objectId,
    objectName,
    reservationToken: requiredReservationToken(formData, reservationTokenField),
    resourceId,
    resourceKind,
  };
}

function uploadedLearningResourceStorage(
  formData: FormData,
  pathField: string,
  reservationTokenField: string,
  organizationId: string,
  resourceId: string | null,
  resourceKind: LearningResourceUpload["resourceKind"],
): LearningResourceUpload | null {
  const objectName = nullableText(formData, pathField);
  if (!objectName) return null;

  const classified = classifyPrivateStorageKey(
    SUPABASE_BUCKET,
    objectName,
    resourceKind,
  );
  if (
    !resourceId
    || !uuidPattern.test(resourceId)
    || classified.namespace !== "managed"
    || classified.organizationId !== organizationId
    || classified.resourceId !== resourceId
  ) {
    throw new Error("The uploaded file path is invalid.");
  }

  return {
    objectId: classified.objectId,
    objectName,
    reservationToken: requiredReservationToken(
      formData,
      reservationTokenField,
    ),
    resourceId,
    resourceKind,
  };
}

function learningResourcePayload(
  formData: FormData,
  existingPaths: {
    pdf: string | null;
    musicXml: string | null;
    audio: string | null;
  },
  uploadedPaths: {
    pdf: string | null;
    musicXml: string | null;
    audio: string | null;
  },
) {
  const title = String(formData.get("title") ?? "").trim();
  const slug = slugify(String(formData.get("slug") || title));
  const resourceType = String(formData.get("resource_type") ?? "pdf");
  const musicXmlRenderer = String(formData.get("musicxml_renderer") ?? "osmd");
  const externalUrl = nullableText(formData, "external_url");
  const pdfPath = uploadedPaths.pdf ?? existingPaths.pdf;
  const musicXmlPath = uploadedPaths.musicXml ?? existingPaths.musicXml;
  const audioPath = uploadedPaths.audio ?? existingPaths.audio;
  const minTransposeSemitones = numberValue(formData, "min_transpose_semitones");
  const maxTransposeSemitones = numberValue(formData, "max_transpose_semitones");
  const defaultTransposeSemitones = numberValue(formData, "default_transpose_semitones");
  const defaultTempoBpm = numberValue(formData, "default_tempo_bpm") || 100;
  const defaultWarmupDirection = String(
    formData.get("default_warmup_direction") ?? "up",
  );

  if (!title) {
    throw new Error("Title is required.");
  }

  if (!allowedLearningResourceTypes.has(resourceType)) {
    throw new Error("Please choose a valid learning resource type.");
  }

  if (!allowedMusicXmlRenderers.has(musicXmlRenderer)) {
    throw new Error("Please choose a valid MusicXML renderer.");
  }

  if (defaultTempoBpm < minMusicXmlTempoBpm || defaultTempoBpm > maxMusicXmlTempoBpm) {
    throw new Error("MusicXML playback tempo must be between 40 and 200 BPM.");
  }

  if (!allowedWarmupDirections.has(defaultWarmupDirection)) {
    throw new Error("Please choose a valid automatic warmup direction.");
  }

  if (minTransposeSemitones > defaultTransposeSemitones ||
      defaultTransposeSemitones > maxTransposeSemitones) {
    throw new Error("The default transposition must stay inside the allowed range.");
  }

  return {
    title,
    slug,
    category: String(formData.get("category") ?? "Choir Practice").trim(),
    description: nullableText(formData, "description"),
    resource_type: resourceType,
    file_path: learningResourceSupportsPdf(resourceType) ? pdfPath : null,
    musicxml_file_path: learningResourceIsMusicXmlExercise(resourceType)
      ? musicXmlPath
      : null,
    audio_file_path: learningResourceIsMusicXmlExercise(resourceType)
      ? audioPath
      : null,
    musicxml_renderer: musicXmlRenderer,
    default_tempo_bpm: defaultTempoBpm,
    default_warmup_direction: defaultWarmupDirection,
    allow_transposition: formData.get("allow_transposition") === "on",
    min_transpose_semitones: minTransposeSemitones,
    max_transpose_semitones: maxTransposeSemitones,
    default_transpose_semitones: defaultTransposeSemitones,
    allow_looping: formData.get("allow_looping") === "on",
    external_url: externalUrl,
    youtube_video_id:
      learningResourceHasYouTube(resourceType) ? extractYouTubeVideoId(externalUrl) : null,
    difficulty: String(formData.get("difficulty") ?? "beginner").trim() || "beginner",
    estimated_minutes: optionalNumber(formData, "estimated_minutes"),
    is_first_step: formData.get("is_first_step") === "on",
    is_visible: formData.get("is_visible") === "on",
  };
}

export async function updateMemberStatus(
  membershipId: string,
  transition:
    | "reject"
    | "withdraw"
    | "deactivate"
    | "reactivate"
    | "block"
    | "unblock",
  reason?: string | null,
) {
  const { supabase, choirContext } = await requireAdmin(
    "membership_administration",
  );

  if (!uuidPattern.test(membershipId)) {
    throw new Error("The selected item is invalid.");
  }

  if (!allowedMemberTransitions.has(transition)) {
    throw new Error("Please choose a valid member transition.");
  }

  const target = await requireExactMembership(
    supabase,
    membershipId,
  );
  if (target.role === "owner") {
    throw new Error("last_owner_requires_transfer");
  }
  if (target.user_id === choirContext.userId) {
    throw new Error("The requested member change is not authorized.");
  }

  const { error } = await supabase.rpc("update_member_status", {
    target_membership_id: membershipId,
    target_transition: transition,
    target_reason: reason ?? null,
  });

  if (error) {
    throw new Error(
      (await localizedLifecycleFailure(error)) ??
        "The member status could not be updated.",
    );
  }

  revalidatePath("/");
  revalidatePath("admin:");
  revalidatePath("admin:/members");
  revalidatePath("/practice");
  revalidatePath("/pieces");
  revalidatePath("/rehearsals");
}

function memberRolePayload(formData: FormData) {
  const role = String(formData.get("role") ?? "member").trim();

  if (!allowedMemberRoles.has(role)) {
    throw new Error("Please choose a valid role.");
  }

  const guestAccessExpiresAt =
    role === "guest" ? optionalDateTime(formData, "guest_access_expires_at") : null;
  if (
    guestAccessExpiresAt &&
    (!Number.isFinite(Date.parse(guestAccessExpiresAt)) ||
      Date.parse(guestAccessExpiresAt) <= Date.now())
  ) {
    throw new Error("Please choose a future guest expiry date.");
  }

  return {
    role,
    guestCanViewSheetMusic:
      role === "guest" && formData.get("guest_can_view_sheet_music") === "on",
    guestAccessExpiresAt,
  };
}

export async function setMemberRole(
  membershipId: string,
  role: string,
  guestCanViewSheetMusic = false,
  guestAccessExpiresAt: string | null = null,
  ensembleAssignments?: readonly EnsembleAssignmentInput[],
) {
  const { supabase, choirContext } = await requireAdmin(
    "role_administration",
  );

  if (!uuidPattern.test(membershipId)) {
    throw new Error("The selected item is invalid.");
  }

  if (!allowedMemberRoles.has(role)) {
    throw new Error("Please choose a valid role.");
  }
  if (
    role === "guest" &&
    guestAccessExpiresAt &&
    (!Number.isFinite(Date.parse(guestAccessExpiresAt)) ||
      Date.parse(guestAccessExpiresAt) <= Date.now())
  ) {
    throw new Error("Please choose a future guest expiry date.");
  }

  const target = await requireExactMembership(
    supabase,
    membershipId,
  );
  if (
    target.status !== "active" ||
    target.role === "owner" ||
    target.user_id === choirContext.userId
  ) {
    throw new Error("The requested member change is not authorized.");
  }

  let resolvedAssignments = ensembleAssignments;
  if (!resolvedAssignments) {
    const { data, error } = await supabase
      .from("ensemble_memberships")
      .select("ensemble_id, voice_group_id")
      .eq("organization_membership_id", membershipId);
    if (error) throw new Error("The member assignments could not be loaded.");
    resolvedAssignments = (data ?? []).map((assignment) => ({
      ensembleId: assignment.ensemble_id,
      voiceGroupId: assignment.voice_group_id,
    }));
  }

  const { error } = await supabase.rpc("update_member_ensemble_participation", {
    target_membership_id: membershipId,
    target_role: role as "member" | "guest" | "admin",
    target_ensemble_assignments: ensembleAssignmentsRpcPayload(
      resolvedAssignments,
    ),
    target_guest_can_view_sheet_music: role === "guest" ? guestCanViewSheetMusic : false,
    target_guest_access_expires_at: role === "guest" ? guestAccessExpiresAt : null,
  });

  if (error) {
    throw new Error(
      (await localizedLifecycleFailure(error)) ??
        "The member role could not be updated.",
    );
  }

  revalidatePath("/");
  revalidatePath("admin:");
  revalidatePath("admin:/members");
  revalidatePath("owner:");
  revalidatePath("owner:/members");
  revalidatePath("/concerts");
  revalidatePath("/practice");
  revalidatePath("/pieces");
  revalidatePath("/rehearsals");
}

export async function deactivateMember(membershipId: string, reason?: string | null) {
  await updateMemberStatus(membershipId, "deactivate", reason);
}

/**
 * Permanently remove a membership and personal details, close invitations
 * and revoke access in one transaction. Auth cleanup runs separately after
 * the worker checks all remaining references. Use deactivateMember for
 * reversible suspensions.
 */
export async function removeMember(membershipId: string) {
  const { supabase, choirContext } = await requireAdmin(
    "membership_administration",
  );

  if (!uuidPattern.test(membershipId)) {
    throw new Error("The selected item is invalid.");
  }

  const target = await requireExactMembership(
    supabase,
    membershipId,
  );
  if (target.role === "owner") {
    throw new Error("last_owner_requires_transfer");
  }
  if (target.user_id === choirContext.userId) {
    throw new Error("The requested member change is not authorized.");
  }

  const { error } = await supabase.rpc("remove_organization_member", {
    target_membership_id: membershipId,
  });

  if (error) {
    // An ambiguous invitation state fails closed inside the transaction rather
    // than cancelling an arbitrary invitation, and reads as its own message.
    throw new Error(
      (await localizedLifecycleFailure(error)) ??
        "The member could not be removed.",
    );
  }

  revalidatePath("/");
  revalidatePath("admin:");
  revalidatePath("admin:/members");
  revalidatePath("owner:");
  revalidatePath("owner:/members");
  revalidatePath("/practice");
  revalidatePath("/pieces");
  revalidatePath("/rehearsals");
}

async function validateProjectIds(
  supabase: AdminSupabase,
  projectIds: string[],
) {
  if (projectIds.length === 0) return;
  const { data: projects, error } = await supabase
    .from("projects")
    .select("id")
    .in("id", projectIds);
  if (error || projects?.length !== projectIds.length) {
    throw new Error("A selected concert was not found in this organization.");
  }
}

function requiredReservationToken(formData: FormData, name: string) {
  const token = nullableText(formData, name);
  if (!token) {
    throw new Error("The Storage reservation token is missing.");
  }
  return token;
}

async function finalizeChoirUpload(
  supabase: AdminSupabase,
  upload: ManagedUpload,
  resourceId: string,
) {
  const { error } = await supabase.rpc("finalize_storage_object_upload", {
    target_bucket_id: SUPABASE_BUCKET,
    target_object_name: upload.objectName,
    target_resource_kind: upload.resourceKind,
    target_resource_id: resourceId,
    target_reservation_token: upload.reservationToken,
  });

  if (error) {
    throw new Error(`The managed file could not be prepared or finalized: ${error.message}`);
  }
}

async function removeAndCloseChoirBinding(
  supabase: AdminSupabase,
  objectName: string,
  reservationToken?: string,
) {
  let cleanupIdentity: {
    cleanupToken: string;
    cleanupGeneration: number;
  } | null = null;

  if (reservationToken) {
    const { error: cleanupError } = await supabase.rpc(
      "begin_storage_object_upload_cleanup",
      {
        target_bucket_id: SUPABASE_BUCKET,
        target_object_name: objectName,
        target_reservation_token: reservationToken,
      },
    );
    if (cleanupError) {
      throw new Error(`The Storage upload is not safe to clean up: ${cleanupError.message}`);
    }
  } else {
    const { data, error: cleanupError } = await supabase.rpc(
      "begin_storage_object_cleanup",
      {
        target_bucket_id: SUPABASE_BUCKET,
        target_object_name: objectName,
      },
    );
    if (cleanupError || !isCleanupIdentity(data)) {
      throw new Error(
        `The Storage object is not ready for exact cleanup: ${cleanupError?.message ?? "invalid cleanup identity"}`,
      );
    }
    cleanupIdentity = data;
  }

  const { error: removeError } = await supabase.storage
    .from(SUPABASE_BUCKET)
    .remove([objectName]);
  if (removeError) {
    throw new Error(`The Storage object could not be removed: ${removeError.message}`);
  }

  if (reservationToken) {
    const { error: releaseError } = await supabase.rpc(
      "release_storage_object_upload",
      {
        target_bucket_id: SUPABASE_BUCKET,
        target_object_name: objectName,
        target_reservation_token: reservationToken,
      },
    );
    if (releaseError) {
      throw new Error(`The Storage upload binding could not be released: ${releaseError.message}`);
    }
    return;
  }

  if (!cleanupIdentity) {
    throw new Error("The Storage cleanup identity is missing.");
  }
  const { error: retireError } = await supabase.rpc(
    "retire_storage_object_binding",
    {
      target_bucket_id: SUPABASE_BUCKET,
      target_object_name: objectName,
      target_cleanup_token: cleanupIdentity.cleanupToken,
      target_cleanup_generation: cleanupIdentity.cleanupGeneration,
    },
  );
  if (retireError) {
    throw new Error(`The Storage binding could not be closed: ${retireError.message}`);
  }
}

function isCleanupIdentity(value: unknown): value is {
  cleanupToken: string;
  cleanupGeneration: number;
} {
  return Boolean(
    value
    && typeof value === "object"
    && "cleanupToken" in value
    && typeof value.cleanupToken === "string"
    && "cleanupGeneration" in value
    && typeof value.cleanupGeneration === "number",
  );
}

export async function rejectMember(membershipId: string, reason?: string | null) {
  await updateMemberStatus(membershipId, "reject", reason);
}

export async function reactivateMember(membershipId: string) {
  await updateMemberStatus(membershipId, "reactivate");
}

export async function approveMemberAction(formData: FormData) {
  const id = requiredUuid(formData, "id");
  const displayName = String(formData.get("display_name") ?? "").trim();
  const ensembleAssignments = requiredEnsembleAssignments(formData);
  const { guestAccessExpiresAt, guestCanViewSheetMusic, role } =
    memberRolePayload(formData);

  if (displayName.length > 120) {
    const t = await getTranslations("admin.memberOnboarding.messages");
    throw new Error(t("display_name_too_long"));
  }

  const { supabase } = await requireAdmin(
    "membership_administration",
  );
  const target = await requireExactMembership(
    supabase,
    id,
  );
  if (
    !canManuallyApproveMembership({
      onboardingMethod: target.onboarding_method,
      role: target.role,
      status: target.status,
    })
  ) {
    throw new Error("The requested member change is not available.");
  }
  const { error } = await supabase.rpc("approve_member_with_ensemble_assignments", {
    target_membership_id: id,
    target_role: role as "member" | "guest" | "admin",
    target_ensemble_assignments: ensembleAssignmentsRpcPayload(
      ensembleAssignments,
    ),
    target_guest_can_view_sheet_music: guestCanViewSheetMusic,
    target_guest_access_expires_at: guestAccessExpiresAt,
    target_display_name: displayName || null,
  });

  if (error) {
    throw new Error(
      (await localizedLifecycleFailure(error)) ??
        "The member could not be approved.",
    );
  }

  revalidatePath("/");
  revalidatePath("admin:");
  revalidatePath("admin:/members");
  revalidatePath("/practice");
  revalidatePath("/pieces");
  revalidatePath("/rehearsals");
  redirect(adminFeedbackUrl("admin:/members", "member_approved"));
}

export async function updateMemberRoleAction(formData: FormData) {
  const id = requiredUuid(formData, "id");
  const { guestAccessExpiresAt, guestCanViewSheetMusic, role } =
    memberRolePayload(formData);
  const ensembleAssignments = requiredEnsembleAssignments(formData);

  await setMemberRole(
    id,
    role,
    guestCanViewSheetMusic,
    guestAccessExpiresAt,
    ensembleAssignments,
  );
  redirect(adminFeedbackUrl("admin:/members", "member_updated"));
}

export async function convertGuestToMemberAction(formData: FormData) {
  const id = requiredUuid(formData, "id");

  await setMemberRole(id, "member");
  redirect(adminFeedbackUrl("admin:/members", "member_updated"));
}

export async function deactivateMemberAction(formData: FormData) {
  const id = requiredUuid(formData, "id");

  try {
    await deactivateMember(id);
  } catch (error) {
    redirect(adminFeedbackUrl("admin:/members", adminLifecycleFeedbackKey(error)));
  }
  redirect(adminFeedbackUrl("admin:/members", "member_deactivated"));
}

function requiredEnsembleAssignments(formData: FormData) {
  const assignments = parseEnsembleAssignments(
    String(formData.get("ensemble_assignments") ?? "[]"),
  );
  if (!assignments) {
    throw new Error("Please choose valid Ensemble assignments.");
  }
  return assignments;
}

export async function removeMemberAction(formData: FormData) {
  const id = requiredUuid(formData, "id");

  try {
    await removeMember(id);
  } catch (error) {
    redirect(adminFeedbackUrl("admin:/members", adminLifecycleFeedbackKey(error)));
  }
  redirect(adminFeedbackUrl("admin:/members", "member_removed"));
}

export async function rejectMemberAction(formData: FormData) {
  const id = requiredUuid(formData, "id");
  const reason = nullableText(formData, "reject_reason");

  await rejectMember(id, reason);
  redirect(adminFeedbackUrl("admin:/members", "member_rejected"));
}

export async function reactivateMemberAction(formData: FormData) {
  const id = requiredUuid(formData, "id");

  const ensembleAssignments = requiredEnsembleAssignments(formData);
  const { supabase } = await requireAdmin(
    "membership_administration",
  );
  try {
    const { error } = await supabase.rpc(
      "reactivate_member_with_ensemble_assignments",
      {
        target_membership_id: id,
        target_ensemble_assignments: ensembleAssignmentsRpcPayload(
          ensembleAssignments,
        ),
      },
    );
    if (error) throw error;
  } catch (error) {
    redirect(adminFeedbackUrl("admin:/members", adminLifecycleFeedbackKey(error)));
  }
  revalidatePath("/");
  revalidatePath("admin:");
  revalidatePath("admin:/members");
  redirect(adminFeedbackUrl("admin:/members", "member_reactivated"));
}

/**
 * Owner-dashboard administrator appointment.
 *
 * `setMemberRole` checks the caller, prevents self-promotion and protects the
 * last owner. This entry point returns the owner to member management.
 */
export async function appointOrganizationAdminAction(formData: FormData) {
  const id = requiredUuid(formData, "id");

  await setMemberRole(id, "admin");
  redirect(adminFeedbackUrl("owner:/members", "member_updated"));
}

export async function revokeOrganizationAdminAction(formData: FormData) {
  const id = requiredUuid(formData, "id");

  await setMemberRole(id, "member");
  redirect(adminFeedbackUrl("owner:/members", "member_updated"));
}

export async function updateOrganizationAdminGovernanceAction(
  formData: FormData,
) {
  const adminsCanManageAdmins =
    formData.get("admins_can_manage_admins") === "on";
  const { supabase } = await requireAdmin("owner_transfer");
  const { data, error } = await supabase.rpc(
    "update_organization_admin_governance",
    {
      target_admins_can_manage_admins: adminsCanManageAdmins,
    },
  );

  if (error || data !== adminsCanManageAdmins) {
    throw new Error("The Admin governance setting could not be updated.");
  }

  revalidatePath("admin:/members");
  revalidatePath("admin:/members/invite");
  revalidatePath("admin:/members/create");
  revalidatePath("owner:/members");
  redirect("owner:/members");
}

export async function transferOrganizationOwnershipAction(formData: FormData) {
  await transferOrganizationOwnership(formData);
  redirect(adminFeedbackUrl("admin:/members", "member_updated"));
}

/**
 * Owner-dashboard ownership transfer. Identical authority and guards; it only
 * returns the Owner to the Owner dashboard instead of the member directory.
 */
export async function transferOrganizationOwnershipFromOwnerAction(
  formData: FormData,
) {
  await transferOrganizationOwnership(formData);
  redirect(adminFeedbackUrl("owner:/members", "member_updated"));
}

async function transferOrganizationOwnership(formData: FormData) {
  const targetMembershipId = requiredUuid(formData, "id");
  const { supabase, choirContext } = await requireAdmin("owner_transfer");
  const target = await requireExactMembership(
    supabase,
    targetMembershipId,
  );

  if (
    targetMembershipId === choirContext.membershipId ||
    target.status !== "active" ||
    target.role !== "admin"
  ) {
    throw new Error("The ownership target is not available.");
  }

  const { error } = await supabase.rpc("transfer_organization_ownership", {
    target_membership_id: targetMembershipId,
  });
  if (error) {
    throw new Error("Organization ownership could not be transferred.");
  }

  revalidatePath("/");
  revalidatePath("admin:");
  revalidatePath("admin:/members");
  revalidatePath("owner:");
  revalidatePath("owner:/members");
}

async function requireExactMembership(
  supabase: AdminSupabase,
  membershipId: string,
) {
  const { data, error } = await supabase
    .from("organization_memberships")
    .select("id, user_id, role, status, onboarding_method")
    .eq("id", membershipId)
    .maybeSingle();

  if (error || !data) {
    throw new Error("The requested member is not available.");
  }

  return data;
}

export async function saveLearningResourceAction(formData: FormData) {
  const { supabase, choirContext } = await requireAdmin();
  const id = String(formData.get("id") ?? "");
  const uploadedResourceId = nullableText(formData, "uploaded_resource_id");
  let existingCategory: string | null = null;
  let existingSortOrder: number | null = null;
  let existingPaths = {
    pdf: null as string | null,
    musicXml: null as string | null,
    audio: null as string | null,
  };

  if (id) {
    const { data: resource, error: resourceError } = await supabase
      .from("learning_resources")
      .select(
        "file_path, musicxml_file_path, audio_file_path, category, sort_order",
      )
      .eq("id", id)
      .maybeSingle();

    if (resourceError) {
      throw new Error(resourceError.message);
    }

    if (!resource) {
      throw new Error("Learning resource was not found.");
    }

    existingPaths = {
      pdf: resource.file_path,
      musicXml: resource.musicxml_file_path,
      audio: resource.audio_file_path,
    };
    existingCategory = resource.category;
    existingSortOrder = resource.sort_order;
  }

  if (
    (uploadedResourceId && !uuidPattern.test(uploadedResourceId))
    || (id && uploadedResourceId && id !== uploadedResourceId)
  ) {
    throw new Error("The uploaded file path is invalid.");
  }

  const resourceId = id || uploadedResourceId;
  const pdfUpload = uploadedLearningResourceStorage(
    formData,
    "uploaded_file_path",
    "uploaded_file_reservation_token",
    choirContext.organizationId,
    resourceId,
    "learning_resource_pdf",
  );
  const musicXmlUpload = uploadedLearningResourceStorage(
    formData,
    "uploaded_musicxml_file_path",
    "uploaded_musicxml_reservation_token",
    choirContext.organizationId,
    resourceId,
    "learning_resource_musicxml",
  );
  const audioUpload = uploadedLearningResourceStorage(
    formData,
    "uploaded_audio_file_path",
    "uploaded_audio_file_reservation_token",
    choirContext.organizationId,
    resourceId,
    "learning_resource_audio",
  );
  const uploads = [pdfUpload, musicXmlUpload, audioUpload].filter(
    (upload): upload is LearningResourceUpload => upload !== null,
  );

  if (!id && uploadedResourceId && uploads.length === 0) {
    throw new Error("The uploaded file path is invalid.");
  }

  const payload = learningResourcePayload(formData, existingPaths, {
    pdf: pdfUpload?.objectName ?? null,
    musicXml: musicXmlUpload?.objectName ?? null,
    audio: audioUpload?.objectName ?? null,
  });
  const sortOrder =
    !id || existingCategory !== payload.category || existingSortOrder === null
      ? await nextLearningResourcePosition(
          supabase,
          payload.category,
        )
      : existingSortOrder;
  const positionedPayload = {
    ...payload,
    sort_order: sortOrder,
  };

  if (
    learningResourceRequiresYouTube(positionedPayload.resource_type) &&
    !positionedPayload.youtube_video_id
  ) {
    throw new Error("Please paste a valid YouTube URL.");
  }

  if (
    learningResourceIsMusicXmlExercise(positionedPayload.resource_type) &&
    !positionedPayload.musicxml_file_path
  ) {
    throw new Error("Please choose a MusicXML file for the exercise.");
  }

  if (id) {
    try {
      for (const upload of uploads) {
        await finalizeChoirUpload(
          supabase,
          upload,
          id,
        );
      }
    } catch (preparationError) {
      for (const upload of uploads) {
        await removeAndCloseChoirBinding(
          supabase,
          upload.objectName,
          upload.reservationToken,
        );
      }
      throw preparationError;
    }
  }

  const { data, error } = id
    ? await supabase
        .from("learning_resources")
        .update(positionedPayload)
        .eq("id", id)
        .select("id")
        .single()
    : await supabase
        .from("learning_resources")
        .insert({
          ...positionedPayload,
          ...(resourceId ? { id: resourceId } : {}),
        })
        .select("id")
        .single();

  if (error || !data) {
    for (const upload of uploads) {
      await removeAndCloseChoirBinding(
        supabase,
        upload.objectName,
        upload.reservationToken,
      );
    }

    throw new Error(error?.message ?? "The learning resource could not be saved.");
  }

  if (!id) {
    try {
      for (const upload of uploads) {
        await finalizeChoirUpload(
          supabase,
          upload,
          data.id,
        );
      }
    } catch (finalizationError) {
      await supabase
        .from("learning_resources")
        .delete()
        .eq("id", data.id);

      for (const upload of uploads) {
        await removeAndCloseChoirBinding(
          supabase,
          upload.objectName,
          upload.reservationToken,
        );
      }
      throw finalizationError;
    }
  }

  const currentPaths = new Set([
    positionedPayload.file_path,
    positionedPayload.musicxml_file_path,
    positionedPayload.audio_file_path,
  ]);
  const replacedPaths = Object.values(existingPaths).filter(
    (path): path is string => Boolean(path && !currentPaths.has(path)),
  );

  if (replacedPaths.length > 0) {
    for (const replacedPath of replacedPaths) {
      await removeAndCloseChoirBinding(
        supabase,
        replacedPath,
      );
    }
  }

  revalidatePath("/learning");
  revalidatePath("admin:");
  revalidatePath("admin:/learning");
  revalidatePath(`admin:/learning/${data.id}`);

  return { id: data.id };
}

export async function reorderLearningResourcesAction(
  category: string,
  orderedIds: string[],
) {
  const { supabase } = await requireAdmin();

  if (!category || orderedIds.length === 0) {
    throw new Error("Learning resource order is incomplete.");
  }

  const { error } = await supabase.rpc("reorder_learning_resources", {
    target_category: category,
    ordered_ids: orderedIds,
  });

  if (error) {
    throw new Error(error.message);
  }

  revalidatePath("/learning");
  revalidatePath("admin:/learning");
}

export async function updateLearningResourceVisibilityAction(formData: FormData) {
  const { supabase } = await requireAdmin();
  const id = String(formData.get("id") ?? "").trim();
  const visibility = String(formData.get("visibility") ?? "").trim();

  if (!id) {
    throw new Error("Learning resource is missing.");
  }

  if (visibility !== "visible" && visibility !== "hidden") {
    throw new Error("Please choose a valid visibility.");
  }

  const { data: resource, error: resourceError } = await supabase
    .from("learning_resources")
    .select("slug")
    .eq("id", id)
    .maybeSingle();

  if (resourceError) {
    throw new Error(resourceError.message);
  }

  if (!resource) {
    throw new Error("Learning resource was not found.");
  }

  const { error } = await supabase
    .from("learning_resources")
    .update({ is_visible: visibility === "visible" })
    .eq("id", id);

  if (error) {
    throw new Error(error.message);
  }

  revalidatePath("/learning");
  revalidatePath("admin:");
  revalidatePath("admin:/learning");
  revalidatePath(`admin:/learning/${id}`);
}

export async function deleteLearningResourceAction(formData: FormData) {
  const { supabase } = await requireAdmin();
  const id = String(formData.get("id") ?? "");

  if (!id) {
    throw new Error("Learning resource is missing.");
  }

  const { data: resource, error: resourceError } = await supabase
    .from("learning_resources")
    .select("file_path, musicxml_file_path, audio_file_path")
    .eq("id", id)
    .maybeSingle();

  if (resourceError) {
    throw new Error(resourceError.message);
  }

  if (!resource) {
    throw new Error("Learning resource was not found.");
  }

  const filePaths = [
    resource.file_path,
    resource.musicxml_file_path,
    resource.audio_file_path,
  ].filter((path): path is string => Boolean(path));

  const { error } = await supabase
    .from("learning_resources")
    .delete()
    .eq("id", id);

  if (error) {
    throw new Error(error.message);
  }

  if (filePaths.length > 0) {
    for (const filePath of filePaths) {
      await removeAndCloseChoirBinding(
        supabase,
        filePath,
      );
    }
  }

  revalidatePath("/learning");
  revalidatePath("admin:");
  revalidatePath("admin:/learning");
  redirect(adminFeedbackUrl("admin:/learning", "learning_deleted"));
}

export async function createPieceAction(formData: FormData) {
  const { supabase } = await requireAdmin();
  const title = String(formData.get("title") ?? "").trim();
  const slug = slugify(String(formData.get("slug") || title));
  const projectIds = selectedProjectIds(formData);
  const ensembleIds = selectedEnsembleIds(formData);
  await validateProjectIds(
    supabase,
    projectIds,
  );
  await validateActiveEnsembleIds(
    supabase,
    ensembleIds,
  );

  const { data: pieceId, error } = await supabase.rpc(
    "create_piece_with_ensembles",
    {
      target_title: title,
      target_slug: slug,
      target_composer: nullableText(formData, "composer"),
      target_arranger: nullableText(formData, "arranger"),
      target_category: pieceCategory(formData),
      target_status: pieceStatus(formData),
      target_practice_note: nullableText(formData, "practice_note"),
      target_is_visible: formData.get("is_visible") === "on",
      target_project_ids: projectIds,
      target_ensemble_ids: ensembleIds,
    },
  );

  if (error || !pieceId) {
    throw new Error(error?.message ?? "The piece could not be created.");
  }

  revalidatePath("/pieces");
  revalidatePath("/concerts");
  revalidatePath("/concerts/archive");
  revalidatePath("/projects");
  revalidatePath("admin:/projects");
  await revalidateProjectPages(
    supabase,
    projectIds,
  );
  redirect(adminFeedbackUrl(`admin:/pieces/${slug}`, "piece_created"));
}

export async function updatePieceAction(formData: FormData) {
  const { supabase } = await requireAdmin();
  const id = String(formData.get("id") ?? "");
  const title = String(formData.get("title") ?? "").trim();
  const slug = slugify(String(formData.get("slug") || title));
  const projectIds = selectedProjectIds(formData);
  const ensembleIds = selectedEnsembleIds(formData);
  await validateProjectIds(
    supabase,
    projectIds,
  );
  await validateActiveEnsembleIds(
    supabase,
    ensembleIds,
  );

  const { data: existingPiece, error: existingPieceError } = await supabase
    .from("pieces")
    .select("id, slug")
    .eq("id", id)
    .maybeSingle();
  if (existingPieceError || !existingPiece) {
    throw new Error(existingPieceError?.message ?? "Piece was not found.");
  }

  const { error } = await supabase
    .from("pieces")
    .update({
      title,
      slug,
      composer: nullableText(formData, "composer"),
      arranger: nullableText(formData, "arranger"),
      category: pieceCategory(formData),
      status: pieceStatus(formData),
      practice_note: nullableText(formData, "practice_note"),
      is_visible: formData.get("is_visible") === "on",
    })
    .eq("id", id);

  if (error) {
    throw new Error(error.message);
  }

  const touchedProjectIds = await syncPieceProjects(
    supabase,
    id,
    projectIds,
  );
  await syncPieceEnsembles(
    supabase,
    id,
    ensembleIds,
  );

  revalidatePath("/");
  revalidatePath("/pieces");
  revalidatePath("/concerts");
  revalidatePath("/concerts/archive");
  revalidatePath("/projects");
  revalidatePath("admin:/projects");
  revalidatePath(`admin:/pieces/${existingPiece.slug}`);
  revalidatePath(`admin:/pieces/${slug}`);
  await revalidateProjectPages(
    supabase,
    touchedProjectIds,
  );
  return { slug };
}

export async function updatePieceStatusAction(formData: FormData) {
  const { supabase } = await requireAdmin();
  const id = String(formData.get("id") ?? "").trim();
  const status = pieceStatus(formData);

  if (!id) {
    throw new Error("Piece is missing.");
  }

  const { data: piece, error: pieceError } = await supabase
    .from("pieces")
    .select("slug")
    .eq("id", id)
    .maybeSingle();

  if (pieceError) {
    throw new Error(pieceError.message);
  }

  if (!piece) {
    throw new Error("Piece could not be found.");
  }

  const { error } = await supabase
    .from("pieces")
    .update({ status })
    .eq("id", id);

  if (error) {
    throw new Error(error.message);
  }

  revalidatePath("/");
  revalidatePath("/pieces");
  revalidatePath("/practice");
  revalidatePath("/practice/difficult-passages");
  revalidatePath("admin:/pieces");
  revalidatePath(`admin:/pieces/${id}`);
  redirect(adminFeedbackUrl("admin:/pieces", "piece_status_updated"));
}

export async function deletePieceAction(formData: FormData) {
  const { supabase } = await requireAdmin();
  const id = String(formData.get("id") ?? "");

  if (!id) {
    throw new Error("Piece is missing.");
  }

  const { data: piece, error: pieceError } = await supabase
    .from("pieces")
    .select("slug")
    .eq("id", id)
    .maybeSingle();

  if (pieceError) {
    throw new Error(pieceError.message);
  }

  if (!piece) {
    throw new Error("Piece was not found.");
  }

  const { data: files, error: filesError } = await supabase
    .from("piece_files")
    .select("storage_path")
    .eq("piece_id", id);

  if (filesError) {
    throw new Error(filesError.message);
  }

  const { data: referenceRecordings, error: referenceRecordingsError } = await supabase
    .from("piece_reference_recordings")
    .select("storage_path")
    .eq("piece_id", id);

  if (referenceRecordingsError) {
    throw new Error(referenceRecordingsError.message);
  }

  const storagePaths = [
    ...(files ?? []).map((file) => file.storage_path),
    ...(referenceRecordings ?? []).map((recording) => recording.storage_path),
  ]
    .filter((path): path is string => Boolean(path));

  const { error } = await supabase
    .from("pieces")
    .delete()
    .eq("id", id);

  if (error) {
    throw new Error(error.message);
  }

  if (storagePaths.length > 0) {
    for (const storagePath of storagePaths) {
      await removeAndCloseChoirBinding(
        supabase,
        storagePath,
      );
    }
  }

  revalidatePath("/");
  revalidatePath("/pieces");
  revalidatePath("/practice");
  revalidatePath("/rehearsals");
  revalidatePath("admin:");
  revalidatePath("admin:/pieces");
  revalidatePath("admin:/practice");
  revalidatePath("admin:/rehearsals");

  if (piece.slug) {
  }

  redirect(adminFeedbackUrl("admin:/pieces", "piece_deleted"));
}

export async function uploadPieceFileAction(formData: FormData) {
  const { supabase, choirContext } = await requireAdmin();
  const pieceId = String(formData.get("piece_id") ?? "");
  const pieceSlug = String(formData.get("piece_slug") ?? "");
  const fileType = String(formData.get("file_type") ?? "pdf");
  const measureMapId = fileType === "audio"
    ? optionalUuid(formData, "measure_map_id")
    : null;
  const title = String(formData.get("title") ?? "").trim();
  const isMusicXmlScoreFollowing =
    fileType === "musicxml" && formData.has("is_musicxml_score_following");
  const isSheetMusic =
    fileType === "pdf" || isMusicXmlScoreFollowing || (fileType === "musicxml" && formData.has("is_sheet_music"));
  const isMusicXmlPlayback =
    isMusicXmlScoreFollowing || (fileType === "musicxml" && formData.has("is_musicxml_playback"));
  const musicXmlTempoSettings =
    fileType === "musicxml" ? musicXmlPlaybackTempoSettings(formData) : {};
  const upload = uploadedPieceStorage(
    formData,
    "uploaded_storage_path",
    "uploaded_reservation_token",
    "uploaded_resource_id",
    choirContext.organizationId,
    pieceId,
    "piece_file",
  );
  const uploadedFileName = String(formData.get("uploaded_file_name") ?? "").trim();

  if (!upload || !uploadedFileName) {
    throw new Error("Please choose a file.");
  }
  const storagePath = upload.objectName;

  const { data: piece, error: pieceError } = await supabase
    .from("pieces")
    .select("id, slug")
    .eq("id", pieceId)
    .eq("slug", pieceSlug)
    .maybeSingle();
  if (pieceError || !piece) {
    await removeAndCloseChoirBinding(
      supabase,
      storagePath,
      upload.reservationToken,
    );
    throw new Error(pieceError?.message ?? "Piece was not found.");
  }

  let canonicalAudiences: Array<{
    audienceScope: AudienceScope;
    ensembleId: string;
    selectedIds: string[];
  }>;
  try {
    const ensembleIds = await activePieceEnsembleIds(
      supabase,
      pieceId,
    );
    canonicalAudiences = [];
    for (const ensembleId of ensembleIds) {
      const audience = await voiceAudience(formData, undefined, {
        audienceScope: `audience_scope_${ensembleId}`,
        voiceGroupIds: `voice_group_ids_${ensembleId}`,
      });
      canonicalAudiences.push({ ensembleId, ...audience });
    }
  } catch (audienceError) {
    await removeAndCloseChoirBinding(
      supabase,
      storagePath,
      upload.reservationToken,
    );
    throw audienceError;
  }

  if (!allowedPieceFileTypes.has(fileType)) {
    await removeAndCloseChoirBinding(
      supabase,
      storagePath,
      upload.reservationToken,
    );
    throw new Error("Please choose a valid file section.");
  }

  let reusableMeasureMap: {
    loop_end_trim_ms: number;
    measure_time_map_entries: Array<{
      duration_seconds: number | null;
      end_seconds: number | null;
      external_measure: string | null;
      internal_measure: number;
      needs_review: boolean;
      occurrence: number;
      play_index: number;
      start_seconds: number | null;
    }>;
    playback_order_string: string | null;
    reference_bpm: number | null;
  } | null = null;
  if (measureMapId) {
    const { data: sourceMap, error: sourceMapError } = await supabase
      .from("measure_time_maps")
      .select("playback_order_string, loop_end_trim_ms, reference_bpm, measure_time_map_entries(play_index, internal_measure, external_measure, occurrence, start_seconds, end_seconds, duration_seconds, needs_review)")
      .eq("piece_id", pieceId)
      .eq("id", measureMapId)
      .maybeSingle();
    if (
      sourceMapError ||
      !sourceMap ||
      sourceMap.measure_time_map_entries.length === 0
    ) {
      await removeAndCloseChoirBinding(
        supabase,
        storagePath,
        upload.reservationToken,
      );
      throw new Error(sourceMapError?.message ?? "The selected measure map was not found.");
    }
    reusableMeasureMap = {
      ...sourceMap,
      measure_time_map_entries: [...sourceMap.measure_time_map_entries].sort(
        (left, right) => left.play_index - right.play_index,
      ),
    };
  }

  let sortOrder: number;
  try {
    sortOrder = await nextPieceFilePosition(
      supabase,
      pieceId,
      fileType,
    );
  } catch (positionError) {
    await removeAndCloseChoirBinding(
      supabase,
      storagePath,
      upload.reservationToken,
    );
    throw positionError;
  }
  // The reservation already allocated the ID. INSERT ... RETURNING invokes
  // the SELECT policy, whose statement snapshot cannot see this new file yet.
  const file = { id: upload.resourceId };
  const { error } = await supabase
    .from("piece_files")
    .insert({
      id: upload.resourceId,
      piece_id: pieceId,
      file_type: fileType,
      title: title || uploadedFileName,
      storage_path: storagePath,
      sort_order: sortOrder,
      is_sheet_music: isSheetMusic,
      is_musicxml_playback: isMusicXmlPlayback,
      is_musicxml_score_following: isMusicXmlScoreFollowing,
      ...musicXmlTempoSettings,
    });

  if (error) {
    await removeAndCloseChoirBinding(
      supabase,
      storagePath,
      upload.reservationToken,
    );
    throw new Error(error?.message ?? "The file could not be saved.");
  }

  try {
    await finalizeChoirUpload(
      supabase,
      upload,
      file.id,
    );
  } catch (finalizationError) {
    await supabase
      .from("piece_files")
      .delete()
      .eq("id", file.id);
    await removeAndCloseChoirBinding(
      supabase,
      storagePath,
      upload.reservationToken,
    );
    throw finalizationError;
  }

  if (reusableMeasureMap) {
    const { data: mapIds, error: mapError } = await supabase.rpc(
      "import_measure_time_maps",
      {
        target_audio_file_ids: [file.id],
        target_entries: reusableMeasureMap.measure_time_map_entries,
        target_loop_end_trim_ms: reusableMeasureMap.loop_end_trim_ms,
        target_piece_id: pieceId,
        target_playback_order_string:
          reusableMeasureMap.playback_order_string,
        target_reference_bpm: reusableMeasureMap.reference_bpm,
      },
    );
    if (mapError || mapIds?.length !== 1) {
      await supabase
        .from("piece_files")
        .delete()
        .eq("id", file.id);
      await removeAndCloseChoirBinding(
        supabase,
        storagePath,
      );
      throw new Error(mapError?.message ?? "The measure map could not be applied.");
    }
  }

  try {
    for (const audience of canonicalAudiences) {
      await setCanonicalPieceFileAudience(
        supabase,
        audience.ensembleId,
        pieceId,
        file.id,
        audience.audienceScope,
        audience.selectedIds,
      );
    }
  } catch (audienceError) {
    await supabase
      .from("piece_files")
      .delete()
      .eq("id", file.id);
    await removeAndCloseChoirBinding(
      supabase,
      storagePath,
      upload.reservationToken,
    );
    throw audienceError;
  }

  revalidatePath(`admin:/pieces/${pieceId}`);

  if (fileType === "musicxml") {
    const { data: musicXmlFile } = await supabase
      .from("piece_files")
      .select("*")
      .eq("id", file.id)
      .maybeSingle();
    if (musicXmlFile) {
      const analysis = await analyzeAndPersistMusicXmlPieceFile(
        supabase,
        choirContext,
        musicXmlFile,
      );
      revalidatePath(`admin:/pieces/${pieceId}`);
      return analysis;
    }
  }

  return null;
}

export async function savePieceFileAudienceAction(formData: FormData) {
  const { supabase } = await requireAdmin();
  const ensembleId = String(formData.get("ensemble_id") ?? "");
  const pieceId = String(formData.get("piece_id") ?? "");
  const pieceFileId = String(formData.get("piece_file_id") ?? "");
  const audience = await voiceAudience(formData);

  await setCanonicalPieceFileAudience(
    supabase,
    ensembleId,
    pieceId,
    pieceFileId,
    audience.audienceScope,
    audience.selectedIds,
  );

  revalidatePath(`admin:/pieces/${pieceId}`);
}

export async function reorderPieceFilesAction(
  pieceId: string,
  fileType: string,
  orderedIds: string[],
) {
  const { supabase } = await requireAdmin();

  if (
    !pieceId ||
    !allowedPieceFileTypes.has(fileType) ||
    orderedIds.length === 0
  ) {
    throw new Error("Piece file order is incomplete.");
  }

  const { data: piece, error: pieceError } = await supabase
    .from("pieces")
    .select("slug")
    .eq("id", pieceId)
    .maybeSingle();

  if (pieceError) {
    throw new Error(pieceError.message);
  }

  if (!piece) {
    throw new Error("Piece was not found.");
  }

  const { error } = await supabase.rpc("reorder_piece_files", {
    target_piece_id: pieceId,
    target_file_type: fileType,
    ordered_ids: orderedIds,
  });

  if (error) {
    throw new Error(error.message);
  }

  revalidatePath(`admin:/pieces/${pieceId}`);
}

export async function updatePieceFileMusicXmlUsageAction(formData: FormData) {
  const { supabase } = await requireAdmin();
  const id = String(formData.get("id") ?? "");
  const isMusicXmlScoreFollowing = formData.has("is_musicxml_score_following");
  const isSheetMusic = isMusicXmlScoreFollowing || formData.has("is_sheet_music");
  const isMusicXmlPlayback = isMusicXmlScoreFollowing || formData.has("is_musicxml_playback");
  const musicXmlTempoSettings = musicXmlPlaybackTempoSettings(formData);

  if (!id) {
    throw new Error("Piece file is missing.");
  }

  const { data: file, error: fileError } = await supabase
    .from("piece_files")
    .select("id, file_type, piece_id")
    .eq("id", id)
    .maybeSingle();

  if (fileError) {
    throw new Error(fileError.message);
  }

  if (!file) {
    throw new Error("Piece file was not found.");
  }

  if (file.file_type !== "musicxml") {
    throw new Error("Only MusicXML files can be assigned as inline notation or playback.");
  }

  const { error } = await supabase
    .from("piece_files")
    .update({
      is_sheet_music: isSheetMusic,
      is_musicxml_playback: isMusicXmlPlayback,
      is_musicxml_score_following: isMusicXmlScoreFollowing,
      ...musicXmlTempoSettings,
    })
    .eq("id", id);

  if (error) {
    throw new Error(error.message);
  }

  if (file.piece_id) {
    const { data: piece } = await supabase
      .from("pieces")
      .select("slug")
      .eq("id", file.piece_id)
      .maybeSingle();

    revalidatePath(`admin:/pieces/${file.piece_id}`);

    if (piece?.slug) {
      revalidatePath(`admin:/pieces/${piece.slug}`);
    }
  }
}

export async function reanalyzeMusicXmlPieceFileAction(formData: FormData) {
  const { supabase, choirContext } = await requireAdmin();
  const id = String(formData.get("id") ?? "");
  if (!id) throw new Error("Piece file is missing.");

  const { data: file, error } = await supabase
    .from("piece_files")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error || !file || file.file_type !== "musicxml") {
    throw new Error(error?.message ?? "The MusicXML file was not found.");
  }

  const result = await analyzeAndPersistMusicXmlPieceFile(
    supabase,
    choirContext,
    file,
  );
  if (file.piece_id) revalidatePath(`admin:/pieces/${file.piece_id}`);
  return result;
}

export async function saveMusicXmlPartMappingsAction(formData: FormData) {
  const { supabase } = await requireAdmin();
  const id = String(formData.get("id") ?? "");
  const sourceRevision = String(formData.get("source_revision") ?? "");
  const serializedMappings = String(formData.get("mappings") ?? "[]");
  let mappings: Json;

  try {
    mappings = JSON.parse(serializedMappings) as Json;
  } catch {
    throw new Error("The MusicXML part mapping is invalid.");
  }
  if (!id || !sourceRevision || !Array.isArray(mappings)) {
    throw new Error("The MusicXML part mapping is incomplete.");
  }

  const { data: file, error: fileError } = await supabase
    .from("piece_files")
    .select("piece_id, storage_path")
    .eq("id", id)
    .eq("file_type", "musicxml")
    .maybeSingle();
  if (fileError || !file || file.storage_path !== sourceRevision) {
    throw new Error(fileError?.message ?? "The MusicXML revision has changed. Re-analyze it before mapping parts.");
  }

  const { error } = await supabase.rpc("save_musicxml_part_mappings", {
    target_mappings: mappings,
    target_piece_file_id: id,
    target_source_revision: sourceRevision,
  });
  if (error) throw new Error(error.message);

  if (file.piece_id) revalidatePath(`admin:/pieces/${file.piece_id}`);
}

export async function replacePiecePlaybackAction(formData: FormData) {
  const { supabase, choirContext } = await requireAdmin();
  const id = String(formData.get("id") ?? "");
  const pieceId = String(formData.get("piece_id") ?? "");
  const upload = uploadedPieceStorage(
    formData,
    "uploaded_storage_path",
    "uploaded_reservation_token",
    "uploaded_resource_id",
    choirContext.organizationId,
    pieceId,
    "piece_file",
  );

  if (!id || !pieceId || !upload || upload.resourceId !== id) {
    if (upload) {
      await removeAndCloseChoirBinding(
        supabase,
        upload.objectName,
        upload.reservationToken,
      );
    }
    throw new Error("The replacement playback is invalid.");
  }

  const { data: file, error: fileError } = await supabase
    .from("piece_files")
    .select("id, file_type, piece_id, storage_path")
    .eq("piece_id", pieceId)
    .eq("id", id)
    .maybeSingle();
  if (
    fileError ||
    !file ||
    (file.file_type !== "audio" && file.file_type !== "musicxml")
  ) {
    await removeAndCloseChoirBinding(
      supabase,
      upload.objectName,
      upload.reservationToken,
    );
    throw new Error(fileError?.message ?? "The playback was not found.");
  }

  try {
    await finalizeChoirUpload(
      supabase,
      upload,
      id,
    );
  } catch (finalizationError) {
    await removeAndCloseChoirBinding(
      supabase,
      upload.objectName,
      upload.reservationToken,
    );
    throw finalizationError;
  }

  const { data: updatedFile, error } = await supabase
    .from("piece_files")
    .update({ storage_path: upload.objectName })
    .eq("storage_path", file.storage_path)
    .eq("piece_id", pieceId)
    .eq("id", id)
    .select("id")
    .maybeSingle();
  if (error || !updatedFile) {
    await removeAndCloseChoirBinding(
      supabase,
      upload.objectName,
    );
    throw new Error(error?.message ?? "The playback was not found.");
  }

  if (file.storage_path !== upload.objectName) {
    await removeAndCloseChoirBinding(
      supabase,
      file.storage_path,
    ).catch(() => undefined);
  }

  if (file.file_type === "musicxml") {
    const { data: musicXmlFile } = await supabase
      .from("piece_files")
      .select("*")
      .eq("id", id)
      .maybeSingle();
    if (musicXmlFile) {
      await analyzeAndPersistMusicXmlPieceFile(
        supabase,
        choirContext,
        musicXmlFile,
      );
    }
  }

  revalidatePath(`admin:/pieces/${pieceId}`);
}

export async function deletePieceFileAction(formData: FormData) {
  const { supabase } = await requireAdmin();
  const id = String(formData.get("id") ?? "");

  if (!id) {
    throw new Error("Piece file is missing.");
  }

  const { data: file, error: fileError } = await supabase
    .from("piece_files")
    .select("storage_path, piece_id")
    .eq("id", id)
    .maybeSingle();

  if (fileError) {
    throw new Error(fileError.message);
  }

  if (!file) {
    throw new Error("Piece file was not found.");
  }

  const { error } = await supabase
    .from("piece_files")
    .delete()
    .eq("id", id);

  if (error) {
    throw new Error(error.message);
  }

  await removeAndCloseChoirBinding(
    supabase,
    file.storage_path,
  );

  if (file.piece_id) {
    const { data: piece } = await supabase
      .from("pieces")
      .select("slug")
      .eq("id", file.piece_id)
      .maybeSingle();

    revalidatePath(`admin:/pieces/${file.piece_id}`);

    if (piece?.slug) {
    }

    redirect(adminFeedbackUrl(`admin:/pieces/${file.piece_id}`, "file_deleted"));
  }
}

export async function savePieceReferenceRecordingAction(formData: FormData) {
  const { supabase, choirContext } = await requireAdmin();
  const id = String(formData.get("id") ?? "");
  const pieceId = String(formData.get("piece_id") ?? "");
  const pieceSlug = String(formData.get("piece_slug") ?? "");
  const title = String(formData.get("title") ?? "").trim();
  const recordingType = String(formData.get("recording_type") ?? "audio");
  const externalUrl = nullableText(formData, "external_url");
  const upload = uploadedPieceStorage(
    formData,
    "uploaded_storage_path",
    "uploaded_reservation_token",
    "uploaded_resource_id",
    choirContext.organizationId,
    pieceId,
    "piece_reference_recording",
  );
  const uploadedPath = upload?.objectName ?? null;
  let existingStoragePath: string | null = null;
  let existingSortOrder: number | null = null;

  if (!pieceId || !pieceSlug) {
    if (upload) {
      await removeAndCloseChoirBinding(
        supabase,
        upload.objectName,
        upload.reservationToken,
      );
    }
    throw new Error("Piece is missing.");
  }

  const { data: piece, error: pieceError } = await supabase
    .from("pieces")
    .select("id")
    .eq("id", pieceId)
    .eq("slug", pieceSlug)
    .maybeSingle();
  if (pieceError || !piece) {
    if (upload) {
      await removeAndCloseChoirBinding(
        supabase,
        upload.objectName,
        upload.reservationToken,
      );
    }
    throw new Error(pieceError?.message ?? "Piece was not found.");
  }

  if (!title) {
    if (upload) {
      await removeAndCloseChoirBinding(
        supabase,
        upload.objectName,
        upload.reservationToken,
      );
    }
    throw new Error("Title is required.");
  }

  if (!allowedPieceReferenceRecordingTypes.has(recordingType)) {
    if (upload) {
      await removeAndCloseChoirBinding(
        supabase,
        upload.objectName,
        upload.reservationToken,
      );
    }
    throw new Error("Please choose a valid reference recording type.");
  }

  if (id) {
    const { data: recording, error: recordingError } = await supabase
      .from("piece_reference_recordings")
      .select("storage_path, sort_order")
      .eq("piece_id", pieceId)
      .eq("id", id)
      .maybeSingle();

    if (recordingError) {
      if (upload) {
        await removeAndCloseChoirBinding(
          supabase,
          upload.objectName,
          upload.reservationToken,
        );
      }
      throw new Error(recordingError.message);
    }

    if (!recording) {
      if (upload) {
        await removeAndCloseChoirBinding(
          supabase,
          upload.objectName,
          upload.reservationToken,
        );
      }
      throw new Error("Reference recording was not found.");
    }

    existingStoragePath = recording.storage_path;
    existingSortOrder = recording.sort_order;
  }

  if (id && upload && upload.resourceId !== id) {
    await removeAndCloseChoirBinding(
      supabase,
      upload.objectName,
      upload.reservationToken,
    );
    throw new Error("The uploaded file path is invalid.");
  }

  const storagePath = uploadedPath ?? existingStoragePath;
  const youtubeVideoId =
    recordingType === "youtube" ? extractYouTubeVideoId(externalUrl) : null;

  if (recordingType === "audio" && !storagePath) {
    throw new Error("Please choose an audio file.");
  }

  if (recordingType === "youtube" && !youtubeVideoId) {
    if (upload) {
      await removeAndCloseChoirBinding(
        supabase,
        upload.objectName,
        upload.reservationToken,
      );
    }
    throw new Error("Please paste a valid YouTube URL.");
  }

  if (recordingType === "external_link" && !externalUrl) {
    if (upload) {
      await removeAndCloseChoirBinding(
        supabase,
        upload.objectName,
        upload.reservationToken,
      );
    }
    throw new Error("Please paste a reference link.");
  }

  let sortOrder: number;
  try {
    sortOrder =
      !id || existingSortOrder === null
        ? await nextReferenceRecordingPosition(
            supabase,
            pieceId,
          )
        : existingSortOrder;
  } catch (positionError) {
    if (upload) {
      await removeAndCloseChoirBinding(
        supabase,
        upload.objectName,
        upload.reservationToken,
      );
    }
    throw positionError;
  }
  const payload = {
    piece_id: pieceId,
    title,
    description: nullableText(formData, "description"),
    recording_type: recordingType,
    storage_path: recordingType === "audio" ? storagePath : null,
    external_url: recordingType === "audio" ? null : externalUrl,
    youtube_video_id: youtubeVideoId,
    sort_order: sortOrder,
    is_published: formData.get("is_published") === "on",
  };

  if (id && upload) {
    try {
      await finalizeChoirUpload(
        supabase,
        upload,
        id,
      );
    } catch (preparationError) {
      await removeAndCloseChoirBinding(
        supabase,
        upload.objectName,
        upload.reservationToken,
      );
      throw preparationError;
    }
  }

  const { data, error } = id
    ? await supabase
        .from("piece_reference_recordings")
        .update(payload)
        .eq("id", id)
        .select("id")
        .single()
    : await supabase
        .from("piece_reference_recordings")
        .insert({
          ...payload,
          ...(upload ? { id: upload.resourceId } : {}),
        })
        .select("id")
        .single();

  if (error || !data) {
    if (upload) {
      await removeAndCloseChoirBinding(
        supabase,
        upload.objectName,
        upload.reservationToken,
      );
    }

    throw new Error(error?.message ?? "The reference recording could not be saved.");
  }

  if (upload && !id) {
    try {
      await finalizeChoirUpload(
        supabase,
        upload,
        data.id,
      );
    } catch (finalizationError) {
      await supabase
        .from("piece_reference_recordings")
        .delete()
        .eq("id", data.id);
      await removeAndCloseChoirBinding(
        supabase,
        upload.objectName,
        upload.reservationToken,
      );
      throw finalizationError;
    }
  }

  if (
    existingStoragePath &&
    existingStoragePath !== payload.storage_path
  ) {
    await removeAndCloseChoirBinding(
      supabase,
      existingStoragePath,
    );
  }

  revalidatePath(`admin:/pieces/${pieceId}`);

  return { id: data.id };
}

export async function reorderPieceReferenceRecordingsAction(
  pieceId: string,
  pieceSlug: string,
  orderedIds: string[],
) {
  const { supabase } = await requireAdmin();

  if (!pieceId || !pieceSlug || orderedIds.length === 0) {
    throw new Error("Reference recording order is incomplete.");
  }

  const { data: piece, error: pieceError } = await supabase
    .from("pieces")
    .select("id")
    .eq("id", pieceId)
    .eq("slug", pieceSlug)
    .maybeSingle();
  if (pieceError || !piece) {
    throw new Error(pieceError?.message ?? "Piece was not found.");
  }

  const { error } = await supabase.rpc(
    "reorder_piece_reference_recordings",
    {
      target_piece_id: pieceId,
      ordered_ids: orderedIds,
    },
  );

  if (error) {
    throw new Error(error.message);
  }

  revalidatePath(`admin:/pieces/${pieceId}`);
}

export async function deletePieceReferenceRecordingAction(formData: FormData) {
  const { supabase } = await requireAdmin();
  const id = String(formData.get("id") ?? "");

  if (!id) {
    throw new Error("Reference recording is missing.");
  }

  const { data: recording, error: recordingError } = await supabase
    .from("piece_reference_recordings")
    .select("storage_path, piece_id")
    .eq("id", id)
    .maybeSingle();

  if (recordingError) {
    throw new Error(recordingError.message);
  }

  if (!recording) {
    throw new Error("Reference recording was not found.");
  }

  const { data: piece } = recording.piece_id
    ? await supabase
        .from("pieces")
        .select("slug")
        .eq("id", recording.piece_id)
        .maybeSingle()
    : { data: null };

  const { error } = await supabase
    .from("piece_reference_recordings")
    .delete()
    .eq("id", id);

  if (error) {
    throw new Error(error.message);
  }

  if (recording.storage_path) {
    await removeAndCloseChoirBinding(
      supabase,
      recording.storage_path,
    );
  }

  if (recording.piece_id) {
    revalidatePath(`admin:/pieces/${recording.piece_id}`);
  }

  if (piece?.slug) {
  }

  redirect(
    adminFeedbackUrl(
      recording.piece_id ? `admin:/pieces/${recording.piece_id}` : "admin:/pieces",
      "reference_recording_deleted",
    ),
  );
}

export async function saveRehearsalAction(formData: FormData) {
  const { ensembleId, supabase } = await requireEnsembleAdmin();
  const id = String(formData.get("id") ?? "");
  const startsAt = String(formData.get("starts_at") ?? "");
  const endsAt = optionalDateTime(formData, "ends_at");
  const pieceIds = selectedIds(formData, "piece_ids");
  const startsAtIso = localDateTimeToIso(startsAt);
  const type = rehearsalType(formData);
  const audience = await voiceAudience(formData, type);

  if (endsAt && new Date(endsAt).getTime() <= new Date(startsAtIso).getTime()) {
    throw new Error("End must be after start.");
  }

  if (pieceIds.length > 0) {
    const { data: pieces, error: piecesError } = await supabase
      .from("ensemble_pieces")
      .select("piece_id")
      .eq("ensemble_id", ensembleId)
      .eq("status", "active")
      .in("piece_id", pieceIds);
    if (piecesError || pieces?.length !== pieceIds.length) {
      throw new Error("A selected piece was not found in this organization.");
    }
  }

  const { data: rehearsalId, error } = await supabase.rpc(
    "save_rehearsal_with_audience",
    {
      target_ensemble_id: ensembleId,
      target_id: id || null,
      target_starts_at: startsAtIso,
      target_ends_at: endsAt,
      target_type: type,
      target_location: nullableText(formData, "location"),
      target_planned_notes: nullableText(formData, "planned_notes"),
      target_is_cancelled: formData.get("is_cancelled") === "on",
      target_audience_scope: audience.audienceScope,
      target_voice_group_ids: audience.selectedIds,
    },
  );

  if (error || !rehearsalId) {
    throw new Error(error?.message ?? "The rehearsal could not be saved.");
  }

  const data = { id: rehearsalId };

  const { data: currentLinks, error: currentLinksError } = await supabase
    .from("rehearsal_pieces")
    .select("id, piece_id, actually_rehearsed")
    .eq("rehearsal_id", data.id);

  if (currentLinksError) {
    throw new Error(currentLinksError.message);
  }

  if (pieceIds.length > 0) {
    const { error: piecesError } = await supabase
      .from("rehearsal_pieces")
      .upsert(
        pieceIds.map((pieceId, index) => ({
          rehearsal_id: data.id,
          piece_id: pieceId,
          note: String(formData.get(`note_${pieceId}`) ?? "").trim() || null,
          planned: true,
          sort_order: (index + 1) * 10,
        })),
        { onConflict: "rehearsal_id,piece_id" },
      );

    if (piecesError) {
      throw new Error(piecesError.message);
    }
  }

  const selectedPieceIdSet = new Set(pieceIds);
  const linksToUnplan = (currentLinks ?? [])
    .filter((link) =>
      Boolean(link.piece_id && !selectedPieceIdSet.has(link.piece_id) && link.actually_rehearsed),
    )
    .map((link) => link.id);
  const linksToDelete = (currentLinks ?? [])
    .filter((link) =>
      Boolean(link.piece_id && !selectedPieceIdSet.has(link.piece_id) && !link.actually_rehearsed),
    )
    .map((link) => link.id);

  if (linksToUnplan.length > 0) {
    const { error: unplanError } = await supabase
      .from("rehearsal_pieces")
      .update({ planned: false, note: null })
      .in("id", linksToUnplan);

    if (unplanError) {
      throw new Error(unplanError.message);
    }
  }

  if (linksToDelete.length > 0) {
    const { error: deleteLinksError } = await supabase
      .from("rehearsal_pieces")
      .delete()
      .in("id", linksToDelete);

    if (deleteLinksError) {
      throw new Error(deleteLinksError.message);
    }
  }

  revalidatePath("/");
  revalidatePath("/calendar");
  revalidatePath("/practice");
  revalidatePath("ensemble:/rehearsals");
  revalidatePath("ensemble:/rehearsals/archive");
  revalidatePath("ensemble-admin:/rehearsals");
  revalidatePath(`ensemble-admin:/rehearsals/${data.id}`);
  revalidatePath(`ensemble-admin:/rehearsals/${data.id}/archive-notes`);

  if (!id) {
    redirect(adminFeedbackUrl(`ensemble-admin:/rehearsals/${data.id}`, "rehearsal_created"));
  }
}

export async function updateRehearsalStatusAction(formData: FormData) {
  const { ensembleId, supabase } = await requireEnsembleAdmin();
  const id = String(formData.get("id") ?? "").trim();
  const status = String(formData.get("status") ?? "").trim();

  if (!id) {
    throw new Error("Rehearsal is missing.");
  }

  if (status !== "scheduled" && status !== "cancelled") {
    throw new Error("Please choose a valid rehearsal status.");
  }

  const { data: rehearsal, error: rehearsalError } = await supabase
    .from("rehearsals")
    .update({ is_cancelled: status === "cancelled" })
    .eq("ensemble_id", ensembleId)
    .eq("id", id)
    .select("id")
    .maybeSingle();

  if (rehearsalError) {
    throw new Error(rehearsalError.message);
  }

  if (!rehearsal) {
    throw new Error("Rehearsal was not found.");
  }

  revalidatePath("/");
  revalidatePath("/calendar");
  revalidatePath("/practice");
  revalidatePath("ensemble:/rehearsals");
  revalidatePath("ensemble:/rehearsals/archive");
  revalidatePath("ensemble-admin:/rehearsals");
  revalidatePath(`ensemble-admin:/rehearsals/${id}`);
}

export async function saveRehearsalArchiveNotesAction(formData: FormData) {
  const [{ ensembleId, supabase }, t] = await Promise.all([
    requireEnsembleAdmin(),
    getTranslations("admin"),
  ]);
  const id = String(formData.get("id") ?? "");
  const actuallyRehearsedPieceIds = selectedIds(formData, "actually_rehearsed_piece_ids");
  const practiceSectionIds = selectedIds(formData, "practice_section_ids");

  if (!id) {
    throw new Error("Rehearsal is missing.");
  }

  const { data: rehearsal, error: rehearsalError } = await supabase
    .from("rehearsals")
    .select("starts_at, ends_at, archived_at")
    .eq("ensemble_id", ensembleId)
    .eq("id", id)
    .maybeSingle();

  if (rehearsalError) {
    throw new Error(rehearsalError.message);
  }

  if (!rehearsal) {
    throw new Error("Rehearsal was not found.");
  }

  if (!hasCalendarPeriodEnded(rehearsal.starts_at, rehearsal.ends_at)) {
    throw new Error(t("archiveNotesAfterDate"));
  }

  type SubmittedPracticeSection = Readonly<{
    id: string;
    piece_id: string | null;
    pieces: { status: string | null } | null;
  }>;
  let submittedPracticeSections: SubmittedPracticeSection[] = [];
  let persistedPracticeSectionIds: string[] = [];
  let persistedPracticeSectionTargets = new Map<string, string | null>();

  if (practiceSectionIds.length > 0) {
    const [practiceSectionsResult, persistedSectionsResult] = await Promise.all([
      supabase
        .from("practice_sections")
        .select("id, piece_id, pieces!inner(status)")
        .in("id", practiceSectionIds),
      supabase
        .from("rehearsal_practice_sections")
        .select("practice_section_id, target_voice_group_id")
        .eq("rehearsal_id", id)
        .in("practice_section_id", practiceSectionIds),
    ]);

    if (practiceSectionsResult.error) {
      throw new Error(practiceSectionsResult.error.message);
    }
    if (persistedSectionsResult.error) {
      throw new Error(persistedSectionsResult.error.message);
    }
    submittedPracticeSections = (
      practiceSectionsResult.data ?? []
    ) as SubmittedPracticeSection[];
    persistedPracticeSectionIds = (persistedSectionsResult.data ?? [])
      .map((section) => section.practice_section_id)
      .filter((sectionId): sectionId is string => Boolean(sectionId));
    persistedPracticeSectionTargets = new Map(
      (persistedSectionsResult.data ?? []).flatMap((section) =>
        section.practice_section_id
          ? [[section.practice_section_id, section.target_voice_group_id] as const]
          : [],
      ),
    );

    if (
      submittedPracticeSections.length !== practiceSectionIds.length ||
      submittedPracticeSections.some((section) => !section.piece_id || !section.pieces)
    ) {
      throw new Error(t("archiveNotesInvalidEnsembleSection"));
    }
  }

  const submittedPieceIds = new Set([
    ...actuallyRehearsedPieceIds,
    ...submittedPracticeSections.flatMap((section) =>
      section.piece_id ? [section.piece_id] : [],
    ),
  ]);
  if (submittedPieceIds.size > 0) {
    const { data: ensemblePieces, error: ensemblePiecesError } = await supabase
      .from("ensemble_pieces")
      .select("piece_id")
      .eq("ensemble_id", ensembleId)
      .in("piece_id", Array.from(submittedPieceIds));

    if (ensemblePiecesError) {
      throw new Error(ensemblePiecesError.message);
    }

    const exactEnsemblePieceIds = new Set(
      (ensemblePieces ?? []).map((association) => association.piece_id),
    );
    const missingPieceIds = Array.from(submittedPieceIds).filter(
      (pieceId) => !exactEnsemblePieceIds.has(pieceId),
    );
    if (missingPieceIds.some((pieceId) => actuallyRehearsedPieceIds.includes(pieceId))) {
      throw new Error(t("archiveNotesInvalidEnsemblePiece"));
    }
    if (missingPieceIds.length > 0) {
      throw new Error(t("archiveNotesInvalidEnsembleSection"));
    }
  }

  const eligiblePracticeSectionIds = eligibleArchivePracticeSectionIds({
    actuallyRehearsedPieceIds,
    persistedPracticeSectionIds,
    submittedPracticeSections: submittedPracticeSections.map((section) => ({
      id: section.id,
      pieceId: section.piece_id!,
      pieceStatus: section.pieces?.status ?? null,
    })),
  });

  const archiveSummary = nullableText(formData, "archive_summary");
  // Omitted by older clients: preserve private notes rather than clearing them.
  if (formData.has("private_notes")) {
    const privateNotes = String(formData.get("private_notes") ?? "");
    if (privateNotes.length > 4000) {
      const privateNotesTranslations = await getTranslations("rehearsalPrivateNotes");
      throw new Error(privateNotesTranslations("tooLong"));
    }
    const { error } = await supabase.from("rehearsal_private_notes").upsert({
      ensemble_id: ensembleId,
      rehearsal_id: id,
      notes: privateNotes.trim(),
    }, { onConflict: "ensemble_id,rehearsal_id" });
    if (error) throw new Error(error.message);
  }
  const workedOnNotes = nullableText(formData, "worked_on_notes");
  const correctionNotes = nullableText(formData, "correction_notes");
  const homeworkNotes = nullableText(formData, "homework_notes");
  const hasArchiveNotes = Boolean(
    archiveSummary ||
      workedOnNotes ||
      correctionNotes ||
      homeworkNotes ||
      actuallyRehearsedPieceIds.length > 0 ||
      eligiblePracticeSectionIds.length > 0,
  );
  const now = new Date().toISOString();

  const { error: updateError } = await supabase
    .from("rehearsals")
    .update({
      archive_summary: archiveSummary,
      worked_on_notes: workedOnNotes,
      correction_notes: correctionNotes,
      homework_notes: homeworkNotes,
      archived_at: hasArchiveNotes ? rehearsal.archived_at ?? now : null,
      archive_updated_at: hasArchiveNotes ? now : null,
    })
    .eq("ensemble_id", ensembleId)
    .eq("id", id);

  if (updateError) {
    throw new Error(updateError.message);
  }

  const { data: currentPieceLinks, error: currentPieceLinksError } = await supabase
    .from("rehearsal_pieces")
    .select("id, piece_id, planned")
    .eq("rehearsal_id", id);

  if (currentPieceLinksError) {
    throw new Error(currentPieceLinksError.message);
  }

  const currentByPieceId = new Map(
    (currentPieceLinks ?? [])
      .filter((link): link is typeof link & { piece_id: string } => Boolean(link.piece_id))
      .map((link) => [link.piece_id, link]),
  );

  if (actuallyRehearsedPieceIds.length > 0) {
    const { error: pieceError } = await supabase
      .from("rehearsal_pieces")
      .upsert(
        actuallyRehearsedPieceIds.map((pieceId, index) => ({
          rehearsal_id: id,
          piece_id: pieceId,
          planned: currentByPieceId.get(pieceId)?.planned ?? false,
          actually_rehearsed: true,
          worked_on_note: nullableText(formData, `worked_on_note_${pieceId}`),
          sort_order: (index + 1) * 10,
        })),
        { onConflict: "rehearsal_id,piece_id" },
      );

    if (pieceError) {
      throw new Error(pieceError.message);
    }
  }

  const actuallyRehearsedPieceIdSet = new Set(actuallyRehearsedPieceIds);
  const linksToClear = (currentPieceLinks ?? [])
    .filter((link) =>
      Boolean(link.piece_id && !actuallyRehearsedPieceIdSet.has(link.piece_id) && link.planned),
    )
    .map((link) => link.id);
  const linksToDelete = (currentPieceLinks ?? [])
    .filter((link) =>
      Boolean(link.piece_id && !actuallyRehearsedPieceIdSet.has(link.piece_id) && !link.planned),
    )
    .map((link) => link.id);

  if (linksToClear.length > 0) {
    const { error: pieceError } = await supabase
      .from("rehearsal_pieces")
      .update({ actually_rehearsed: false, worked_on_note: null })
      .in("id", linksToClear);

    if (pieceError) {
      throw new Error(pieceError.message);
    }
  }

  if (linksToDelete.length > 0) {
    const { error: pieceError } = await supabase
      .from("rehearsal_pieces")
      .delete()
      .in("id", linksToDelete);

    if (pieceError) {
      throw new Error(pieceError.message);
    }
  }

  await supabase
    .from("rehearsal_practice_sections")
    .delete()
    .eq("rehearsal_id", id);

  if (eligiblePracticeSectionIds.length > 0) {
    const { error: sectionError } = await supabase
      .from("rehearsal_practice_sections")
      .insert(
        eligiblePracticeSectionIds.map((practiceSectionId, index) => ({
          ensemble_id: ensembleId,
          rehearsal_id: id,
          practice_section_id: practiceSectionId,
          sort_order: (index + 1) * 10,
          target_voice_group_id:
            persistedPracticeSectionTargets.get(practiceSectionId) ?? null,
        })),
      );

    if (sectionError) {
      throw new Error(sectionError.message);
    }
  }

  revalidatePath("/");
  revalidatePath("/calendar");
  revalidatePath("/practice");
  revalidatePath("ensemble:/rehearsals");
  revalidatePath("ensemble:/rehearsals/archive");
  revalidatePath("ensemble-admin:/rehearsals");
  revalidatePath(`ensemble-admin:/rehearsals/${id}`);
  revalidatePath(`ensemble-admin:/rehearsals/${id}/archive-notes`);
}

export async function saveRehearsalAttendanceAction(formData: FormData) {
  const [{ ensembleId, supabase }, t] = await Promise.all([
    requireEnsembleAdmin(),
    getTranslations("admin"),
  ]);
  const id = String(formData.get("id") ?? "");
  if (!id) {
    throw new Error("Rehearsal is missing.");
  }

  const { data: rehearsal, error: rehearsalError } = await supabase
    .from("rehearsals")
    .select("starts_at, ends_at, archived_at")
    .eq("ensemble_id", ensembleId)
    .eq("id", id)
    .maybeSingle();

  if (rehearsalError) {
    throw new Error(rehearsalError.message);
  }

  if (!rehearsal) {
    throw new Error("Rehearsal was not found.");
  }

  if (!hasCalendarPeriodEnded(rehearsal.starts_at, rehearsal.ends_at)) {
    throw new Error(t("attendanceAfterEnd"));
  }

  const attendanceModel = await loadRehearsalAttendanceModel(
    supabase,
    ensembleId,
    id,
  );
  const rows = prepareRehearsalAttendanceRows(
    formData,
    attendanceModel,
    id,
    t("attendanceTargetInvalid"),
  );

  if (rows.length > 0) {
    const { error } = await supabase
      .from("rehearsal_attendance")
      .upsert(rows, { onConflict: "rehearsal_id,user_id" });

    if (error) {
      throw new Error(error.message);
    }
  }

  if (!rehearsal.archived_at) {
    const now = new Date().toISOString();
    const { error } = await supabase
      .from("rehearsals")
      .update({
        archived_at: now,
        archive_updated_at: now,
      })
      .eq("ensemble_id", ensembleId)
      .eq("id", id);

    if (error) {
      throw new Error(error.message);
    }
  }

  revalidatePath("/");
  revalidatePath("/calendar");
  revalidatePath("ensemble:/rehearsals/archive");
  revalidatePath("ensemble-admin:/rehearsals");
  revalidatePath(`ensemble-admin:/rehearsals/${id}`);
  revalidatePath(`ensemble-admin:/rehearsals/${id}/archive-notes`);
}

export async function deleteRehearsalAction(formData: FormData) {
  const { ensembleId, supabase } = await requireEnsembleAdmin();
  const id = String(formData.get("id") ?? "");

  if (!id) {
    throw new Error("Rehearsal is missing.");
  }

  const { data, error } = await supabase
    .from("rehearsals")
    .delete()
    .eq("ensemble_id", ensembleId)
    .eq("id", id)
    .select("id")
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }
  if (!data) {
    throw new Error("Rehearsal was not found.");
  }

  revalidatePath("/");
  revalidatePath("/calendar");
  revalidatePath("/practice");
  revalidatePath("ensemble:/rehearsals");
  revalidatePath("ensemble:/rehearsals/archive");
  revalidatePath("admin:");
  revalidatePath("ensemble-admin:/rehearsals");
  revalidatePath("admin:/practice");
  redirect(adminFeedbackUrl("ensemble-admin:/rehearsals", "rehearsal_deleted"));
}

export async function savePracticeAssignmentAction(formData: FormData) {
  const { ensembleId, supabase } =
    await requireEnsembleAdmin();
  const id = String(formData.get("id") ?? "");
  const title = String(formData.get("title") ?? "").trim();
  const audience = await voiceAudience(formData);
  const pieceId = optionalUuid(formData, "piece_id");
  const rehearsalId = optionalUuid(formData, "rehearsal_id");
  const practiceSectionId = optionalUuid(formData, "practice_section_id");

  const range: PracticeTaskRange | null = formData.has("task_range")
    ? parsePracticeTaskRange(JSON.parse(String(formData.get("task_range"))))
    : { ...emptyTaskRange, rangeMode: practiceSectionId ? "existing" : "none", practiceSectionId: practiceSectionId ?? "" };
  const taskT = await getTranslations("practiceTask");
  if (!range) throw new Error(taskT("invalidRange"));
  const { data: savedAssignmentId, error } = await supabase.rpc("save_practice_task", {
    target_ensemble_id: ensembleId,
    target_task: {
      id: id || null, title, description: nullableText(formData, "description"),
      dueAt: optionalDateTime(formData, "due_at"), pieceId, rehearsalId,
      isActive: formData.get("is_active") === "on", audienceScope: audience.audienceScope,
      voiceGroupIds: audience.selectedIds, rangeMode: range.rangeMode,
      practiceSectionId: range.practiceSectionId, range: taskRangePayload(range),
    },
  });

  if (error || !savedAssignmentId) {
    throw new Error(taskT(error?.message?.includes("cannot resolve") ? "mappingUnavailable" : "saveFailed"));
  }

  revalidatePath("ensemble:/practice");
  revalidatePath("ensemble-admin:/practice");
  revalidatePath(`ensemble-admin:/practice/assignments/${savedAssignmentId}`);

  if (!id) {
    redirect(
      adminFeedbackUrl(
        `ensemble-admin:/practice/assignments/${savedAssignmentId}`,
        "assignment_created",
      ),
    );
  }
}

export async function updatePracticeAssignmentStatusAction(formData: FormData) {
  const { ensembleId, supabase } =
    await requireEnsembleAdmin();
  const id = String(formData.get("id") ?? "").trim();
  const status = String(formData.get("status") ?? "").trim();

  if (!id) {
    throw new Error("Practice assignment is missing.");
  }

  if (status !== "active" && status !== "inactive") {
    throw new Error("Please choose a valid assignment status.");
  }

  const { data: assignment, error: assignmentError } = await supabase
    .from("practice_assignments")
    .select("id")
    .eq("ensemble_id", ensembleId)
    .eq("id", id)
    .maybeSingle();

  if (assignmentError) {
    throw new Error(assignmentError.message);
  }

  if (!assignment) {
    throw new Error("Practice assignment was not found.");
  }

  const { error } = await supabase
    .from("practice_assignments")
    .update({ is_active: status === "active" })
    .eq("ensemble_id", ensembleId)
    .eq("id", id);

  if (error) {
    throw new Error(error.message);
  }

  revalidatePath("ensemble:");
  revalidatePath("ensemble:/practice");
  revalidatePath("ensemble-admin:/practice");
  revalidatePath(`ensemble-admin:/practice/assignments/${id}`);
}

export async function deletePracticeAssignmentAction(formData: FormData) {
  const { ensembleId, supabase } =
    await requireEnsembleAdmin();
  const id = String(formData.get("id") ?? "");
  const { data, error } = await supabase
    .from("practice_assignments")
    .delete()
    .eq("ensemble_id", ensembleId)
    .eq("id", id)
    .select("id")
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }
  if (!data) {
    throw new Error("Practice assignment was not found.");
  }

  revalidatePath("ensemble:/practice");
  revalidatePath("ensemble-admin:/practice");
  redirect(
    adminFeedbackUrl(
      "ensemble-admin:/practice",
      "assignment_deleted",
    ),
  );
}

export async function savePracticeSectionAction(formData: FormData) {
  const { supabase, choirContext } = await requireAdmin();
  const id = String(formData.get("id") ?? "");
  const pieceId = String(formData.get("piece_id") ?? "");
  const pieceSlug = String(formData.get("piece_slug") ?? "");
  const title = String(formData.get("title") ?? "").trim();
  const musicXmlRenderer = String(formData.get("musicxml_renderer") ?? "osmd");
  const musicXmlUpload = uploadedPieceStorage(
    formData,
    "uploaded_musicxml_storage_path",
    "uploaded_musicxml_reservation_token",
    "uploaded_musicxml_resource_id",
    choirContext.organizationId,
    pieceId,
    "piece_file",
  );
  const uploadedMusicXmlStoragePath = musicXmlUpload?.objectName ?? null;
  const uploadedMusicXmlFileName = String(
    formData.get("uploaded_musicxml_file_name") ?? "",
  ).trim();
  const uploadedMusicXmlTitle = String(
    formData.get("uploaded_musicxml_title") ?? "",
  ).trim();
  let musicXmlFileId = optionalUuid(formData, "musicxml_file_id");
  let createdMusicXmlFile: { id: string; storage_path: string } | null = null;
  let isManualSection = true;

  const { data: piece, error: pieceError } = await supabase
    .from("pieces")
    .select("id")
    .eq("id", pieceId)
    .eq("slug", pieceSlug)
    .maybeSingle();
  if (pieceError || !piece) {
    if (musicXmlUpload) {
      await removeAndCloseChoirBinding(
        supabase,
        musicXmlUpload.objectName,
        musicXmlUpload.reservationToken,
      );
    }
    throw new Error(pieceError?.message ?? "Piece was not found.");
  }

  if (id) {
    const { data: section, error: sectionError } = await supabase
      .from("practice_sections")
      .select("id, source_rehearsal_id")
      .eq("piece_id", pieceId)
      .eq("id", id)
      .maybeSingle();
    if (sectionError || !section) {
      if (musicXmlUpload) {
        await removeAndCloseChoirBinding(
          supabase,
          musicXmlUpload.objectName,
          musicXmlUpload.reservationToken,
        );
      }
      throw new Error("Difficult passage was not found.");
    }
    isManualSection = section.source_rehearsal_id === null;
  }

  const passageAudiences = isManualSection
    ? await Promise.all(
        (
          await activePieceEnsembleIds(
            supabase,
            pieceId,
          )
        ).map(async (ensembleId) => {
          const audience = await voiceAudience(formData, undefined, {
            audienceScope: `audience_scope_${ensembleId}`,
            voiceGroupIds: `voice_group_ids_${ensembleId}`,
          });
          return {
            ensemble_id: ensembleId,
            audience_scope: audience.audienceScope,
            voice_group_ids: audience.selectedIds,
          };
        }),
      )
    : null;

  const audioFileId = optionalUuid(formData, "audio_file_id");
  if (audioFileId) {
    const { data: audioFile, error: audioFileError } = await supabase
      .from("piece_files")
      .select("id")
      .eq("piece_id", pieceId)
      .eq("file_type", "audio")
      .eq("id", audioFileId)
      .maybeSingle();
    if (audioFileError || !audioFile) {
      if (musicXmlUpload) {
        await removeAndCloseChoirBinding(
          supabase,
          musicXmlUpload.objectName,
          musicXmlUpload.reservationToken,
        );
      }
      throw new Error(audioFileError?.message ?? "Audio file was not found.");
    }
  }

  if (musicXmlFileId && !musicXmlUpload) {
    const { data: musicXmlFile, error: musicXmlFileError } = await supabase
      .from("piece_files")
      .select("id")
      .eq("piece_id", pieceId)
      .eq("file_type", "musicxml")
    .eq("id", musicXmlFileId)
      .maybeSingle();
    if (musicXmlFileError || !musicXmlFile) {
      throw new Error(musicXmlFileError?.message ?? "MusicXML file was not found.");
    }
  }

  if (!allowedMusicXmlRenderers.has(musicXmlRenderer)) {
    if (musicXmlUpload) {
      await removeAndCloseChoirBinding(
        supabase,
        musicXmlUpload.objectName,
        musicXmlUpload.reservationToken,
      );
    }
    throw new Error("Please choose a valid MusicXML renderer.");
  }

  if (uploadedMusicXmlStoragePath) {
    if (!uploadedMusicXmlFileName) {
      await removeAndCloseChoirBinding(
        supabase,
        uploadedMusicXmlStoragePath,
        musicXmlUpload!.reservationToken,
      );
      throw new Error("The uploaded MusicXML file name is missing.");
    }

    let musicXmlSortOrder: number;
    try {
      musicXmlSortOrder = await nextPieceFilePosition(
        supabase,
        pieceId,
        "musicxml",
      );
    } catch (positionError) {
      await removeAndCloseChoirBinding(
        supabase,
        uploadedMusicXmlStoragePath,
        musicXmlUpload!.reservationToken,
      );
      throw positionError;
    }
    // Use the reserved identity without reading the new row in this statement.
    const musicXmlFile = {
      id: musicXmlUpload!.resourceId,
      storage_path: uploadedMusicXmlStoragePath,
    };
    const { error: musicXmlFileError } = await supabase
      .from("piece_files")
      .insert({
        id: musicXmlUpload!.resourceId,
        piece_id: pieceId,
        file_type: "musicxml",
        title: uploadedMusicXmlTitle || uploadedMusicXmlFileName,
        storage_path: uploadedMusicXmlStoragePath,
        sort_order: musicXmlSortOrder,
      });

    if (musicXmlFileError) {
      await removeAndCloseChoirBinding(
        supabase,
        uploadedMusicXmlStoragePath,
        musicXmlUpload!.reservationToken,
      );
      throw new Error(
        musicXmlFileError?.message ?? "The MusicXML file could not be attached.",
      );
    }

    createdMusicXmlFile = musicXmlFile;
    musicXmlFileId = musicXmlFile.id;

    try {
      await finalizeChoirUpload(
        supabase,
        musicXmlUpload!,
        musicXmlFile.id,
      );
    } catch (finalizationError) {
      await supabase
        .from("piece_files")
        .delete()
        .eq("id", musicXmlFile.id);
      await removeAndCloseChoirBinding(
        supabase,
        musicXmlFile.storage_path,
        musicXmlUpload!.reservationToken,
      );
      throw finalizationError;
    }

  }

  const payload = {
    piece_id: pieceId,
    title,
    description: nullableText(formData, "description"),
    start_measure: optionalHalfMeasure(formData, "start_measure"),
    end_measure: optionalHalfMeasure(formData, "end_measure"),
    audio_file_id: audioFileId,
    ...(audioFileId ? { playback_set_id: null } : {}),
    musicxml_file_id: musicXmlFileId,
    musicxml_renderer: musicXmlRenderer,
    musicxml_default_tempo_bpm:
      numberValue(formData, "musicxml_default_tempo_bpm") || 100,
    audio_start_seconds: optionalNumber(formData, "audio_start_seconds"),
    audio_end_seconds: optionalNumber(formData, "audio_end_seconds"),
    default_tempo_percent: numberValue(formData, "default_tempo_percent") || 100,
    is_active: formData.get("is_active") === "on",
  };

  const { data: savedSection, error } = id
    ? await supabase
        .from("practice_sections")
        .update(payload)
        .eq("id", id)
        .select("id")
        .single()
    : await supabase
        .from("practice_sections")
        .insert(payload)
        .select("id")
        .single();

  if (error || !savedSection) {
    if (createdMusicXmlFile) {
      await supabase
        .from("piece_files")
        .delete()
        .eq("id", createdMusicXmlFile.id);
      await removeAndCloseChoirBinding(
        supabase,
        createdMusicXmlFile.storage_path,
        musicXmlUpload!.reservationToken,
      );
    }

    throw new Error(error?.message ?? "The difficult passage could not be saved.");
  }

  if (passageAudiences) {
    const { error: audienceError } = await supabase.rpc(
      "set_ensemble_practice_section_audiences",
      {
        target_piece_id: pieceId,
        target_practice_section_id: savedSection.id,
        target_audiences: passageAudiences,
      },
    );

    if (audienceError) {
      if (!id) {
        await supabase
          .from("practice_sections")
          .delete()
          .eq("id", savedSection.id);
        if (createdMusicXmlFile) {
          await supabase
            .from("piece_files")
            .delete()
            .eq("id", createdMusicXmlFile.id);
          await removeAndCloseChoirBinding(
            supabase,
            createdMusicXmlFile.storage_path,
            musicXmlUpload!.reservationToken,
          );
        }
      }
      throw new Error(audienceError.message);
    }
  }

  revalidatePath(`admin:/pieces/${pieceId}`);
  revalidatePath("/practice");
}

export async function deletePracticeSectionAction(formData: FormData) {
  const { supabase } = await requireAdmin();
  const id = String(formData.get("id") ?? "");

  if (!id) {
    throw new Error("Difficult passage is missing.");
  }

  const { data: section, error: sectionError } = await supabase
    .from("practice_sections")
    .select("piece_id")
    .eq("id", id)
    .maybeSingle();

  if (sectionError) {
    throw new Error(sectionError.message);
  }

  if (!section) {
    throw new Error("Difficult passage was not found.");
  }

  const { error } = await supabase
    .from("practice_sections")
    .delete()
    .eq("id", id);

  if (error) {
    throw new Error(error.message);
  }

  if (section.piece_id) {
    const { data: piece } = await supabase
      .from("pieces")
      .select("slug")
      .eq("id", section.piece_id)
      .maybeSingle();

    revalidatePath(`admin:/pieces/${section.piece_id}`);
    revalidatePath("/practice");

    if (piece?.slug) {
    }

    redirect(adminFeedbackUrl(`admin:/pieces/${section.piece_id}`, "passage_deleted"));
  }

  revalidatePath("/practice");
}
