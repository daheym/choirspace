import "server-only";

import { learningResourceSupportsPdf } from "@/lib/learning-resources";
import {
  isPdfAnnotationCreateInput,
  pdfAnnotationPalette,
  parsePdfAnnotation,
  samePdfAnnotationContent,
  serializePdfAnnotation,
  type PdfAnnotation,
  type PdfAnnotationCreateInput,
} from "@/lib/pdf-annotations/model";
import { canEditSharedAnnotations } from "@/lib/pdf-annotations/authority";
import type { PiecesReadContext } from "@/lib/pieces/read-model";
import type { EnsembleRouteContext } from "@/lib/access/ensemble-route-context";
import type { OrganizationRouteContext } from "@/lib/access/organization-route-context";

export const pdfAnnotationSelect =
  "id, layer_id, user_id, piece_file_id, learning_resource_id, page_number, annotation_type, geometry, style, created_at, updated_at";

export type PdfAnnotationTarget = Readonly<
  | { id: string; kind: "piece_file" }
  | { id: string; kind: "learning_resource" }
>;

type PdfAnnotationContext = Pick<
  OrganizationRouteContext,
  "organizationId" | "supabase" | "choirContext"
>;

export async function loadVisiblePdfAnnotations(
  context: PiecesReadContext,
  pieceFileIds: readonly string[],
): Promise<PdfAnnotation[]> {
  if (
    context.choirContext.role === "guest" ||
    pieceFileIds.length === 0
  ) {
    return [];
  }

  const { data, error } = await context.supabase
    .from("pdf_annotations")
    .select(pdfAnnotationSelect)
    .in("piece_file_id", [...new Set(pieceFileIds)])
    .order("page_number", { ascending: true })
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });

  if (error) throw new Error("pdf_annotations_load_failed");
  return parsePdfAnnotationRows(data ?? []);
}

export async function loadVisiblePdfAnnotationsForTarget(
  context: PdfAnnotationContext,
  target: PdfAnnotationTarget,
): Promise<PdfAnnotation[]> {
  if (context.choirContext.role === "guest") return [];

  const targetColumn = pdfAnnotationTargetColumn(target);
  const { data, error } = await context.supabase
    .from("pdf_annotations")
    .select(pdfAnnotationSelect)
    .eq(targetColumn, target.id)
    .order("page_number", { ascending: true })
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });

  if (error) throw new Error("pdf_annotations_load_failed");
  return parsePdfAnnotationRows(data ?? []);
}

export async function loadAuthorizedPdfFile(
  routeContext: EnsembleRouteContext,
  pieceId: string,
  pieceFileId: string,
) {
  const { data, error } = await routeContext.organizationContext.supabase
    .from("piece_files")
    .select("id, piece_id, file_type, ensemble_piece_file_audiences!inner(ensemble_id)")
    .eq(
      "ensemble_piece_file_audiences.ensemble_id",
      routeContext.ensembleId,
    )
    .eq("piece_id", pieceId)
    .eq("id", pieceFileId)
    .eq("file_type", "pdf")
    .maybeSingle();

  if (
    error ||
    !data ||
    data.piece_id !== pieceId ||
    data.file_type !== "pdf"
  ) {
    return null;
  }
  return data;
}

export async function loadAuthorizedLearningResourcePdf(
  context: PdfAnnotationContext,
  resourceId: string,
) {
  const { data, error } = await context.supabase
    .from("learning_resources")
    .select("id, resource_type, file_path, is_visible")
    .eq("id", resourceId)
    .eq("is_visible", true)
    .maybeSingle();

  if (
    error ||
    !data ||
    !data.file_path ||
    !learningResourceSupportsPdf(data.resource_type)
  ) {
    return null;
  }
  return data;
}

export async function createPdfAnnotation(
  context: PdfAnnotationContext,
  target: PdfAnnotationTarget,
  input: PdfAnnotationCreateInput,
) {
  if (!isPdfAnnotationCreateInput(input)) {
    throw new PdfAnnotationMutationError("invalid", 400);
  }
  const layerType = input.layerType ?? "personal";
  if (layerType === "shared" && !canEditSharedAnnotations(context.choirContext.role)) {
    throw new PdfAnnotationMutationError("forbidden", 403);
  }
  if (!pdfAnnotationPalette(input.annotationType, layerType).colors.includes(input.style.color)) {
    throw new PdfAnnotationMutationError("invalid", 400);
  }
  const layerId = await ensureAnnotationLayer(context, target, layerType);
  const now = new Date().toISOString();
  const annotation: PdfAnnotation = {
    ...input,
    layerId,
    layerType,
    createdAt: now,
    organizationId: context.organizationId,
    // The client model predates Learning Resources. This is the stable PDF
    // document identifier for either target kind.
    pieceFileId: target.id,
    updatedAt: now,
    userId: layerType === "personal" ? context.choirContext.userId : null,
  };
  const serialized = serializePdfAnnotationForTarget(annotation, target);
  const { error } = await context.supabase
    .from("pdf_annotations")
    .insert(serialized);

  if (!error) return annotation;

  if (error.code === "23505") {
    const targetColumn = pdfAnnotationTargetColumn(target);
    const { data: existingData } = await context.supabase
      .from("pdf_annotations")
      .select(pdfAnnotationSelect)
      .eq("layer_id", layerId)
      .eq(targetColumn, target.id)
      .eq("id", input.id)
      .maybeSingle();
    const existing = parsePdfAnnotationRow(existingData);
    if (existing && samePdfAnnotationContent(existing, annotation)) {
      return existing;
    }
    throw new PdfAnnotationMutationError("conflict", 409);
  }

  throw new PdfAnnotationMutationError("save_failed", 500);
}

export async function deletePdfAnnotation(
  context: PdfAnnotationContext,
  target: PdfAnnotationTarget,
  annotationId: string,
) {
  const targetColumn = pdfAnnotationTargetColumn(target);
  const { error } = await context.supabase
    .from("pdf_annotations")
    .delete()
    .eq(targetColumn, target.id)
    .eq("id", annotationId);
  if (error) throw new PdfAnnotationMutationError("delete_failed", 500);
}

async function ensureAnnotationLayer(
  context: PdfAnnotationContext,
  target: PdfAnnotationTarget,
  layerType: "personal" | "shared",
) {
  const { supabase, choirContext } = context;
  const targetColumn = pdfAnnotationTargetColumn(target);
  const lookup = () => {
    let query = supabase.from("pdf_annotation_layers").select("id").eq(targetColumn, target.id)
      .eq("layer_type", layerType);
    if (layerType === "personal") query = query.eq("owner_user_id", choirContext.userId);
    return query.maybeSingle();
  };
  const existing = await lookup();
  if (existing.error) throw new PdfAnnotationMutationError("load_failed", 500);
  if (existing.data) return existing.data.id;
  const id = crypto.randomUUID();
  const { error } = await supabase.from("pdf_annotation_layers").insert({
    id,
    piece_file_id: target.kind === "piece_file" ? target.id : null,
    learning_resource_id: target.kind === "learning_resource" ? target.id : null,
    layer_type: layerType,
    owner_user_id: layerType === "personal" ? choirContext.userId : null,
    created_by_user_id: choirContext.userId,
  });
  if (!error) return id;
  // Concurrent first strokes may race. The partial unique indexes are canonical.
  if (error.code === "23505") {
    const winner = await lookup();
    if (!winner.error && winner.data) return winner.data.id;
  }
  throw new PdfAnnotationMutationError("save_failed", 500);
}

function pdfAnnotationTargetColumn(target: PdfAnnotationTarget) {
  return target.kind === "piece_file"
    ? "piece_file_id" as const
    : "learning_resource_id" as const;
}

function serializePdfAnnotationForTarget(
  annotation: PdfAnnotation,
  target: PdfAnnotationTarget,
) {
  return {
    ...serializePdfAnnotation(annotation),
    learning_resource_id:
      target.kind === "learning_resource" ? target.id : null,
    piece_file_id: target.kind === "piece_file" ? target.id : null,
  };
}

function parsePdfAnnotationRows(rows: readonly unknown[]) {
  return rows.flatMap((row) => {
    const annotation = parsePdfAnnotationRow(row);
    return annotation ? [annotation] : [];
  });
}

function parsePdfAnnotationRow(value: unknown) {
  if (!isRecord(value)) return null;
  const targetId = value.piece_file_id ?? value.learning_resource_id;
  return parsePdfAnnotation({ ...value, piece_file_id: targetId });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export class PdfAnnotationMutationError extends Error {
  readonly status: number;

  constructor(code: string, status: number) {
    super(`pdf_annotation_${code}`);
    this.name = "PdfAnnotationMutationError";
    this.status = status;
  }
}
