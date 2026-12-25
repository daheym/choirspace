import type { NavItem } from "@/components/HeaderNav";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";

const GUEST_LABELS = new Set(["home", "concerts", "profile"]);

// Keep Next's automatic prefetch for likely next stops. Even partial
// prefetches of the other authenticated routes run their shared layouts.
export function memberLinkPrefetch(labelKey: string, active: boolean) {
  return !active && ["home", "practice", "pieces"].includes(labelKey) ? null : false;
}

export function buildOrganizationMemberNavigation({
  adminHref,
  homeHref,
  isAdmin,
  isGuest,
  isOwner = false,
  organizationId,
  ownerHref,
}: {
  adminHref: string;
  homeHref: string;
  isAdmin: boolean;
  isGuest: boolean;
  isOwner?: boolean;
  organizationId: string;
  ownerHref?: string;
}): NavItem[] {
  const memberLinks: NavItem[] = [
    {
      ensembleScopedSegments: [],
      exact: true,
      href: homeHref,
      icon: "home",
      labelKey: "home",
    },
    {
      ensembleScopedSegments: ["practice"],
      href: buildOrganizationScopedPath(organizationId, ["practice"]),
      icon: "headphones",
      labelKey: "practice",
    },
    {
      ensembleScopedSegments: ["pieces"],
      href: buildOrganizationScopedPath(organizationId, ["pieces"]),
      icon: "music",
      labelKey: "pieces",
    },
    {
      href: buildOrganizationScopedPath(organizationId, ["calendar"]),
      icon: "calendar",
      labelKey: "calendar",
    },
    {
      ensembleScopedSegments: ["rehearsals"],
      href: buildOrganizationScopedPath(organizationId, ["rehearsals"]),
      icon: "microphone",
      labelKey: "rehearsals",
    },
    // Recordings are reached through a concert.
    {
      href: buildOrganizationScopedPath(organizationId, ["learning"]),
      icon: "bookOpen",
      labelKey: "learning",
    },
    {
      href: buildOrganizationScopedPath(organizationId, ["concerts"]),
      icon: "users",
      labelKey: "concerts",
    },
    {
      href: buildOrganizationScopedPath(organizationId, ["profile"]),
      icon: "user",
      labelKey: "profile",
    },
  ];

  if (isGuest) {
    return memberLinks.filter((link) => GUEST_LABELS.has(link.labelKey));
  }

  if (!isAdmin) {
    return memberLinks;
  }

  // Entry points only. Everything inside the Admin and Owner workspaces is
  // reached from their own side panel, not from the global navigation.
  return [
    ...memberLinks,
    { href: adminHref, icon: "admin", labelKey: "admin" },
    ...(isOwner && ownerHref
      ? [{ href: ownerHref, icon: "target" as const, labelKey: "owner" }]
      : []),
  ];
}
