"use client";

import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import {
  PDF_ANNOTATION_MAX_POINTS,
  annotationLayerType,
  type PdfAnnotationLayerType,
  normalizedPointFromClient,
  pdfAnnotationPath,
  pdfAnnotationSegments,
  type PdfAnnotation,
  type PdfAnnotationPoint,
  type PdfAnnotationStyle,
  type PdfAnnotationType,
} from "@/lib/pdf-annotations/model";
import type {
  PdfAnnotationStrokeCompleteInput,
  PdfAnnotationStrokeStartInput,
  PdfAnnotationTool,
} from "@/components/pdf/usePdfAnnotationEditor";

type DraftStroke = Readonly<{
  pointerId: number;
  points: readonly PdfAnnotationPoint[];
  startedAtMs: number;
  style: PdfAnnotationStyle;
  type: PdfAnnotationType;
}>;

export function PdfAnnotationOverlay({
  annotations,
  editingTarget = "personal",
  ariaLabel,
  onDelete,
  onStrokeCancel,
  onStrokeComplete,
  onStrokeStart,
  pageNumber,
  styles,
  tool,
}: Readonly<{
  annotations: readonly PdfAnnotation[];
  editingTarget?: PdfAnnotationLayerType;
  ariaLabel: string;
  onDelete: (annotationId: string) => void;
  onStrokeCancel: () => void;
  onStrokeComplete: (input: PdfAnnotationStrokeCompleteInput) => void;
  onStrokeStart: (input: PdfAnnotationStrokeStartInput) => void;
  pageNumber: number;
  styles: Readonly<Record<PdfAnnotationType, PdfAnnotationStyle>>;
  tool: PdfAnnotationTool;
}>) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [draft, setDraft] = useState<DraftStroke | null>(null);
  const drawingType = tool === "pen" || tool === "highlight" ? tool : null;
  const interactive = drawingType !== null || tool === "erase";

  const pointForEvent = (event: ReactPointerEvent<SVGSVGElement>) => {
    const bounds = svgRef.current?.getBoundingClientRect();
    return bounds
      ? normalizedPointFromClient(event.clientX, event.clientY, bounds)
      : null;
  };

  const handlePointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!drawingType || (event.pointerType === "mouse" && event.button !== 0)) {
      return;
    }
    const point = pointForEvent(event);
    if (!point) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const startedAtMs = Date.now();
    setDraft({
      pointerId: event.pointerId,
      points: [point],
      startedAtMs,
      style: styles[drawingType],
      type: drawingType,
    });
    onStrokeStart({
      annotationType: drawingType,
      pageNumber,
      point,
      startedAtMs,
      style: styles[drawingType],
    });
  };

  const handlePointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!draft || draft.pointerId !== event.pointerId) return;
    const point = pointForEvent(event);
    if (!point) return;
    event.preventDefault();
    setDraft((current) => {
      if (!current || current.pointerId !== event.pointerId) return current;
      const previous = current.points[current.points.length - 1];
      const dx = point.x - previous.x;
      const dy = point.y - previous.y;
      if (
        current.points.length >= PDF_ANNOTATION_MAX_POINTS * 2 ||
        dx * dx + dy * dy < 0.00000025
      ) {
        return current;
      }
      return { ...current, points: [...current.points, point] };
    });
  };

  const finishStroke = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!draft || draft.pointerId !== event.pointerId) return;
    event.preventDefault();
    const finalPoint = pointForEvent(event);
    const previous = draft.points[draft.points.length - 1];
    const completedPoints = finalPoint &&
        (finalPoint.x !== previous.x || finalPoint.y !== previous.y)
      ? [...draft.points, finalPoint]
      : draft.points;
    const completed = { ...draft, points: completedPoints };
    setDraft(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    onStrokeComplete({
      annotationType: completed.type,
      completedAtMs: Date.now(),
      pageNumber,
      points: completed.points,
      startedAtMs: completed.startedAtMs,
      style: completed.style,
    });
  };

  const cancelStroke = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!draft || draft.pointerId !== event.pointerId) return;
    setDraft(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    onStrokeCancel();
  };

  return (
    <svg
      aria-label={ariaLabel}
      className="absolute inset-0 z-10 h-full w-full"
      data-annotation-tool={tool}
      onPointerCancel={cancelStroke}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishStroke}
      preserveAspectRatio="none"
      ref={svgRef}
      role={interactive ? "application" : "img"}
      style={{
        cursor: drawingType ? "crosshair" : tool === "erase" ? "pointer" : "default",
        pointerEvents: interactive ? "auto" : "none",
        touchAction: drawingType ? "none" : tool === "erase" ? "manipulation" : "auto",
      }}
      viewBox="0 0 1 1"
    >
      {(["shared", "personal"] as const).map((layerType) => (
        <g data-annotation-layer={layerType} key={layerType}>
          {annotations.filter((annotation) => annotationLayerType(annotation) === layerType).map((annotation) => (
            <AnnotationStroke
              annotation={annotation}
              eraseMode={tool === "erase" && layerType === editingTarget}
              key={annotation.id}
              onDelete={onDelete}
            />
          ))}
          {draft && layerType === editingTarget ? (
            <StrokePath annotationType={draft.type} points={draft.points} style={draft.style} />
          ) : null}
        </g>
      ))}
    </svg>
  );
}

function AnnotationStroke({
  annotation,
  eraseMode,
  onDelete,
}: Readonly<{
  annotation: PdfAnnotation;
  eraseMode: boolean;
  onDelete: (annotationId: string) => void;
}>) {
  const segments = pdfAnnotationSegments(annotation.geometry);
  return (
    <g data-annotation-id={annotation.id}>
      {segments.map((segment, index) => (
        <StrokePath
          annotationType={annotation.annotationType}
          key={index}
          points={segment.points}
          style={annotation.style}
        />
      ))}
      {eraseMode ? segments.map((segment, index) => (
          <path
            d={pdfAnnotationPath(segment.points)}
            fill="none"
            key={index}
            onPointerDown={(event) => {
              event.preventDefault();
              event.stopPropagation();
              onDelete(annotation.id);
            }}
            pointerEvents="stroke"
            stroke="transparent"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={Math.max(annotation.style.width, 0.025)}
          />
        )) : null}
    </g>
  );
}

function StrokePath({
  annotationType,
  points,
  style,
}: Readonly<{
  annotationType: PdfAnnotationType;
  points: readonly PdfAnnotationPoint[];
  style: PdfAnnotationStyle;
}>) {
  return (
    <path
      d={pdfAnnotationPath(points)}
      fill="none"
      pointerEvents="none"
      stroke={style.color}
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeOpacity={style.opacity}
      strokeWidth={style.width}
      style={annotationType === "highlight" ? { mixBlendMode: "multiply" } : undefined}
    />
  );
}
