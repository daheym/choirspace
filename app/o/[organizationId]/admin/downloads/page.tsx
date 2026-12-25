import { getTranslations } from "next-intl/server";
import { BackLink } from "@/components/BackLink";
import { ChoirspacePluginDownloads } from "@/components/admin/ChoirspacePluginDownloads";
import { PageHeader } from "@/components/PageHeader";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";
import { getAdminRouteContextOrNotFound } from "../_route-context";

export default async function AdminDownloadsPage({
  params,
}: {
  params: Promise<{ organizationId: string }>;
}) {
  const { organizationId } = await params;
  const [, t] = await Promise.all([
    getAdminRouteContextOrNotFound(organizationId),
    getTranslations("admin.plugins"),
  ]);

  return (
    <div className="space-y-6">
      <BackLink href={buildOrganizationScopedPath(organizationId, ["admin"])}>
        {t("backToOverview")}
      </BackLink>
      <PageHeader title={t("title")}>
        <p>{t("description")}</p>
      </PageHeader>
      <ChoirspacePluginDownloads />
    </div>
  );
}
