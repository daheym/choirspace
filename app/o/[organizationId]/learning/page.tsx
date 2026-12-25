import { notFound } from "next/navigation";
import { LearningReadPage } from "@/components/learning/LearningReadPage";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";
import { getOrganizationRouteContextOrNotFound } from "../_route-context";

export default async function OrganizationLearningPage({
  params,
  searchParams,
}: {
  params: Promise<{ organizationId: string }>;
  searchParams: Promise<{ category?: string; path?: string; q?: string }>;
}) {
  const [{ organizationId }, { category, path, q }] = await Promise.all([
    params,
    searchParams,
  ]);
  const routeContext = await getOrganizationRouteContextOrNotFound(
    organizationId,
  );

  if (routeContext.choirContext.role === "guest") {
    notFound();
  }

  const listPath = buildOrganizationScopedPath(routeContext.organizationId, [
    "learning",
  ]);

  return (
    <LearningReadPage
      context={routeContext}
      navigation={{
        detailHref: (resourceSlug) =>
          buildOrganizationScopedPath(routeContext.organizationId, [
            "learning",
            resourceSlug,
          ]),
        listHref: (filter) => {
          const query = new URLSearchParams();
          if (filter?.category) query.set("category", filter.category);
          if (filter?.path) query.set("path", filter.path);
          if (filter?.q) query.set("q", filter.q);

          return query.size > 0 ? `${listPath}?${query.toString()}` : listPath;
        },
      }}
      requestedCategory={category}
      requestedPath={path}
      requestedQuery={q}
    />
  );
}
