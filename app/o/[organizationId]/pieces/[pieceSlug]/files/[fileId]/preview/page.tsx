import { notFound, redirect } from "next/navigation";
import { listAccessibleActiveEnsembles } from "@/lib/ensemble/accessible-ensembles";
import { buildEnsemblePiecesPath } from "@/lib/access/ensemble-route";
import { getOrganizationRouteContextOrNotFound } from "../../../../../_route-context";

export default async function LegacyOrganizationPieceFilePreviewPage({
  params,
  searchParams,
}: {
  params: Promise<{
    fileId: string;
    organizationId: string;
    pieceSlug: string;
  }>;
  searchParams: Promise<{ from?: string }>;
}) {
  const [{ fileId, organizationId, pieceSlug }, { from }] = await Promise.all([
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
      [pieceSlug, "files", fileId, "preview"],
      from ? new URLSearchParams({ from }) : undefined,
    ),
  );
}
