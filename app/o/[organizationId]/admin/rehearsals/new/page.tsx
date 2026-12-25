import { redirect } from "next/navigation";
import {
  buildEnsembleAdminDomainPath,
  buildOrganizationAdminEnsembleLauncherPath,
} from "@/lib/admin-navigation";
import { listAccessibleActiveEnsembles } from "@/lib/ensemble/accessible-ensembles";
import { getAdminRouteContextOrNotFound } from "../../_route-context";

export default async function OrganizationAdminNewRehearsalPage({
  params,
}: {
  params: Promise<{ organizationId: string }>;
}) {
  const { organizationId } = await params;
  const context = await getAdminRouteContextOrNotFound(organizationId);
  const ensembles = await listAccessibleActiveEnsembles(context);
  if (ensembles.length !== 1) {
    redirect(
      `${buildOrganizationAdminEnsembleLauncherPath(
        context.organizationId,
        "rehearsals",
      )}?destination=new`,
    );
  }
  redirect(
    buildEnsembleAdminDomainPath(
      context.organizationId,
      ensembles[0].id,
      "rehearsals",
      ["new"],
    ),
  );
}
