import { notFound } from "next/navigation";
import { LearningResourceReadPage } from "@/components/learning/LearningResourceReadPage";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";
import { getOrganizationRouteContextOrNotFound } from "../../_route-context";

export default async function OrganizationLearningResourcePage({
  params,
}: {
  params: Promise<{ organizationId: string; resourceSlug: string }>;
}) {
  const { organizationId, resourceSlug } = await params;
  const routeContext = await getOrganizationRouteContextOrNotFound(
    organizationId,
  );

  if (routeContext.choirContext.role === "guest") {
    notFound();
  }

  return (
    <LearningResourceReadPage
      backHref={buildOrganizationScopedPath(routeContext.organizationId, [
        "learning",
      ])}
      context={routeContext}
      resourceSlug={resourceSlug}
    />
  );
}
