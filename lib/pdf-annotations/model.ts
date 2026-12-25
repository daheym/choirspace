import { ORGANIZATION_SETTINGS_ID } from "@/lib/organization/constants";
import { isCanonicalPwaUuid as isCanonicalUuid } from "@/lib/pwa";

export const PDF_ANNOTATION_MAX_POINTS = 4096;
export const PDF_ANNOTATION_MAX_SEGMENTS = 16;
export const PDF_ANNOTATION_MAX_GEOMETRY_BYTES = 262_144;
export const PDF_ANNOTATION_MAX_PAGE_NUMBER = 10_000;

export const pdfAnnotationTypes = ["pen", "highlight"] as const;
export type PdfAnnotationType = (typeof pdfAnnotationTypes)[number];

export type PdfAnnotationPoint = Readonly<{
  x: number;
  y: number;
}>;

export type PdfAnnotationSegment = Readonly<{
  points: readonly PdfAnnotationPoint[];
}>;

export type PdfAnnotationGeometry = Readonly<
  | { segments: readonly PdfAnnotationSegment[] }
  | { points: readonly PdfAnnotationPoint[] }
>;

export type SegmentedPdfAnnotationGeometry = Readonly<{
  segments: readonly PdfAnnotationSegment[];
}>;

export type PdfAnnotationStyle = Readonly<{
  color: string;
  opacity: number;
  width: number;
}>;

export type PdfAnnotationLayerType = "personal" | "shared";

export type PdfAnnotation = Readonly<{
  layerId?: string;
  layerType?: PdfAnnotationLayerType;
  annotationType: PdfAnnotationType;
  createdAt: string;
  geometry: PdfAnnotationGeometry;
  id: string;
  organizationId: string;
  pageNumber: number;
  pieceFileId: string;
  style: PdfAnnotationStyle;
  updatedAt: string;
  userId: string | null;
}>;

export type PdfAnnotationCreateInput = Readonly<{
  layerType?: PdfAnnotationLayerType;
  annotationType: PdfAnnotationType;
  geometry: PdfAnnotationGeometry;
  id: string;
  pageNumber: number;
  style: PdfAnnotationStyle;
}>;

export const pdfAnnotationStyles = {
  highlight: {
    colors: ["#fde047", "#86efac", "#93c5fd"],
    opacity: 0.35,
    widths: [0.018, 0.03],
  },
  pen: {
    colors: ["#0f172a", "#dc2626", "#2563eb"],
    opacity: 1,
    widths: [0.0025, 0.004, 0.006],
  },
} as const satisfies Record<
  PdfAnnotationType,
  Readonly<{
    colors: readonly string[];
    opacity: number;
    widths: readonly number[];
  }>
>;

// Persist these derived colors on creation; the renderer always uses stored style.
export function sharedPdfAnnotationColor(color: string) {
  return "#" + [1, 3, 5].map((offset) =>
    Math.round((parseInt(color.slice(offset, offset + 2), 16) + 255) / 2)
      .toString(16).padStart(2, "0"),
  ).join("");
}

export function pdfAnnotationPalette(type: PdfAnnotationType, layer: PdfAnnotationLayerType = "personal") {
  const options = pdfAnnotationStyles[type];
  return { ...options, colors: layer === "shared" ? options.colors.map(sharedPdfAnnotationColor) : [...options.colors] as string[] };
}

export function annotationLayerType(annotation: Pick<PdfAnnotation, "layerType">): PdfAnnotationLayerType {
  return annotation.layerType ?? "personal";
}

export function defaultPdfAnnotationStyle(
  annotationType: PdfAnnotationType,
  layerType: PdfAnnotationLayerType = "personal",
): PdfAnnotationStyle {
  const options = pdfAnnotationPalette(annotationType, layerType);
  return {
    color: options.colors[0],
    opacity: options.opacity,
    width: options.widths[annotationType === "pen" ? 1 : 0],
  };
}

export function isPdfAnnotationCreateInput(
  value: unknown,
): value is PdfAnnotationCreateInput {
  if (!isRecord(value)) return false;
  return (value.layerType === undefined || value.layerType === "personal" || value.layerType === "shared") &&
    isCanonicalUuid(value.id) &&
    isPdfAnnotationType(value.annotationType) &&
    Number.isInteger(value.pageNumber) &&
    Number(value.pageNumber) >= 1 &&
    Number(value.pageNumber) <= PDF_ANNOTATION_MAX_PAGE_NUMBER &&
    isPdfAnnotationGeometry(value.geometry) &&
    isPdfAnnotationStyle(value.annotationType, value.style);
}

export function parsePdfAnnotation(value: unknown): PdfAnnotation | null {
  if (!isRecord(value)) return null;
  const createInput = {
    annotationType: value.annotation_type,
    geometry: value.geometry,
    id: value.id,
    pageNumber: value.page_number,
    style: value.style,
  };
  if (
    !isPdfAnnotationCreateInput(createInput) ||
    !(value.user_id === null ? isCanonicalUuid(value.layer_id) : isCanonicalUuid(value.user_id)) ||
    !isCanonicalUuid(value.piece_file_id) ||
    !isIsoDateTime(value.created_at) ||
    !isIsoDateTime(value.updated_at)
  ) {
    return null;
  }

  return {
    ...createInput,
    geometry: normalizePdfAnnotationGeometry(createInput.geometry),
    ...(isCanonicalUuid(value.layer_id) ? { layerId: value.layer_id, layerType: value.user_id === null ? "shared" as const : "personal" as const } : {}),
    createdAt: value.created_at,
    organizationId: ORGANIZATION_SETTINGS_ID,
    pieceFileId: value.piece_file_id,
    updatedAt: value.updated_at,
    userId: value.user_id === null ? null : String(value.user_id),
  };
}

export function isPdfAnnotation(value: unknown): value is PdfAnnotation {
  if (!isRecord(value)) return false;
  return (value.layerId === undefined || isCanonicalUuid(value.layerId)) &&
    (value.layerType === undefined || value.layerType === "personal" || value.layerType === "shared") &&
    isPdfAnnotationCreateInput({
    annotationType: value.annotationType,
    geometry: value.geometry,
    id: value.id,
    pageNumber: value.pageNumber,
    style: value.style,
  }) &&
    isCanonicalUuid(value.organizationId) &&
    (value.layerType === "shared" ? value.userId === null : isCanonicalUuid(value.userId)) &&
    isCanonicalUuid(value.pieceFileId) &&
    isIsoDateTime(value.createdAt) &&
    isIsoDateTime(value.updatedAt);
}

export function serializePdfAnnotation(annotation: PdfAnnotation) {
  return {
    ...(annotation.layerId ? { layer_id: annotation.layerId } : {}),
    annotation_type: annotation.annotationType,
    created_at: annotation.createdAt,
    geometry: {
      segments: pdfAnnotationSegments(annotation.geometry).map((segment) => ({
        points: segment.points.map((point) => ({ x: point.x, y: point.y })),
      })),
    },
    id: annotation.id,
    page_number: annotation.pageNumber,
    piece_file_id: annotation.pieceFileId,
    style: {
      color: annotation.style.color,
      opacity: annotation.style.opacity,
      width: annotation.style.width,
    },
    updated_at: annotation.updatedAt,
    user_id: annotation.userId,
  };
}

export function normalizedPointFromClient(
  clientX: number,
  clientY: number,
  bounds: Pick<DOMRectReadOnly, "height" | "left" | "top" | "width">,
): PdfAnnotationPoint | null {
  if (
    !Number.isFinite(clientX) ||
    !Number.isFinite(clientY) ||
    !Number.isFinite(bounds.left) ||
    !Number.isFinite(bounds.top) ||
    !Number.isFinite(bounds.width) ||
    !Number.isFinite(bounds.height) ||
    bounds.width <= 0 ||
    bounds.height <= 0
  ) {
    return null;
  }

  return {
    x: clamp01((clientX - bounds.left) / bounds.width),
    y: clamp01((clientY - bounds.top) / bounds.height),
  };
}

export function renderedPointFromNormalized(
  point: PdfAnnotationPoint,
  pageWidth: number,
  pageHeight: number,
) {
  return {
    x: point.x * pageWidth,
    y: point.y * pageHeight,
  };
}

export function simplifyPdfAnnotationPoints(
  points: readonly PdfAnnotationPoint[],
  minimumDistance = 0.00125,
): PdfAnnotationPoint[] {
  if (points.length <= 2) return points.slice(0, PDF_ANNOTATION_MAX_POINTS);
  const thresholdSquared = minimumDistance * minimumDistance;
  const simplified = [points[0]];

  for (let index = 1; index < points.length - 1; index += 1) {
    const point = points[index];
    const previous = simplified[simplified.length - 1];
    const dx = point.x - previous.x;
    const dy = point.y - previous.y;
    if (dx * dx + dy * dy >= thresholdSquared) simplified.push(point);
    if (simplified.length >= PDF_ANNOTATION_MAX_POINTS - 1) break;
  }

  const finalPoint = points[points.length - 1];
  const previous = simplified[simplified.length - 1];
  if (finalPoint.x !== previous.x || finalPoint.y !== previous.y) {
    simplified.push(finalPoint);
  }
  return simplified.slice(0, PDF_ANNOTATION_MAX_POINTS);
}

export function pdfAnnotationSegments(
  geometry: PdfAnnotationGeometry,
): readonly PdfAnnotationSegment[] {
  return "segments" in geometry
    ? geometry.segments
    : [{ points: geometry.points }];
}

export function normalizePdfAnnotationGeometry(
  geometry: PdfAnnotationGeometry,
): SegmentedPdfAnnotationGeometry {
  return {
    segments: pdfAnnotationSegments(geometry).map((segment) => ({
      points: segment.points.map((point) => ({ x: point.x, y: point.y })),
    })),
  };
}

export function pdfAnnotationPath(points: readonly PdfAnnotationPoint[]) {
  if (points.length === 0) return "";
  if (points.length === 1) {
    const point = points[0];
    return `M ${point.x} ${point.y} L ${point.x + 0.000001} ${point.y}`;
  }
  if (points.length === 2) {
    return `M ${points[0].x} ${points[0].y} L ${points[1].x} ${points[1].y}`;
  }

  const commands = [`M ${points[0].x} ${points[0].y}`];
  for (let index = 1; index < points.length - 1; index += 1) {
    const point = points[index];
    const next = points[index + 1];
    commands.push(
      `Q ${point.x} ${point.y} ${(point.x + next.x) / 2} ${(point.y + next.y) / 2}`,
    );
  }
  const finalPoint = points[points.length - 1];
  commands.push(`L ${finalPoint.x} ${finalPoint.y}`);
  return commands.join(" ");
}

export function samePdfAnnotationContent(
  left: PdfAnnotation,
  right: PdfAnnotation,
) {
  const leftSegments = pdfAnnotationSegments(left.geometry);
  const rightSegments = pdfAnnotationSegments(right.geometry);
  return left.id === right.id &&
    left.organizationId === right.organizationId &&
    left.userId === right.userId &&
    annotationLayerType(left) === annotationLayerType(right) &&
    left.pieceFileId === right.pieceFileId &&
    left.pageNumber === right.pageNumber &&
    left.annotationType === right.annotationType &&
    leftSegments.length === rightSegments.length &&
    leftSegments.every((segment, segmentIndex) => {
      const otherSegment = rightSegments[segmentIndex];
      return segment.points.length === otherSegment.points.length &&
        segment.points.every((point, pointIndex) => {
          const other = otherSegment.points[pointIndex];
          return point.x === other.x && point.y === other.y;
        });
    }) &&
    left.style.color === right.style.color &&
    left.style.opacity === right.style.opacity &&
    left.style.width === right.style.width;
}

function isPdfAnnotationGeometry(value: unknown): value is PdfAnnotationGeometry {
  if (!isRecord(value) || geometryJsonSize(value) > PDF_ANNOTATION_MAX_GEOMETRY_BYTES) {
    return false;
  }
  const geometryKeys = Object.keys(value);
  if (geometryKeys.length === 1 && geometryKeys[0] === "points") {
    return isPdfAnnotationPoints(value.points, PDF_ANNOTATION_MAX_POINTS);
  }
  if (
    geometryKeys.length !== 1 ||
    geometryKeys[0] !== "segments" ||
    !Array.isArray(value.segments) ||
    value.segments.length < 1 ||
    value.segments.length > PDF_ANNOTATION_MAX_SEGMENTS
  ) {
    return false;
  }
  let totalPoints = 0;
  for (const segment of value.segments) {
    if (!hasExactKeys(segment, ["points"]) || !isPdfAnnotationPoints(segment.points, PDF_ANNOTATION_MAX_POINTS)) {
      return false;
    }
    totalPoints += segment.points.length;
    if (totalPoints > PDF_ANNOTATION_MAX_POINTS) return false;
  }
  return true;
}

function isPdfAnnotationPoints(value: unknown, maximum: number): value is PdfAnnotationPoint[] {
  return Array.isArray(value) &&
    value.length >= 1 &&
    value.length <= maximum &&
    value.every(
      (point) =>
        hasExactKeys(point, ["x", "y"]) &&
        isNormalizedNumber(point.x) &&
        isNormalizedNumber(point.y),
    );
}

function geometryJsonSize(value: unknown) {
  try {
    return JSON.stringify(value).length;
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}

function isPdfAnnotationStyle(
  annotationType: unknown,
  value: unknown,
): value is PdfAnnotationStyle {
  if (
    !isPdfAnnotationType(annotationType) ||
    !hasExactKeys(value, ["color", "opacity", "width"])
  ) {
    return false;
  }
  const options = pdfAnnotationStyles[annotationType];
  return typeof value.color === "string" &&
    [...options.colors, ...options.colors.map(sharedPdfAnnotationColor)].includes(value.color) &&
    value.opacity === options.opacity &&
    typeof value.width === "number" &&
    (options.widths as readonly number[]).includes(value.width);
}

function isPdfAnnotationType(value: unknown): value is PdfAnnotationType {
  return typeof value === "string" &&
    (pdfAnnotationTypes as readonly string[]).includes(value);
}

function isNormalizedNumber(value: unknown) {
  return typeof value === "number" &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= 1;
}

function isIsoDateTime(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

function hasExactKeys<T extends readonly string[]>(
  value: unknown,
  keys: T,
): value is Record<T[number], unknown> {
  if (!isRecord(value)) return false;
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  return actual.length === expected.length &&
    actual.every((key, index) => key === expected[index]);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function clamp01(value: number) {
  return Math.max(0, Math.min(1, value));
}
