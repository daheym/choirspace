import { notFound, redirect } from "next/navigation";
import { listAccessibleActiveEnsembles } from "@/lib/ensemble/accessible-ensembles";
import { buildEnsemblePiecesPath } from "@/lib/access/ensemble-route";
import { getOrganizationRouteContextOrNotFound } from "../_route-context";

export default async function LegacyOrganizationPiecesPage({
  params,
  searchParams,
}: {
  params: Promise<{ organizationId: string }>;
  searchParams: Promise<{ view?: string }>;
}) {
  const [{ organizationId }, { view }] = await Promise.all([
    params,
    searchParams,
  ]);
  const context = await getOrganizationRouteContextOrNotFound(organizationId);
  const ensembles = await listAccessibleActiveEnsembles(context);

  if (ensembles.length !== 1) notFound();

  redirect(
    buildEnsemblePiecesPath(
      context.organizationId,
      ensembles[0].id,
      [],
      view ? new URLSearchParams({ view }) : undefined,
    ),
  );
}
