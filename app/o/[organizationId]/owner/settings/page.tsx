import { OwnerSettings } from "@/components/owner/OwnerSettings";
import { loadAdminOrganizationSettings } from "@/lib/admin/organization";
import { getOwnerRouteContextOrNotFound } from "../_route-context";

export default async function OwnerSettingsPage({
  params,
}: {
  params: Promise<{ organizationId: string }>;
}) {
  const { organizationId } = await params;
  const context = await getOwnerRouteContextOrNotFound(organizationId);
  const model = await loadAdminOrganizationSettings(context);

  return <OwnerSettings model={model} />;
}
