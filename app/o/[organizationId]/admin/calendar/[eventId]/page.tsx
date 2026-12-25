import { notFound } from "next/navigation";
import { AdminCalendarDetailReadPage } from "@/components/admin/AdminPlanningReads";
import { CalendarEventForm, DeleteCalendarEventForm } from "@/components/EventAdminForms";
import { loadAdminCalendarDetail } from "@/lib/admin/planning";
import { getAdminRouteContextOrNotFound } from "../../_route-context";

export default async function AdminCalendarEventPage({
  params,
}: {
  params: Promise<{ eventId: string; organizationId: string }>;
}) {
  const { eventId, organizationId } = await params;
  const context = await getAdminRouteContextOrNotFound(organizationId);
  const model = await loadAdminCalendarDetail(context, eventId);

  if (!model) {
    notFound();
  }

  return (
    <div className="space-y-6">
      <AdminCalendarDetailReadPage model={model} />
      <section className="rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-4 shadow-[var(--workspace-shadow)] sm:p-5">
        <CalendarEventForm event={model.event} />
      </section>
      <DeleteCalendarEventForm event={model.event} />
    </div>
  );
}
