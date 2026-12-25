import { ConcertDetailReadPage } from "@/components/concerts/ConcertDetailReadPage";
import {
  ScopedConcertActivityTracker,
} from "@/components/planning/ScopedPlanningActivity";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";
import { getOrganizationRouteContextOrNotFound } from "../../_route-context";

export default async function OrganizationConcertDetailPage({
  params,
}: {
  params: Promise<{ concertId: string; organizationId: string }>;
}) {
  const { concertId, organizationId } = await params;
  const routeContext = await getOrganizationRouteContextOrNotFound(
    organizationId,
  );
  const canLinkPieces =
    routeContext.choirContext.role !== "guest" ||
    routeContext.choirContext.guestCanViewSheetMusic;

  return (
    <ConcertDetailReadPage
      archiveHref={buildOrganizationScopedPath(routeContext.organizationId, [
        "concerts",
        "archive",
      ])}
      context={routeContext}
      listHref={buildOrganizationScopedPath(routeContext.organizationId, [
        "concerts",
      ])}
      navigation={{
        detailHref: (id) =>
          buildOrganizationScopedPath(routeContext.organizationId, [
            "concerts",
            id,
          ]),
        modeHref: (id) =>
          buildOrganizationScopedPath(routeContext.organizationId, [
            "concerts",
            id,
            "mode",
          ]),
        pieceHref: canLinkPieces
          ? (pieceSlug) =>
              buildOrganizationScopedPath(routeContext.organizationId, [
                "pieces",
                pieceSlug,
              ])
          : null,
      }}
      renderActivity={
        routeContext.choirContext.role === "guest"
          ? undefined
          : (id) => (
              <ScopedConcertActivityTracker
                concertId={id}
                organizationId={routeContext.organizationId}
              />
            )
      }
      selector={{ kind: "id", value: concertId }}
    />
  );
}
