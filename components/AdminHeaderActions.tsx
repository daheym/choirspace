import type { ReactNode } from "react";

export function AdminHeaderActions({ children }: { children: ReactNode }) {
  return (
    <div className="grid w-full grid-cols-[minmax(0,1fr)_2.75rem] gap-2 lg:flex lg:w-auto lg:flex-nowrap">
      {children}
    </div>
  );
}

export function AdminHeaderOverflowMenu({
  ariaLabel,
  children,
}: {
  ariaLabel: string;
  children: ReactNode;
}) {
  return (
    <details className="group relative lg:order-3">
      <summary
        aria-label={ariaLabel}
        className="flex size-11 cursor-pointer list-none items-center justify-center rounded-lg border border-[var(--workspace-border)] bg-[var(--workspace-surface)] text-xl font-bold leading-none text-[var(--workspace-text)] hover:border-[var(--workspace-border-strong)] [&::-webkit-details-marker]:hidden"
      >
        <span aria-hidden="true" className="-translate-y-0.5">{"\u22ef"}</span>
      </summary>
      <div className="absolute right-0 z-20 mt-2 min-w-52 rounded-lg border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-1 shadow-[var(--workspace-shadow-raised)]">
        {children}
      </div>
    </details>
  );
}
