"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import { useTranslations } from "next-intl";
import { Document, pdfjs } from "react-pdf";
import { PdfPage } from "@/components/pdf/PdfPage";
import { PdfToolbar, type PdfViewMode } from "@/components/pdf/PdfToolbar";
import {
  PdfAnnotationToolbar,
  type PdfAnnotationToolbarLabels,
} from "@/components/pdf/PdfAnnotationToolbar";
import { usePdfAnnotationEditor } from "@/components/pdf/usePdfAnnotationEditor";
import { pdfAnnotationStyles, sharedPdfAnnotationColor, type PdfAnnotation } from "@/lib/pdf-annotations/model";
import { concertPdfTurn } from "@/lib/concerts/navigation";

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();

type PdfDocumentViewerProps = {
  file: {
    id: string;
    signedUrl: string;
    title: string;
  };
  namespace?: "pieces" | "learning";
  annotationContext?: PdfDocumentAnnotationContext | null;
  performanceNavigation?: PdfPerformanceNavigation | null;
  recoverSource?: (fileId: string, explicitRetry?: boolean) => Promise<string>;
  retainDownloadedPdf?: (fileId: string, read: (maxBytes: number) => Promise<Blob | null>) => void;
};

export type PdfPerformanceNavigation = Readonly<{
  onNextProgramItem: () => void;
  onPreviousProgramItem: () => void;
}>;

export type PdfDocumentAnnotationContext = Readonly<{
  canEditShared?: boolean;
  apiUrl: string | null;
  initialAnnotations: readonly PdfAnnotation[];
  organizationId: string;
  readOnly: boolean;
  userId: string;
}>;

const maxPageWidth = 920;
const minRenderableWidth = 240;

export function PdfDocumentViewer({
  annotationContext = null,
  file,
  namespace = "pieces",
  performanceNavigation = null,
  recoverSource,
  retainDownloadedPdf,
}: PdfDocumentViewerProps) {
  const t = useTranslations(namespace);
  const concertT = useTranslations("concertMode");
  const annotationsT = useTranslations("pdfAnnotations");
  const [mode, setMode] = useState<PdfViewMode>("page");
  const [pageCount, setPageCount] = useState<number | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [loadError, setLoadError] = useState(false);
  const [recoveredSource, setRecoveredSource] = useState<{ original: string; url: string; attempt: number } | null>(null);
  const recoveryRef = useRef({ active: true, attempted: false, pending: false });
  useEffect(() => {
    const lifecycle = { active: true, attempted: false, pending: false };
    recoveryRef.current = lifecycle;
    return () => { lifecycle.active = false; };
  }, [file.id, file.signedUrl]);
  const sourceUrl = recoveredSource?.original === file.signedUrl ? recoveredSource.url : file.signedUrl;
  const onSourceFailure = (explicitRetry = false) => {
    const lifecycle = recoveryRef.current;
    if (!lifecycle.active || lifecycle.pending) return;
    if (!recoverSource || (lifecycle.attempted && !explicitRetry)) {
      setLoadError(true);
      return;
    }
    lifecycle.attempted = true;
    lifecycle.pending = true;
    setLoadError(false);
    void recoverSource(file.id, explicitRetry).then((url) => {
      if (lifecycle.active) {
        lifecycle.pending = false;
        setLoadError(false);
        setRecoveredSource((previous) => ({ original: file.signedUrl, url, attempt: (previous?.attempt ?? 0) + 1 }));
      }
    }, () => {
      lifecycle.pending = false;
      if (lifecycle.active) setLoadError(true);
    });
  };
  const containerRef = useRef<HTMLDivElement>(null);
  const verticalPagesRef = useRef<HTMLDivElement>(null);
  const horizontalScrollerRef = useRef<HTMLDivElement>(null);
  const previousModeRef = useRef<PdfViewMode>(mode);
  const visibilityRatiosRef = useRef(new Map<number, number>());
  const scrollFrameRef = useRef<number | null>(null);
  const performanceMode = performanceNavigation !== null;
  const containerSize = useElementSize(containerRef);
  const containerWidth = containerSize.width;
  const pageWidth = Math.max(
    minRenderableWidth,
    Math.min(
      performanceMode ? Number.POSITIVE_INFINITY : maxPageWidth,
      Math.floor(containerWidth),
    ),
  );
  const pageNumbers = pageCount
    ? Array.from({ length: pageCount }, (_, index) => index + 1)
    : [];
  const annotationEditor = usePdfAnnotationEditor({
    activePageNumber: currentPage,
    initialCanEditShared: annotationContext?.canEditShared,
    apiUrl: annotationContext?.apiUrl ?? null,
    initialAnnotations: annotationContext?.initialAnnotations ?? emptyAnnotations,
    organizationId: annotationContext?.organizationId ?? null,
    pieceFileId: file.id,
    readOnly: annotationContext?.readOnly ?? true,
    unsavedWarning: annotationsT("unsavedWarning"),
    userId: annotationContext?.userId ?? null,
  });
  const annotationLabels: PdfAnnotationToolbarLabels = {
    annotationTools: annotationsT("toolbarLabel"),
    color: annotationsT("color"),
    colorNames: {
      [sharedPdfAnnotationColor(pdfAnnotationStyles.pen.colors[0])]: annotationsT("layers.colors.gray"),
      [sharedPdfAnnotationColor(pdfAnnotationStyles.pen.colors[1])]: annotationsT("layers.colors.red"),
      [sharedPdfAnnotationColor(pdfAnnotationStyles.pen.colors[2])]: annotationsT("layers.colors.blue"),
      [sharedPdfAnnotationColor(pdfAnnotationStyles.highlight.colors[0])]: annotationsT("layers.colors.yellow"),
      [sharedPdfAnnotationColor(pdfAnnotationStyles.highlight.colors[1])]: annotationsT("layers.colors.green"),
      [sharedPdfAnnotationColor(pdfAnnotationStyles.highlight.colors[2])]: annotationsT("layers.colors.lightBlue"),
      "#0f172a": annotationsT("colors.dark"),
      "#2563eb": annotationsT("colors.blue"),
      "#86efac": annotationsT("colors.green"),
      "#93c5fd": annotationsT("colors.lightBlue"),
      "#dc2626": annotationsT("colors.red"),
      "#fde047": annotationsT("colors.yellow"),
    },
    erase: annotationsT("erase"),
    highlight: annotationsT("highlight"),
    loadFailed: annotationsT("loadFailed"),
    loading: annotationsT("loading"),
    navigate: annotationsT("navigate"),
    offlineReadOnly: annotationsT("offlineReadOnly"),
    pen: annotationsT("pen"),
    redo: annotationsT("redo"),
    retry: annotationsT("retry"),
    saveFailed: annotationsT("saveFailed"),
    undo: annotationsT("undo"),
    width: annotationsT("width"),
    widthNames: [
      annotationsT("widths.thin"),
      annotationsT("widths.medium"),
      annotationsT("widths.thick"),
    ],
  };
  const annotationsByPage = useMemo(() => {
    const grouped = new Map<number, PdfAnnotation[]>();
    for (const annotation of annotationEditor.annotations) {
      const pageAnnotations = grouped.get(annotation.pageNumber);
      if (pageAnnotations) pageAnnotations.push(annotation);
      else grouped.set(annotation.pageNumber, [annotation]);
    }
    return grouped;
  }, [annotationEditor.annotations]);

  useEffect(() => {
    return () => {
      if (scrollFrameRef.current !== null) {
        window.cancelAnimationFrame(scrollFrameRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!pageCount || previousModeRef.current === mode) {
      previousModeRef.current = mode;
      return;
    }

    window.requestAnimationFrame(() => {
      if (mode === "page") {
        const scroller = horizontalScrollerRef.current;
        scroller?.scrollTo({
          left: (currentPage - 1) * scroller.clientWidth,
        });
      } else {
        const target = verticalPagesRef.current?.querySelector(
          `[data-pdf-page="${currentPage}"]`,
        );
        target?.scrollIntoView({ block: "nearest" });
      }
    });

    previousModeRef.current = mode;
  }, [currentPage, mode, pageCount]);

  const handleVisibilityChange = useCallback(
    (pageNumber: number, ratio: number) => {
      if (mode !== "scroll") {
        return;
      }

      visibilityRatiosRef.current.set(pageNumber, ratio);

      let nextPage = currentPage;
      let strongestRatio = 0;

      visibilityRatiosRef.current.forEach((pageRatio, visiblePage) => {
        if (pageRatio > strongestRatio) {
          strongestRatio = pageRatio;
          nextPage = visiblePage;
        }
      });

      if (strongestRatio > 0 && nextPage !== currentPage) {
        setCurrentPage(nextPage);
      }
    },
    [currentPage, mode],
  );

  const handleHorizontalScroll = useCallback(() => {
    if (mode !== "page" || scrollFrameRef.current !== null) {
      return;
    }

    scrollFrameRef.current = window.requestAnimationFrame(() => {
      scrollFrameRef.current = null;
      const scroller = horizontalScrollerRef.current;

      if (!scroller || scroller.clientWidth === 0) {
        return;
      }

      const nextPage = Math.min(
        pageCount ?? 1,
        Math.max(1, Math.round(scroller.scrollLeft / scroller.clientWidth) + 1),
      );

      setCurrentPage((page) => (page === nextPage ? page : nextPage));
    });
  }, [mode, pageCount]);

  const moveToPage = useCallback((pageNumber: number) => {
    if (!pageCount) return;
    const nextPage = Math.max(1, Math.min(pageCount, pageNumber));
    setCurrentPage(nextPage);
    window.requestAnimationFrame(() => {
      if (mode === "page") {
        const scroller = horizontalScrollerRef.current;
        scroller?.scrollTo({
          behavior: "smooth",
          left: (nextPage - 1) * scroller.clientWidth,
        });
      } else {
        verticalPagesRef.current?.querySelector(
          `[data-pdf-page="${nextPage}"]`,
        )?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      }
    });
  }, [mode, pageCount]);

  const turnPrevious = useCallback(() => {
    if (!pageCount) return;
    const target = concertPdfTurn(currentPage, pageCount, -1);
    if (target.kind === "page") moveToPage(target.pageNumber);
    else performanceNavigation?.onPreviousProgramItem();
  }, [currentPage, moveToPage, pageCount, performanceNavigation]);

  const turnNext = useCallback(() => {
    if (!pageCount) return;
    const target = concertPdfTurn(currentPage, pageCount, 1);
    if (target.kind === "page") moveToPage(target.pageNumber);
    else performanceNavigation?.onNextProgramItem();
  }, [currentPage, moveToPage, pageCount, performanceNavigation]);

  useEffect(() => {
    if (!performanceNavigation) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (isInteractiveTarget(event.target)) return;
      if (event.key === "ArrowLeft" || event.key === "PageUp") {
        event.preventDefault();
        turnPrevious();
      } else if (event.key === "ArrowRight" || event.key === "PageDown") {
        event.preventDefault();
        turnNext();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [performanceNavigation, turnNext, turnPrevious]);

  return (
    <>
      {!performanceMode ? (
        <PdfToolbar
          currentPage={currentPage}
          externalUrl={sourceUrl}
          labels={{
            scroll: t("pdfScrollMode"),
            page: t("pdfPageMode"),
            openExternally: t("openExternally"),
            pageIndicator: t("pdfPageIndicator", {
              current: currentPage,
              total: pageCount ?? "-",
            }),
          }}
          mode={mode}
          onModeChange={setMode}
          totalPages={pageCount}
        >
          {annotationContext ? (
            <PdfAnnotationToolbar
              layers={annotationEditor}
              canRedo={annotationEditor.canRedo}
              canUndo={annotationEditor.canUndo}
              editingAvailable={annotationEditor.editingAvailable}
              failedCount={annotationEditor.failedCount}
              labels={annotationLabels}
              loadStatus={annotationEditor.loadStatus}
              onRedo={annotationEditor.redo}
              onRetry={annotationEditor.retry}
              onStyleChange={annotationEditor.setStyle}
              onToolChange={annotationEditor.setTool}
              onUndo={annotationEditor.undo}
              styles={annotationEditor.styles}
              tool={annotationEditor.tool}
              variant="embedded"
            />
          ) : null}
        </PdfToolbar>
      ) : null}

      {annotationContext && performanceNavigation ? (
        <details className="absolute right-2 top-2 z-30 max-w-[calc(100%-1rem)] rounded-lg border border-white/20 bg-slate-950/95 p-1 text-white shadow-xl">
          <summary className={`min-h-10 cursor-pointer rounded-md px-2 py-2 text-sm font-semibold ${annotationEditor.editingTarget === "shared" ? "bg-amber-100 text-amber-950" : ""}`}>
            {concertT("annotationTools")}
            {annotationEditor.editingTarget === "shared" ? (
              <span className="sr-only">
                {annotationsT("layers.editingShared")}
              </span>
            ) : null}
          </summary>
          <div className="mt-2">
            <PdfAnnotationToolbar
              layers={annotationEditor}
              canRedo={annotationEditor.canRedo}
              canUndo={annotationEditor.canUndo}
              editingAvailable={annotationEditor.editingAvailable}
              failedCount={annotationEditor.failedCount}
              labels={annotationLabels}
              loadStatus={annotationEditor.loadStatus}
              onRedo={annotationEditor.redo}
              onRetry={annotationEditor.retry}
              onStyleChange={annotationEditor.setStyle}
              onToolChange={annotationEditor.setTool}
              onUndo={annotationEditor.undo}
              styles={annotationEditor.styles}
              tool={annotationEditor.tool}
            />
          </div>
        </details>
      ) : null}

      <div className={performanceMode
        ? "min-h-0 flex-1 overflow-hidden bg-slate-900"
        : "overflow-hidden rounded-lg border border-slate-200 bg-slate-100"}
      >
        <div className={performanceMode
          ? "h-full w-full"
          : "mx-auto w-full px-2 py-3 sm:px-3"}
        >
          <div className={performanceMode ? "h-full" : undefined} ref={containerRef}>
            {containerWidth >= minRenderableWidth ? (
              <Document
                className={performanceMode ? "h-full" : undefined}
                error={recoverSource && !loadError
                  ? <PdfLoading />
                  : <PdfError externalUrl={sourceUrl} onRetry={recoverSource ? () => onSourceFailure(true) : undefined} />}
                file={sourceUrl}
                key={recoveredSource?.attempt ?? 0}
                loading={<PdfLoading />}
                onLoadError={() => onSourceFailure()}
                onLoadSuccess={(pdf) => {
                  const { numPages } = pdf;
                  setLoadError(false);
                  setPageCount(numPages);
                  setCurrentPage((page) => Math.min(page, numPages));
                  if (retainDownloadedPdf && !sourceUrl.startsWith("blob:")) {
                    retainDownloadedPdf(file.id, async (maxBytes) => {
                      // Wait for PDF.js's own download. Calling getData earlier
                      // would force the remainder of a range-loaded document.
                      const { length } = await pdf.getDownloadInfo();
                      if (length > maxBytes) return null;
                      return new Blob([new Uint8Array(await pdf.getData())], { type: "application/pdf" });
                    });
                  }
                }}
              >
                {loadError ? (
                  <PdfError externalUrl={sourceUrl} onRetry={recoverSource ? () => onSourceFailure(true) : undefined} />
                ) : mode === "scroll" ? (
                  <div
                    className={performanceMode ? "h-full" : "space-y-4"}
                    ref={verticalPagesRef}
                  >
                    {pageNumbers.map((pageNumber) => (
                      <PdfPage
                        active={Math.abs(pageNumber - currentPage) <= 1}
                        annotationAriaLabel={annotationContext
                          ? annotationsT("pageLabel", { page: pageNumber })
                          : undefined}
                        annotations={annotationsByPage.get(pageNumber) ?? emptyAnnotations}
                        annotationStyles={annotationContext
                          ? annotationEditor.styles
                          : undefined}
                        annotationEditingTarget={annotationEditor.editingTarget}
                        annotationTool={annotationEditor.tool}
                        borderless={performanceMode}
                        key={pageNumber}
                        maxHeight={performanceMode ? containerSize.height : undefined}
                        onAnnotationDelete={annotationContext
                          ? annotationEditor.deleteAnnotation
                          : undefined}
                        onStrokeComplete={annotationContext
                          ? annotationEditor.createStroke
                          : undefined}
                        onStrokeCancel={annotationContext
                          ? annotationEditor.cancelStroke
                          : undefined}
                        onStrokeStart={annotationContext
                          ? annotationEditor.beginStroke
                          : undefined}
                        onVisibilityChange={handleVisibilityChange}
                        pageNumber={pageNumber}
                        width={pageWidth}
                      />
                    ))}
                  </div>
                ) : (
                  <div
                    className={performanceMode
                      ? "flex h-full snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                      : "flex snap-x snap-mandatory overflow-x-auto"}
                    onScroll={handleHorizontalScroll}
                    ref={horizontalScrollerRef}
                  >
                    {pageNumbers.map((pageNumber) => (
                      <div
                        className={performanceMode
                          ? "flex h-full min-w-full snap-center items-center justify-center"
                          : "flex min-w-full snap-center justify-center"}
                        key={pageNumber}
                      >
                        <PdfPage
                          active={Math.abs(pageNumber - currentPage) <= 1}
                          annotationAriaLabel={annotationContext
                            ? annotationsT("pageLabel", { page: pageNumber })
                            : undefined}
                          annotations={annotationsByPage.get(pageNumber) ?? emptyAnnotations}
                          annotationStyles={annotationContext
                            ? annotationEditor.styles
                            : undefined}
                          annotationEditingTarget={annotationEditor.editingTarget}
                        annotationTool={annotationEditor.tool}
                          borderless={performanceMode}
                          maxHeight={performanceMode ? containerSize.height : undefined}
                          onAnnotationDelete={annotationContext
                            ? annotationEditor.deleteAnnotation
                            : undefined}
                          onStrokeComplete={annotationContext
                            ? annotationEditor.createStroke
                            : undefined}
                          onStrokeCancel={annotationContext
                            ? annotationEditor.cancelStroke
                            : undefined}
                          onStrokeStart={annotationContext
                            ? annotationEditor.beginStroke
                            : undefined}
                          pageNumber={pageNumber}
                          width={pageWidth}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </Document>
            ) : (
              <PdfLoading />
            )}
          </div>
        </div>
      </div>
      {performanceNavigation ? (
        <nav
          aria-label={concertT("pageNavigation")}
          className="grid min-h-14 shrink-0 grid-cols-[1fr_auto_1fr] items-center border-t border-white/15 bg-slate-950 px-2 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] text-white"
        >
          <button
            aria-label={currentPage > 1
              ? concertT("previousPage")
              : concertT("previousProgramItem")}
            className="min-h-12 rounded-lg px-4 text-2xl font-semibold hover:bg-white/10 disabled:opacity-35"
            disabled={!pageCount}
            onClick={turnPrevious}
            title={currentPage > 1
              ? concertT("previousPage")
              : concertT("previousProgramItem")}
            type="button"
          >
            <span aria-hidden="true">←</span>
          </button>
          <span
            aria-live="polite"
            className="min-w-20 text-center text-sm font-semibold tabular-nums"
          >
            {currentPage} / {pageCount ?? "-"}
          </span>
          <button
            aria-label={pageCount && currentPage < pageCount
              ? concertT("nextPage")
              : concertT("nextProgramItem")}
            className={`min-h-12 rounded-lg px-4 font-semibold hover:bg-white/10 disabled:opacity-35 ${
              pageCount && currentPage >= pageCount ? "text-base" : "text-2xl"
            }`}
            disabled={!pageCount}
            onClick={turnNext}
            title={pageCount && currentPage < pageCount
              ? concertT("nextPage")
              : concertT("nextProgramItem")}
            type="button"
          >
            {pageCount && currentPage >= pageCount ? (
              concertT("nextProgramItem")
            ) : (
              <span aria-hidden="true">→</span>
            )}
          </button>
        </nav>
      ) : null}
    </>
  );
}

const emptyAnnotations: readonly PdfAnnotation[] = [];

function isInteractiveTarget(target: EventTarget | null) {
  return target instanceof HTMLElement && Boolean(
    target.closest("input, textarea, select, button, a, [contenteditable='true']"),
  );
}

function PdfLoading() {
  const t = useTranslations("pieces");

  return (
    <div
      className="rounded-lg border border-dashed border-slate-300 px-4 py-8 text-center text-sm font-medium text-slate-600"
      role="status"
    >
      {t("pdfLoading")}
    </div>
  );
}

function PdfError({ externalUrl, onRetry }: { externalUrl: string; onRetry?: () => void }) {
  const offlineT = useTranslations("offline.assets");
  const t = useTranslations("pieces");

  return (
    <div
      className="space-y-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-5 text-sm text-amber-900"
      role="alert"
    >
      <p>{t("pdfInlineError")}</p>
      {onRetry ? <button className="min-h-11 px-3 underline" onClick={onRetry} type="button">{offlineT("retry")}</button> : null}
      <a
        className="inline-flex min-h-11 items-center rounded-lg border border-amber-200 bg-white px-3 font-semibold text-slate-800"
        href={externalUrl}
        rel="noreferrer"
        target="_blank"
      >
        {t("openExternally")}
      </a>
    </div>
  );
}

function useElementSize(ref: RefObject<HTMLElement | null>) {
  const [size, setSize] = useState({ height: 0, width: 0 });

  useEffect(() => {
    const element = ref.current;

    if (!element) {
      return;
    }

    const updateSize = () => {
      setSize((current) => {
        const next = {
          height: element.clientHeight,
          width: element.clientWidth,
        };
        return current.height === next.height && current.width === next.width
          ? current
          : next;
      });
    };
    const observer = new ResizeObserver(updateSize);
    const frame = window.requestAnimationFrame(updateSize);

    observer.observe(element);

    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [ref]);

  return size;
}
