import { getTranslations } from "next-intl/server";
import {
  WorkspaceActionLink,
  WorkspaceModule,
  WorkspaceModuleHeader,
  WorkspacePage,
  WorkspacePageHeader,
} from "@/components/workspace/Workspace";
import type { OrganizationBranding } from "@/lib/organization/types";

export type GuestHomeNavigation = Readonly<{
  concertsHref: string | null;
  profileHref: string | null;
}>;

export const READ_ONLY_GUEST_HOME_NAVIGATION: GuestHomeNavigation = {
  concertsHref: null,
  profileHref: null,
};

export async function GuestHomePage({
  navigation,
  organization,
}: {
  navigation: GuestHomeNavigation;
  organization: OrganizationBranding;
}) {
  const [t, navigationTranslations] = await Promise.all([
    getTranslations("dashboard"),
    getTranslations("navigation"),
  ]);

  return (
    <WorkspacePage>
      <WorkspacePageHeader
        description={t("guestDescription")}
        eyebrow={organization.name}
        title={t("guestAccess")}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <WorkspaceModule>
          <WorkspaceModuleHeader
            icon="users"
            title={navigationTranslations("concerts")}
          />
          <p className="text-sm leading-6 text-[var(--workspace-text-muted)]">
            {t("guestConcertsDescription")}
          </p>
          {navigation.concertsHref ? (
            <WorkspaceActionLink
              className="mt-4"
              href={navigation.concertsHref}
              variant="primary"
            >
              {navigationTranslations("concerts")}
            </WorkspaceActionLink>
          ) : null}
        </WorkspaceModule>
        <WorkspaceModule>
          <WorkspaceModuleHeader
            icon="user"
            title={navigationTranslations("profile")}
          />
          <p className="text-sm leading-6 text-[var(--workspace-text-muted)]">
            {t("guestProfileDescription")}
          </p>
          {navigation.profileHref ? (
            <WorkspaceActionLink
              className="mt-4"
              href={navigation.profileHref}
            >
              {navigationTranslations("profile")}
            </WorkspaceActionLink>
          ) : null}
        </WorkspaceModule>
      </div>
    </WorkspacePage>
  );
}
