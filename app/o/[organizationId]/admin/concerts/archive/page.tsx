import { AdminConcertsReadPage } from "@/components/admin/AdminPlanningReads";
import { loadAdminConcerts } from "@/lib/admin/planning";
import { getAdminRouteContextOrNotFound } from "../../_route-context";

export default async function AdminConcertsArchivePage({
  params,
}: {
  params: Promise<{ organizationId: string }>;
}) {
  const { organizationId } = await params;
  const context = await getAdminRouteContextOrNotFound(organizationId);
  const model = await loadAdminConcerts(context);

  return <AdminConcertsReadPage model={model} view="archived" />;
}
