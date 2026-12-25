"use client";

import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  WorkspaceIcon,
  type WorkspaceIconName,
} from "@/components/workspace/WorkspaceIcon";
import {
  isNavigationItemActive,
  resolveNavigationItemHref,
} from "@/lib/navigation-active";

export type WorkspaceNavItem = Readonly<{
  /** Count shown as a pill beside the label; omitted or 0 renders nothing. */
  badgeCount?: number;
  /** Exact-Ensemble route treated as active without replacing this item's href. */
  ensembleScopedActiveSegments?: readonly string[];
  ensembleScopedSegments?: readonly string[];
  exact?: boolean;
  href: string;
  icon: WorkspaceIconName;
  labelKey: string;
}>;

export type WorkspaceNavGroup = Readonly<{
  key: string;
  items: readonly WorkspaceNavItem[];
}>;

export type WorkspaceSidePanel = Readonly<{
  groups: readonly WorkspaceNavGroup[];
  /** Message namespace holding `ariaLabel`, `switchSection`, `close`, `groups.*`. */
  labelNamespace: string;
  overview: WorkspaceNavItem;
  title: string;
}>;

/**
 * Side panel for the Admin and Owner workspaces.
 *
 * These areas keep their own navigation instead of taking over the global
 * header, so the member destinations stay reachable while an administrator or
 * owner works. It is presentation only: every destination is still authorized
 * server-side by its own route context.
 */
export function WorkspaceSideNav({
  groups,
  labelNamespace,
  overview,
  title,
}: WorkspaceSidePanel) {
  const pathname = usePathname();
  const navigation = useTranslations("navigation");
  const sections = useTranslations(labelNamespace);
  const [mobileOpen, setMobileOpen] = useState(false);
  const openButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);

  const currentGroup = groups.find((group) =>
    group.items.some((item) => isNavigationItemActive(pathname, item)),
  );
  const currentItem =
    currentGroup?.items.find((item) => isNavigationItemActive(pathname, item)) ??
    overview;

  useEffect(() => {
    if (!mobileOpen) {
      return;
    }

    const previousOverflow = document.body.style.overflow;
    const openButton = openButtonRef.current;
    document.body.style.overflow = "hidden";
    const restoreBackground = isolateModalBackground(overlayRef.current);
    closeButtonRef.current?.focus();

    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMobileOpen(false);
      }
    }

    window.addEventListener("keydown", closeOnEscape);

    return () => {
      document.body.style.overflow = previousOverflow;
      restoreBackground();
      window.removeEventListener("keydown", closeOnEscape);
      openButton?.focus();
    };
  }, [mobileOpen]);

  function keepFocusInDialog(event: ReactKeyboardEvent<HTMLElement>) {
    if (event.key !== "Tab") {
      return;
    }

    const focusable = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), select:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    );
    const first = focusable[0];
    const last = focusable.at(-1);

    if (!first || !last) {
      event.preventDefault();
      return;
    }

    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  return (
    <>
      <aside className="hidden lg:block">
        <div className="sticky top-24 rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-2 shadow-[var(--workspace-shadow)]">
          <p className="px-2 pb-2 pt-1 text-[0.68rem] font-bold uppercase tracking-[0.13em] text-[var(--workspace-text-muted)]">
            {title}
          </p>
          <nav aria-label={sections("ariaLabel")}>
            <WorkspaceSideNavLink
              active={isNavigationItemActive(pathname, overview)}
              item={overview}
              label={navigation(overview.labelKey)}
            />
            <div className="my-2 border-t border-[var(--workspace-border)]" />
            {groups.map((group) => (
              <div className="mb-3 last:mb-0" key={group.key}>
                <p className="px-2 pb-1 pt-1 text-[0.65rem] font-bold uppercase tracking-[0.12em] text-[var(--workspace-text-muted)]">
                  {sections(`groups.${group.key}`)}
                </p>
                <div className="space-y-0.5">
                  {group.items.map((item) => (
                    <WorkspaceSideNavLink
                      active={isNavigationItemActive(pathname, item)}
                      item={item}
                      key={item.href}
                      label={navigation(item.labelKey)}
                    />
                  ))}
                </div>
              </div>
            ))}
          </nav>
        </div>
      </aside>

      <div className="rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-3 shadow-[var(--workspace-shadow)] lg:hidden">
        <div className="flex min-w-0 items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="[overflow-wrap:anywhere] text-[0.625rem] font-bold uppercase tracking-[0.06em] text-[var(--workspace-text-muted)]">
              {currentGroup ? sections(`groups.${currentGroup.key}`) : title}
            </p>
            <p className="mt-0.5 [overflow-wrap:anywhere] text-sm font-semibold text-[var(--workspace-text)]">
              {navigation(currentItem.labelKey)}
            </p>
          </div>
          <button
            aria-controls="workspace-side-navigation"
            aria-expanded={mobileOpen}
            className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-lg border border-[var(--workspace-border-strong)] px-2 py-2 text-sm font-semibold text-[var(--workspace-text)] hover:bg-[var(--workspace-surface-muted)] sm:px-3"
            onClick={() => setMobileOpen(true)}
            ref={openButtonRef}
            type="button"
          >
            {sections("switchSection")}
            <WorkspaceIcon className="size-4" name="chevronDown" />
          </button>
        </div>
      </div>

      {mobileOpen ? (
        <div className="fixed inset-0 z-[60] lg:hidden" ref={overlayRef}>
          <button
            aria-hidden="true"
            className="absolute inset-0 bg-slate-950/40"
            onClick={() => setMobileOpen(false)}
            tabIndex={-1}
            type="button"
          />
          <section
            aria-label={sections("switchSection")}
            aria-modal="true"
            className="workspace-scrollbar absolute inset-x-0 bottom-0 max-h-[85dvh] overflow-y-auto rounded-t-2xl border border-b-0 border-[var(--workspace-border)] bg-[var(--workspace-surface-raised)] p-3 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-[var(--workspace-shadow-raised)]"
            id="workspace-side-navigation"
            onKeyDown={keepFocusInDialog}
            role="dialog"
          >
            <div className="mb-2 flex items-center justify-between gap-3 px-1">
              <div>
                <p className="text-[0.65rem] font-bold uppercase tracking-[0.12em] text-[var(--workspace-text-muted)]">
                  {title}
                </p>
                <h2 className="text-base font-semibold text-[var(--workspace-text)]">
                  {sections("switchSection")}
                </h2>
              </div>
              <button
                aria-label={sections("close")}
                className="grid size-11 place-items-center rounded-lg text-[var(--workspace-text-muted)] hover:bg-[var(--workspace-surface-muted)] hover:text-[var(--workspace-text)]"
                onClick={() => setMobileOpen(false)}
                ref={closeButtonRef}
                type="button"
              >
                <WorkspaceIcon className="size-5" name="close" />
              </button>
            </div>
            <nav aria-label={sections("ariaLabel")}>
              <WorkspaceSideNavLink
                active={isNavigationItemActive(pathname, overview)}
                item={overview}
                label={navigation(overview.labelKey)}
                onNavigate={() => setMobileOpen(false)}
              />
              {groups.map((group) => (
                <div className="mt-3" key={group.key}>
                  <p className="px-3 pb-1 text-[0.65rem] font-bold uppercase tracking-[0.12em] text-[var(--workspace-text-muted)]">
                    {sections(`groups.${group.key}`)}
                  </p>
                  <div className="space-y-0.5">
                    {group.items.map((item) => (
                      <WorkspaceSideNavLink
                        active={isNavigationItemActive(pathname, item)}
                        item={item}
                        key={item.href}
                        label={navigation(item.labelKey)}
                        onNavigate={() => setMobileOpen(false)}
                      />
                    ))}
                  </div>
                </div>
              ))}
            </nav>
          </section>
        </div>
      ) : null}
    </>
  );
}

/**
 * The modal lives inside the workspace grid rather than in a portal. Isolate
 * every sibling branch up to the document body so assistive technology cannot
 * move into the page behind it while the section switcher is open.
 */
function isolateModalBackground(modalRoot: HTMLElement | null) {
  const snapshots: Array<{
    ariaHidden: string | null;
    element: HTMLElement;
    inert: boolean;
  }> = [];
  let branch = modalRoot;

  while (branch?.parentElement) {
    const parent = branch.parentElement;
    for (const sibling of Array.from(parent.children)) {
      if (sibling === branch || !(sibling instanceof HTMLElement)) {
        continue;
      }

      snapshots.push({
        ariaHidden: sibling.getAttribute("aria-hidden"),
        element: sibling,
        inert: sibling.inert,
      });
      sibling.inert = true;
      sibling.setAttribute("aria-hidden", "true");
    }

    branch = parent;
    if (parent === document.body) {
      break;
    }
  }

  return () => {
    for (const snapshot of snapshots) {
      snapshot.element.inert = snapshot.inert;
      if (snapshot.ariaHidden === null) {
        snapshot.element.removeAttribute("aria-hidden");
      } else {
        snapshot.element.setAttribute("aria-hidden", snapshot.ariaHidden);
      }
    }
  };
}
function WorkspaceSideNavLink({
  active,
  item,
  label,
  onNavigate,
}: {
  active: boolean;
  item: WorkspaceNavItem;
  label: string;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const href = resolveNavigationItemHref(pathname, item);

  return (
    <Link
      aria-current={active ? "page" : undefined}
      className={`flex min-h-11 items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-semibold ${
        active
          ? "bg-[var(--workspace-accent-soft)] text-[var(--workspace-accent-text)]"
          : "text-[var(--workspace-text)] hover:bg-[var(--workspace-surface-muted)]"
      }`}
      href={href}
      prefetch={false}
      onClick={onNavigate}
    >
      <WorkspaceIcon className="size-4.5 shrink-0" name={item.icon} />
      <span className="min-w-0 flex-1 break-words leading-tight">{label}</span>
      {item.badgeCount ? (
        <span className="rounded-full bg-[var(--workspace-warning-soft)] px-1.5 py-0.5 text-[0.65rem] font-bold text-[var(--workspace-warning)]">
          {item.badgeCount}
        </span>
      ) : null}
    </Link>
  );
}
