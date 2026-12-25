import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { BackLink } from "@/components/BackLink";
import {
  PieceMemberPreview,
  type PieceLegacyWriteSlots,
  type PiecePlaybackFilter,
} from "@/components/PieceMemberPreview";
import { RecordingCard } from "@/components/RecordingCard";
import { PdfViewer } from "@/components/pdf/PdfViewer";
import { pieceListView } from "@/lib/pieces";
import {
  loadGuestPieceData,
  loadVisiblePiece,
  type PiecesReadContext,
} from "@/lib/pieces/read-model";

type PieceActivity = Readonly<
  | {
      activityType: "practice_piece_opened";
      resourceId: string;
      resourceType: "piece";
    }
  | {
      activityType: "assignment_opened";
      resourceId: string;
      resourceType: "practice_assignment";
    }
>;

export type PieceDetailLegacyWriteSlots = PieceLegacyWriteSlots &
  Readonly<{
    activityOrganizationId?: string;
    renderActivityTracker?: (
      activity: PieceActivity,
      pieceId: string,
    ) => ReactNode;
  }>;

export type PieceDetailReadNavigation = Readonly<{
  detailBasePath: string;
  guestBackHref: string;
  guestBackLabel: ReactNode;
  memberBackHref: (view: ReturnType<typeof pieceListView>) => string;
}>;

export async function PieceDetailReadPage({
  focused = false,
  assignmentId,
  context,
  navigation,
  pieceSlug,
  requestedPlaybackFilter,
  requestedPracticePassage,
  requestedView,
  writeSlots = null,
}: {
  focused?: boolean;
  assignmentId?: string;
  context: PiecesReadContext;
  navigation: PieceDetailReadNavigation;
  pieceSlug: string;
  requestedPlaybackFilter?: string;
  requestedPracticePassage?: string;
  requestedView?: string;
  writeSlots?: PieceDetailLegacyWriteSlots | null;
}) {
  const [piece, t] = await Promise.all([
    loadVisiblePiece(context, pieceSlug),
    getTranslations("pieces"),
  ]);

  if (!piece) {
    notFound();
  }

  if (context.choirContext.role === "guest") {
    const guestData = await loadGuestPieceData(context, piece);

    if (!guestData) {
      notFound();
    }

    return (
      <article className="space-y-8">
        <header className="space-y-3">
          <BackLink href={navigation.guestBackHref}>
            {navigation.guestBackLabel}
          </BackLink>
          <h1 className="text-3xl font-bold text-slate-950">{piece.title}</h1>
          <p className="text-sm font-semibold text-teal-700">{piece.category}</p>
        </header>

        <section className="space-y-3" id="sheet-music">
          <h2 className="text-xl font-semibold text-slate-950">
            {t("sheetMusic")}
          </h2>
          {guestData.signedFiles.length > 0 ? (
            <PdfViewer files={guestData.signedFiles} />
          ) : (
            <p className="rounded-lg border border-dashed border-slate-300 px-4 py-5 text-sm text-slate-600">
              {t("noConcertPdf")}
            </p>
          )}
        </section>

        {guestData.signedRecordings.length > 0 ? (
          <section className="space-y-3" id="concert-recordings">
            <h2 className="text-xl font-semibold text-slate-950">
              {t("concertRecordings")}
            </h2>
            {guestData.signedRecordings.map((recording) => (
              <RecordingCard
                key={recording.id}
                recording={recording}
                showPieceLink={false}
              />
            ))}
          </section>
        ) : null}
      </article>
    );
  }

  const originView = pieceListView(requestedView);
  const activePlaybackFilter = playbackFilter(requestedPlaybackFilter);

  return (
    <>
      {writeSlots?.renderActivityTracker?.(
        {
          activityType: "practice_piece_opened",
          resourceType: "piece",
          resourceId: piece.id,
        },
        piece.id,
      )}
      {assignmentId
        ? writeSlots?.renderActivityTracker?.(
            {
              activityType: "assignment_opened",
              resourceType: "practice_assignment",
              resourceId: assignmentId,
            },
            piece.id,
          )
        : null}
      <PieceMemberPreview
        focused={focused}
        activePlaybackFilter={activePlaybackFilter}
        activityOrganizationId={writeSlots?.activityOrganizationId}
        backHref={navigation.memberBackHref(originView)}
        backLabel={t("backToPieces")}
        context={context}
        enablePersonalPdfAnnotations
        optimizeScoreLoading
        piece={piece}
        previewBasePath={navigation.detailBasePath}
        requestedAssignmentId={assignmentId}
        requestedPracticePassage={requestedPracticePassage}
        writeSlots={writeSlots}
      />
    </>
  );
}

function playbackFilter(value: string | undefined): PiecePlaybackFilter {
  return value === "all" ? "all" : "my";
}
