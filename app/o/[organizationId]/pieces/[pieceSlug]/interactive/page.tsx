import { notFound, redirect } from "next/navigation";
import { listAccessibleActiveEnsembles } from "@/lib/ensemble/accessible-ensembles";
import { buildEnsemblePiecesPath } from "@/lib/access/ensemble-route";
import { getOrganizationRouteContextOrNotFound } from "../../../_route-context";

export default async function LegacyOrganizationInteractivePiecePage({
  params,
}: {
  params: Promise<{ organizationId: string; pieceSlug: string }>;
}) {
  const { organizationId, pieceSlug } = await params;
  const context = await getOrganizationRouteContextOrNotFound(organizationId);
  const ensembles = await listAccessibleActiveEnsembles(context);

  if (ensembles.length !== 1) notFound();

  redirect(
    buildEnsemblePiecesPath(context.organizationId, ensembles[0].id, [
      pieceSlug,
      "interactive",
    ]),
  );
}
