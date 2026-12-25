import { AdminCalendarReadPage } from "@/components/admin/AdminPlanningReads";
import { loadAdminCalendar } from "@/lib/admin/planning";
import { getAdminRouteContextOrNotFound } from "../../_route-context";

export default async function AdminCalendarArchivePage({ params }: {
  params: Promise<{ organizationId: string }>;
}) {
  const { organizationId } = await params;
  const context = await getAdminRouteContextOrNotFound(organizationId);
  const model = await loadAdminCalendar(context);
  return <AdminCalendarReadPage model={model} view="archived" />;
}
