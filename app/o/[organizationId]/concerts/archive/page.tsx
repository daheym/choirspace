import { ConcertsReadPage } from "@/components/concerts/ConcertsReadPage";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";
import { getOrganizationRouteContextOrNotFound } from "../../_route-context";

export default async function OrganizationConcertArchivePage({
  params,
}: {
  params: Promise<{ organizationId: string }>;
}) {
  const { organizationId } = await params;
  const routeContext = await getOrganizationRouteContextOrNotFound(
    organizationId,
  );
  const canLinkPieces =
    routeContext.choirContext.role !== "guest" ||
    routeContext.choirContext.guestCanViewSheetMusic;

  return (
    <ConcertsReadPage
      archiveHref={buildOrganizationScopedPath(routeContext.organizationId, [
        "concerts",
        "archive",
      ])}
      context={routeContext}
      listHref={buildOrganizationScopedPath(routeContext.organizationId, [
        "concerts",
      ])}
      navigation={{
        detailHref: (concertId) =>
          buildOrganizationScopedPath(routeContext.organizationId, [
            "concerts",
            concertId,
          ]),
        pieceHref: canLinkPieces
          ? (pieceSlug) =>
              buildOrganizationScopedPath(routeContext.organizationId, [
                "pieces",
                pieceSlug,
              ])
          : null,
      }}
      period="past"
    />
  );
}
