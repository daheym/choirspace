import { notFound, redirect } from "next/navigation";
import { EnsembleSelectionPage } from "@/components/ensemble/EnsembleSelectionPage";
import { listAccessibleActiveEnsembles } from "@/lib/ensemble/accessible-ensembles";
import { buildEnsembleRehearsalsPath } from "@/lib/access/ensemble-route";
import { getOrganizationRouteContextOrNotFound } from "../_route-context";

export default async function OrganizationRehearsalsPage({ params }: {
  params: Promise<{ organizationId: string }>;
}) {
  const { organizationId } = await params;
  const context = await getOrganizationRouteContextOrNotFound(organizationId);
  if (context.choirContext.role === "guest") notFound();

  const ensembles = await listAccessibleActiveEnsembles(context);
  if (ensembles.length === 1) {
    redirect(buildEnsembleRehearsalsPath(context.organizationId, ensembles[0].id));
  }

  return (
    <EnsembleSelectionPage
      destinationSegments={["rehearsals"]}
      ensembles={ensembles}
      organizationId={context.organizationId}
    />
  );
}
