"use client";

import { useEffect, useRef, useState } from "react";
import { Page } from "react-pdf";
import { PdfAnnotationOverlay } from "@/components/pdf/PdfAnnotationOverlay";
import type {
  PdfAnnotationStrokeCompleteInput,
  PdfAnnotationStrokeStartInput,
  PdfAnnotationTool,
} from "@/components/pdf/usePdfAnnotationEditor";
import type {
  PdfAnnotation,
  PdfAnnotationStyle,
  PdfAnnotationType,
} from "@/lib/pdf-annotations/model";

type PdfPageProps = {
  active: boolean;
  borderless?: boolean;
  maxHeight?: number;
  pageNumber: number;
  width: number;
  annotations?: readonly PdfAnnotation[];
  annotationEditingTarget?: "personal" | "shared";
  annotationAriaLabel?: string;
  annotationStyles?: Readonly<Record<PdfAnnotationType, PdfAnnotationStyle>>;
  annotationTool?: PdfAnnotationTool;
  onAnnotationDelete?: (annotationId: string) => void;
  onStrokeCancel?: () => void;
  onStrokeComplete?: (input: PdfAnnotationStrokeCompleteInput) => void;
  onStrokeStart?: (input: PdfAnnotationStrokeStartInput) => void;
  onVisibilityChange?: (pageNumber: number, ratio: number) => void;
};

const pageAspectRatio = 1.414;

export function PdfPage({
  active,
  annotationAriaLabel,
  annotationEditingTarget,
  annotations = [],
  annotationStyles,
  annotationTool = "navigate",
  borderless = false,
  maxHeight,
  onVisibilityChange,
  onAnnotationDelete,
  onStrokeCancel,
  onStrokeComplete,
  onStrokeStart,
  pageNumber,
  width,
}: PdfPageProps) {
  const pageRef = useRef<HTMLDivElement>(null);
  const [isNearViewport, setIsNearViewport] = useState(pageNumber <= 2);
  const [heightRatio, setHeightRatio] = useState(pageAspectRatio);
  const renderWidth = maxHeight && maxHeight > 0
    ? Math.min(width, Math.floor(maxHeight / heightRatio))
    : width;
  const placeholderHeight = Math.round(renderWidth * heightRatio);
  const shouldRender = active || isNearViewport;

  useEffect(() => {
    const element = pageRef.current;

    if (!element) {
      return;
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        setIsNearViewport(entry.isIntersecting);
        onVisibilityChange?.(
          pageNumber,
          entry.isIntersecting ? entry.intersectionRatio : 0,
        );
      },
      {
        root: null,
        rootMargin: "900px 0px",
        threshold: [0, 0.15, 0.35, 0.6, 0.85, 1],
      },
    );

    observer.observe(element);

    return () => observer.disconnect();
  }, [onVisibilityChange, pageNumber]);

  return (
    <div
      className={borderless
        ? "flex h-full items-center justify-center"
        : "flex justify-center"}
      data-pdf-page={pageNumber}
      ref={pageRef}
    >
      <div
        className={borderless
          ? "relative overflow-hidden bg-white"
          : "relative overflow-hidden rounded-md border border-slate-200 bg-slate-50 shadow-sm"}
        style={{
          aspectRatio: `1 / ${heightRatio}`,
          minHeight: placeholderHeight,
          width: renderWidth,
        }}
      >
        {shouldRender ? (
          <>
            <Page
              loading={<PdfPagePlaceholder height={placeholderHeight} />}
              onLoadSuccess={(page) => {
                if (page.originalWidth > 0 && page.originalHeight > 0) {
                  setHeightRatio(page.originalHeight / page.originalWidth);
                }
              }}
              pageNumber={pageNumber}
              renderAnnotationLayer={false}
              renderTextLayer={false}
              width={renderWidth}
            />
            {annotationAriaLabel && annotationStyles && onAnnotationDelete && onStrokeCancel && onStrokeComplete && onStrokeStart ? (
              <PdfAnnotationOverlay
                key={`${annotationEditingTarget}:${annotationTool}`}
                editingTarget={annotationEditingTarget}
                annotations={annotations}
                ariaLabel={annotationAriaLabel}
                onDelete={onAnnotationDelete}
                onStrokeCancel={onStrokeCancel}
                onStrokeComplete={onStrokeComplete}
                onStrokeStart={onStrokeStart}
                pageNumber={pageNumber}
                styles={annotationStyles}
                tool={annotationTool}
              />
            ) : null}
          </>
        ) : (
          <PdfPagePlaceholder height={placeholderHeight} />
        )}
      </div>
    </div>
  );
}

function PdfPagePlaceholder({ height }: { height: number }) {
  return (
    <div
      aria-hidden="true"
      className="animate-pulse bg-slate-100"
      style={{ height }}
    />
  );
}
