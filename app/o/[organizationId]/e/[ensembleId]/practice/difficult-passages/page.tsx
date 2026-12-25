import { notFound } from "next/navigation";
import { DifficultPassagesReadPage } from "@/components/practice/DifficultPassagesReadPage";
import {
  buildEnsemblePiecesPath,
  buildEnsembleScopedPath,
} from "@/lib/access/ensemble-route";
import { getEnsembleRouteContextOrNotFound } from "../../_route-context";

export default async function EnsembleDifficultPassagesPage({ params }: {
  params: Promise<{ ensembleId: string; organizationId: string }>;
}) {
  const { ensembleId, organizationId } = await params;
  const routeContext = await getEnsembleRouteContextOrNotFound(
    organizationId,
    ensembleId,
  );
  if (routeContext.role === "guest") notFound();

  const context = {
    ensembleId: routeContext.ensembleId,
    memberVoiceGroupId: routeContext.ensembleMembership?.voiceGroupId ?? null,
    supabase: routeContext.organizationContext.supabase,
    choirContext: routeContext.organizationContext.choirContext,
  } as const;

  return (
    <DifficultPassagesReadPage
      backHref={buildEnsembleScopedPath(
        routeContext.organizationId,
        routeContext.ensembleId,
        ["practice"],
      )}
      context={context}
      pieceHref={(pieceSlug, passageId) =>
        `${buildEnsemblePiecesPath(
          routeContext.organizationId,
          routeContext.ensembleId,
          [pieceSlug],
          new URLSearchParams({ passage: passageId }),
        )}#passage-${encodeURIComponent(passageId)}`
      }
    />
  );
}
