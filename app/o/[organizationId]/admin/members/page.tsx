import {
  AdminMemberDirectory,
  parseAdminMemberStatusFilter,
} from "@/components/admin/AdminMemberDirectory";
import { loadAdminMemberDirectory } from "@/lib/admin/members";
import {
  parseAdminMemberDirectoryEnsembleFilter,
  parseAdminMemberDirectoryView,
} from "@/lib/admin/member-directory-grouping";
import { getAdminRouteContextOrNotFound } from "../_route-context";

type AdminMembersPageProps = Readonly<{
  params: Promise<{ organizationId: string }>;
  searchParams: Promise<{
    ensemble?: string;
    status?: string;
    view?: string;
  }>;
}>;

export default async function AdminMembersPage({
  params,
  searchParams,
}: AdminMembersPageProps) {
  const [{ organizationId }, { ensemble, status, view }] = await Promise.all([
    params,
    searchParams,
  ]);
  const routeContext = await getAdminRouteContextOrNotFound(organizationId);
  const model = await loadAdminMemberDirectory(routeContext);

  return (
    <AdminMemberDirectory
      ensembleFilter={parseAdminMemberDirectoryEnsembleFilter(
        ensemble,
        model.ensembles,
      )}
      model={model}
      statusFilter={parseAdminMemberStatusFilter(status)}
      view={parseAdminMemberDirectoryView(view)}
    />
  );
}
