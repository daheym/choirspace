import { HeaderNav, type NavItem } from "@/components/HeaderNav";
import { HeaderOrganizationContext } from "@/components/organization/HeaderOrganizationContext";
import type { AccessibleEnsemble } from "@/lib/ensemble/accessible-ensembles";
import type { OrganizationBranding } from "@/lib/organization/types";

type AppHeaderProps = {
  /** Root of the Admin workspace, so the header can mark it as the open area. */
  adminRootHref?: string;
  ensembles: readonly AccessibleEnsemble[];
  isGuest: boolean;
  homeHref: string;
  organizationLinks: NavItem[];
  organization: OrganizationBranding;
  /** Root of the Owner workspace, for the same purpose. */
  ownerRootHref?: string;
};

export function AppHeader({
  adminRootHref,
  ensembles,
  homeHref,
  isGuest,
  organizationLinks,
  organization,
  ownerRootHref,
}: AppHeaderProps) {
  return (
    <header className="sticky top-0 z-40 border-b border-[var(--workspace-border)]">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[color-mix(in_srgb,var(--workspace-surface)_94%,transparent)] backdrop-blur-md"
      />
      <div className="relative mx-auto flex min-h-16 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        <HeaderOrganizationContext
          ensembles={ensembles}
          homeHref={homeHref}
          organization={organization}
        />
        <HeaderNav
          adminRootHref={adminRootHref}
          ensembles={ensembles}
          isGuest={isGuest}
          organizationLinks={organizationLinks}
          organizationId={organization.id}
          ownerRootHref={ownerRootHref}
        />
      </div>
    </header>
  );
}
