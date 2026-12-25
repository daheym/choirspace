"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { LogoutForm } from "@/components/LogoutForm";
import { memberLinkPrefetch } from "@/lib/member-navigation";
import { WorkspaceIcon, type WorkspaceIconName } from "@/components/workspace/WorkspaceIcon";
import {
  parseEnsembleScopedPathname,
  replaceEnsembleInScopedPathname,
} from "@/lib/access/ensemble-route";
import type { AccessibleEnsemble } from "@/lib/ensemble/accessible-ensembles";
import {
  isNavigationItemActive,
  resolveNavigationItemHref,
} from "@/lib/navigation-active";

export type NavItem = {
  ensembleScopedSegments?: readonly string[];
  exact?: boolean;
  href: string;
  icon: WorkspaceIconName;
  labelKey: string;
};

export function HeaderNav({
  adminRootHref,
  ensembles,
  isGuest,
  organizationLinks,
  organizationId,
  ownerRootHref,
}: {
  adminRootHref?: string;
  ensembles: readonly AccessibleEnsemble[];
  isGuest: boolean;
  organizationLinks: NavItem[];
  organizationId: string;
  ownerRootHref?: string;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const t = useTranslations("navigation");
  const buttons = useTranslations("buttons");
  const ensembleRouting = useTranslations("ensembleRouting");
  const workspace = useTranslations("workspace.navigation");
  const [mobileOpen, setMobileOpen] = useState(false);
  const moreButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!mobileOpen) {
      return;
    }

    const moreButton = moreButtonRef.current;
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMobileOpen(false);
        moreButton?.focus();
      }
    }

    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [mobileOpen]);

  // The Admin and Owner workspaces carry their own side panel, so the global
  // navigation always keeps the member destinations. It only needs to know
  // which workspace is open, to keep its entry point reachable on phones.
  const inOwnerArea = Boolean(
    ownerRootHref && isActivePath(pathname, ownerRootHref),
  );
  const inAdminArea = Boolean(
    adminRootHref &&
      (isActivePath(pathname, adminRootHref) ||
        parseEnsembleScopedPathname(pathname)?.suffix.startsWith("/admin")),
  );
  const scopedBottomLabels = isGuest
    ? new Set(["home", "concerts", "profile"])
    : inOwnerArea
      ? new Set(["home", "owner"])
      : inAdminArea
        ? new Set(["home", "admin"])
        : new Set(["home", "practice", "pieces", "calendar"]);
  const scopedBottomLinks = organizationLinks.filter((link) =>
    scopedBottomLabels.has(link.labelKey),
  );
  const scopedMenuLinks = organizationLinks.filter(
    (link) => !scopedBottomLabels.has(link.labelKey),
  );
  const scopedMoreActive =
    scopedMenuLinks.some((link) =>
      isNavigationItemActive(pathname, link),
    ) || mobileOpen;
  const scopedPath = parseEnsembleScopedPathname(pathname);
  const currentEnsemble =
    scopedPath?.organizationId === organizationId
      ? ensembles.find((ensemble) => ensemble.id === scopedPath.ensembleId)
      : undefined;

  return (
    <>
      <nav
        aria-label={workspace("primary")}
        className="hidden shrink-0 items-stretch gap-0.5 xl:flex"
      >
          {organizationLinks.map((link) => (
            <DesktopLink
              item={link}
              key={`${link.labelKey}:${link.href}`}
              pathname={pathname}
              t={t}
            />
          ))}
          <div className="ml-1 flex items-center border-l border-[var(--workspace-border)] pl-1 xl:ml-2 xl:pl-2">
            <LogoutForm buttonClassName="inline-flex min-h-11 items-center rounded-lg px-2 py-2 text-sm font-semibold text-[var(--workspace-text-muted)] hover:bg-[var(--workspace-surface-muted)] hover:text-[var(--workspace-text)] disabled:opacity-60 xl:px-3">
              {buttons("signOut")}
            </LogoutForm>
          </div>
      </nav>
      <nav
        aria-label={workspace("mobile")}
        className="w-full bg-[color-mix(in_srgb,var(--workspace-surface)_96%,transparent)] py-1.5 xl:hidden"
      >
          <div className="mx-auto flex max-w-2xl">
            {scopedBottomLinks.map((link) => {
              const href = resolveNavigationItemHref(pathname, link);
              const active = isNavigationItemActive(pathname, link);

              return (
                <Link
                  aria-current={active ? "page" : undefined}
                  className={mobileNavItemClass(active, link.labelKey === "calendar")}
                  href={href}
                  prefetch={memberLinkPrefetch(link.labelKey, active)}
                  key={`${link.labelKey}:${href}`}
                >
                  <WorkspaceIcon className="size-4.5" name={link.icon} />
                  <span className="max-w-full truncate">
                    {t(link.labelKey)}
                  </span>
                </Link>
              );
            })}
            <button
              aria-controls="workspace-mobile-menu"
              aria-expanded={mobileOpen}
              className={mobileNavItemClass(scopedMoreActive)}
              onClick={() => setMobileOpen((current) => !current)}
              ref={moreButtonRef}
              type="button"
            >
              <WorkspaceIcon
                className="size-4.5"
                name={mobileOpen ? "close" : "menu"}
              />
              <span className="max-w-full truncate">{workspace("more")}</span>
            </button>
          </div>
      </nav>
      {mobileOpen ? (
        <nav
          aria-label={workspace("all")}
          className="workspace-scrollbar fixed inset-x-3 top-[4.5rem] z-50 max-h-[calc(100dvh-6rem)] overflow-y-auto rounded-2xl border border-[var(--workspace-border)] bg-[var(--workspace-surface-raised)] p-2 shadow-[var(--workspace-shadow-raised)] sm:left-auto sm:right-4 sm:w-80 xl:hidden"
          id="workspace-mobile-menu"
        >
            {currentEnsemble && ensembles.length > 1 ? (
              <div className="mb-1 border-b border-[var(--workspace-border)] p-2 pb-3 md:hidden">
                <label
                  className="mb-1.5 block text-[0.68rem] font-bold uppercase tracking-[0.12em] text-[var(--workspace-text-muted)]"
                  htmlFor="workspace-mobile-ensemble"
                >
                  {ensembleRouting("switch")}
                </label>
                <select
                  className="min-h-11 w-full rounded-lg border border-[var(--workspace-border-strong)] bg-[var(--workspace-surface-raised)] px-3 py-2 text-sm font-semibold text-[var(--workspace-text)]"
                  id="workspace-mobile-ensemble"
                  onChange={(event) => {
                    const selected = ensembles.find(
                      (ensemble) => ensemble.id === event.target.value,
                    );
                    if (selected) {
                      setMobileOpen(false);
                      router.push(
                        replaceEnsembleInScopedPathname(
                          pathname,
                          organizationId,
                          selected.id,
                        ),
                      );
                    }
                  }}
                  value={currentEnsemble.id}
                >
                  {ensembles.map((ensemble) => (
                    <option key={ensemble.id} value={ensemble.id}>
                      {formatEnsembleOption(ensemble)}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
            {scopedMenuLinks.map((link) => (
              <MenuLink
                item={link}
                key={link.href}
                onNavigate={() => setMobileOpen(false)}
                pathname={pathname}
                t={t}
              />
            ))}
            <div className="mt-1 border-t border-[var(--workspace-border)] pt-1">
              <LogoutForm buttonClassName="flex min-h-11 w-full items-center rounded-lg px-3 py-2 text-left text-sm font-semibold text-[var(--workspace-text-muted)] hover:bg-[var(--workspace-surface-muted)] hover:text-[var(--workspace-text)] disabled:opacity-60">
                {buttons("signOut")}
              </LogoutForm>
            </div>
        </nav>
      ) : null}
    </>
  );
}

function formatEnsembleOption(ensemble: AccessibleEnsemble) {
  if (ensemble.shortName && ensemble.shortName !== ensemble.name) {
    return `${ensemble.name} (${ensemble.shortName})`;
  }

  return ensemble.name;
}

function DesktopLink({
  item,
  pathname,
  t,
}: {
  item: NavItem;
  pathname: string;
  t: (key: string) => string;
}) {
  const href = resolveNavigationItemHref(pathname, item);
  const active = isNavigationItemActive(pathname, item);

  return (
    <Link
      aria-current={active ? "page" : undefined}
      className={navButtonClass(active)}
      href={href}
      prefetch={memberLinkPrefetch(item.labelKey, active)}
    >
      <WorkspaceIcon className="size-4.5" name={item.icon} />
      <span className="max-w-full truncate">{t(item.labelKey)}</span>
    </Link>
  );
}

function MenuLink({
  item,
  onNavigate,
  pathname,
  t,
}: {
  item: NavItem;
  onNavigate?: () => void;
  pathname: string;
  t: (key: string) => string;
}) {
  const href = resolveNavigationItemHref(pathname, item);
  const active = isNavigationItemActive(pathname, item);

  return (
    <Link
      aria-current={active ? "page" : undefined}
      className={menuLinkClass(active)}
      href={href}
      prefetch={false}
      onClick={onNavigate}
    >
      <WorkspaceIcon className="size-4" name={item.icon} />
      {t(item.labelKey)}
    </Link>
  );
}

function navButtonClass(active: boolean) {
  return `inline-flex min-h-14 flex-col items-center justify-center gap-1 whitespace-nowrap rounded-lg px-2 py-1.5 text-[0.68rem] font-semibold 2xl:px-3 ${
    active
      ? "bg-[var(--workspace-accent-soft)] text-[var(--workspace-accent-text)]"
      : "text-[var(--workspace-text-muted)] hover:bg-[var(--workspace-surface-muted)] hover:text-[var(--workspace-text)]"
  }`;
}

function menuLinkClass(active: boolean) {
  return `flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-sm font-semibold ${
    active
      ? "bg-[var(--workspace-accent-soft)] text-[var(--workspace-accent-text)]"
      : "text-[var(--workspace-text)] hover:bg-[var(--workspace-surface-muted)]"
  }`;
}

function mobileNavItemClass(active: boolean, calendar = false) {
  return `flex min-h-14 flex-1 ${calendar ? "min-w-14" : "min-w-0"} flex-col items-center justify-center gap-1 rounded-lg min-[350px]:px-0.5 sm:px-1 text-[0.68rem] font-semibold ${
    active
      ? "bg-[var(--workspace-accent-soft)] text-[var(--workspace-accent-text)]"
      : "text-[var(--workspace-text-muted)]"
  }`;
}

function isActivePath(pathname: string, href: string, exact = false) {
  if (href === "/" || exact) {
    return pathname === href;
  }

  return pathname === href || pathname.startsWith(`${href}/`);
}
