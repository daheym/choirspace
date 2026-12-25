import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { InteractiveScoreReadPage } from "@/components/pieces/InteractiveScoreReadPage";
import { ScopedPiecesActivityTracker } from "@/components/pieces/ScopedPiecesActivity";
import { loadVisiblePiece } from "@/lib/pieces/read-model";
import { buildEnsemblePiecesPath } from "@/lib/access/ensemble-route";
import { getEnsembleRouteContextOrNotFound } from "../../../_route-context";

export default async function EnsembleInteractivePiecePage({
  params,
}: {
  params: Promise<{
    ensembleId: string;
    organizationId: string;
    pieceSlug: string;
  }>;
}) {
  const [{ ensembleId, organizationId, pieceSlug }, t] = await Promise.all([
    params,
    getTranslations("pieces"),
  ]);
  const routeContext = await getEnsembleRouteContextOrNotFound(
    organizationId,
    ensembleId,
  );
  if (routeContext.role === "guest") notFound();
  const context = {
    ensembleId: routeContext.ensembleId,
    memberVoiceGroupId:
      routeContext.ensembleMembership?.voiceGroupId ?? null,
    supabase: routeContext.organizationContext.supabase,
    choirContext: routeContext.organizationContext.choirContext,
  } as const;
  const piece = await loadVisiblePiece(context, pieceSlug);
  if (!piece) notFound();

  return (
    <InteractiveScoreReadPage
      backHref={buildEnsemblePiecesPath(
        routeContext.organizationId,
        routeContext.ensembleId,
        [piece.slug],
      )}
      backLabel={t("backToPiece")}
      context={context}
      piece={piece}
      renderActivity={() => (
        <ScopedPiecesActivityTracker
          activity={{
            activityType: "interactive_score_opened",
            resourceId: piece.id,
            resourceType: "interactive_score",
          }}
          ensembleId={routeContext.ensembleId}
          organizationId={routeContext.organizationId}
          pieceId={piece.id}
        />
      )}
    />
  );
}
