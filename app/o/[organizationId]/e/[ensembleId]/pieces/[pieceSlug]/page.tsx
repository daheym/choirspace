import { getTranslations } from "next-intl/server";
import { PieceDetailReadPage } from "@/components/pieces/PieceDetailReadPage";
import { ScopedPiecesActivityTracker } from "@/components/pieces/ScopedPiecesActivity";
import { ScopedPracticeCompletionButton } from "@/components/practice/ScopedPracticeMutations";
import { buildEnsemblePiecesPath } from "@/lib/access/ensemble-route";
import { getEnsembleRouteContextOrNotFound } from "../../_route-context";

export default async function EnsemblePieceDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{
    ensembleId: string;
    organizationId: string;
    pieceSlug: string;
  }>;
  searchParams: Promise<{
    assignment?: string;
    from?: string;
    passage?: string;
    playbacks?: string;
  }>;
}) {
  const [
    { ensembleId, organizationId, pieceSlug },
    { assignment, from, passage, playbacks },
    navigationT,
  ] = await Promise.all([
    params,
    searchParams,
    getTranslations("navigation"),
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
  const detailBasePath = buildEnsemblePiecesPath(
    routeContext.organizationId,
    routeContext.ensembleId,
    [pieceSlug],
  );

  return (
    <PieceDetailReadPage
      assignmentId={assignment}
      context={context}
      navigation={{
        detailBasePath,
        guestBackHref: buildEnsemblePiecesPath(
          routeContext.organizationId,
          routeContext.ensembleId,
        ),
        guestBackLabel: navigationT("pieces"),
        memberBackHref: (view) =>
          buildEnsemblePiecesPath(
            routeContext.organizationId,
            routeContext.ensembleId,
            [],
            new URLSearchParams({ view }),
          ),
      }}
      pieceSlug={pieceSlug}
      requestedPlaybackFilter={playbacks}
      requestedPracticePassage={passage}
      requestedView={from}
      writeSlots={{
        activityOrganizationId: routeContext.organizationId,
        renderActivityTracker: (activity, pieceId) => (
          <ScopedPiecesActivityTracker
            activity={activity}
            ensembleId={routeContext.ensembleId}
            organizationId={routeContext.organizationId}
            pieceId={pieceId}
          />
        ),
        renderAssignmentCompletion: (props) => (
          <ScopedPracticeCompletionButton {...props} />
        ),
      }}
    />
  );
}
