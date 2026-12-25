import { getTranslations } from "next-intl/server";
import { WorkspacePageHeader } from "@/components/workspace/Workspace";
import { OrganizationSettingsControls } from "@/components/organization/OrganizationSettingsControls";
import type { AdminOrganizationSettingsModel } from "@/lib/admin/organization";

export async function OwnerSettings({
  model,
}: {
  model: AdminOrganizationSettingsModel;
}) {
  const [t, settings] = await Promise.all([
    getTranslations("owner"),
    getTranslations("organizationSettings"),
  ]);
  return (
    <div className="space-y-6">
      <WorkspacePageHeader
        description={t("settings.description")}
        eyebrow={t("eyebrow")}
        title={settings("title")}
      />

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
