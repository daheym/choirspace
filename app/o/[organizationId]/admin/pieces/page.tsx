import {
  AdminPiecesReadPage,
  adminPiecesView,
} from "@/components/admin/AdminContentReads";
import { AdminCreateLink } from "@/components/admin/AdminCreateLink";
import { loadAdminPieces } from "@/lib/admin/content";
import { getAdminRouteContextOrNotFound } from "../_route-context";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";

export default async function AdminPiecesPage({
  params,
  searchParams,
}: {
  params: Promise<{ organizationId: string }>;
  searchParams: Promise<{ view?: string }>;
}) {
  const [{ organizationId }, { view }] = await Promise.all([
    params,
    searchParams,
  ]);
  const context = await getAdminRouteContextOrNotFound(organizationId);
  const model = await loadAdminPieces(context);

  return (
    <AdminPiecesReadPage
      actions={
        <AdminCreateLink
          href={buildOrganizationScopedPath(context.organizationId, [
            "admin",
            "pieces",
            "new",
          ])}
        />
      }
      model={model}
      view={adminPiecesView(view)}
    />
  );
}
