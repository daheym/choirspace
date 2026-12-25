import { notFound, redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { BackLink } from "@/components/BackLink";
import { formatDateTime } from "@/lib/format";
import { rehearsalTypeLabel } from "@/lib/rehearsals";
import {
  loadPracticeAssignmentData,
  type PracticeReadContext,
} from "@/lib/practice/read-model";
import {
  voiceAudienceLabel,
  type VoiceGroupAudienceLink,
} from "@/lib/voice-groups";
import type { Piece, PracticeAssignment, Rehearsal, UserResourceActivity } from "@/types/database";
import type { PracticeWriteSlots } from "@/components/practice/PracticeReadPage";

type AssignmentWithLinks = PracticeAssignment & {
  pieces: Pick<Piece, "title" | "slug"> | null;
  rehearsals: Pick<Rehearsal, "starts_at" | "type"> | null;
  practice_assignment_voice_groups?: VoiceGroupAudienceLink[];
};

export async function PracticeAssignmentReadPage({
  focused = false,
  assignmentId,
  backHref,
  context,
  linkedPieceHref,
  writeSlots = null,
}: {
  focused?: boolean;
  assignmentId: string;
  backHref: string;
  context: PracticeReadContext;
  linkedPieceHref: ((slug: string, assignmentId: string) => string) | null;
  writeSlots?: Pick<
    PracticeWriteSlots,
    "renderActivityTracker" | "renderAssignmentCompletion"
  > | null;
}) {
  const t = await getTranslations("practice");
  const memberHome = await getTranslations("memberHome");
  const audience = await getTranslations("voiceGroups.audience");
  const locale = await getLocale();
  const { choirContext } = context;
  const organizationId = choirContext.organizationId;
  const { assignment, resourceActivity } = await loadPracticeAssignmentData(
    context,
    assignmentId,
    { includeCompletion: Boolean(writeSlots) },
  );

  if (!assignment) {
    notFound();
  }

  const assignmentWithLinks = assignment as unknown as AssignmentWithLinks;
  const completion = resourceActivity as Pick<UserResourceActivity, "completed_at"> | null;

  if (assignmentWithLinks.pieces && linkedPieceHref) {
    redirect(
      linkedPieceHref(
        assignmentWithLinks.pieces.slug,
        assignmentWithLinks.id,
      ),
    );
  }

  return (
      <article className="space-y-6">
        {writeSlots?.renderActivityTracker({
            activityType: "assignment_opened",
            resourceType: "practice_assignment",
            resourceId: assignmentWithLinks.id,
          })}
        {!focused ? <BackLink href={backHref}>{t("backToPractice")}</BackLink> : null}
        {!focused ? <header className="space-y-2">
          <p className="text-sm font-semibold uppercase tracking-wide text-teal-700">
            {t("assignment")} · {voiceAudienceLabel(assignmentWithLinks, audience("all"))}
          </p>
          <h1 className="text-3xl font-bold text-slate-950">{assignmentWithLinks.title}</h1>
          {assignmentWithLinks.due_at ? (
            <p className="text-slate-600">
              {t("due", { date: formatDateTime(assignmentWithLinks.due_at, locale) })}
            </p>
          ) : null}
        </header> : null}

        <section className="rounded-xl border border-l-4 border-[var(--workspace-border)] border-l-[var(--workspace-accent)] bg-[var(--workspace-surface)] p-4 shadow-[var(--workspace-shadow)] sm:p-5">
          {assignmentWithLinks.description ? (
            <p className="leading-7 text-slate-700">{assignmentWithLinks.description}</p>
          ) : null}
          {assignmentWithLinks.rehearsals ? (
            <p className="mt-5 text-sm text-slate-600">
              {t("rehearsal")}: {rehearsalTypeLabel(assignmentWithLinks.rehearsals.type, memberHome)} ·{" "}
              {formatDateTime(assignmentWithLinks.rehearsals.starts_at, locale)}
            </p>
          ) : null}
          {writeSlots ? (
            <div className="mt-5">
            {writeSlots.renderAssignmentCompletion({
              assignmentId: assignmentWithLinks.id,
              ensembleId: context.ensembleId,
              organizationId,
              completed: Boolean(completion?.completed_at),
              doneLabel: t("assignmentDone"),
              errorLabel: t("assignmentCompletionFailed"),
              markDoneLabel: t("markAssignmentDone"),
              pendingLabel: t("savingAssignmentCompletion"),
            })}
            </div>
          ) : null}
        </section>
      </article>
  );
}
