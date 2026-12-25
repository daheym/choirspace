import { NextResponse } from "next/server";
import {
  deletePdfAnnotation,
  loadAuthorizedLearningResourcePdf,
  PdfAnnotationMutationError,
} from "@/lib/pdf-annotations/server";
import { isCanonicalPwaUuid } from "@/lib/pwa";
import {
  getOrganizationRouteContext,
  OrganizationRouteContextError,
} from "@/lib/access/organization-route-context";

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
      organizationId: string;
      resourceId: string;
    }>;
  },
) {
  const { annotationId, organizationId, resourceId } = await params;
  if (
    !isCanonicalPwaUuid(annotationId) ||
    !isCanonicalPwaUuid(resourceId)
  ) {
    return unavailable();
  }

  try {
    const routeContext = await getOrganizationRouteContext(organizationId);
    if (routeContext.choirContext.role === "guest") return unavailable();
    const resource = await loadAuthorizedLearningResourcePdf(
      routeContext,
      resourceId,
    );
    if (!resource) return unavailable();
    await deletePdfAnnotation(
      routeContext,
      { id: resourceId, kind: "learning_resource" },
      annotationId,
    );
    return new NextResponse(null, { headers: noStoreHeaders, status: 204 });
  } catch (error) {
    if (error instanceof OrganizationRouteContextError) return unavailable();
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
