import { getTranslations } from "next-intl/server";
import {
  WorkspaceActionLink,
  WorkspaceEmptyState,
  WorkspacePage,
  WorkspacePageHeader,
} from "@/components/workspace/Workspace";
import type { EnsembleRouteContext } from "@/lib/access/ensemble-route-context";
import { buildEnsembleSettingsPath } from "@/lib/access/ensemble-route";

export async function EnsembleWorkspaceLanding({
  context,
}: {
  context: EnsembleRouteContext;
}) {
  const t = await getTranslations("ensembleRouting");
  const suppressRepeatedName =
    context.accessibleEnsembles.length === 1 &&
    context.ensemble.name === context.organization.name;
  const canManage = context.capabilities.includes(
    "ensemble_voice_groups_management",
  );

  return (
    <WorkspacePage>
      <WorkspacePageHeader
        actions={
          canManage ? (
            <WorkspaceActionLink
              href={buildEnsembleSettingsPath(
                context.organizationId,
                context.ensembleId,
              )}
            >
              {t("settings.action")}
            </WorkspaceActionLink>
          ) : undefined
        }
        description={t("workspace.description")}
        eyebrow={t("workspace.eyebrow")}
        title={
          suppressRepeatedName
            ? t("workspace.title")
            : context.ensemble.name
        }
      />
      <WorkspaceEmptyState icon="music">
        {t("workspace.empty")}
      </WorkspaceEmptyState>
    </WorkspacePage>
  );
}
