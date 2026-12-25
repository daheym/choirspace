import "server-only";

import type { AdminRouteContext } from "@/lib/access/admin-route-context";
import {
  roleHasCapability,
} from "@/lib/access/organization-access";

export type AdminOverviewModel = Readonly<{
  counts: Readonly<{
    activeAssignments: number;
    calendarEvents: number;
    members: number;
    pendingMembers: number;
    pieces: number;
    projects: number;
    rehearsals: number;
  }>;
  engagement: Readonly<{
    activeMemberCount: number;
    activeThisMonth: number;
    activeThisWeek: number;
  }>;
  organizationId: string;
  primaryEnsembleId: string | null;
}>;

export async function loadAdminOverview(
  context: AdminRouteContext,
): Promise<AdminOverviewModel> {
  const { supabase, choirContext } = context;
  const organizationId = choirContext.organizationId;
  if (
    choirContext.status !== "active" ||
    !roleHasCapability(
      choirContext.role,
      "content_management",
    )
  ) {
    throw new Error("An active organization owner or admin is required.");
  }

  const [
    piecesResult,
    assignmentsResult,
    rehearsalsResult,
    membersResult,
    pendingMembersResult,
    calendarEventsResult,
    projectsResult,
    engagementResult,
    primaryEnsembleResult,
  ] = await Promise.all([
    supabase
      .from("pieces")
      .select("*", { count: "exact", head: true }),
    supabase
      .from("practice_assignments")
      .select("*", { count: "exact", head: true })
      .eq("is_active", true),
    supabase
      .from("rehearsals")
      .select("*", { count: "exact", head: true }),
    supabase
      .from("organization_memberships")
      .select("*", { count: "exact", head: true }),
    supabase
      .from("organization_memberships")
      .select("*", { count: "exact", head: true })
      .eq("status", "pending"),
    supabase
      .from("calendar_events")
      .select("*", { count: "exact", head: true }),
    supabase
      .from("projects")
      .select("*", { count: "exact", head: true }),
    supabase.rpc("get_admin_engagement_overview", {
    }),
    supabase
      .from("ensembles")
      .select("id")
      .eq("status", "active")
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true })
      .order("id", { ascending: true })
      .limit(1)
      .maybeSingle(),
  ]);

  for (const result of [
    piecesResult,
    assignmentsResult,
    rehearsalsResult,
    membersResult,
    pendingMembersResult,
    calendarEventsResult,
    projectsResult,
    engagementResult,
    primaryEnsembleResult,
  ]) {
    if (result.error) {
      throw result.error;
    }
  }

  const engagement = engagementResult.data?.[0];

  return Object.freeze({
    counts: Object.freeze({
      activeAssignments: assignmentsResult.count ?? 0,
      calendarEvents: calendarEventsResult.count ?? 0,
      members: membersResult.count ?? 0,
      pendingMembers: pendingMembersResult.count ?? 0,
      pieces: piecesResult.count ?? 0,
      projects: projectsResult.count ?? 0,
      rehearsals: rehearsalsResult.count ?? 0,
    }),
    engagement: Object.freeze({
      activeMemberCount: engagement?.active_member_count ?? 0,
      activeThisMonth: engagement?.active_this_month ?? 0,
      activeThisWeek: engagement?.active_this_week ?? 0,
    }),
    organizationId,
    primaryEnsembleId: primaryEnsembleResult.data?.id ?? null,
  });
}
