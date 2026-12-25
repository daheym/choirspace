import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import { BackLink } from "@/components/BackLink";
import { MusicXmlViewer } from "@/components/MusicXmlViewer";
import { withSignedUrls } from "@/lib/files";
import type { PiecesReadContext } from "@/lib/pieces/read-model";
import type { Piece } from "@/types/database";

/**
 * Interactive MusicXML score for one piece.
 *
 * Shared by the member view and the administrator's member-preview, which
 * differ only in where "back" leads and whether the visit is tracked.
 */
export async function InteractiveScoreReadPage({
  backHref,
  backLabel,
  context,
  piece,
  renderActivity,
}: {
  backHref: string;
  backLabel: string;
  context: PiecesReadContext;
  piece: Piece;
  /** Member visits record meaningful activity; admin previews do not. */
  renderActivity?: () => ReactNode;
}) {
  const [t, musicXmlResult] = await Promise.all([
    getTranslations("pieces"),
    context.supabase
      .from("piece_files")
      .select("*, ensemble_piece_file_audiences!inner(ensemble_id)")
      .eq("ensemble_piece_file_audiences.ensemble_id", context.ensembleId)
      .eq("piece_id", piece.id)
      .eq("file_type", "musicxml")
      .eq("is_sheet_music", true)
      .order("sort_order", { ascending: true })
      .order("title", { ascending: true })
      .order("id", { ascending: true }),
  ]);
  const musicXmlFiles = (musicXmlResult.data ?? []);
  const signedFiles = await withSignedUrls(
    context.supabase,
    musicXmlFiles,
    context.choirContext,
  );
  const firstMusicXml = signedFiles.find((file) => file.signedUrl);

  return (
    <div className="space-y-5">
      {renderActivity?.()}
      <BackLink href={backHref}>{backLabel}</BackLink>
      <header>
        <p className="text-sm font-semibold uppercase tracking-wide text-teal-700">
          {t("experimental")}
        </p>
        <h1 className="mt-1 text-3xl font-bold text-slate-950">{piece.title}</h1>
        <p className="mt-2 text-slate-600">{t("interactivePrototypeNote")}</p>
      </header>

      {firstMusicXml?.signedUrl ? (
        <MusicXmlViewer
          src={firstMusicXml.signedUrl}
          title={firstMusicXml.title}
        />
      ) : (
        <p className="rounded-lg border border-dashed border-slate-300 px-4 py-5 text-sm text-slate-600">
          {t("noMusicXmlSheetMusic")}
        </p>
      )}
    </div>
  );
}
