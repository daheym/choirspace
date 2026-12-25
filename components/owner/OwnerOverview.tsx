import { getTranslations } from "next-intl/server";
import {
  WorkspaceModule,
  WorkspaceModuleHeader,
  WorkspacePageHeader,
} from "@/components/workspace/Workspace";
import { OrganizationLogo } from "@/components/organization/OrganizationLogo";
import {
  OwnerDetail,
} from "@/components/owner/OwnerPrimitives";
import type { OwnerOverviewModel } from "@/lib/owner/overview";

// The Owner subpages are reached from the Owner side panel, so the overview
// itself carries no navigation row.
export async function OwnerOverview({ model }: { model: OwnerOverviewModel }) {
  const [t, branding, dashboard] = await Promise.all([
    getTranslations("owner"),
    getTranslations("organizationBranding"),
    getTranslations("dashboard"),
  ]);

  return (
    <div className="space-y-6">
      <WorkspacePageHeader
        description={t("description")}
        eyebrow={t("eyebrow")}
        title={t("title")}
      />

      <WorkspaceModule>
        <div className="grid gap-5 sm:grid-cols-[auto_1fr] sm:items-center">
          <OrganizationLogo
            alt={branding("logoAlt", {
              organizationName: model.organization.name,
            })}
            logoUrl={model.organization.logoUrl}
            name={model.organization.name}
            size="lg"
          />
          <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <OwnerDetail
              label={t("overview.organization")}
              value={model.organization.name}
            />
            <OwnerDetail
              label={t("overview.shortName")}
              value={model.organization.shortName ?? t("overview.notSet")}
            />
          </dl>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="text-sm text-[var(--workspace-text-muted)]">
            {t("overview.activeOwner")}:{" "}
            <strong className="font-semibold text-[var(--workspace-text)]">
              {model.administration.owner?.displayName ??
                dashboard("unnamedMember")}
            </strong>
          </span>
        </div>
      </WorkspaceModule>

      <WorkspaceModule>
        <WorkspaceModuleHeader icon="users" title={t("overview.people")} />
        <dl className="grid gap-4 text-sm sm:grid-cols-4">
          <OwnerDetail
            label={t("overview.admins")}
            value={String(model.administration.breakdown.activeAdmins)}
          />
          <OwnerDetail
            label={t("overview.members")}
            value={String(model.administration.breakdown.activeMembers)}
          />
          <OwnerDetail
            label={t("overview.guests")}
            value={String(model.administration.breakdown.activeGuests)}
          />
          <OwnerDetail
            label={t("overview.pendingInvitations")}
            value={String(model.administration.breakdown.pendingInvitations)}
          />
        </dl>
      </WorkspaceModule>

    </div>
  );
}
