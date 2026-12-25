import { getTranslations } from "next-intl/server";
import { BackLink } from "@/components/BackLink";
import { GuidedPracticeSettingsForm } from "@/components/practice/GuidedPracticeSettingsForm";
import { loadGuidedPracticeSettings } from "@/lib/practice/session-settings-store";
import { loadPracticeFlowAdminCatalog } from "@/lib/practice/session-candidates";
import { getEnsembleRouteContextOrNotFound } from "../../../_route-context";
import { saveGuidedPracticeSettings } from "./actions";

export default async function GuidedPracticeSettingsPage({ params }: {
  params: Promise<{ organizationId: string; ensembleId: string }>;
}) {
  const { organizationId, ensembleId } = await params;
  const route = await getEnsembleRouteContextOrNotFound(organizationId, ensembleId, "ensemble_rehearsals_management");
  const context = { ...route.organizationContext, ensembleId, memberVoiceGroupId: null };
  const [settings, t, catalog] = await Promise.all([
    loadGuidedPracticeSettings(context), getTranslations("guidedPractice.settings"), loadPracticeFlowAdminCatalog(context),
  ]);
  return <div className="space-y-5">
    <BackLink href={`/o/${organizationId}/e/${ensembleId}/admin/practice`}>{t("back")}</BackLink>
    <h1 className="text-2xl font-bold">{t("title")}</h1>
    <p className="max-w-3xl text-sm text-slate-600">{t("description")}</p>
    <GuidedPracticeSettingsForm initialSettings={settings}
      catalog={catalog} saveAction={saveGuidedPracticeSettings.bind(null, organizationId, ensembleId)} />
  </div>;
}
