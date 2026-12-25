import { BackLink } from "@/components/BackLink";
import { BatchCalendarEventForm } from "@/components/BatchCalendarEventForm";
import { T } from "@/components/T";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";
import { getAdminRouteContextOrNotFound } from "../../_route-context";

export default async function ScopedBatchCalendarEventsPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  const context = await getAdminRouteContextOrNotFound(organizationId);

  return (
    <div className="space-y-5">
      <BackLink href={buildOrganizationScopedPath(context.organizationId, ["admin", "calendar"])}><T id="admin.backToAdminCalendar" /></BackLink>
      <div><h1 className="text-2xl font-bold text-slate-950"><T id="admin.createSeveralDates" /></h1><p className="mt-2 text-slate-600"><T id="admin.batchCalendarDescription" /></p></div>
      <section className="rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-4 shadow-[var(--workspace-shadow)] sm:p-5">
        <BatchCalendarEventForm voiceGroups={[]} />
      </section>
    </div>
  );
}
