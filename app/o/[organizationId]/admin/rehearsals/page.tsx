import { redirect } from "next/navigation";
import { resolveOrganizationAdminEnsembleDomainHref } from "@/lib/admin-navigation";
import { listAccessibleActiveEnsembles } from "@/lib/ensemble/accessible-ensembles";
import { getAdminRouteContextOrNotFound } from "../_route-context";

export default async function OrganizationAdminRehearsalsPage({
  params,
}: {
  params: Promise<{ organizationId: string }>;
}) {
  const { organizationId } = await params;
  const context = await getAdminRouteContextOrNotFound(organizationId);
  const ensembles = await listAccessibleActiveEnsembles(context);
  redirect(
    resolveOrganizationAdminEnsembleDomainHref(
      context.organizationId,
      "rehearsals",
      ensembles.map((ensemble) => ensemble.id),
    ),
  );
}
