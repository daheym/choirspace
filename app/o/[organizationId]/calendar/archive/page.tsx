import { notFound } from "next/navigation";
import { CalendarReadPage } from "@/components/calendar/CalendarReadPage";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";
import { buildEnsembleRehearsalsPath } from "@/lib/access/ensemble-route";
import { getOrganizationRouteContextOrNotFound } from "../../_route-context";

export default async function OrganizationCalendarArchivePage({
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
      navigation={{
        archiveHref: buildOrganizationScopedPath(routeContext.organizationId, [
          "calendar",
          "archive",
        ]),
        concertHref: (concertId) =>
          buildOrganizationScopedPath(routeContext.organizationId, [
            "concerts",
            concertId,
          ]),
        listHref: buildOrganizationScopedPath(routeContext.organizationId, [
          "calendar",
        ]),
        rehearsalHref: (ensembleId, rehearsalId) =>
          buildEnsembleRehearsalsPath(
            routeContext.organizationId,
            ensembleId,
            [rehearsalId],
          ),
      }}
      period="past"
    />
  );
}
