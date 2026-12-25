import { PracticeChrome } from "@/components/practice/PracticeChrome";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { FirstUseGate } from "@/components/onboarding/FirstUseGate";
import { readAccountPreferences } from "@/lib/onboarding/account-preferences";
import { getValidLocale } from "@/i18n/config";
import en from "@/messages/en.json";
import de from "@/messages/de.json";
import { AppHeader } from "@/components/AppHeader";
import { AdminFeedbackNotice } from "@/components/AdminFeedback";
import { OfflineDataWarmup } from "@/components/OfflineDataWarmup";
import { canUseOfflineMode } from "@/lib/offline/access";
import { WorkspaceAreaLayout } from "@/components/workspace/WorkspaceAreaLayout";
import type { WorkspaceSidePanel } from "@/components/workspace/WorkspaceSideNav";
import { buildOrganizationMemberNavigation } from "@/lib/member-navigation";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";
import type { OrganizationRouteContext } from "@/lib/access/organization-route-context";
import {
  buildScopedAdminNavigationGroups,
  scopedAdminOverviewItem,
} from "@/lib/admin-navigation";
import {
  buildOwnerRootPath,
  buildScopedOwnerNavigationGroups,
  scopedOwnerOverviewItem,
} from "@/lib/owner-navigation";
import { enabledFeaturesForRole } from "@/lib/features";
import { loadPendingMemberCount } from "@/lib/admin/members";
import {
  listAccessibleActiveEnsembles,
  type AccessibleEnsemble,
} from "@/lib/ensemble/accessible-ensembles";

export async function OrganizationScopedShell({
  children,
  homeHref,
  routeContext,
}: {
  children: React.ReactNode;
  homeHref: string;
  routeContext: OrganizationRouteContext;
}) {
  const role = routeContext.choirContext.role;
  const offlineEnabled = canUseOfflineMode(role);
  const account = await readAccountPreferences().catch(() => null);
  const isGuest = role === "guest";
  const isAdmin = role === "admin" || role === "owner";
  const isOwner = role === "owner";
  const organizationId = routeContext.organizationId;
  const adminHomeHref = buildOrganizationScopedPath(organizationId, ["admin"]);
  const ownerHomeHref = buildOwnerRootPath(organizationId);
  const organizationLinks = buildOrganizationMemberNavigation({
    adminHref: adminHomeHref,
    homeHref,
    isAdmin,
    isGuest,
    isOwner,
    organizationId,
    ownerHref: ownerHomeHref,
  });

  // Both panels are prepared here and the open one is chosen from the live URL,
  // because this layout is shared by the Admin and Owner routes and is reused
  // across a client-side navigation between them. Preparing a panel is not a
  // permission: each route still proves its own authority server-side.
  const accessibleEnsemblesPromise = listAccessibleActiveEnsembles(routeContext);
  const [accessibleEnsembles, adminPanel, ownerPanel] = await Promise.all([
    accessibleEnsemblesPromise,
    isAdmin
      ? buildAdminSidePanel(
          organizationId,
          role,
          routeContext,
          accessibleEnsemblesPromise,
        )
      : null,
    isOwner ? buildOwnerSidePanel(organizationId) : null,
  ]);

  return (
    <FirstUseGate
      offlineEnabled={offlineEnabled}
      key={routeContext.choirContext.userId}
      accountVersion={account?.user?.user_metadata.account_onboarding_version}
      accountLocale={getValidLocale(account?.user?.user_metadata.locale)}
      accountUnavailable={!account?.user || account.user.id !== routeContext.choirContext.userId || !!account.error || !routeContext.profile}
      initialDisplayName={routeContext.profile?.display_name ?? ""}
      partition={{ userId: routeContext.choirContext.userId, organizationId, membershipId: routeContext.choirContext.membershipId }}
      messages={{ en: en.firstUse, de: de.firstUse }}
      installMessages={{ en: en.profile.installApp, de: de.profile.installApp }}
    >
    <div className="min-h-screen bg-[var(--workspace-bg)]">
      <PracticeChrome><AppHeader
        adminRootHref={isAdmin ? adminHomeHref : undefined}
        ensembles={accessibleEnsembles}
        homeHref={homeHref}
        isGuest={isGuest}
        organization={routeContext.organization}
        organizationLinks={organizationLinks}
        ownerRootHref={isOwner ? ownerHomeHref : undefined}
      /></PracticeChrome>
      <Suspense fallback={null}>
        <OfflineDataWarmup
          enabled={offlineEnabled}
          membershipId={routeContext.choirContext.membershipId}
          organizationId={organizationId}
          userId={routeContext.choirContext.userId}
        />
      </Suspense>
      {/*
        The width cap and the gutters live together inside WorkspaceAreaLayout,
        not here. Capping the width outside the padding would let the content
        start further left than the header logo on wide screens, because the
        gutter would then sit outside the centred box instead of within it.
      */}
      <main className="w-full">
        <WorkspaceAreaLayout
          adminPanel={adminPanel}
          feedback={isAdmin ? <AdminFeedbackNotice key="admin-feedback" /> : null}
          organizationId={organizationId}
          ownerPanel={ownerPanel}
        >
          {children}
        </WorkspaceAreaLayout>
      </main>
    </div>
    </FirstUseGate>
  );
}

/**
 * The Admin panel lists the choir-administration destinations and nothing else.
 * Leaving the workspace stays a header action, so the panel never mixes in
 * links that belong to another area.
 */
async function buildAdminSidePanel(
  organizationId: string,
  role: OrganizationRouteContext["choirContext"]["role"],
  routeContext: OrganizationRouteContext,
  activeEnsemblesPromise: Promise<readonly AccessibleEnsemble[]>,
): Promise<WorkspaceSidePanel> {
  const [admin, pendingMemberCount, activeEnsembles] = await Promise.all([
    getTranslations("admin"),
    loadPendingMemberCount({
      supabase: routeContext.supabase,
      choirContext: routeContext.choirContext,
    }),
    activeEnsemblesPromise,
  ]);

  return {
    groups: buildScopedAdminNavigationGroups(
      organizationId,
      enabledFeaturesForRole(role),
      pendingMemberCount,
      activeEnsembles.map((ensemble) => ensemble.id),
    ),
    labelNamespace: "adminNavigation",
    overview: scopedAdminOverviewItem(organizationId),
    title: admin("title"),
  };
}

/** The Owner panel mirrors that rule for the Owner-exclusive destinations. */
async function buildOwnerSidePanel(
  organizationId: string,
): Promise<WorkspaceSidePanel> {
  const owner = await getTranslations("owner");

  return {
    groups: buildScopedOwnerNavigationGroups(organizationId),
    labelNamespace: "ownerNavigation",
    overview: scopedOwnerOverviewItem(organizationId),
    title: owner("title"),
  };
}
