import { canEditSharedAnnotations } from "@/lib/pdf-annotations/authority";
import { NextResponse } from "next/server";
import {
  createPdfAnnotation,
  loadAuthorizedPdfFile,
  loadVisiblePdfAnnotations,
  PdfAnnotationMutationError,
} from "@/lib/pdf-annotations/server";
import { isPdfAnnotationCreateInput } from "@/lib/pdf-annotations/model";
import { isCanonicalPwaUuid } from "@/lib/pwa";
import {
  EnsembleRouteContextError,
  getEnsembleRouteContext,
} from "@/lib/access/ensemble-route-context";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const maximumRequestCharacters = 300_000;
const noStoreHeaders = {
  "Cache-Control": "private, no-store, max-age=0, must-revalidate",
  Vary: "Cookie",
};

type RouteParams = Promise<{
  ensembleId: string;
  fileId: string;
  organizationId: string;
  pieceId: string;
}>;

export async function GET(_request: Request, { params }: { params: RouteParams }) {
  const context = await authorizedContext(params);
  if (!context) return unavailable();

  try {
    const annotations = await loadVisiblePdfAnnotations(
      {
        ensembleId: context.routeContext.ensembleId,
        memberVoiceGroupId:
          context.routeContext.ensembleMembership?.voiceGroupId ?? null,
        supabase: context.routeContext.organizationContext.supabase,
        choirContext: context.routeContext.organizationContext.choirContext,
      },
      [context.fileId],
    );
    return NextResponse.json({ annotations, canEditShared: canEditSharedAnnotations(context.routeContext.role) }, { headers: noStoreHeaders });
  } catch {
    return failure("pdf_annotations_load_failed", 500);
  }
}

export async function POST(request: Request, { params }: { params: RouteParams }) {
  const context = await authorizedContext(params);
  if (!context) return unavailable();

  try {
    const contentLength = Number(request.headers.get("content-length") ?? 0);
    if (Number.isFinite(contentLength) && contentLength > maximumRequestCharacters) {
      return failure("pdf_annotation_payload_too_large", 413);
    }
    const text = await request.text();
    if (text.length > maximumRequestCharacters) {
      return failure("pdf_annotation_payload_too_large", 413);
    }
    const input: unknown = JSON.parse(text);
    if (!isPdfAnnotationCreateInput(input)) {
      return failure("pdf_annotation_invalid", 400);
    }
    const annotation = await createPdfAnnotation(
      context.routeContext.organizationContext,
      { id: context.fileId, kind: "piece_file" },
      input,
    );
    return NextResponse.json(
      { annotation },
      { headers: noStoreHeaders, status: 201 },
    );
  } catch (error) {
    if (error instanceof SyntaxError) {
      return failure("pdf_annotation_invalid", 400);
    }
    if (error instanceof PdfAnnotationMutationError) {
      return failure(error.message, error.status);
    }
    return failure("pdf_annotation_save_failed", 500);
  }
}

async function authorizedContext(params: RouteParams) {
  const { ensembleId, fileId, organizationId, pieceId } = await params;
  if (!isCanonicalPwaUuid(pieceId) || !isCanonicalPwaUuid(fileId)) return null;

  try {
    const routeContext = await getEnsembleRouteContext(
      organizationId,
      ensembleId,
    );
    if (routeContext.role === "guest") return null;
    const file = await loadAuthorizedPdfFile(routeContext, pieceId, fileId);
    return file ? { fileId, routeContext } : null;
  } catch (error) {
    if (error instanceof EnsembleRouteContextError) return null;
    throw error;
  }
}

function unavailable() {
  return failure("pdf_annotations_unavailable", 404);
}

function failure(error: string, status: number) {
  return NextResponse.json({ error }, { headers: noStoreHeaders, status });
}
