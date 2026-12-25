import { getTranslations } from "next-intl/server";
import { BulkMemberInvitations } from "@/components/admin/BulkMemberInvitations";
import { BackLink } from "@/components/BackLink";
import { WorkspacePageHeader, WorkspaceModule } from "@/components/workspace/Workspace";
import { getAdminRouteContextOrNotFound } from "../../_route-context";

export const maxDuration = 60;

export default async function BulkMembersPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  const context = await getAdminRouteContextOrNotFound(organizationId);
  const t = await getTranslations("admin.bulkMembers");
  const result = await context.supabase.from("ensembles")
    .select("id, name, voice_groups(id, name, ensemble_id, is_active, sort_order)").eq("status", "active").order("sort_order").order("name");
  if (result.error) throw result.error;
  const ensembles = result.data.map(ensemble => ({ id: ensemble.id, name: ensemble.name,
    voiceGroups: ensemble.voice_groups.filter(voice => voice.ensemble_id === ensemble.id && voice.is_active)
      .sort((a, b) => a.sort_order - b.sort_order).map(voice => ({ id: voice.id, name: voice.name })) }));
  return <div className="space-y-6">
    <BackLink href={`/o/${organizationId}/admin/members`}>{t("back")}</BackLink>
    <WorkspacePageHeader title={t("title")} description={t("description")} />
    <WorkspaceModule><BulkMemberInvitations ensembles={ensembles} /></WorkspaceModule>
  </div>;
}
