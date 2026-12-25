import { redirect } from "next/navigation";
import { listAccessibleActiveEnsembles } from "@/lib/ensemble/accessible-ensembles";
import { resolveOrganizationAdminEnsembleDomainHref } from "@/lib/admin-navigation";
import { getAdminRouteContextOrNotFound } from "../_route-context";

export default async function LegacyAdminPracticePage({ params }: {
  params: Promise<{ organizationId: string }>;
}) {
  const { organizationId } = await params;
  const context = await getAdminRouteContextOrNotFound(organizationId);
  const ensembles = await listAccessibleActiveEnsembles(context);
  redirect(
    resolveOrganizationAdminEnsembleDomainHref(
      context.organizationId,
      "practice",
      ensembles.map((ensemble) => ensemble.id),
    ),
  );
}
