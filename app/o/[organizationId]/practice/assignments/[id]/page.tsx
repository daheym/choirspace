import { notFound, redirect } from "next/navigation";
import { listAccessibleActiveEnsembles } from "@/lib/ensemble/accessible-ensembles";
import { buildEnsembleScopedPath } from "@/lib/access/ensemble-route";
import { getOrganizationRouteContextOrNotFound } from "../../../_route-context";

export default async function LegacyOrganizationPracticeAssignmentPage({ params }: {
  params: Promise<{ id: string; organizationId: string }>;
}) {
  const { id, organizationId } = await params;
  const context = await getOrganizationRouteContextOrNotFound(organizationId);
  if (context.choirContext.role === "guest") notFound();

  const ensembles = await listAccessibleActiveEnsembles(context);
  if (ensembles.length !== 1) notFound();

  redirect(
    buildEnsembleScopedPath(context.organizationId, ensembles[0].id, [
      "practice",
      "assignments",
      id,
    ]),
  );
}
