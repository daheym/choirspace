import { notFound, redirect } from "next/navigation";
import {
  buildLegacyMemberDestination,
  resolveLegacyMemberRouteContext,
} from "@/lib/access/legacy-member-route";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";

export default async function PracticeAssignmentPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const context = await resolveLegacyMemberRouteContext(
    buildLegacyMemberDestination(["practice", "assignments", id]),
  );

  if (context.choirContext.role === "guest") {
    notFound();
  }

  const { data: assignment } = await context.supabase
    .from("practice_assignments")
    .select("id")
    .eq("id", id)
    .eq("is_active", true)
    .maybeSingle();

  if (!assignment) {
    notFound();
  }

  redirect(
    buildOrganizationScopedPath(context.organizationId, [
      "practice",
      "assignments",
      assignment.id,
    ]),
  );
}
