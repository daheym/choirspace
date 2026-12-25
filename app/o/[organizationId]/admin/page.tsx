import { AdminOverview } from "@/components/admin/AdminOverview";
import { loadAdminOverview } from "@/lib/admin/overview";
import { getAdminRouteContextOrNotFound } from "./_route-context";

type AdminPageProps = Readonly<{
  params: Promise<{ organizationId: string }>;
}>;

export default async function AdminPage({ params }: AdminPageProps) {
  const { organizationId } = await params;
  const routeContext = await getAdminRouteContextOrNotFound(organizationId);
  const model = await loadAdminOverview(routeContext);

  return <AdminOverview model={model} />;
}
