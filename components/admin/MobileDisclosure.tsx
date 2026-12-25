"use client";

import { useId, useState, useSyncExternalStore, type ReactNode } from "react";
import { WorkspaceIcon } from "@/components/workspace/WorkspaceIcon";

const desktopQuery = "(min-width: 40rem)";

function subscribe(onChange: () => void) {
  const media = window.matchMedia(desktopQuery);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

export function useDesktopLayout() {
  return useSyncExternalStore(subscribe, () => window.matchMedia(desktopQuery).matches, () => false);
}

export function MobileDisclosure({ label, children, alwaysOpen }: {
  label: ReactNode;
  children: ReactNode;
  alwaysOpen?: boolean;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);

  if (alwaysOpen) return <>{children}</>;

  return (
    <div className="w-full min-w-0">
      <button
        aria-controls={id}
        aria-expanded={open}
        className="flex min-h-11 w-full items-center gap-2 rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] px-3 py-2 text-left text-sm font-semibold text-[var(--workspace-text)] sm:hidden"
        onClick={() => setOpen(!open)}
        type="button"
      >
        <WorkspaceIcon name="chevronRight" className={`size-4 shrink-0 ${open ? "rotate-90" : ""}`} />
        {label}
      </button>
      <div id={id} className={open ? "space-y-3 max-sm:mt-3 sm:space-y-6" : "hidden sm:block sm:space-y-6"}>
        {children}
      </div>
    </div>
  );
}
