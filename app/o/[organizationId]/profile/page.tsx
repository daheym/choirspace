import { ProfileReadPage } from "@/components/profile/ProfileReadPage";
import { getOrganizationRouteContextOrNotFound } from "../_route-context";

export default async function OrganizationProfilePage({
  params,
}: {
  params: Promise<{ organizationId: string }>;
}) {
  const { organizationId } = await params;
  const routeContext = await getOrganizationRouteContextOrNotFound(organizationId);

  return (
    <ProfileReadPage
      context={routeContext}
      organizationName={routeContext.organization.name}
    />
  );
}
