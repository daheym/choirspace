import { getTranslations } from "next-intl/server";
import {
  WorkspaceModule,
  WorkspaceModuleHeader,
  WorkspacePageHeader,
} from "@/components/workspace/Workspace";
import { OrganizationLogo } from "@/components/organization/OrganizationLogo";
import type { AdminOrganizationSettingsModel } from "@/lib/admin/organization";

export async function AdminOrganizationSettingsReadPage({
  model,
}: {
  model: AdminOrganizationSettingsModel;
}) {
  const [t, settings, branding] = await Promise.all([
    getTranslations("adminRead"),
    getTranslations("organizationSettings"),
    getTranslations("organizationBranding"),
  ]);

  return (
    <div className="space-y-6">
      <WorkspacePageHeader
        description={t("settingsDescription")}
        eyebrow={t("readOnly")}
        title={settings("title")}
      />
      <WorkspaceModule>
        <WorkspaceModuleHeader icon="settings" title={settings("general")} />
        <div className="grid gap-5 sm:grid-cols-[auto_1fr] sm:items-center">
          <OrganizationLogo
            alt={branding("logoAlt", { organizationName: model.organization.name })}
            logoUrl={model.organization.logoUrl}
            name={model.organization.name}
            size="lg"
          />
          <dl className="grid gap-4 text-sm sm:grid-cols-2">
            <Detail label={settings("choirName")} value={model.organization.name} />
            <Detail label={settings("shortName")} value={model.organization.shortName ?? t("notConfigured")} />
            <Detail label={t("locale")} value={model.organization.locale ?? t("notConfigured")} />
            <Detail label={t("timezone")} value={model.organization.timezone ?? t("notConfigured")} />
          </dl>
        </div>
      </WorkspaceModule>
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="font-semibold text-[var(--workspace-text-muted)]">{label}</dt>
      <dd className="mt-1 text-[var(--workspace-text)]">{value}</dd>
    </div>
  );
}
