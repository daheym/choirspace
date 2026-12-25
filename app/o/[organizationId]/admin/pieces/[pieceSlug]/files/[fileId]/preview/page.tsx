import { notFound } from "next/navigation";
import { AdminPieceFilePreviewReadPage } from "@/components/admin/AdminContentReads";
import { loadAdminPieceDetail } from "@/lib/admin/content";
import { getAdminRouteContextOrNotFound } from "../../../../../_route-context";

export default async function AdminPieceFilePreviewPage({
  params,
}: {
  params: Promise<{
    fileId: string;
    organizationId: string;
    pieceSlug: string;
  }>;
}) {
  const { fileId, organizationId, pieceSlug } = await params;
  const context = await getAdminRouteContextOrNotFound(organizationId);
  const model = await loadAdminPieceDetail(context, pieceSlug);
  const file = model?.files.find(
    (candidate) =>
      candidate.id === fileId &&
      candidate.piece_id === model.piece.id &&
      ["pdf", "musicxml"].includes(candidate.file_type),
  );

  if (!model || !file) {
    notFound();
  }

  return (
    <AdminPieceFilePreviewReadPage
      file={file}
      organizationId={model.organizationId}
      pieceSlug={model.piece.slug}
      pieceTitle={model.piece.title}
    />
  );
}
