import { notFound } from "next/navigation";
import {
  PracticeReadPage,
  type PracticeReadNavigation,
} from "@/components/practice/PracticeReadPage";
import {
  ScopedPracticeActivityLink,
  ScopedPracticeActivityTracker,
  ScopedPracticeCompletionButton,
} from "@/components/practice/ScopedPracticeMutations";
import {
  buildEnsemblePiecesPath,
  buildEnsembleScopedPath,
} from "@/lib/access/ensemble-route";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";
import { getEnsembleRouteContextOrNotFound } from "../_route-context";

export default async function EnsemblePracticePage({ params }: {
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
  const navigation: PracticeReadNavigation = {
    assignmentHref: (assignmentId, pieceSlug) =>
      pieceSlug
        ? `${buildEnsemblePiecesPath(
            routeContext.organizationId,
            routeContext.ensembleId,
            [pieceSlug],
            new URLSearchParams({ assignment: assignmentId }),
          )}#assignment-${encodeURIComponent(assignmentId)}`
        : buildEnsembleScopedPath(
            routeContext.organizationId,
            routeContext.ensembleId,
            ["practice", "assignments", assignmentId],
          ),
    difficultPassagesHref: buildEnsembleScopedPath(
      routeContext.organizationId,
      routeContext.ensembleId,
      ["practice", "difficult-passages"],
    ),
    learningHref: buildOrganizationScopedPath(routeContext.organizationId, [
      "learning",
    ]),
    pieceHref: (pieceSlug, suffix = "") =>
      `${buildEnsemblePiecesPath(
        routeContext.organizationId,
        routeContext.ensembleId,
        [pieceSlug],
      )}${suffix}`,
    piecesHref: buildEnsemblePiecesPath(
      routeContext.organizationId,
      routeContext.ensembleId,
    ),
  };

  return (
    <PracticeReadPage
      context={context}
      navigation={navigation}
      writeSlots={{
        renderActivityLink: ({ activity, children, className, href }) => (
          <ScopedPracticeActivityLink
            activity={activity}
            className={className}
            ensembleId={routeContext.ensembleId}
            href={href}
            organizationId={routeContext.organizationId}
          >
            {children}
          </ScopedPracticeActivityLink>
        ),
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
