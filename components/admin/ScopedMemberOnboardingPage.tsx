import { getTranslations } from "next-intl/server";
import { AdminMemberOnboardingForm } from "@/components/AdminMemberOnboardingForm";
import { BackLink } from "@/components/BackLink";
import {
  WorkspaceModule,
  WorkspacePageHeader,
} from "@/components/workspace/Workspace";
import type { AdminOnboardingMode } from "@/lib/member-onboarding";
import { buildOrganizationScopedPath } from "@/lib/access/organization-route";
import type { AdminRouteContext } from "@/lib/access/admin-route-context";

export async function ScopedMemberOnboardingPage({
  context,
  mode,
}: {
  context: AdminRouteContext;
  mode: AdminOnboardingMode;
}) {
  const [t, organizationResult, ensemblesResult] = await Promise.all([
    getTranslations("admin.memberOnboarding"),
    context.supabase
      .from("choir")
      .select("id, admins_can_manage_admins")
      .eq("id", context.organizationId)
      .single(),
    context.supabase
      .from("ensembles")
      .select("id, name, sort_order, voice_groups(id, ensemble_id, name, sort_order, is_active)")
      .eq("status", "active")
      .eq("voice_groups.is_active", true)
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true }),
  ]);
  if (
    organizationResult.error ||
    !organizationResult.data ||
    organizationResult.data.id !== context.organizationId
  ) {
    throw new Error("The organization governance setting could not be loaded.");
  }
  if (ensemblesResult.error) {
    throw new Error("The onboarding Ensembles could not be loaded.");
  }
  const ensembles = (ensemblesResult.data ?? []).map((ensemble) => ({
    id: ensemble.id,
    name: ensemble.name,
    voiceGroups: (ensemble.voice_groups ?? [])
      .filter((voiceGroup) =>
        voiceGroup.ensemble_id === ensemble.id &&
        voiceGroup.is_active,
      )
      .sort((a, b) =>
        a.sort_order - b.sort_order || a.name.localeCompare(b.name),
      )
      .map((voiceGroup) => ({ id: voiceGroup.id, name: voiceGroup.name })),
  }));

  return (
    <div className="space-y-6">
      <BackLink
        href={buildOrganizationScopedPath(context.organizationId, [
          "admin",
          "members",
        ])}
      >
        {t("back")}
      </BackLink>
      <WorkspacePageHeader
        description={t(`descriptions.${mode}`)}
        title={t(`titles.${mode}`)}
      />
      <WorkspaceModule>
        <AdminMemberOnboardingForm
          canManageAdminRole={
            context.choirContext.role === "owner" ||
            organizationResult.data.admins_can_manage_admins
          }
          mode={mode}
          ensembles={ensembles}
        />
      </WorkspaceModule>
    </div>
  );
}
