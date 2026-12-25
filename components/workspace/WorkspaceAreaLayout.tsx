"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import {
  WorkspaceSideNav,
  type WorkspaceSidePanel,
} from "@/components/workspace/WorkspaceSideNav";
import { getOrganizationWorkspaceArea } from "@/lib/request-pathname";

/**
 * Centred page box: the gutters sit inside the width cap so the content edge
 * lines up with the header logo, which is centred the same way.
 */
const shellClass = "mx-auto w-full px-4 py-5 pb-10 sm:px-6 sm:py-7 lg:px-8";

/**
 * Chooses the workspace presentation from the URL currently displayed.
 *
 * The area is resolved on the client on purpose. `/o/<id>/admin/...` and
 * `/o/<id>/owner/...` share the organization layout, so Next.js reuses that
 * layout across a client-side navigation between them; an area computed on the
 * server there would keep rendering the previous workspace's side panel until a
 * full reload. Reading the live pathname keeps the panel in step with the URL.
 *
 * This only selects a layout. Which pages exist behind it is decided by each
 * route's own server-side context, so an unavailable panel is never a
 * permission boundary.
 */
export function WorkspaceAreaLayout({
  adminPanel,
  children,
  feedback,
  organizationId,
  ownerPanel,
}: {
  adminPanel: WorkspaceSidePanel | null;
  children: ReactNode;
  /** Admin feedback banner, rendered for administrators and owners only. */
  feedback: ReactNode;
  organizationId: string;
  ownerPanel: WorkspaceSidePanel | null;
}) {
  const pathname = usePathname();
  const area = getOrganizationWorkspaceArea(pathname, organizationId);
  const panel = area === "owner" ? ownerPanel : area === "admin" ? adminPanel : null;

  if (pathname.endsWith("/practice/session")) return <div className={`${shellClass} max-w-6xl`}>{children}</div>;

  if (panel) {
    return (
      <div className={`${shellClass} max-w-7xl`}>
        <div className="grid items-start gap-4 lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-7">
          <WorkspaceSideNav
            groups={panel.groups}
            labelNamespace={panel.labelNamespace}
            overview={panel.overview}
            title={panel.title}
          />
          <div className="min-w-0 space-y-4">
            {feedback}
            {children}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={`${shellClass} max-w-5xl`}>
      {feedback ? (
        <div className="space-y-4">
          {feedback}
          {children}
        </div>
      ) : (
        children
      )}
    </div>
  );
}
