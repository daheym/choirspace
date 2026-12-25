import { notFound } from "next/navigation";
import { RehearsalWrapUp } from "@/components/rehearsals/RehearsalWrapUp";
import { loadRehearsalWrapUp } from "@/lib/rehearsal-wrap-up";
import {
  buildEnsembleAdminRehearsalsPath,
  buildEnsembleRehearsalsPath,
} from "@/lib/access/ensemble-route";
import { getEnsembleRouteContextOrNotFound } from "../../../../_route-context";

export default async function EnsembleRehearsalWrapUpPage({
  params,
}: {
  params: Promise<{
    ensembleId: string;
    organizationId: string;
    rehearsalId: string;
  }>;
}) {
  const { ensembleId, organizationId, rehearsalId } = await params;
  const context = await getEnsembleRouteContextOrNotFound(
    organizationId,
    ensembleId,
    "ensemble_rehearsals_management",
  );
  const model = await loadRehearsalWrapUp(context, rehearsalId);
  if (!model || !model.canPublish) notFound();

  return (
    <RehearsalWrapUp
      adminDetailHref={buildEnsembleAdminRehearsalsPath(
        context.organizationId,
        context.ensembleId,
        [rehearsalId],
      )}
      model={model}
      successHref={`${buildEnsembleRehearsalsPath(
        context.organizationId,
        context.ensembleId,
        [rehearsalId],
      )}?from=wrap-up`}
    />
  );
}
