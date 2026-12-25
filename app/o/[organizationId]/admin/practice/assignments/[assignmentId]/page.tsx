import { notFound, redirect } from "next/navigation";
import { listAccessibleActiveEnsembles } from "@/lib/ensemble/accessible-ensembles";
import { buildEnsembleAdminPracticePath } from "@/lib/access/ensemble-route";
import { getAdminRouteContextOrNotFound } from "../../../_route-context";

export default async function LegacyAdminPracticeAssignmentPage({ params }: {
  params: Promise<{ assignmentId: string; organizationId: string }>;
}) {
  const { assignmentId, organizationId } = await params;
  const context = await getAdminRouteContextOrNotFound(organizationId);
  const [ensembles, assignmentResult] = await Promise.all([
    listAccessibleActiveEnsembles(context),
    context.supabase
      .from("practice_assignments")
      .select("id, ensemble_id")
      .eq("id", assignmentId)
      .maybeSingle(),
  ]);
  const assignment = assignmentResult.data;
  if (
    assignmentResult.error ||
    !assignment ||
    !ensembles.some((ensemble) => ensemble.id === assignment.ensemble_id)
  ) {
    notFound();
  }
  redirect(
    buildEnsembleAdminPracticePath(
      context.organizationId,
      assignment.ensemble_id!,
      ["assignments", assignmentId],
    ),
  );
}
