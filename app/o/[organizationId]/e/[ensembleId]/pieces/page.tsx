import {
  PiecesReadPage,
  type PiecesReadNavigation,
} from "@/components/pieces/PiecesReadPage";
import type { PieceListView } from "@/lib/pieces";
import { buildEnsemblePiecesPath } from "@/lib/access/ensemble-route";
import { getEnsembleRouteContextOrNotFound } from "../_route-context";

export default async function EnsemblePiecesPage({
  params,
  searchParams,
}: {
  params: Promise<{ ensembleId: string; organizationId: string }>;
  searchParams: Promise<{ view?: string }>;
}) {
  const [{ ensembleId, organizationId }, { view }] = await Promise.all([
    params,
    searchParams,
  ]);
  const routeContext = await getEnsembleRouteContextOrNotFound(
    organizationId,
    ensembleId,
  );
  const context = {
    ensembleId: routeContext.ensembleId,
    memberVoiceGroupId:
      routeContext.ensembleMembership?.voiceGroupId ?? null,
    supabase: routeContext.organizationContext.supabase,
    choirContext: routeContext.organizationContext.choirContext,
  } as const;
  const navigation: PiecesReadNavigation = {
    detailHref: (pieceSlug, fromView) =>
      ensemblePieceDetailHref(
        routeContext.organizationId,
        routeContext.ensembleId,
        pieceSlug,
        fromView,
      ),
    homeHref: null,
    listHref: (listView) =>
      buildEnsemblePiecesPath(
        routeContext.organizationId,
        routeContext.ensembleId,
        [],
        new URLSearchParams({ view: listView }),
      ),
  };

  return (
    <PiecesReadPage
      context={context}
      navigation={navigation}
      requestedView={view}
    />
  );
}

function ensemblePieceDetailHref(
  organizationId: string,
  ensembleId: string,
  pieceSlug: string,
  fromView: PieceListView,
) {
  return buildEnsemblePiecesPath(
    organizationId,
    ensembleId,
    [pieceSlug],
    new URLSearchParams({ from: fromView }),
  );
}
