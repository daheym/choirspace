import { notFound } from "next/navigation";
import { RehearsalsReadPage } from "@/components/rehearsals/RehearsalsReadPage";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";
import {
  buildEnsembleRehearsalsPath,
  buildEnsembleScopedPath,
} from "@/lib/access/ensemble-route";
import { getEnsembleRouteContextOrNotFound } from "../_route-context";

export default async function EnsembleRehearsalsPage({
  params,
}: {
  params: Promise<{ ensembleId: string; organizationId: string }>;
}) {
  const { ensembleId, organizationId } = await params;
  const context = await getEnsembleRouteContextOrNotFound(
    organizationId,
    ensembleId,
  );
  if (context.role === "guest") notFound();

  return (
    <RehearsalsReadPage
      archiveHref={buildEnsembleRehearsalsPath(
        context.organizationId,
        context.ensembleId,
        ["archive"],
      )}
      context={context}
      listHref={buildEnsembleRehearsalsPath(
        context.organizationId,
        context.ensembleId,
      )}
      navigation={rehearsalNavigation(context.organizationId, context.ensembleId)}
      period="upcoming"
    />
  );
}

function rehearsalNavigation(organizationId: string, ensembleId: string) {
  return {
    detailHref: (rehearsalId: string) =>
      buildEnsembleRehearsalsPath(organizationId, ensembleId, [rehearsalId]),
    assignmentHref: (assignmentId: string) =>
      buildEnsembleScopedPath(organizationId, ensembleId, [
        "practice",
        "assignments",
        assignmentId,
      ]),
    pieceHref: (pieceSlug: string, suffix = "") =>
      `${buildOrganizationScopedPath(organizationId, ["pieces", pieceSlug])}${suffix}`,
  };
}
