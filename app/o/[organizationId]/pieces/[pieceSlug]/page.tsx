import { notFound, redirect } from "next/navigation";
import { listAccessibleActiveEnsembles } from "@/lib/ensemble/accessible-ensembles";
import { buildEnsemblePiecesPath } from "@/lib/access/ensemble-route";
import { getOrganizationRouteContextOrNotFound } from "../../_route-context";

export default async function LegacyOrganizationPieceDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ organizationId: string; pieceSlug: string }>;
  searchParams: Promise<{
    assignment?: string;
    from?: string;
    playbacks?: string;
  }>;
}) {
  const [{ organizationId, pieceSlug }, requested] = await Promise.all([
    params,
    searchParams,
  ]);
  const context = await getOrganizationRouteContextOrNotFound(organizationId);
  const ensembles = await listAccessibleActiveEnsembles(context);

  if (ensembles.length !== 1) notFound();

  const query = new URLSearchParams();
  if (requested.assignment) query.set("assignment", requested.assignment);
  if (requested.from) query.set("from", requested.from);
  if (requested.playbacks) query.set("playbacks", requested.playbacks);

  redirect(
    buildEnsemblePiecesPath(
      context.organizationId,
      ensembles[0].id,
      [pieceSlug],
      query.size > 0 ? query : undefined,
    ),
  );
}
