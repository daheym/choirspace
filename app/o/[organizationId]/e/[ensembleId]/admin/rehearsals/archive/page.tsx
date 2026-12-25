import { AdminRehearsalsReadPage } from "@/components/admin/AdminPlanningReads";
import { loadAdminRehearsals } from "@/lib/admin/planning";
import { getEnsembleRouteContextOrNotFound } from "../../../_route-context";

export default async function EnsembleAdminRehearsalArchivePage({ params }: {
  params: Promise<{ ensembleId: string; organizationId: string }>;
}) {
  const { ensembleId, organizationId } = await params;
  const context = await getEnsembleRouteContextOrNotFound(
    organizationId,
    ensembleId,
    "ensemble_rehearsals_management",
  );
  return <AdminRehearsalsReadPage model={await loadAdminRehearsals(context)} view="archived" />;
}
