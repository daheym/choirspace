import { notFound } from "next/navigation";
import { CalendarReadPage } from "@/components/calendar/CalendarReadPage";
import {
  ScopedCalendarActivityTracker,
} from "@/components/planning/ScopedPlanningActivity";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";
import { buildEnsembleRehearsalsPath } from "@/lib/access/ensemble-route";
import { getOrganizationRouteContextOrNotFound } from "../_route-context";

export default async function OrganizationCalendarPage({
  params,
}: {
  params: Promise<{ organizationId: string }>;
}) {
  const { organizationId } = await params;
  const routeContext = await getOrganizationRouteContextOrNotFound(
    organizationId,
  );

  if (routeContext.choirContext.role === "guest") {
    notFound();
  }

  return (
    <CalendarReadPage
      context={routeContext}
      navigation={organizationCalendarNavigation(routeContext.organizationId)}
      period="upcoming"
      renderActivity={() => (
        <ScopedCalendarActivityTracker
          organizationId={routeContext.organizationId}
        />
      )}
    />
  );
}

function organizationCalendarNavigation(organizationId: string) {
  return {
    archiveHref: buildOrganizationScopedPath(organizationId, [
      "calendar",
      "archive",
    ]),
    concertHref: (concertId: string) =>
      buildOrganizationScopedPath(organizationId, ["concerts", concertId]),
    listHref: buildOrganizationScopedPath(organizationId, ["calendar"]),
    rehearsalHref: (ensembleId: string, rehearsalId: string) =>
      buildEnsembleRehearsalsPath(organizationId, ensembleId, [rehearsalId]),
  };
}
