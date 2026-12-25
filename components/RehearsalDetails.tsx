import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { hasCalendarPeriodEnded } from "@/lib/calendar-period";
import { formatEventDate, formatTime } from "@/lib/format";
import { rehearsalTypeLabel } from "@/lib/rehearsals";
import type {
  Piece,
  PracticeAssignment,
  PracticeSection,
  Rehearsal,
} from "@/types/database";
import {
  voiceAudienceLabel,
  type VoiceGroupAudienceLink,
} from "@/lib/voice-groups";

export type RehearsalPieceItem = {
  note: string | null;
  worked_on_note?: string | null;
  planned?: boolean | null;
  actually_rehearsed?: boolean | null;
  sort_order: number | null;
  pieces: Pick<Piece, "title" | "slug"> | null;
};

export type RehearsalPracticeSectionItem = {
  ensemble_id: string;
  sort_order: number | null;
  target_voice_group_id: string | null;
  practice_sections:
    | (Pick<
      PracticeSection,
        "id" | "title" | "start_measure" | "end_measure"
      > & {
        pieces: Pick<Piece, "title" | "slug"> | null;
      })
    | null;
};

export type RehearsalPracticeAssignmentItem = Pick<
  PracticeAssignment,
  "id" | "title" | "description" | "due_at" | "is_active"
> & {
  pieces: Pick<Piece, "title" | "slug"> | null;
};

export type RehearsalWithDetails = Rehearsal & {
  rehearsal_pieces?: RehearsalPieceItem[];
  rehearsal_practice_sections?: RehearsalPracticeSectionItem[];
  practice_assignments?: RehearsalPracticeAssignmentItem[];
  rehearsal_voice_groups?: VoiceGroupAudienceLink[];
};

export type RehearsalReadNavigation = Readonly<{
  detailHref: (rehearsalId: string) => string;
  assignmentHref: (assignmentId: string) => string;
  pieceHref: (pieceSlug: string, suffix?: string) => string;
}>;

type RehearsalCardProps = {
  rehearsal: RehearsalWithDetails;
  compact?: boolean;
  navigation: RehearsalReadNavigation;
  title?: "Next Rehearsal" | "Upcoming Rehearsal" | "Last Rehearsal" | "Archived Rehearsal";
};

export async function RehearsalCard({
  rehearsal,
  compact = false,
  navigation,
  title = "Next Rehearsal",
}: RehearsalCardProps) {
  const t = await getTranslations("rehearsals");
  const memberHome = await getTranslations("memberHome");
  const calendar = await getTranslations("calendar");
  const audience = await getTranslations("voiceGroups.audience");
  const locale = await getLocale();
  const isArchive = title === "Last Rehearsal" || title === "Archived Rehearsal";
  const plannedPieces = plannedRehearsalPieces(rehearsal);
  const workedPieces = actuallyRehearsedPieces(rehearsal);
  const pieces = isArchive ? workedPieces : plannedPieces;
  const practiceSections = linkedPracticeSections(rehearsal);
  const hasWorkedOnNotes = isArchive && Boolean(rehearsal.worked_on_notes);
  const note = isArchive
    ? rehearsal.archive_summary
    : rehearsal.planned_notes ?? rehearsal.description;
  const titleLabel =
    title === "Last Rehearsal"
      ? t("lastRehearsal")
      : title === "Archived Rehearsal"
        ? t("archivedRehearsal")
        : title === "Upcoming Rehearsal"
          ? t("upcomingRehearsal")
          : t("nextRehearsal");
  const cardTone = rehearsal.is_cancelled
    ? "border-red-200 bg-red-50 shadow-sm"
    : "border-slate-200 bg-white shadow-sm";
  const typeAndAudienceLabel = rehearsalTypeAndAudienceLabel(
    rehearsal,
    rehearsalTypeLabel(rehearsal.type, memberHome),
    audience("all"),
  );

  return (
    <section className={`relative rounded-xl border border-l-4 border-l-[var(--workspace-accent)] p-4 sm:p-5 ${cardTone}`}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold uppercase tracking-wide text-teal-700">
              {titleLabel}
            </p>
            <RehearsalTypeBadge className="sm:hidden" label={typeAndAudienceLabel} />
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-semibold text-slate-950">
              {formatEventDate(rehearsal.starts_at, locale)}{" "}
              {calendar(rehearsal.ends_at ? "from" : "at")}{" "}
              <span className="whitespace-nowrap">
                {formatTime(rehearsal.starts_at, locale)}
                {rehearsal.ends_at ? `-${formatTime(rehearsal.ends_at, locale)}` : ""}
              </span>
            </h2>
            <span className="hidden sm:inline-flex">
              <RehearsalTypeBadge label={typeAndAudienceLabel} />
            </span>
            {rehearsal.is_cancelled ? (
              <span className="inline-flex shrink-0 items-center rounded-full border border-red-200 bg-red-100 px-3 py-1 text-xs font-semibold text-red-800">
                {calendar("cancelled")}
              </span>
            ) : null}
          </div>
          {rehearsal.location ? (
            <p className="mt-1 text-slate-700">{rehearsal.location}</p>
          ) : null}
        </div>
        <Link
          className="shrink-0 rounded-md border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-800"
          href={navigation.detailHref(rehearsal.id)}
        >
          {calendar("details")}
        </Link>
      </div>

      {!compact && note ? (
        isArchive ? (
          <div className="mt-4">
            <TextBlock title={t("summary")} text={note} />
          </div>
        ) : (
          <p className="mt-4 text-sm leading-6 text-slate-600">{note}</p>
        )
      ) : null}

      {pieces.length > 0 || hasWorkedOnNotes ? (
        <div className="mt-5">
          <h3 className="text-sm font-semibold text-slate-950">
            {isArchive ? t("workedOn") : t("plannedPractice")}
          </h3>
          {pieces.length > 0 ? (
            <PieceLinkList
              navigation={navigation}
              noteKind={isArchive ? "workedOn" : "planned"}
              rehearsalId={rehearsal.id}
              pieces={pieces}
            />
          ) : null}
          {hasWorkedOnNotes ? (
            <p className="mt-2 text-sm leading-6 text-slate-600">
              {rehearsal.worked_on_notes}
            </p>
          ) : null}
        </div>
      ) : null}

      {isArchive && !compact ? (
        <PracticeForNextTime
          navigation={navigation}
          practiceSections={practiceSections}
          rehearsal={rehearsal}
          t={t}
        />
      ) : null}
    </section>
  );
}

export async function RehearsalDetail({
  navigation,
  rehearsal,
}: {
  navigation: RehearsalReadNavigation;
  rehearsal: RehearsalWithDetails;
}) {
  const t = await getTranslations("rehearsals");
  const memberHome = await getTranslations("memberHome");
  const calendar = await getTranslations("calendar");
  const audience = await getTranslations("voiceGroups.audience");
  const locale = await getLocale();
  const isPast = hasCalendarPeriodEnded(rehearsal.starts_at, rehearsal.ends_at);
  const hasArchive = Boolean(rehearsal.archived_at);
  const plannedPieces = plannedRehearsalPieces(rehearsal);
  const workedPieces = actuallyRehearsedPieces(rehearsal);
  const practiceSections = linkedPracticeSections(rehearsal);
  const typeAndAudienceLabel = rehearsalTypeAndAudienceLabel(
    rehearsal,
    rehearsalTypeLabel(rehearsal.type, memberHome),
    audience("all"),
  );

  return (
    <article className="space-y-6">
      <header className="space-y-2">
        <p className="text-sm font-semibold uppercase tracking-wide text-teal-700">
          {isPast ? t("rehearsalArchive") : t("nextRehearsal")}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-3xl font-bold text-slate-950">
            {formatEventDate(rehearsal.starts_at, locale)}{" "}
            {calendar(rehearsal.ends_at ? "from" : "at")}{" "}
            <span className="whitespace-nowrap">
              {formatTime(rehearsal.starts_at, locale)}
              {rehearsal.ends_at ? `-${formatTime(rehearsal.ends_at, locale)}` : ""}
            </span>
          </h1>
          <RehearsalTypeBadge label={typeAndAudienceLabel} />
          {rehearsal.is_cancelled ? (
            <span className="inline-flex shrink-0 items-center rounded-full border border-red-200 bg-red-100 px-3 py-1 text-xs font-semibold text-red-800">
              {calendar("cancelled")}
            </span>
          ) : null}
        </div>
        {rehearsal.location ? (
          <p className="text-slate-600">{rehearsal.location}</p>
        ) : null}
      </header>

      <section className="rounded-xl border border-l-4 border-slate-200 border-l-[var(--workspace-accent)] bg-white p-4 shadow-sm sm:p-5">
        <h2 className="text-xl font-semibold text-slate-950">{t("plannedPractice")}</h2>
        {rehearsal.planned_notes ?? rehearsal.description ? (
          <p className="mt-2 text-sm leading-6 text-slate-600">
            {rehearsal.planned_notes ?? rehearsal.description}
          </p>
        ) : null}
        {plannedPieces.length > 0 ? (
          <PieceLinkList
            navigation={navigation}
            rehearsalId={rehearsal.id}
            pieces={plannedPieces}
          />
        ) : (
          <EmptyNote text={t("noPlannedPieces")} />
        )}
      </section>

      {hasArchive ? (
        <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <h2 className="text-xl font-semibold text-slate-950">{t("lastRehearsal")}</h2>
          {rehearsal.archive_summary ? (
            <TextBlock title={t("summary")} text={rehearsal.archive_summary} />
          ) : null}
          {workedPieces.length > 0 || rehearsal.worked_on_notes ? (
            <div>
              <h3 className="font-semibold text-slate-950">{t("workedOn")}</h3>
              {workedPieces.length > 0 ? (
                <PieceLinkList
                  navigation={navigation}
                  noteKind="workedOn"
                  rehearsalId={rehearsal.id}
                  pieces={workedPieces}
                />
              ) : null}
              {rehearsal.worked_on_notes ? (
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  {rehearsal.worked_on_notes}
                </p>
              ) : null}
            </div>
          ) : null}
          <PracticeForNextTime
            navigation={navigation}
            rehearsal={rehearsal}
            practiceSections={practiceSections}
            t={t}
          />
        </section>
      ) : isPast ? (
        <section className="rounded-lg border border-dashed border-slate-300 px-4 py-5 text-sm text-slate-600">
          {t("archiveMissing")}
        </section>
      ) : null}
    </article>
  );
}

export function plannedRehearsalPieces(rehearsal: RehearsalWithDetails) {
  return [...(rehearsal.rehearsal_pieces ?? [])]
    .filter((item) => item.planned !== false)
    .sort(
      (a, b) =>
        (a.sort_order ?? 0) - (b.sort_order ?? 0) ||
        (a.pieces?.title ?? "").localeCompare(b.pieces?.title ?? "") ||
        (a.pieces?.slug ?? "").localeCompare(b.pieces?.slug ?? ""),
    );
}

export function actuallyRehearsedPieces(rehearsal: RehearsalWithDetails) {
  return [...(rehearsal.rehearsal_pieces ?? [])]
    .filter((item) => item.actually_rehearsed === true)
    .sort(
      (a, b) =>
        (a.sort_order ?? 0) - (b.sort_order ?? 0) ||
        (a.pieces?.title ?? "").localeCompare(b.pieces?.title ?? "") ||
        (a.pieces?.slug ?? "").localeCompare(b.pieces?.slug ?? ""),
    );
}

export function linkedPracticeSections(
  rehearsal: RehearsalWithDetails,
) {
  return [...(rehearsal.rehearsal_practice_sections ?? [])]
    .filter((item) => item.practice_sections !== null)
    .sort(
      (a, b) =>
        (a.sort_order ?? 0) - (b.sort_order ?? 0) ||
        (a.practice_sections?.title ?? "").localeCompare(
          b.practice_sections?.title ?? "",
        ) ||
        (a.practice_sections?.id ?? "").localeCompare(
          b.practice_sections?.id ?? "",
        ),
    );
}

function PieceLinkList({
  navigation,
  noteKind = "planned",
  pieces,
  rehearsalId,
}: {
  navigation: RehearsalReadNavigation;
  noteKind?: "planned" | "workedOn";
  pieces: RehearsalPieceItem[];
  rehearsalId: string;
}) {
  return (
    <ul className="mt-2 divide-y divide-[var(--workspace-border)] border-y border-[var(--workspace-border)]">
      {pieces.map((item) =>
        item.pieces ? (
          <li key={`${rehearsalId}-${item.pieces.slug}`}>
            <Link
              className="block min-h-11 px-3 py-2 text-sm font-medium text-slate-900 hover:bg-[var(--workspace-surface-muted)]"
              href={navigation.pieceHref(item.pieces.slug)}
            >
              {item.pieces.title}
              {(noteKind === "workedOn" ? item.worked_on_note : item.note) ? (
                <span className="block text-xs font-normal text-slate-500">
                  {noteKind === "workedOn" ? item.worked_on_note : item.note}
                </span>
              ) : null}
            </Link>
          </li>
        ) : null,
      )}
    </ul>
  );
}

function TextBlock({ text, title }: { text: string; title: string }) {
  return (
    <div>
      <h3 className="font-semibold text-slate-950">{title}</h3>
      <p className="mt-2 text-sm leading-6 text-slate-600">{text}</p>
    </div>
  );
}

function PracticeForNextTime({
  navigation,
  rehearsal,
  practiceSections = linkedPracticeSections(rehearsal),
  t,
}: {
  navigation: RehearsalReadNavigation;
  rehearsal: RehearsalWithDetails;
  practiceSections?: RehearsalPracticeSectionItem[];
  t: (key: string) => string;
}) {
  const hasContent = Boolean(
    rehearsal.correction_notes ||
      rehearsal.homework_notes ||
      practiceSections.length > 0 ||
      rehearsal.practice_assignments?.some((assignment) => assignment.is_active),
  );

  if (!hasContent) {
    return null;
  }

  return (
    <div className="mt-5">
      <h3 className="font-semibold text-slate-950">{t("practiceForNextTime")}</h3>
      {rehearsal.correction_notes ? (
        <p className="mt-2 text-sm leading-6 text-slate-600">
          {rehearsal.correction_notes}
        </p>
      ) : null}
      {rehearsal.practice_assignments?.some((assignment) => assignment.is_active) ? (
        <div className="mt-3">
          <h4 className="font-semibold text-slate-950">
            {t("practiceAssignments")}
          </h4>
          <ul className="mt-2 divide-y divide-[var(--workspace-border)] border-y border-[var(--workspace-border)]">
            {rehearsal.practice_assignments
              .filter((assignment) => assignment.is_active)
              .map((assignment) => (
                <li key={assignment.id}>
                  <Link
                    className="block min-h-11 px-3 py-2 text-sm hover:bg-[var(--workspace-surface-muted)]"
                    href={navigation.assignmentHref(assignment.id)}
                  >
                    <span className="font-semibold text-slate-950">
                      {assignment.title}
                    </span>
                    {assignment.pieces ? (
                      <span className="mt-1 block text-slate-600">
                        {assignment.pieces.title}
                      </span>
                    ) : null}
                    {assignment.description ? (
                      <span className="mt-1 block text-slate-600">
                        {assignment.description}
                      </span>
                    ) : null}
                  </Link>
                </li>
              ))}
          </ul>
        </div>
      ) : null}
      {practiceSections.length > 0 ? (
        <PracticeSectionLinkList
          navigation={navigation}
          sections={practiceSections}
          t={t}
        />
      ) : null}
      {rehearsal.homework_notes ? (
        <div className="mt-3">
          <h3 className="font-semibold text-slate-950">
            {t("homework")}
          </h3>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            {rehearsal.homework_notes}
          </p>
        </div>
      ) : null}
    </div>
  );
}

function PracticeSectionLinkList({
  navigation,
  sections,
  t,
}: {
  navigation: RehearsalReadNavigation;
  sections: RehearsalPracticeSectionItem[];
  t: (key: string, values?: Record<string, string | number>) => string;
}) {
  return (
    <ul className="mt-2 divide-y divide-[var(--workspace-border)] border-y border-[var(--workspace-border)]">
      {sections.map((section) =>
        section.practice_sections?.pieces ? (
          <li key={section.practice_sections.id}>
            <Link
              className="block min-h-11 px-3 py-2 text-sm hover:bg-[var(--workspace-surface-muted)]"
              href={navigation.pieceHref(
                section.practice_sections.pieces.slug,
                `#passage-${section.practice_sections.id}`,
              )}
            >
              <span className="font-semibold text-slate-950">
                {section.practice_sections.title}
              </span>
              <span className="mt-1 block text-slate-600">
                {section.practice_sections.pieces.title}
                {section.practice_sections.start_measure ||
                section.practice_sections.end_measure
                  ? `, ${t("bars", {
                      start: section.practice_sections.start_measure ?? "?",
                      end: section.practice_sections.end_measure ?? "?",
                    })}`
                  : ""}
              </span>
            </Link>
          </li>
        ) : null,
      )}
    </ul>
  );
}

function EmptyNote({ text }: { text: string }) {
  return <p className="mt-2 text-sm leading-6 text-slate-600">{text}</p>;
}

function rehearsalTypeAndAudienceLabel(
  rehearsal: RehearsalWithDetails,
  typeLabel: string,
  allAudienceLabel: string,
) {
  return rehearsal.audience_scope === "selected"
    ? `${typeLabel} · ${voiceAudienceLabel(rehearsal, allAudienceLabel)}`
    : typeLabel;
}

function RehearsalTypeBadge({
  className = "",
  label,
}: {
  className?: string;
  label: string;
}) {
  return (
    <span
      className={`inline-flex max-w-full items-center rounded-full border border-teal-200 [overflow-wrap:anywhere] bg-teal-50 px-3 py-1 text-xs font-semibold text-teal-800 shadow-sm ${className}`}
    >
      {label}
    </span>
  );
}
