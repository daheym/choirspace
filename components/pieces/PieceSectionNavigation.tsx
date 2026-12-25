"use client";

import { useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { WorkspaceIcon } from "@/components/workspace/WorkspaceIcon";

export function PieceSectionNavigation({ items, sticky = true }: {
  items: readonly { href: string; label: string; mobileLabel?: string }[];
  sticky?: boolean;
}) {
  const t = useTranslations("pieces");
  const [expanded, setExpanded] = useState(true);
  const panelId = useId();
  const navRef = useRef<HTMLElement>(null);

  return (
    <nav
      aria-label={t("sectionNavigation")}
      ref={navRef}
      className={`${sticky ? "sticky top-16 z-30 bg-[color-mix(in_srgb,var(--workspace-surface)_94%,transparent)] backdrop-blur-md" : "bg-[var(--workspace-surface)]"} min-w-0 rounded-xl border border-[var(--workspace-border)] p-1 shadow-[var(--workspace-shadow)] sm:p-2`}
    >
      <button
        aria-controls={panelId}
        aria-expanded={expanded}
        className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-2 text-xs font-semibold text-[var(--workspace-text)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--workspace-focus)] sm:hidden"
        onClick={() => setExpanded((value) => !value)}
        type="button"
      >
        {t(expanded ? "hideSectionNavigation" : "showSectionNavigation")}
        <WorkspaceIcon className={`size-4 shrink-0 ${expanded ? "rotate-180" : ""}`} name="chevronDown" />
      </button>
      <div
        className={`${expanded ? "grid" : "hidden"} ${items.length > 7 ? "grid-cols-4" : "grid-cols-3"} gap-1 sm:flex sm:flex-wrap`}
        id={panelId}
      >
        {items.map(({ href, label, mobileLabel }) => (
          <a
            aria-label={label}
            className="flex min-h-11 min-w-0 items-center justify-center rounded-lg px-1 py-2 text-center text-xs font-semibold leading-4 text-[var(--workspace-text-muted)] [overflow-wrap:anywhere] outline-none hover:bg-[var(--workspace-surface-muted)] hover:text-[var(--workspace-text)] focus-visible:ring-2 focus-visible:ring-[var(--workspace-focus)] sm:px-3"
            href={href}
            key={href}
            onClick={(event) => {
              if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
              if (window.matchMedia("(min-width: 640px)").matches) return;
              event.preventDefault();
              setExpanded(false);
              // Scroll after the compact header has replaced the expanded links.
              requestAnimationFrame(() => {
                const target = document.getElementById(href.slice(1));
                if (!target) return;
                history.pushState(history.state, "", href);
                if (!sticky) {
                  target.scrollIntoView({ block: "start" });
                  return;
                }
                const nav = navRef.current;
                const offset = nav ? parseFloat(getComputedStyle(nav).top) + nav.offsetHeight + 8 : 88;
                window.scrollTo({ top: window.scrollY + target.getBoundingClientRect().top - offset });
              });
            }}
          >
            {mobileLabel ? (
              <>
                <span className="sm:hidden">{mobileLabel}</span>
                <span className="hidden sm:inline">{label}</span>
              </>
            ) : label}
          </a>
        ))}
      </div>
    </nav>
  );
}
