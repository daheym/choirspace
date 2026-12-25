import { ORGANIZATION_SETTINGS_ID } from "@/lib/organization/constants";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { BackLink } from "@/components/BackLink";
import { MusicXmlViewer } from "@/components/MusicXmlViewer";
import { PdfViewer } from "@/components/pdf/PdfViewer";
import { ScopedPiecesActivityTracker } from "@/components/pieces/ScopedPiecesActivity";
import { pieceListView } from "@/lib/pieces";
import { createCorrelatedPrivateSignedUrlMap } from "@/lib/supabase/private-storage-read";
import { buildEnsemblePiecesPath } from "@/lib/access/ensemble-route";
import { getEnsembleRouteContextOrNotFound } from "../../../../../_route-context";

export default async function EnsemblePieceFilePreviewPage({
  params,
  searchParams,
}: {
  params: Promise<{
    ensembleId: string;
    fileId: string;
    organizationId: string;
    pieceSlug: string;
  }>;
  searchParams: Promise<{ from?: string }>;
}) {
  const [
    { ensembleId, fileId, organizationId, pieceSlug },
    { from },
    t,
  ] = await Promise.all([params, searchParams, getTranslations("pieces")]);
  const routeContext = await getEnsembleRouteContextOrNotFound(
    organizationId,
    ensembleId,
  );
  const context = routeContext.organizationContext;
  const { data: piece } = await context.supabase
    .from("pieces")
    .select("id, slug, title, ensemble_pieces!inner(ensemble_id, status)")
    .eq("slug", pieceSlug)
    .eq("is_visible", true)
    .eq("ensemble_pieces.ensemble_id", routeContext.ensembleId)
    .eq("ensemble_pieces.status", "active")
    .maybeSingle();
  if (!piece) {
    notFound();
  }

  const { data: file } = await context.supabase
    .from("piece_files")
    .select("*, ensemble_piece_file_audiences!inner(ensemble_id)")
    .eq("ensemble_piece_file_audiences.ensemble_id", routeContext.ensembleId)
    .eq("id", fileId)
    .eq("piece_id", piece.id)
    .maybeSingle();
  if (
    !file ||
    file.piece_id !== piece.id ||
    !["pdf", "musicxml"].includes(file.file_type)
  ) {
    notFound();
  }

  const signedUrlByPath = await createCorrelatedPrivateSignedUrlMap(
    context.supabase,
    context.choirContext,
    [
      {
        organizationId: ORGANIZATION_SETTINGS_ID,
        parentResourceId: file.piece_id,
        persistedObjectName: file.storage_path,
        resourceId: file.id,
        resourceKind: "piece_file",
      },
    ],
  );
  const signedUrl = signedUrlByPath.get(file.storage_path) ?? null;
  const backHref = buildEnsemblePiecesPath(
    routeContext.organizationId,
    routeContext.ensembleId,
    [piece.slug],
    new URLSearchParams({ from: pieceListView(from) }),
  );

  return (
    <div className="space-y-5">
      {routeContext.role !== "guest" && file.is_sheet_music ? (
        <ScopedPiecesActivityTracker
          activity={
            file.file_type === "musicxml"
              ? {
                  activityType: "interactive_score_opened",
                  resourceId: piece.id,
                  resourceType: "interactive_score",
                }
              : {
                  activityType: "sheet_music_opened",
                  resourceId: file.id,
                  resourceType: "sheet_music",
                }
          }
          ensembleId={routeContext.ensembleId}
          organizationId={routeContext.organizationId}
          pieceId={piece.id}
        />
      ) : null}
      <BackLink href={backHref}>{t("backToPiece")}</BackLink>
      <header>
        <p className="text-sm font-semibold uppercase tracking-wide text-teal-700">
          {file.file_type === "musicxml"
            ? t("interactiveSheetMusic")
            : t("pdfPreview")}
        </p>
        <h1 className="mt-1 text-3xl font-bold text-slate-950">
          {file.title}
        </h1>
        <p className="mt-2 text-slate-600">{piece.title}</p>
      </header>
      {signedUrl ? (
        file.file_type === "musicxml" ? (
          <MusicXmlViewer src={signedUrl} title={file.title} />
        ) : (
          <PdfViewer
            annotationContext={routeContext.role === "guest"
              ? null
              : {
                  annotations: [],
                  apiBaseUrl: `/api/o/${routeContext.organizationId}/e/${routeContext.ensembleId}/pieces/${piece.id}/pdf-annotations`,
                  organizationId: routeContext.organizationId,
                  readOnly: false,
                  userId: context.choirContext.userId,
                }}
            files={[{ id: file.id, signedUrl, title: file.title }]}
          />
        )
      ) : (
        <p className="rounded-lg border border-dashed border-slate-300 px-4 py-5 text-sm text-slate-600">
          {t("fileCannotPreview")}
        </p>
      )}
    </div>
  );
}
