import { getTranslations } from "next-intl/server";
import { BackLink } from "@/components/BackLink";
import { ScopedAdminMutationProvider } from "@/components/admin/ScopedAdminMutationProvider";
import { EnsembleVoiceGroupsControls } from "@/components/ensemble/EnsembleVoiceGroupsControls";
import {
  WorkspacePage,
  WorkspacePageHeader,
} from "@/components/workspace/Workspace";
import { loadEnsembleSettings } from "@/lib/ensemble/settings";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";
import { getEnsembleRouteContextOrNotFound } from "../_route-context";

export default async function EnsembleSettingsPage({
  params,
}: {
  params: Promise<{ ensembleId: string; organizationId: string }>;
}) {
  const { ensembleId, organizationId } = await params;
  const [context, t] = await Promise.all([
    getEnsembleRouteContextOrNotFound(
      organizationId,
      ensembleId,
      "ensemble_voice_groups_management",
    ),
    getTranslations("ensembleRouting"),
  ]);
  const model = await loadEnsembleSettings(context);
  const memberSearch = new URLSearchParams({
    ensemble: context.ensembleId,
    view: "ensemble_voice_group",
  });

  return (
    <WorkspacePage>
      <BackLink
        href={buildOrganizationScopedPath(context.organizationId, [
          "admin",
          "ensembles",
        ])}
      >
        {t("settings.backToEnsembles")}
      </BackLink>
      <WorkspacePageHeader
        description={t("settings.description")}
        eyebrow={context.ensemble.name}
        title={t("settings.title")}
      />
      <ScopedAdminMutationProvider
        ensembleId={context.ensembleId}
        organizationId={context.organizationId}
      >
        <EnsembleVoiceGroupsControls
          membersHref={buildOrganizationScopedPath(
            context.organizationId,
            ["admin", "members"],
            memberSearch,
          )}
          model={model}
          myParticipation={context.ensembleMembership && {
            voiceGroupId: context.ensembleMembership.voiceGroupId,
          }}
        />
      </ScopedAdminMutationProvider>
    </WorkspacePage>
  );
}
