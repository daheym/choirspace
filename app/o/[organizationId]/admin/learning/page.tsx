import { AdminLearningReadPage } from "@/components/admin/AdminContentReads";
import { AdminCreateLink } from "@/components/admin/AdminCreateLink";
import { AdminLearningResourceList } from "@/components/AdminLearningResourceList";
import { loadAdminLearning } from "@/lib/admin/content";
import { getAdminRouteContextOrNotFound } from "../_route-context";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";

export default async function AdminLearningPage({
  params,
}: {
  params: Promise<{ organizationId: string }>;
}) {
  const { organizationId } = await params;
  const context = await getAdminRouteContextOrNotFound(organizationId);
  const model = await loadAdminLearning(context);

  return (
    <div className="space-y-6">
      <AdminLearningReadPage
        actions={
          <AdminCreateLink
            href={buildOrganizationScopedPath(context.organizationId, [
              "admin",
              "learning",
              "new",
            ])}
          />
        }
        model={model}
        showResources={false}
      />
      <AdminLearningResourceList resources={[...model.resources]} />
    </div>
  );
}
