import {
  PDF_ANNOTATION_MAX_POINTS,
  PDF_ANNOTATION_MAX_SEGMENTS,
  type PdfAnnotation,
  type PdfAnnotationLayerType,
  type PdfAnnotationPoint,
  type PdfAnnotationSegment,
  type PdfAnnotationStyle,
  type PdfAnnotationType,
} from "@/lib/pdf-annotations/model";

// These values are deliberately centralized for physical stylus QA tuning.
export const ANNOTATION_GROUP_IDLE_MS = 600;
export const ANNOTATION_GROUP_MAX_DURATION_MS = 5_000;
export const ANNOTATION_GROUP_MAX_DISTANCE = 0.04;
export const HIGHLIGHT_GROUP_MAX_DISTANCE = 0.02;

export type PdfAnnotationBounds = Readonly<{
  maxX: number;
  maxY: number;
  minX: number;
  minY: number;
}>;

export type PendingAnnotationGroup = Readonly<{
  annotationType: PdfAnnotationType;
  bounds: PdfAnnotationBounds;
  createdAt: string;
  id: string;
  lastInputAtMs: number;
  layerType: PdfAnnotationLayerType;
  organizationId: string;
  pageNumber: number;
  pieceFileId: string;
  segments: readonly PdfAnnotationSegment[];
  startedAtMs: number;
  style: PdfAnnotationStyle;
  totalPoints: number;
  userId: string | null;
}>;

export type AnnotationGroupSegmentInput = Readonly<{
  annotationType: PdfAnnotationType;
  completedAtMs: number;
  layerType: PdfAnnotationLayerType;
  pageNumber: number;
  pieceFileId: string;
  points: readonly PdfAnnotationPoint[];
  startedAtMs: number;
  style: PdfAnnotationStyle;
}>;

export function startPendingAnnotationGroup({
  createdAt,
  id,
  organizationId,
  segment,
  userId,
}: Readonly<{
  createdAt: string;
  id: string;
  organizationId: string;
  segment: AnnotationGroupSegmentInput;
  userId: string | null;
}>): PendingAnnotationGroup {
  return {
    annotationType: segment.annotationType,
    bounds: pdfAnnotationBounds(segment.points),
    createdAt,
    id,
    lastInputAtMs: segment.completedAtMs,
    layerType: segment.layerType,
    organizationId,
    pageNumber: segment.pageNumber,
    pieceFileId: segment.pieceFileId,
    segments: [{ points: segment.points }],
    startedAtMs: segment.startedAtMs,
    style: segment.style,
    totalPoints: segment.points.length,
    userId,
  };
}

export function canAppendToPendingAnnotationGroup(
  group: PendingAnnotationGroup,
  segment: AnnotationGroupSegmentInput,
) {
  if (
    group.pieceFileId !== segment.pieceFileId ||
    group.pageNumber !== segment.pageNumber ||
    group.layerType !== segment.layerType ||
    group.annotationType !== segment.annotationType ||
    !samePdfAnnotationStyle(group.style, segment.style) ||
    segment.startedAtMs < group.lastInputAtMs ||
    segment.startedAtMs - group.lastInputAtMs >= ANNOTATION_GROUP_IDLE_MS ||
    segment.startedAtMs - group.startedAtMs >= ANNOTATION_GROUP_MAX_DURATION_MS ||
    group.segments.length >= PDF_ANNOTATION_MAX_SEGMENTS ||
    group.totalPoints + segment.points.length > PDF_ANNOTATION_MAX_POINTS
  ) {
    return false;
  }

  const maximumDistance = segment.annotationType === "highlight"
    ? HIGHLIGHT_GROUP_MAX_DISTANCE
    : ANNOTATION_GROUP_MAX_DISTANCE;
  return distanceBetweenPdfAnnotationBounds(
    group.bounds,
    pdfAnnotationBounds(segment.points),
  ) <= maximumDistance;
}

export function appendToPendingAnnotationGroup(
  group: PendingAnnotationGroup,
  segment: AnnotationGroupSegmentInput,
): PendingAnnotationGroup {
  return {
    ...group,
    bounds: unionPdfAnnotationBounds(group.bounds, pdfAnnotationBounds(segment.points)),
    lastInputAtMs: segment.completedAtMs,
    segments: [...group.segments, { points: segment.points }],
    totalPoints: group.totalPoints + segment.points.length,
  };
}

export function pendingAnnotationGroupToAnnotation(
  group: PendingAnnotationGroup,
): PdfAnnotation {
  return {
    annotationType: group.annotationType,
    createdAt: group.createdAt,
    geometry: { segments: group.segments },
    id: group.id,
    layerType: group.layerType,
    organizationId: group.organizationId,
    pageNumber: group.pageNumber,
    pieceFileId: group.pieceFileId,
    style: group.style,
    updatedAt: group.createdAt,
    userId: group.userId,
  };
}

export function pendingAnnotationGroupReachedDurationLimit(
  group: PendingAnnotationGroup,
  nowMs: number,
) {
  return nowMs - group.startedAtMs >= ANNOTATION_GROUP_MAX_DURATION_MS;
}

export function pdfAnnotationBounds(
  points: readonly PdfAnnotationPoint[],
): PdfAnnotationBounds {
  const first = points[0];
  let minX = first.x;
  let minY = first.y;
  let maxX = first.x;
  let maxY = first.y;
  for (let index = 1; index < points.length; index += 1) {
    const point = points[index];
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }
  return { maxX, maxY, minX, minY };
}

export function distanceBetweenPdfAnnotationBounds(
  left: PdfAnnotationBounds,
  right: PdfAnnotationBounds,
) {
  const dx = Math.max(left.minX - right.maxX, right.minX - left.maxX, 0);
  const dy = Math.max(left.minY - right.maxY, right.minY - left.maxY, 0);
  return Math.hypot(dx, dy);
}

function unionPdfAnnotationBounds(
  left: PdfAnnotationBounds,
  right: PdfAnnotationBounds,
): PdfAnnotationBounds {
  return {
    maxX: Math.max(left.maxX, right.maxX),
    maxY: Math.max(left.maxY, right.maxY),
    minX: Math.min(left.minX, right.minX),
    minY: Math.min(left.minY, right.minY),
  };
}

function samePdfAnnotationStyle(
  left: PdfAnnotationStyle,
  right: PdfAnnotationStyle,
) {
  return left.color === right.color &&
    left.opacity === right.opacity &&
    left.width === right.width;
}
