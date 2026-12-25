import crypto from "node:crypto";
import { getTranslations } from "next-intl/server";
import { EnsembleManagementControls } from "@/components/ensemble/EnsembleManagementControls";
import { WorkspacePage, WorkspacePageHeader } from "@/components/workspace/Workspace";
import { loadManagedEnsembles } from "@/lib/ensemble/management";
import { getAdminRouteContextOrNotFound } from "../_route-context";

export default async function AdminEnsemblesPage({
  params,
}: {
  params: Promise<{ organizationId: string }>;
}) {
  const { organizationId } = await params;
  const context = await getAdminRouteContextOrNotFound(organizationId);
  const [ensembles, t] = await Promise.all([
    loadManagedEnsembles(context),
    getTranslations("ensembleManagement"),
  ]);

  return (
    <WorkspacePage>
      <WorkspacePageHeader description={t("description")} title={t("title")} />
      <EnsembleManagementControls
        ensembles={ensembles}
        newEnsembleId={crypto.randomUUID()}
        organizationId={context.organizationId}
      />
    </WorkspacePage>
  );
}
