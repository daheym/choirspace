import { NextResponse } from "next/server";
import { canEditSharedAnnotations } from "@/lib/pdf-annotations/authority";
import { isPdfAnnotationCreateInput } from "@/lib/pdf-annotations/model";
import {
  createPdfAnnotation,
  loadAuthorizedLearningResourcePdf,
  loadVisiblePdfAnnotationsForTarget,
  PdfAnnotationMutationError,
} from "@/lib/pdf-annotations/server";
import { isCanonicalPwaUuid } from "@/lib/pwa";
import {
  getOrganizationRouteContext,
  OrganizationRouteContextError,
} from "@/lib/access/organization-route-context";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const maximumRequestCharacters = 300_000;
const noStoreHeaders = {
  "Cache-Control": "private, no-store, max-age=0, must-revalidate",
  Vary: "Cookie",
};

type RouteParams = Promise<{
  organizationId: string;
  resourceId: string;
}>;

export async function GET(_request: Request, { params }: { params: RouteParams }) {
  const context = await authorizedContext(params);
  if (!context) return unavailable();

  try {
    const annotations = await loadVisiblePdfAnnotationsForTarget(
      context.routeContext,
      { id: context.resourceId, kind: "learning_resource" },
    );
    return NextResponse.json(
      {
        annotations,
        canEditShared: canEditSharedAnnotations(
          context.routeContext.choirContext.role,
        ),
      },
      { headers: noStoreHeaders },
    );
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
      context.routeContext,
      { id: context.resourceId, kind: "learning_resource" },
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
  const { organizationId, resourceId } = await params;
  if (!isCanonicalPwaUuid(resourceId)) return null;

  try {
    const routeContext = await getOrganizationRouteContext(organizationId);
    if (routeContext.choirContext.role === "guest") return null;
    const resource = await loadAuthorizedLearningResourcePdf(
      routeContext,
      resourceId,
    );
    return resource ? { resourceId, routeContext } : null;
  } catch (error) {
    if (error instanceof OrganizationRouteContextError) return null;
    throw error;
  }
}

function unavailable() {
  return failure("pdf_annotations_unavailable", 404);
}

function failure(error: string, status: number) {
  return NextResponse.json({ error }, { headers: noStoreHeaders, status });
}
