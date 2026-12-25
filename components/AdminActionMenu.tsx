import type { ReactNode } from "react";
import { T } from "@/components/T";
import { WorkspaceIcon } from "@/components/workspace/WorkspaceIcon";

export function AdminActionMenu({ children }: { children: ReactNode }) {
  return (
    <details className="group static sm:relative">
      <summary className="inline-flex min-h-11 cursor-pointer list-none items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--workspace-border)] bg-[var(--workspace-surface)] px-4 py-2 text-sm font-semibold text-[var(--workspace-text)] hover:border-[var(--workspace-border-strong)] [&::-webkit-details-marker]:hidden">
        <T id="admin.more" />
        <WorkspaceIcon
          aria-hidden="true"
          className="size-4 transition-transform group-open:rotate-180"
          name="chevronDown"
        />
      </summary>
      <div className="absolute left-4 right-4 z-20 mt-2 w-auto rounded-lg border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-1 shadow-[var(--workspace-shadow-raised)] sm:left-auto sm:right-0 sm:w-64">
        {children}
      </div>
    </details>
  );
}
