"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import type { ChoirContext } from "@/lib/access/organization-access";
import { parseOrganizationRouteId } from "@/lib/access/organization-route";
import {
  buildEnsembleScopedPath,
  parseEnsembleRouteId,
} from "@/lib/access/ensemble-route";
import {
  EnsembleRouteContextError,
  getEnsembleRouteContext,
} from "@/lib/access/ensemble-route-context";
import { assertWritesEnabled } from "@/lib/write-freeze";

const canonicalUuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type ScopedPracticeActivity = Readonly<
  | {
      activityType: "assignment_opened";
      resourceType: "practice_assignment";
      resourceId: string;
    }
  | {
      activityType: "practice_notes_viewed";
      resourceType: "practice_notes" | "rehearsal_notes";
      resourceId: string;
    }
>;

export type ScopedPracticeMutationResult = Readonly<
  | { ok: true }
  | { ok: false; error: "practice_mutation_failed" }
>;

const mutationFailed = Object.freeze({
  ok: false,
  error: "practice_mutation_failed",
} as const);
const mutationSucceeded = Object.freeze({ ok: true } as const);

export async function completeScopedPracticeAssignmentAction(
  organizationId: string,
  ensembleId: string,
  assignmentId: string,
): Promise<ScopedPracticeMutationResult> {
  assertWritesEnabled();

  const boundary = await resolveScopedPracticeBoundary(
    organizationId,
    ensembleId,
    assignmentId,
  );
  if (!boundary) {
    return mutationFailed;
  }

  const {
    ensembleId: exactEnsembleId,
    organizationId: exactOrganizationId,
    supabase,
  } = boundary;
  const assignment = await resolvePracticeAssignment(
    supabase,
    exactEnsembleId,
    assignmentId,
  );

  if (!assignment) {
    return mutationFailed;
  }

  const { error } = await supabase.rpc("complete_practice_assignment", {
    target_ensemble_id: exactEnsembleId,
    target_assignment_id: assignment.id,
  });

  if (error) {
    logScopedPracticeFailure("completion", error);
    return mutationFailed;
  }

  revalidatePath(buildEnsembleScopedPath(exactOrganizationId, exactEnsembleId));
  revalidatePath(buildEnsembleScopedPath(
    exactOrganizationId,
    exactEnsembleId,
    ["practice"],
  ));
  revalidatePath(
    buildEnsembleScopedPath(exactOrganizationId, exactEnsembleId, [
      "practice",
      "assignments",
      assignment.id,
    ]),
  );

  return mutationSucceeded;
}

export async function recordScopedPracticeActivityAction(
  organizationId: string,
  ensembleId: string,
  activity: ScopedPracticeActivity,
): Promise<ScopedPracticeMutationResult> {
  assertWritesEnabled();

  const parsedActivity = parseScopedPracticeActivity(activity);
  if (!parsedActivity) {
    return mutationFailed;
  }

  const boundary = await resolveScopedPracticeBoundary(
    organizationId,
    ensembleId,
    parsedActivity.resourceId,
  );
  if (!boundary) {
    return mutationFailed;
  }

  const {
    ensembleId: exactEnsembleId,
    supabase,
  } = boundary;
  const targetExists = await resolvePracticeActivityTarget(
    supabase,
    exactEnsembleId,
    parsedActivity,
  );

  if (!targetExists) {
    return mutationFailed;
  }

  const { error } = await supabase.rpc("record_meaningful_activity", {
    target_activity_type: parsedActivity.activityType,
    target_resource_type: parsedActivity.resourceType,
    target_resource_id: parsedActivity.resourceId,
  });

  if (error) {
    logScopedPracticeFailure("activity", error);
    return mutationFailed;
  }

  return mutationSucceeded;
}

type AuthenticatedSupabaseClient = Awaited<ReturnType<typeof createClient>>;

type ScopedPracticeBoundary = Readonly<{
  ensembleId: string;
  organizationId: string;
  supabase: AuthenticatedSupabaseClient;
  choirContext: ChoirContext;
}>;

async function resolveScopedPracticeBoundary(
  submittedOrganizationId: string,
  submittedEnsembleId: string,
  submittedResourceId: string,
): Promise<ScopedPracticeBoundary | null> {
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
    typeof submittedResourceId !== "string" ||
    !canonicalUuidPattern.test(submittedResourceId)
  ) {
    return null;
  }

  let choirContext: ChoirContext;
  try {
    const routeContext = await getEnsembleRouteContext(
      parsedOrganizationId.organizationId,
      parsedEnsembleId.ensembleId,
    );
    choirContext = routeContext.organizationContext.choirContext;
  } catch (error) {
    if (error instanceof EnsembleRouteContextError) {
      return null;
    }
    throw error;
  }

  if (choirContext.organizationId !== parsedOrganizationId.organizationId) {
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

async function resolvePracticeAssignment(
  supabase: AuthenticatedSupabaseClient,
  ensembleId: string,
  assignmentId: string,
) {
  const { data: assignment, error } = await supabase
    .from("practice_assignments")
    .select("id, ensemble_id, is_active")
    .eq("ensemble_id", ensembleId)
    .eq("id", assignmentId)
    .eq("is_active", true)
    .maybeSingle();

  if (
    error ||
    !assignment ||
    assignment.id !== assignmentId ||
    assignment.ensemble_id !== ensembleId ||
    assignment.is_active !== true
  ) {
    return null;
  }

  return assignment;
}

async function resolvePracticeActivityTarget(
  supabase: AuthenticatedSupabaseClient,
  ensembleId: string,
  activity: ScopedPracticeActivity,
) {
  if (activity.resourceType === "practice_assignment") {
    return Boolean(
      await resolvePracticeAssignment(
        supabase,
        ensembleId,
        activity.resourceId,
      ),
    );
  }

  if (activity.resourceType === "practice_notes") {
    const { data: piece, error } = await supabase
      .from("pieces")
      .select("id, is_visible, practice_note, ensemble_pieces!inner(ensemble_id, status)")
      .eq("ensemble_pieces.ensemble_id", ensembleId)
      .eq("ensemble_pieces.status", "active")
      .eq("id", activity.resourceId)
      .eq("is_visible", true)
      .not("practice_note", "is", null)
      .maybeSingle();

    return Boolean(
      !error &&
        piece &&
        piece.id === activity.resourceId &&
        piece.is_visible === true &&
        piece.practice_note !== null,
    );
  }

  const { data: rehearsal, error } = await supabase
    .from("rehearsals")
    .select("id, ensemble_id, member_hidden_at")
    .eq("ensemble_id", ensembleId)
    .eq("id", activity.resourceId)
    .is("member_hidden_at", null)
    .maybeSingle();

  return Boolean(
    !error &&
      rehearsal &&
      rehearsal.id === activity.resourceId &&
      rehearsal.ensemble_id === ensembleId &&
      rehearsal.member_hidden_at === null,
  );
}

function parseScopedPracticeActivity(
  value: ScopedPracticeActivity,
): ScopedPracticeActivity | null {
  if (
    !value ||
    typeof value !== "object" ||
    typeof value.activityType !== "string" ||
    typeof value.resourceType !== "string" ||
    typeof value.resourceId !== "string" ||
    !canonicalUuidPattern.test(value.resourceId)
  ) {
    return null;
  }

  if (
    (value.activityType === "assignment_opened" &&
      value.resourceType === "practice_assignment") ||
    (value.activityType === "practice_notes_viewed" &&
      (value.resourceType === "practice_notes" ||
        value.resourceType === "rehearsal_notes"))
  ) {
    return value;
  }

  return null;
}

function logScopedPracticeFailure(
  mutation: "activity" | "completion",
  error: Readonly<{ code?: string; message?: string }>,
) {
  console.error(`Failed to record scoped Practice ${mutation}.`, {
    code: error.code,
    message: error.message,
  });
}
