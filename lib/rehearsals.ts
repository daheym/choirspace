import type { Rehearsal, RehearsalType } from "@/types/database";
import { hasCalendarPeriodEnded } from "@/lib/calendar-period";

export const REHEARSAL_ARCHIVE_OR_FILTER =
  "archived_at.not.is.null,is_cancelled.eq.true";

export const REHEARSAL_TYPES = [
  { value: "regular" },
  { value: "extra" },
  { value: "dress" },
  { value: "sectional" },
] as const satisfies readonly { value: RehearsalType }[];

export function isRehearsalType(value: string): value is RehearsalType {
  return REHEARSAL_TYPES.some((type) => type.value === value);
}

export type ArchivePracticeSectionCandidate = Readonly<{
  id: string;
  pieceId: string;
  pieceStatus: string | null;
}>;

/**
 * Keeps current sections selectable, permits a historical selection to survive
 * later Piece archival, and allows a newly selected historical section only
 * when its Piece is explicitly recorded as actually rehearsed.
 */
export function eligibleArchivePracticeSectionIds({
  actuallyRehearsedPieceIds,
  persistedPracticeSectionIds,
  submittedPracticeSections,
}: Readonly<{
  actuallyRehearsedPieceIds: readonly string[];
  persistedPracticeSectionIds: readonly string[];
  submittedPracticeSections: readonly ArchivePracticeSectionCandidate[];
}>) {
  const actuallyRehearsed = new Set(actuallyRehearsedPieceIds);
  const persisted = new Set(persistedPracticeSectionIds);

  return submittedPracticeSections
    .filter(
      (section) =>
        section.pieceStatus === "in_progress" ||
        persisted.has(section.id) ||
        actuallyRehearsed.has(section.pieceId),
    )
    .map((section) => section.id);
}

export function rehearsalTypeLabel(
  value: string | null | undefined,
  t: (key: string) => string,
) {
  const type = isRehearsalType(value ?? "") ? value : "regular";
  return t(`rehearsalTypes.${type}`);
}

export function isRehearsalInArchive(
  rehearsal: Pick<Rehearsal, "archived_at" | "ends_at" | "is_cancelled" | "starts_at">,
  nowIso: string,
) {
  return Boolean(rehearsal.archived_at) ||
    (rehearsal.is_cancelled &&
      hasCalendarPeriodEnded(rehearsal.starts_at, rehearsal.ends_at, nowIso));
}
