import { AdminRecordingsReadPage } from "@/components/admin/AdminContentReads";
import { AdminCreateLink } from "@/components/admin/AdminCreateLink";
import { loadAdminRecordings } from "@/lib/admin/content";
import { getAdminRouteContextOrNotFound } from "../_route-context";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";

export default async function AdminRecordingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ organizationId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ organizationId }, query] = await Promise.all([params, searchParams]);
  const context = await getAdminRouteContextOrNotFound(organizationId);
  const model = await loadAdminRecordings(context);

  return (
    <AdminRecordingsReadPage
      filters={{
        piece: typeof query.piece === "string" ? query.piece : "",
        concert: typeof query.concert === "string" ? query.concert : "",
        sort: typeof query.sort === "string" ? query.sort : "recent",
      }}
      actions={
        <AdminCreateLink
          href={buildOrganizationScopedPath(context.organizationId, [
            "admin",
            "recordings",
            "new",
          ])}
        />
      }
      model={model}
    />
  );
}
