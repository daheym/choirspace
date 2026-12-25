import { redirect } from "next/navigation";
import { EnsembleSelectionPage } from "@/components/ensemble/EnsembleSelectionPage";
import { listAccessibleActiveEnsembles } from "@/lib/ensemble/accessible-ensembles";
import { buildEnsembleRootPath } from "@/lib/access/ensemble-route";
import { getOrganizationRouteContextOrNotFound } from "./_route-context";

export default async function OrganizationHomePage({
  params,
}: {
  params: Promise<{ organizationId: string }>;
}) {
  const { organizationId } = await params;
  const routeContext = await getOrganizationRouteContextOrNotFound(
    organizationId,
  );
  const ensembles = await listAccessibleActiveEnsembles(routeContext);

  if (ensembles.length === 1) {
    redirect(
      buildEnsembleRootPath(routeContext.organizationId, ensembles[0].id),
    );
  }

  return (
    <EnsembleSelectionPage
      showOwnerSetup={routeContext.choirContext.role === "owner"}
      ensembles={ensembles}
      organizationId={routeContext.organizationId}
    />
  );
}
