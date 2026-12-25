import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { PieceAvailability } from "@/components/home/PieceAvailability";
import { WorkspaceIcon } from "@/components/workspace/WorkspaceIcon";
import { WorkspaceStatusChip } from "@/components/workspace/Workspace";
import { statusLabel } from "@/lib/format";
import { memberHomeShortDate } from "@/lib/member-home-format";
import type { MemberHomeCurrentPiece } from "@/lib/member-home-view-model-core";
import type { Piece, PieceFile } from "@/types/database";

type MemberPieceRow = Piece & {
  piece_files?: Array<
    Pick<PieceFile, "file_type" | "is_sheet_music" | "is_musicxml_playback">
  >;
  hasPracticeTask: boolean;
  lastOpenedAt: string | null;
};

type PieceCardProps = {
  piece: MemberPieceRow;
  href: string;
  showCategory: boolean;
};

export async function PieceCard({ piece, href, showCategory }: PieceCardProps) {
  const [statusTranslations, memberHome, common, locale] = await Promise.all([
    getTranslations("pieces.status"),
    getTranslations("memberHome"),
    getTranslations("common"),
    getLocale(),
  ]);
  const files = piece.piece_files ?? [];
  const availability: MemberHomeCurrentPiece["availability"] = [];
  const availabilityLabels = {
    sheetMusic: memberHome("availability.sheetMusicShort"),
    musicXml: memberHome("availability.musicXmlShort"),
    playback: memberHome("availability.playbackShort"),
    practiceTask: memberHome("availability.practiceTaskShort"),
    notes: memberHome("availability.notesShort"),
  };

  if (files.some((file) => file.file_type === "pdf")) {
    availability.push("sheetMusic");
  }

  if (
    files.some(
      (file) => file.file_type === "musicxml" && file.is_sheet_music,
    )
  ) {
    availability.push("musicXml");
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

  if (piece.hasPracticeTask) {
    availability.push("practiceTask");
  }

  if (piece.practice_note) {
    availability.push("notes");
  }

  return (
    <Link
      href={href}
      prefetch={false}
      className={`group relative grid min-h-20 gap-1.5 sm:gap-3 px-3 py-3 outline-none hover:bg-[var(--workspace-surface-muted)] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--workspace-focus)] sm:items-center ${
        showCategory
          ? "sm:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)_minmax(0,1.3fr)_minmax(0,1fr)]"
          : "sm:grid-cols-[minmax(0,1.05fr)_minmax(0,1.3fr)_minmax(0,1fr)]"
      }`}
    >
      <span className="min-w-0">
        <span className="block [overflow-wrap:anywhere] font-semibold text-[var(--workspace-text)]">
          {piece.title}
        </span>
        <span className="mt-0.5 block truncate text-xs text-[var(--workspace-text-muted)]">
          {piece.composer ?? common("notAvailable")}
        </span>
      </span>
      {showCategory ? (
        <span className="min-w-0 space-y-0.5 text-xs text-[var(--workspace-text-muted)]">
          <span className="block truncate">
            {common("category")}: {piece.category ?? common("notAvailable")}
          </span>
        </span>
      ) : null}
      <PieceAvailability availability={availability} labels={availabilityLabels} />
      <span className="flex flex-wrap items-center gap-2 text-xs text-[var(--workspace-text-muted)] sm:flex-nowrap sm:justify-end">
        <span>
          <WorkspaceStatusChip
            tone={
              piece.status === "ready"
                ? "success"
                : piece.status === "archived"
                  ? "neutral"
                  : "accent"
            }
          >
            {statusLabel(piece.status, statusTranslations)}
          </WorkspaceStatusChip>
        </span>
        {piece.lastOpenedAt ? (
          <span className="whitespace-nowrap">
            {memberHome("workspace.lastOpened", {
              date: memberHomeShortDate(piece.lastOpenedAt, locale),
            })}
          </span>
        ) : null}
        <WorkspaceIcon
          className="ml-auto size-4 shrink-0 motion-safe:transition-transform motion-safe:group-hover:translate-x-1 sm:ml-0"
          name="chevronRight"
        />
      </span>
    </Link>
  );
}
