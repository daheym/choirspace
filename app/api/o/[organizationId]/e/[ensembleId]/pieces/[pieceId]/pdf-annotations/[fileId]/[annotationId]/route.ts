import { NextResponse } from "next/server";
import {
  deletePdfAnnotation,
  loadAuthorizedPdfFile,
  PdfAnnotationMutationError,
} from "@/lib/pdf-annotations/server";
import { isCanonicalPwaUuid } from "@/lib/pwa";
import {
  EnsembleRouteContextError,
  getEnsembleRouteContext,
} from "@/lib/access/ensemble-route-context";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const noStoreHeaders = {
  "Cache-Control": "private, no-store, max-age=0, must-revalidate",
  Vary: "Cookie",
};

export async function DELETE(
  _request: Request,
  {
    params,
  }: {
    params: Promise<{
      annotationId: string;
      ensembleId: string;
      fileId: string;
      organizationId: string;
      pieceId: string;
    }>;
  },
) {
  const { annotationId, ensembleId, fileId, organizationId, pieceId } =
    await params;
  if (
    !isCanonicalPwaUuid(annotationId) ||
    !isCanonicalPwaUuid(pieceId) ||
    !isCanonicalPwaUuid(fileId)
  ) {
    return unavailable();
  }

  try {
    const routeContext = await getEnsembleRouteContext(
      organizationId,
      ensembleId,
    );
    if (routeContext.role === "guest") return unavailable();
    const file = await loadAuthorizedPdfFile(routeContext, pieceId, fileId);
    if (!file) return unavailable();
    await deletePdfAnnotation(
      routeContext.organizationContext,
      { id: fileId, kind: "piece_file" },
      annotationId,
    );
    return new NextResponse(null, { headers: noStoreHeaders, status: 204 });
  } catch (error) {
    if (error instanceof EnsembleRouteContextError) return unavailable();
    if (error instanceof PdfAnnotationMutationError) {
      return failure(error.message, error.status);
    }
    return failure("pdf_annotation_delete_failed", 500);
  }
}

function unavailable() {
  return failure("pdf_annotations_unavailable", 404);
}

function failure(error: string, status: number) {
  return NextResponse.json({ error }, { headers: noStoreHeaders, status });
}
