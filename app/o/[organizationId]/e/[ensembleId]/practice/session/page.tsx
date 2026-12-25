import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getEnsembleRouteContextOrNotFound } from "../../_route-context";
import { loadSessionCandidates } from "@/lib/practice/session-candidates";
import { loadGuidedPracticeSettings } from "@/lib/practice/session-settings-store";
import { readSessionPosition, SESSION_DEFAULTS } from "@/lib/practice/session";
import { GuidedPracticeStart } from "@/components/practice/GuidedPracticeStart";
import { PracticeSessionShell } from "@/components/practice/PracticeSessionShell";
import { PieceDetailReadPage } from "@/components/pieces/PieceDetailReadPage";
import { PracticeAssignmentReadPage } from "@/components/practice/PracticeAssignmentReadPage";
import { LearningResourceReadPage } from "@/components/learning/LearningResourceReadPage";
import { restorePracticeFlow, flowFingerprint } from "@/lib/practice/session-flow";

export default async function PracticeSessionPage({ params, searchParams }: {
  params: Promise<{ organizationId: string; ensembleId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { organizationId, ensembleId } = await params;
  const route = await getEnsembleRouteContextOrNotFound(organizationId, ensembleId);
  if (route.role === "guest") notFound();
  const context = { organizationId: route.organizationContext.organizationId, ensembleId, memberVoiceGroupId: route.ensembleMembership?.voiceGroupId ?? null,
    supabase: route.organizationContext.supabase, choirContext: route.organizationContext.choirContext };
  const settings = await loadGuidedPracticeSettings(context);
  const candidates = await loadSessionCandidates(context, undefined, settings);
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) if (typeof value === "string") query.set(key, value);
  const exitHref = `/o/${organizationId}/e/${ensembleId}/practice`;
  const scope = `${context.choirContext.userId}:${organizationId}:${ensembleId}`;
  const ids = (query.get("items") ?? "").split(",").filter(Boolean);
  const start = <GuidedPracticeStart settings={settings} candidates={candidates} defaultMinutes={settings.defaultMinutes} preferVariety={settings.preferVariety} scope={scope} href={`${exitHref}/session`} />;
  const isFlow = query.has("flow");
  if (!ids.length && !isFlow) return start;
  if (!isFlow && (ids.length > SESSION_DEFAULTS.maxItems || new Set(ids).size !== ids.length)) notFound();
  // Never trust references from the browser as authorization, including restored URLs.
  const items = isFlow ? restorePracticeFlow(query, candidates, settings) : ids.map(id => candidates.find(item => item.id === id));
  const t = await getTranslations("guidedPractice");
  if (!items || items.some(item => !item)) return <div className="space-y-4"><p>{t("unavailable")}</p>{start}</div>;
  const authorized = items.filter(item => item !== undefined);
  const position = readSessionPosition(query, authorized.length);
  const item = authorized[position.index];
  const content = position.ended ? null : item.learningSlug ? <LearningResourceReadPage focused context={context} backHref={exitHref} resourceSlug={item.learningSlug} /> : item.pieceSlug ?
    <PieceDetailReadPage focused context={context} pieceSlug={item.pieceSlug}
      requestedPlaybackFilter={query.get("playbacks") ?? undefined}
      assignmentId={item.sourceType === "assignment" ? item.sourceId : undefined}
      requestedPracticePassage={item.practiceSectionId}
      navigation={{ detailBasePath: `${exitHref}/session?${query}`, guestBackHref: exitHref, guestBackLabel: t("finish"), memberBackHref: () => exitHref }} /> :
    <PracticeAssignmentReadPage focused assignmentId={item.sourceId} context={context} backHref={exitHref} linkedPieceHref={null} />;
  return <PracticeSessionShell items={authorized} position={position} scope={scope} exitHref={exitHref}
    flow={isFlow ? { minutes: Number(query.get("minutes")), fingerprint: flowFingerprint(settings) } : undefined}>{content}</PracticeSessionShell>;
}
