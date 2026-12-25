import { MemberHomePage } from "@/components/home/MemberHomePage";
import { getMemberHomeViewModel } from "@/lib/member-home-view-model";
import {
  buildEnsemblePiecesPath,
  buildEnsembleScopedPath,
} from "@/lib/access/ensemble-route";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";
import { getEnsembleRouteContextOrNotFound } from "./_route-context";

export default async function EnsembleWorkspacePage({ params }: {
  params: Promise<{ ensembleId: string; organizationId: string }>;
}) {
  const { ensembleId, organizationId } = await params;
  const context = await getEnsembleRouteContextOrNotFound(
    organizationId,
    ensembleId,
  );
  const memberVoiceGroupId =
    context.ensembleMembership?.voiceGroupId ?? null;
  const model = await getMemberHomeViewModel({
    ensembleId: context.ensembleId,
    memberVoiceGroupId,
    participatesInEnsemble: context.ensembleMembership !== null,
    profile: context.organizationContext.profile,
    supabase: context.organizationContext.supabase,
    choirContext: context.organizationContext.choirContext,
  });

  return (
    <MemberHomePage
      model={model}
      navigation={{
        pieceHref: (pieceSlug) =>
          buildEnsemblePiecesPath(
            context.organizationId,
            context.ensembleId,
            [pieceSlug],
          ),
        piecesHref: buildEnsemblePiecesPath(
          context.organizationId,
          context.ensembleId,
        ),
        practiceHref:
          context.role === "guest"
            ? null
            : buildEnsembleScopedPath(
                context.organizationId,
                context.ensembleId,
                ["practice"],
              ),
        profileHref: buildOrganizationScopedPath(context.organizationId, [
          "profile",
        ]),
        resourceLinksEnabled: true,
      }}
      organization={context.organization}
    />
  );
}
