import Link from "next/link";
import type { ReactNode } from "react";
import { WorkspaceIcon } from "@/components/workspace/WorkspaceIcon";

export function BackLink({ children, href, documentNavigation = false }: { children: ReactNode; href: string; documentNavigation?: boolean }) {
  const NavigationLink = documentNavigation ? "a" : Link;
  return (
    <NavigationLink className="inline-flex min-h-11 items-center gap-1.5 rounded-lg pr-3 text-sm font-semibold text-[var(--workspace-accent-text)] hover:bg-[var(--workspace-accent-soft)]" href={href}>
      <WorkspaceIcon className="size-4" name="arrowLeft" />
      {children}
    </NavigationLink>
  );
}
