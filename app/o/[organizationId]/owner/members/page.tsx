import { OwnerAdministration } from "@/components/owner/OwnerAdministration";
import { loadOwnerAdministration } from "@/lib/owner/administration";
import { getOwnerRouteContextOrNotFound } from "../_route-context";

export default async function OwnerMembersPage({
  params,
}: {
  params: Promise<{ organizationId: string }>;
}) {
  const { organizationId } = await params;
  const context = await getOwnerRouteContextOrNotFound(organizationId);
  const model = await loadOwnerAdministration(context);

  return <OwnerAdministration model={model} />;
}
