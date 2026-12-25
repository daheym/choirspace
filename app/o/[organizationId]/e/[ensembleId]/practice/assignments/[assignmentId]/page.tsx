import { notFound } from "next/navigation";
import { PracticeAssignmentReadPage } from "@/components/practice/PracticeAssignmentReadPage";
import {
  ScopedPracticeActivityTracker,
  ScopedPracticeCompletionButton,
} from "@/components/practice/ScopedPracticeMutations";
import {
  buildEnsemblePiecesPath,
  buildEnsembleScopedPath,
} from "@/lib/access/ensemble-route";
import { getEnsembleRouteContextOrNotFound } from "../../../_route-context";

export default async function EnsemblePracticeAssignmentPage({ params }: {
  params: Promise<{
    assignmentId: string;
    ensembleId: string;
    organizationId: string;
  }>;
}) {
  const { assignmentId, ensembleId, organizationId } = await params;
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
    <PracticeAssignmentReadPage
      assignmentId={assignmentId}
      backHref={buildEnsembleScopedPath(
        routeContext.organizationId,
        routeContext.ensembleId,
        ["practice"],
      )}
      context={context}
      linkedPieceHref={(pieceSlug, id) =>
        `${buildEnsemblePiecesPath(
          routeContext.organizationId,
          routeContext.ensembleId,
          [pieceSlug],
          new URLSearchParams({ assignment: id }),
        )}#assignment-${encodeURIComponent(id)}`
      }
      writeSlots={{
        renderActivityTracker: (activity) => (
          <ScopedPracticeActivityTracker
            activity={activity}
            ensembleId={routeContext.ensembleId}
            organizationId={routeContext.organizationId}
          />
        ),
        renderAssignmentCompletion: (props) => (
          <ScopedPracticeCompletionButton {...props} />
        ),
      }}
    />
  );
}
