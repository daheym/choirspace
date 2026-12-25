import { GuidedPracticeStart } from "./GuidedPracticeStart";
import { loadSessionCandidates } from "@/lib/practice/session-candidates";
import { loadGuidedPracticeSettings } from "@/lib/practice/session-settings-store";
﻿import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { PieceAvailability } from "@/components/home/PieceAvailability";
import { PageHeader } from "@/components/PageHeader";
import { AssignmentDueChip } from "@/components/practice/AssignmentDueChip";
import { WorkspaceEmptyState } from "@/components/workspace/Workspace";
import { WorkspaceIcon } from "@/components/workspace/WorkspaceIcon";
import { formatDateTime } from "@/lib/format";
import { memberHomeShortDate } from "@/lib/member-home-format";
import type { MemberHomeCurrentPiece } from "@/lib/member-home-view-model-core";
import { isCurrentPieceStatus } from "@/lib/pieces";
import {
  loadPracticeOverviewData,
  type PracticeReadContext,
} from "@/lib/practice/read-model";
import { rehearsalTypeLabel } from "@/lib/rehearsals";
import {
  voiceAudienceLabel,
  type VoiceGroupAudienceLink,
} from "@/lib/voice-groups";
import type {
  Piece,
  PieceFile,
  PracticeAssignment,
  PracticeSection,
  Project,
  Rehearsal,
  UserPieceActivity,
  UserResourceActivity,
} from "@/types/database";

type PracticeActivity = Readonly<
  | {
      activityType: "assignment_opened";
      resourceType: "practice_assignment";
      resourceId: string;
    }
  | {
      activityType: "practice_notes_viewed";
      resourceType: "rehearsal_notes" | "practice_notes";
      resourceId: string;
    }
>;

export type PracticeReadNavigation = Readonly<{
  assignmentHref: (assignmentId: string, pieceSlug: string | null) => string;
  difficultPassagesHref: string;
  learningHref: string | null;
  pieceHref: ((slug: string, suffix?: string) => string) | null;
  piecesHref: string | null;
}>;

export type PracticeWriteSlots = Readonly<{
  renderActivityLink: (props: Readonly<{
    activity: PracticeActivity;
    children: ReactNode;
    className: string;
    href: string;
  }>) => ReactNode;
  renderActivityTracker: (activity: PracticeActivity) => ReactNode;
  renderAssignmentCompletion: (props: Readonly<{
    assignmentId: string;
    completed: boolean;
    doneLabel: string;
    ensembleId: string;
    errorLabel: string;
    markDoneLabel: string;
    organizationId: string;
    pendingLabel: string;
  }>) => ReactNode;
}>;

export type PracticeLegacyWriteSlots = PracticeWriteSlots;

type PieceWithFiles = Piece & {
  piece_files?: PieceFile[];
  project_pieces?: {
    projects: Pick<Project, "title"> | null;
  }[];
};

type RehearsalWithPieces = Rehearsal & {
  rehearsal_voice_groups?: VoiceGroupAudienceLink[];
  rehearsal_pieces?: {
    note: string | null;
    sort_order: number | null;
    pieces: Pick<Piece, "title" | "slug" | "practice_note"> | null;
  }[];
};

type AssignmentWithLinks = PracticeAssignment & {
  pieces: Pick<Piece, "title" | "slug" | "status"> | null;
  rehearsals: Pick<Rehearsal, "starts_at" | "type"> | null;
  practice_assignment_voice_groups?: VoiceGroupAudienceLink[];
};

type PieceActivityCard = {
  piece: PieceWithFiles;
  lastOpenedAt: string;
};

type NewContentCard = {
  piece: PieceWithFiles;
  latestContentAt: string;
  label: string;
};

type PracticeCurrentPiece = Omit<MemberHomeCurrentPiece, "href">;

type DifficultPassageWithPiece = PracticeSection & {
  pieces: Pick<Piece, "title" | "slug" | "status"> | null;
};

function relevantFiles(files: PieceFile[]) {
  return [...files].sort(
    (a, b) =>
      (a.sort_order ?? 0) - (b.sort_order ?? 0) ||
      a.title.localeCompare(b.title) ||
      a.id.localeCompare(b.id),
  );
}

function timestampValue(value: string | null | undefined) {
  return value ? new Date(value).getTime() : 0;
}

function latestPieceContentAt(piece: PieceWithFiles) {
  const timestamps = [
    piece.updated_at,
    piece.created_at,
    ...(piece.piece_files ?? []).map((file) => file.created_at),
  ];
  const latest = Math.max(...timestamps.map(timestampValue));

  return latest > 0 ? new Date(latest).toISOString() : null;
}

export async function PracticeReadPage({
  context,
  navigation,
  writeSlots = null,
}: {
  context: PracticeReadContext;
  navigation: PracticeReadNavigation;
  writeSlots?: PracticeWriteSlots | null;
}) {
  const [t, memberHome, audience, locale] = await Promise.all([
    getTranslations("practice"),
    getTranslations("memberHome"),
    getTranslations("voiceGroups.audience"),
    getLocale(),
  ]);
  const { choirContext } = context;
  const organizationId = choirContext.organizationId;
  const hasVoiceGroup = Boolean(context.memberVoiceGroupId);
  const availabilityLabels = {
    sheetMusic: memberHome("availability.sheetMusicShort"),
    musicXml: memberHome("availability.musicXmlShort"),
    playback: memberHome("availability.playbackShort"),
    practiceTask: memberHome("availability.practiceTaskShort"),
    notes: memberHome("availability.notesShort"),
  };

  const {
    activity,
    assignments,
    difficultPassages,
    pieces,
    rehearsal,
    resourceActivity,
    retentionPolicy,
    voiceGroup,
  } = await loadPracticeOverviewData(context, {
    includeCompletion: true,
  });

  const sessionSettings = await loadGuidedPracticeSettings(context);
  const sessionCandidates = await loadSessionCandidates(context, { activity, assignments, difficultPassages, pieces, rehearsal, resourceActivity, retentionPolicy, voiceGroup }, sessionSettings);
  const sessionHref = `/o/${organizationId}/e/${context.ensembleId}/practice/session`;

  const visiblePieces = (pieces ?? []) as PieceWithFiles[];
  const learningPieces = visiblePieces.filter((piece) => piece.status === "in_progress");
  const activityRows = (activity ?? []) as UserPieceActivity[];
  const piecesById = new Map(visiblePieces.map((piece) => [piece.id, piece]));
  const activityByPieceId = new Map(
    activityRows.map((row) => [row.piece_id, row]),
  );
  const piecesWithPracticeNotes = learningPieces
    .filter((piece) => piece.practice_note)
    .slice(0, 4);
  const rehearsalPieces =
    ((rehearsal as RehearsalWithPieces | null)?.rehearsal_pieces ?? []).sort(
      (a, b) =>
        (a.sort_order ?? 0) - (b.sort_order ?? 0) ||
        (a.pieces?.title ?? "").localeCompare(b.pieces?.title ?? "") ||
        (a.pieces?.slug ?? "").localeCompare(b.pieces?.slug ?? ""),
    );
  const relevantAssignments = ((assignments ?? []) as unknown as AssignmentWithLinks[]).filter(
    (assignment) =>
      !assignment.piece_id ||
      !assignment.pieces ||
      isCurrentPieceStatus(assignment.pieces.status),
  );
  const assignmentGroups = new Map<string, { title: string; assignments: AssignmentWithLinks[] }>();
  for (const assignment of relevantAssignments) {
    const key = assignment.piece_id ?? "general";
    const group = assignmentGroups.get(key) ?? {
      title: assignment.pieces?.title ?? t("generalAssignments"),
      assignments: [],
    };
    group.assignments.push(assignment);
    assignmentGroups.set(key, group);
  }
  const assignmentPieceIds = new Set(
    relevantAssignments
      .map((assignment) => assignment.piece_id)
      .filter((pieceId): pieceId is string => Boolean(pieceId)),
  );
  const currentPieceMaterials = learningPieces.map((piece): PracticeCurrentPiece => {
    const files = relevantFiles(piece.piece_files ?? []);
    const availability: MemberHomeCurrentPiece["availability"] = [];

    if (
      files.some(
        (file) =>
          file.file_type === "pdf" ||
          (file.file_type === "musicxml" && file.is_sheet_music),
      )
    ) {
      availability.push("sheetMusic");
    }

    if (
      files.some(
        (file) =>
          file.file_type === "audio" ||
          (file.file_type === "musicxml" && file.is_musicxml_playback),
      )
    ) {
      availability.push("playback");
    }

    if (assignmentPieceIds.has(piece.id)) {
      availability.push("practiceTask");
    }

    if (piece.practice_note) {
      availability.push("notes");
    }

    const projectTitles =
      piece.project_pieces
        ?.map((item) => item.projects?.title)
        .filter((title): title is string => Boolean(title)) ?? [];

    return {
      id: piece.id,
      title: piece.title,
      slug: piece.slug,
      composer: piece.composer,
      category: piece.category,
      projectTitles: projectTitles.length > 0
        ? projectTitles
        : piece.project
          ? [piece.project]
          : [],
      practiceNote: piece.practice_note,
      lastOpenedAt: activityByPieceId.get(piece.id)?.last_opened_at ?? null,
      availability,
    };
  });
  const completedAssignmentIds = new Set(
    ((resourceActivity ?? []) as Pick<UserResourceActivity, "resource_id" | "completed_at">[])
      .filter((item) => item.completed_at)
      .map((item) => item.resource_id),
  );
  const rehearsalPracticeNotesAvailable = Boolean(
    rehearsal && (
      rehearsal.planned_notes ||
      rehearsal.description ||
      rehearsalPieces.some((item) => item.note || item.pieces?.practice_note)
    ),
  );
  const latestDifficultPassage = (
    (difficultPassages ?? []) as DifficultPassageWithPiece[]
  )[0];
  const recentlyOpened = activityRows
    .map((row): PieceActivityCard | null => {
      const piece = piecesById.get(row.piece_id);

      if (!piece || !row.last_opened_at) {
        return null;
      }

      return { piece, lastOpenedAt: row.last_opened_at };
    })
    .filter((item): item is PieceActivityCard => Boolean(item))
    .slice(0, 3);
  const newContent = visiblePieces
    .map((piece): NewContentCard | null => {
      const latestContentAt = latestPieceContentAt(piece);

      if (!latestContentAt) {
        return null;
      }

      const lastOpenedAt = activityByPieceId.get(piece.id)?.last_opened_at;
      const isNewToUser = !lastOpenedAt;
      const changedSinceOpen =
        lastOpenedAt && timestampValue(latestContentAt) > timestampValue(lastOpenedAt);

      if (!isNewToUser && !changedSinceOpen) {
        return null;
      }

      return {
        piece,
        latestContentAt,
        label: isNewToUser ? t("newToYou") : t("updatedSinceOpened"),
      };
    })
    .filter((item): item is NewContentCard => Boolean(item))
    .sort((a, b) => timestampValue(b.latestContentAt) - timestampValue(a.latestContentAt))
    .slice(0, 3);

  return (
      <div className="space-y-5 sm:space-y-8">
        {rehearsalPracticeNotesAvailable && rehearsal ? (
          writeSlots?.renderActivityTracker({
              activityType: "practice_notes_viewed",
              resourceType: "rehearsal_notes",
              resourceId: rehearsal.id,
            })
        ) : null}
        <PageHeader title={t("title")}>
          <p className="text-slate-600">
            {t("description")}
          </p>
        </PageHeader>

        <section className="rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface-muted)] px-4 py-2 sm:p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 sm:block">
            <p className="text-sm font-semibold text-slate-500">{t("myVoice")}</p>
            <h2 className="font-bold text-slate-950 sm:mt-1 sm:text-2xl">
              {voiceGroup?.name ?? memberHome("voiceNotSet")}
            </h2>
          </div>
          {!hasVoiceGroup ? (
            <p className="mt-4 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900">
              {t("chooseVoiceMaterials")}
            </p>
          ) : null}
        </section>

        <section className="grid gap-1.5 sm:gap-3 md:grid-cols-3">
          <QuickStep
            href="#today"
            label="1"
            text={t("quickPracticeText")}
            title={t("quickPracticeTitle")}
          />
          <QuickStep
            href="#continue"
            label="2"
            text={t("quickContinueText")}
            title={t("quickContinueTitle")}
          />
          {navigation.learningHref ? (
            <QuickStep
              href={navigation.learningHref}
              label="3"
              text={t("quickLearningText")}
              title={t("quickLearningTitle")}
            />
          ) : null}
          <details className="text-sm text-[var(--workspace-text-muted)] sm:hidden">
            <summary className="min-h-11 cursor-pointer py-3 font-semibold">{t("quickHelp")}</summary>
            <ol className="list-decimal space-y-2 pl-5">
              <li>{t("quickPracticeText")}</li>
              <li>{t("quickContinueText")}</li>
              {navigation.learningHref ? <li>{t("quickLearningText")}</li> : null}
            </ol>
          </details>
        </section>

        <GuidedPracticeStart settings={sessionSettings} candidates={sessionCandidates} defaultMinutes={sessionSettings.defaultMinutes} preferVariety={sessionSettings.preferVariety} href={sessionHref} scope={`${choirContext.userId}:${organizationId}:${context.ensembleId}`} />

        <section className="space-y-3" id="today">
          <h2 className="text-xl font-semibold text-slate-950">{t("todaysPractice")}</h2>
          {relevantAssignments.length > 0 || piecesWithPracticeNotes.length > 0 ? (
            <div className="divide-y divide-[var(--workspace-border)] overflow-hidden rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)]">
              {Array.from(assignmentGroups, ([pieceId, group]) => (
                <section key={pieceId} aria-labelledby={`practice-piece-${pieceId}`}>
                  <h3 id={`practice-piece-${pieceId}`} className="bg-[var(--workspace-surface-muted)] px-4 py-3 font-semibold text-slate-950">
                    {group.title}
                  </h3>
                  <div className="divide-y divide-[var(--workspace-border)]">
                  {group.assignments.map((assignment) => (
                <article
                  className="px-4 py-4"
                  key={assignment.id}
                >
                  <Link
                    className="block"
                    href={navigation.assignmentHref(
                      assignment.id,
                      assignment.pieces?.slug ?? null,
                    )}
                  >
                  <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
                    <div className="min-w-0 [overflow-wrap:anywhere]">
                      <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">
                        {t("assignment")} - {voiceAudienceLabel(assignment, audience("all"))}
                      </p>
                      <h4 className="mt-1 font-semibold text-slate-950">
                        {assignment.title}
                      </h4>
                    </div>
                    {assignment.due_at ? (
                      <AssignmentDueChip dueAt={assignment.due_at} locale={locale} t={t} />
                    ) : null}
                  </div>
                  {assignment.description ? (
                    <p className="mt-2 text-sm leading-6 text-slate-600">
                      {assignment.description}
                    </p>
                  ) : null}
                  {assignment.rehearsals ? (
                    <p className="mt-1 text-sm text-slate-500">
                      {t("rehearsal")}: {rehearsalTypeLabel(assignment.rehearsals.type, memberHome)} -{" "}
                      {formatDateTime(assignment.rehearsals.starts_at, locale)}
                    </p>
                  ) : null}
                  </Link>
                  {writeSlots ? (
                    <div className="mt-3">
                    {writeSlots.renderAssignmentCompletion({
                      assignmentId: assignment.id,
                      ensembleId: context.ensembleId,
                      organizationId,
                      completed: completedAssignmentIds.has(assignment.id),
                      doneLabel: t("assignmentDone"),
                      errorLabel: t("assignmentCompletionFailed"),
                      markDoneLabel: t("markAssignmentDone"),
                      pendingLabel: t("savingAssignmentCompletion"),
                    })}
                    </div>
                  ) : null}
                </article>
                  ))}
                  </div>
                </section>
              ))}

              {piecesWithPracticeNotes.map((piece) => {
                const children = <>
                  <h3 className="font-semibold text-slate-950">{piece.title}</h3>
                  <p className="mt-2 text-sm leading-6 text-slate-600">
                    {piece.practice_note}
                  </p>
                </>;
                const href = navigation.pieceHref?.(piece.slug) ?? null;
                return href && writeSlots ? (
                  <div key={piece.id}>
                    {writeSlots.renderActivityLink({
                      activity: {
                        activityType: "practice_notes_viewed",
                        resourceType: "practice_notes",
                        resourceId: piece.id,
                      },
                      children,
                      className: "block min-h-20 px-4 py-4 hover:bg-[var(--workspace-surface-muted)]",
                      href,
                    })}
                  </div>
                ) : (
                  <div className="min-h-20 px-4 py-4" key={piece.id}>{children}</div>
                );
              })}
            </div>
          ) : (
            <EmptyState text={t("noPracticeNotes")} />
          )}
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-semibold text-slate-950">
            {t("nextRehearsalPracticeNotes")}
          </h2>
          {rehearsal ? (
            <div className="rounded-xl border border-l-4 border-[var(--workspace-border)] border-l-[var(--workspace-accent)] bg-[var(--workspace-surface)] p-4 shadow-[var(--workspace-shadow)] sm:p-5">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-semibold text-slate-950">
                  {formatDateTime(rehearsal.starts_at, locale)}
                </p>
                <span className="inline-flex min-h-7 shrink-0 items-center rounded-full border border-[var(--workspace-border-strong)] bg-[var(--workspace-accent-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--workspace-accent-text)]">
                  {rehearsalTypeLabel(rehearsal.type, memberHome)}
                </span>
                {rehearsal.audience_scope === "selected" ? (
                  <span className="inline-flex min-h-7 shrink-0 items-center rounded-full border border-[var(--workspace-border-strong)] bg-[var(--workspace-chip)] px-2.5 py-1 text-xs font-semibold text-[var(--workspace-accent-text)]">
                    {voiceAudienceLabel(rehearsal as RehearsalWithPieces, audience("all"))}
                  </span>
                ) : null}
              </div>
              {rehearsal.location ? (
                <p className="mt-1 text-sm text-slate-600">{rehearsal.location}</p>
              ) : null}
              {rehearsalPieces.length > 0 ? (
                <ul className="mt-4 divide-y divide-[var(--workspace-border)] border-y border-[var(--workspace-border)]">
                  {rehearsalPieces.map((item) =>
                    item.pieces ? (
                      <li key={item.pieces.slug}>
                        <OptionalPracticeLink
                          className="block min-h-11 px-3 py-2 text-sm hover:bg-[var(--workspace-surface-muted)]"
                          href={navigation.pieceHref?.(item.pieces.slug) ?? null}
                        >
                          <span className="font-semibold text-slate-950">
                            {item.pieces.title}
                          </span>
                          {item.note || item.pieces.practice_note ? (
                            <span className="mt-1 block text-slate-600">
                              {item.note ?? item.pieces.practice_note}
                            </span>
                          ) : null}
                        </OptionalPracticeLink>
                      </li>
                    ) : null,
                  )}
                </ul>
              ) : null}
            </div>
          ) : (
            <EmptyState text={t("noRehearsalPracticeNotes")} />
          )}
        </section>

        <section className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-xl font-semibold text-slate-950">{t("difficultPassages")}</h2>
            <Link
              className="text-sm font-semibold text-teal-700"
              href={navigation.difficultPassagesHref}
            >
              {t("all")}
            </Link>
          </div>
          {latestDifficultPassage?.pieces ? (
            <OptionalPracticeLink
              className="block rounded-xl border border-l-4 border-[var(--workspace-border)] border-l-[var(--workspace-accent)] bg-[var(--workspace-surface)] p-4 shadow-[var(--workspace-shadow)] hover:bg-[var(--workspace-surface-muted)]"
              href={navigation.pieceHref?.(
                latestDifficultPassage.pieces.slug,
                `#passage-${latestDifficultPassage.id}`,
              ) ?? null}
            >
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">
                    {latestDifficultPassage.pieces.title}
                  </p>
                  <h3 className="mt-1 font-semibold text-slate-950">
                    {latestDifficultPassage.title}
                  </h3>
                  <p className="mt-1 text-sm text-slate-500">
                    {latestDifficultPassage.start_measure || latestDifficultPassage.end_measure
                      ? t("bars", {
                          start: String(latestDifficultPassage.start_measure ?? "?"),
                          end: String(latestDifficultPassage.end_measure ?? "?"),
                        })
                      : t("difficultPassages")}
                  </p>
                </div>
                {latestDifficultPassage.created_at ? (
                  <span className="shrink-0 rounded-full bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700">
                    {t("added", { date: formatDateTime(latestDifficultPassage.created_at, locale) })}
                  </span>
                ) : null}
              </div>
              {latestDifficultPassage.description ? (
                <p className="mt-3 text-sm leading-6 text-slate-600">
                  {latestDifficultPassage.description}
                </p>
              ) : null}
            </OptionalPracticeLink>
          ) : (
            <EmptyState text={t("noDifficultPassages")} />
          )}
        </section>

        <section className="space-y-3" id="continue">
          <h2 className="text-xl font-semibold text-slate-950">{t("updates")}</h2>
          <div className="grid gap-3 lg:grid-cols-2">
            <section className="rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface-muted)] p-4">
              <h3 className="font-semibold text-slate-950">{t("recentlyOpenedPieces")}</h3>
              {recentlyOpened.length > 0 ? (
                <ul className="mt-3 divide-y divide-[var(--workspace-border)] border-y border-[var(--workspace-border)]">
                  {recentlyOpened.map(({ piece, lastOpenedAt }) => (
                    <li key={piece.id}>
                      <OptionalPracticeLink
                        className="block min-h-11 px-2 py-2 text-sm hover:bg-[var(--workspace-surface)]"
                        href={navigation.pieceHref?.(piece.slug) ?? null}
                      >
                        <span className="font-semibold text-slate-950">
                          {piece.title}
                        </span>
                        <span className="mt-1 block text-slate-600">
                          {t("opened", { date: formatDateTime(lastOpenedAt, locale) })}
                        </span>
                      </OptionalPracticeLink>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  {t("openPiecePrompt")}
                </p>
              )}
            </section>

            <section className="rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface-muted)] p-4">
              <h3 className="font-semibold text-slate-950">{t("newOrUpdatedMaterials")}</h3>
              {newContent.length > 0 ? (
                <ul className="mt-3 divide-y divide-[var(--workspace-border)] border-y border-[var(--workspace-border)]">
                  {newContent.map(({ piece, latestContentAt, label }) => (
                    <li key={piece.id}>
                      <OptionalPracticeLink
                        className="block min-h-11 px-2 py-2 text-sm hover:bg-[var(--workspace-surface)]"
                        href={navigation.pieceHref?.(piece.slug) ?? null}
                      >
                        <span className="font-semibold text-slate-950">
                          {piece.title}
                        </span>
                        <span className="mt-1 block text-slate-600">
                          {t("contentUpdate", { label, date: formatDateTime(latestContentAt, locale) })}
                        </span>
                      </OptionalPracticeLink>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  {t("noNewMaterials")}
                </p>
              )}
            </section>
          </div>
        </section>

        <section className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-xl font-semibold text-slate-950">
              {t("piecesAndMaterials")}
            </h2>
            {navigation.piecesHref ? (
              <Link className="text-sm font-semibold text-teal-700" href={navigation.piecesHref}>
                {t("allPieces")}
              </Link>
            ) : null}
          </div>
          {currentPieceMaterials.length > 0 ? (
            <div className="overflow-hidden rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)]">
              <ul className="divide-y divide-[var(--workspace-border)]">
                {currentPieceMaterials.map((piece) => (
                  <li key={piece.id}>
                    <OptionalPracticeLink
                      className="group grid min-h-20 gap-1.5 sm:gap-3 px-3 py-3 outline-none hover:bg-[var(--workspace-surface-muted)] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--workspace-focus)] sm:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)_minmax(0,1.3fr)_minmax(0,1fr)] sm:items-center"
                      href={navigation.pieceHref?.(piece.slug) ?? null}
                    >
                      <span className="min-w-0">
                        <span className="block [overflow-wrap:anywhere] font-semibold text-slate-950">
                          {piece.title}
                        </span>
                        <span className="mt-0.5 block truncate text-xs text-[var(--workspace-muted)]">
                          {piece.composer ?? piece.category}
                        </span>
                      </span>
                      <span className="text-xs text-[var(--workspace-muted)] [overflow-wrap:anywhere] sm:truncate">
                        {piece.projectTitles[0] ?? memberHome("currentPieces")}
                      </span>
                      <PieceAvailability
                        availability={piece.availability}
                        labels={availabilityLabels}
                      />
                      <span className="flex items-center justify-between gap-3 text-xs text-[var(--workspace-muted)] sm:justify-end">
                        {piece.lastOpenedAt ? (
                          <span>
                            {memberHome("workspace.lastOpened", {
                              date: memberHomeShortDate(piece.lastOpenedAt, locale),
                            })}
                          </span>
                        ) : null}
                        {navigation.pieceHref ? (
                          <WorkspaceIcon
                            className="ml-auto size-4 shrink-0 motion-safe:transition-transform motion-safe:group-hover:translate-x-1 sm:ml-0"
                            name="chevronRight"
                          />
                        ) : null}
                      </span>
                    </OptionalPracticeLink>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <EmptyState text={t("noLearningPieces")} />
          )}
        </section>

      </div>
  );
}

function OptionalPracticeLink({
  children,
  className,
  href,
}: {
  children: ReactNode;
  className: string;
  href: string | null;
}) {
  return href ? (
    <Link className={className} href={href}>{children}</Link>
  ) : (
    <div className={className}>{children}</div>
  );
}

function QuickStep({
  href,
  label,
  text,
  title,
}: {
  href: string;
  label: string;
  text: string;
  title: string;
}) {
  return (
    <Link
      className="group rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface-muted)] px-3 py-2 sm:p-4 hover:border-[var(--workspace-border-strong)]"
      href={href}
    >
      <div className="flex flex-row-reverse items-center justify-end gap-3 sm:flex-row sm:justify-between">
        <h2 className="font-semibold text-slate-950">{title}</h2>
        <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-md border border-[var(--workspace-border-strong)] bg-[var(--workspace-surface)] text-sm font-bold tabular-nums text-[var(--workspace-accent-text)]">
          {label}
        </span>
      </div>
      <p className="mt-1 hidden text-sm leading-6 text-slate-600 sm:block">{text}</p>
    </Link>
  );
}

function EmptyState({ text }: { text: string }) {
  return (
    <WorkspaceEmptyState icon="headphones">{text}</WorkspaceEmptyState>
  );
}
