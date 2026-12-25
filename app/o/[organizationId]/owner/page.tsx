import { OwnerOverview } from "@/components/owner/OwnerOverview";
import { loadOwnerOverview } from "@/lib/owner/overview";
import { getOwnerRouteContextOrNotFound } from "./_route-context";

type OwnerPageProps = Readonly<{
  params: Promise<{ organizationId: string }>;
}>;

export default async function OwnerPage({ params }: OwnerPageProps) {
  const { organizationId } = await params;
  const context = await getOwnerRouteContextOrNotFound(organizationId);
  const model = await loadOwnerOverview(context);

  return <OwnerOverview model={model} />;
}
