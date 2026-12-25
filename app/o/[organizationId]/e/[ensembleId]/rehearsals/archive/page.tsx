import { notFound } from "next/navigation";
import { RehearsalsReadPage } from "@/components/rehearsals/RehearsalsReadPage";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";
import {
  buildEnsembleRehearsalsPath,
  buildEnsembleScopedPath,
} from "@/lib/access/ensemble-route";
import { getEnsembleRouteContextOrNotFound } from "../../_route-context";

export default async function EnsembleRehearsalArchivePage({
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
      navigation={{
        detailHref: (rehearsalId) =>
          buildEnsembleRehearsalsPath(
            context.organizationId,
            context.ensembleId,
            [rehearsalId],
          ),
        assignmentHref: (assignmentId) =>
          buildEnsembleScopedPath(
            context.organizationId,
            context.ensembleId,
            ["practice", "assignments", assignmentId],
          ),
        pieceHref: (pieceSlug, suffix = "") =>
          `${buildOrganizationScopedPath(context.organizationId, [
            "pieces",
            pieceSlug,
          ])}${suffix}`,
      }}
      period="past"
    />
  );
}
