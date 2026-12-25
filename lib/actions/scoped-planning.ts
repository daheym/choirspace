"use server";

import { createClient } from "@/lib/supabase/server";
import {
  resolveOrganizationAccess,
  ChoirContextError,
  type ChoirContext,
} from "@/lib/access/organization-access";
import { parseOrganizationRouteId } from "@/lib/access/organization-route";
import { assertWritesEnabled } from "@/lib/write-freeze";

const canonicalUuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type ScopedPlanningActivityResult = Readonly<
  | { ok: true }
  | { ok: false; error: "planning_activity_failed" }
>;

const activityFailed = Object.freeze({
  ok: false,
  error: "planning_activity_failed",
} as const);
const activitySucceeded = Object.freeze({ ok: true } as const);

export async function recordScopedCalendarViewedAction(
  organizationId: string,
): Promise<ScopedPlanningActivityResult> {
  return recordScopedPlanningActivity(organizationId, {
    activityType: "calendar_viewed",
    resourceId: null,
    resourceType: null,
    target: "calendar",
  });
}

export async function recordScopedRehearsalDetailViewedAction(
  organizationId: string,
  rehearsalId: string,
): Promise<ScopedPlanningActivityResult> {
  return recordScopedPlanningActivity(organizationId, {
    activityType: "rehearsal_detail_viewed",
    resourceId: rehearsalId,
    resourceType: "rehearsal",
    target: "rehearsal",
  });
}

export async function recordScopedConcertDetailViewedAction(
  organizationId: string,
  concertId: string,
): Promise<ScopedPlanningActivityResult> {
  return recordScopedPlanningActivity(organizationId, {
    activityType: "concert_detail_viewed",
    resourceId: concertId,
    resourceType: "concert",
    target: "concert",
  });
}

type AuthenticatedSupabaseClient = Awaited<ReturnType<typeof createClient>>;

type ScopedPlanningBoundary = Readonly<{
  organizationId: string;
  supabase: AuthenticatedSupabaseClient;
  choirContext: ChoirContext;
}>;

type ScopedPlanningActivity = Readonly<
  | {
      activityType: "calendar_viewed";
      resourceId: null;
      resourceType: null;
      target: "calendar";
    }
  | {
      activityType: "rehearsal_detail_viewed";
      resourceId: string;
      resourceType: "rehearsal";
      target: "rehearsal";
    }
  | {
      activityType: "concert_detail_viewed";
      resourceId: string;
      resourceType: "concert";
      target: "concert";
    }
>;

async function recordScopedPlanningActivity(
  submittedOrganizationId: string,
  activity: ScopedPlanningActivity,
): Promise<ScopedPlanningActivityResult> {
  assertWritesEnabled();

  const boundary = await resolveScopedPlanningBoundary(
    submittedOrganizationId,
    activity.resourceId,
  );
  if (!boundary) {
    return activityFailed;
  }

  const { supabase } = boundary;
  const targetIsAuthorized = await resolvePlanningActivityTarget(
    supabase,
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
    console.error("Failed to record scoped planning activity.", {
      activityType: activity.activityType,
      code: error.code,
      message: error.message,
    });
    return activityFailed;
  }

  return activitySucceeded;
}

async function resolveScopedPlanningBoundary(
  submittedOrganizationId: string,
  submittedResourceId: string | null,
): Promise<ScopedPlanningBoundary | null> {
  if (typeof submittedOrganizationId !== "string") {
    return null;
  }

  const parsedOrganizationId = parseOrganizationRouteId(
    submittedOrganizationId,
  );
  if (
    !parsedOrganizationId.ok ||
    (submittedResourceId !== null &&
      (typeof submittedResourceId !== "string" ||
        !canonicalUuidPattern.test(submittedResourceId)))
  ) {
    return null;
  }

  let choirContext: ChoirContext;
  try {
    choirContext = await resolveOrganizationAccess(
      parsedOrganizationId.organizationId,
      "content_read",
    );
  } catch (error) {
    if (error instanceof ChoirContextError) {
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
    organizationId: parsedOrganizationId.organizationId,
    supabase,
    choirContext,
  };
}

async function resolvePlanningActivityTarget(
  supabase: AuthenticatedSupabaseClient,
  activity: ScopedPlanningActivity,
) {
  if (activity.target === "calendar") {
    return activity.resourceId === null && activity.resourceType === null;
  }

  if (activity.target === "rehearsal") {
    const { data: rehearsal, error } = await supabase
      .from("rehearsals")
      .select(
        "id, ensemble_id, member_hidden_at",
      )
      .eq("id", activity.resourceId)
      .is("member_hidden_at", null)
      .maybeSingle();

    return Boolean(
      !error &&
        rehearsal &&
        rehearsal.id === activity.resourceId &&
        rehearsal.ensemble_id !== null &&
        rehearsal.member_hidden_at === null,
    );
  }

  const { data: concert, error } = await supabase
    .from("projects")
    .select("id, is_published")
    .eq("id", activity.resourceId)
    .eq("is_published", true)
    .maybeSingle();

  return Boolean(
    !error &&
      concert &&
      concert.id === activity.resourceId &&
      concert.is_published === true,
  );
}
