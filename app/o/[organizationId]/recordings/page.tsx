import { RecordingsReadPage } from "@/components/recordings/RecordingsReadPage";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";
import { getOrganizationRouteContextOrNotFound } from "../_route-context";

export default async function OrganizationRecordingsPage({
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
    <RecordingsReadPage
      context={routeContext}
      navigation={{
        concertHref: (projectId) =>
          buildOrganizationScopedPath(routeContext.organizationId, [
            "concerts",
            projectId,
          ]),
        pieceHref: canLinkPieces
          ? (pieceSlug) =>
              buildOrganizationScopedPath(routeContext.organizationId, [
                "pieces",
                pieceSlug,
              ])
          : null,
      }}
    />
  );
}
