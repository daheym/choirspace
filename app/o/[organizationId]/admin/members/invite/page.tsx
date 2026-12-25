import { ScopedMemberOnboardingPage } from "@/components/admin/ScopedMemberOnboardingPage";
import { getAdminRouteContextOrNotFound } from "../../_route-context";

export default async function InviteMemberPage({
  params,
}: {
  params: Promise<{ organizationId: string }>;
}) {
  const { organizationId } = await params;
  const context = await getAdminRouteContextOrNotFound(organizationId);
  return <ScopedMemberOnboardingPage context={context} mode="invite" />;
}
