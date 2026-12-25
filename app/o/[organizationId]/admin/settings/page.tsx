import { getTranslations } from "next-intl/server";
import { OrganizationSettingsControls } from "@/components/organization/OrganizationSettingsControls";
import { WorkspacePageHeader } from "@/components/workspace/Workspace";
import { loadAdminOrganizationSettings } from "@/lib/admin/organization";
import { getAdminRouteContextOrNotFound } from "../_route-context";

export default async function AdminSettingsPage({
  params,
}: {
  params: Promise<{ organizationId: string }>;
}) {
  const { organizationId } = await params;
  const context = await getAdminRouteContextOrNotFound(organizationId);
  const [model, t] = await Promise.all([
    loadAdminOrganizationSettings(context),
    getTranslations("organizationSettings"),
  ]);
  return (
    <div className="space-y-6">
      <WorkspacePageHeader description={t("description")} title={<span className="hyphens-auto [overflow-wrap:anywhere] max-[360px]:text-xl">{t("title")}</span>} />
      <OrganizationSettingsControls
        organization={{
          hasLogo: Boolean(model.organization.logoPath),
          logoUrl: model.organization.logoUrl,
          name: model.organization.name,
          shortName: model.organization.shortName,
        }}
      />
    </div>
  );
}
