"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import type { OpenSheetMusicDisplay } from "opensheetmusicdisplay";
import { readBoundedText } from "@/lib/bounded-text";
import { assertMusicXmlResourceBounds, MUSICXML_MAX_BYTES } from "@/lib/musicxml-playback/resource-limits";
import { useTranslations } from "next-intl";
import { MusicXmlZoomControl } from "@/components/MusicXmlZoomControl";
import {
  getOsmdDefaultFontFamily,
  getMusicXmlRenderScale,
  type MusicXmlZoomPercent,
} from "@/components/osmdOptions";

type MusicXmlViewerProps = {
  adaptiveHeight?: boolean;
  headerAction?: ReactNode;
  headingLevel?: "h2" | "h3";
  onRendered?: (osmd: OpenSheetMusicDisplay | null) => void;
  src: string;
  title?: string;
};

// The SVG cannot wrap its title. Suppress only duplicates of the heading on phones.
function showEmbeddedTitle(osmd: OpenSheetMusicDisplay, width: number, title?: string) {
  return width >= 480 || osmd.Sheet.TitleString !== title;
}

export function MusicXmlViewer({
  adaptiveHeight = false,
  headerAction,
  headingLevel = "h2",
  onRendered,
  src,
  title,
}: MusicXmlViewerProps) {
  const t = useTranslations("practice.exerciseViewer");
  const containerRef = useRef<HTMLDivElement | null>(null);
  const osmdRef = useRef<OpenSheetMusicDisplay | null>(null);
  const renderedZoomRef = useRef<MusicXmlZoomPercent | null>(null);
  const sectionRef = useRef<HTMLElement | null>(null);
  const zoomRef = useRef<MusicXmlZoomPercent>(100);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [message, setMessage] = useState(() => t("loadingInteractiveNotation"));
  const [scoreLayout, setScoreLayout] = useState<"bounded" | "natural">("natural");
  const [scoreMetrics, setScoreMetrics] = useState({
    measures: 0,
    pages: 0,
    renderedHeight: 0,
    systems: 0,
  });
  const [viewportMaxHeight, setViewportMaxHeight] = useState<number | null>(null);
  const [zoomPercent, setZoomPercent] = useState<MusicXmlZoomPercent>(100);
  const Heading = headingLevel;

  const updateScoreLayout = useCallback((osmd: OpenSheetMusicDisplay) => {
    const container = containerRef.current;
    if (!container) return;
    const maxHeight = adaptiveHeight ? scoreViewportMaxHeight() : null;
    const renderedHeight = container.scrollHeight;
    const pages = osmd.GraphicSheet.MusicPages;
    const nextMetrics = {
      measures: osmd.Sheet.SourceMeasures.length,
      pages: pages.length,
      renderedHeight,
      systems: pages.reduce((count, page) => count + page.MusicSystems.length, 0),
    };
    setViewportMaxHeight(maxHeight);
    setScoreMetrics(nextMetrics);
    setScoreLayout(
      maxHeight !== null && renderedHeight > maxHeight + 16
        ? "bounded"
        : "natural",
    );
  }, [adaptiveHeight]);

  useEffect(() => {
    zoomRef.current = zoomPercent;

    if (
      !osmdRef.current ||
      status !== "ready" ||
      renderedZoomRef.current === zoomPercent
    ) {
      return;
    }

    try {
      osmdRef.current.Zoom = getMusicXmlRenderScale(zoomPercent);
      const renderStarted = performance.now();
      osmdRef.current.render();
      if (sectionRef.current) {
        sectionRef.current.dataset.osmdLastRenderMs = String(
          performance.now() - renderStarted,
        );
      }
      renderedZoomRef.current = zoomPercent;
      updateScoreLayout(osmdRef.current);
      onRendered?.(osmdRef.current);
    } catch {
      queueMicrotask(() => {
        setStatus("error");
        setMessage(t("interactiveNotationError"));
      });
    }
  }, [onRendered, status, t, updateScoreLayout, zoomPercent]);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    async function renderMusicXml() {
      if (!containerRef.current) {
        return;
      }

      setStatus("loading");
      setMessage(t("loadingInteractiveNotation"));
      if (sectionRef.current) {
        delete sectionRef.current.dataset.osmdFirstRenderMs;
        delete sectionRef.current.dataset.osmdLastRenderMs;
      }
      setScoreLayout("natural");
      setScoreMetrics({ measures: 0, pages: 0, renderedHeight: 0, systems: 0 });
      setViewportMaxHeight(null);
      onRendered?.(null);
      osmdRef.current = null;
      renderedZoomRef.current = null;
      containerRef.current.innerHTML = "";

      try {
        const [{ CursorType, OpenSheetMusicDisplay }, response] = await Promise.all([
          import("opensheetmusicdisplay"),
          fetch(src, { cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]) }),
        ]);

        if (!response.ok) {
          throw new Error("MusicXML file could not be loaded.");
        }

        const sourceXml = await readBoundedText(response, MUSICXML_MAX_BYTES);
        assertMusicXmlResourceBounds(sourceXml, true);

        if (cancelled || !containerRef.current) {
          return;
        }

        const osmd = new OpenSheetMusicDisplay(containerRef.current, {
          backend: "svg",
          autoResize: false,
          drawTitle: true,
          drawMeasureNumbersOnlyAtSystemStart: true,
          defaultFontFamily: getOsmdDefaultFontFamily(),
          followCursor: false,
          cursorsOptions: [{
            alpha: 0.38,
            color: "#0f766e",
            follow: true,
            type: CursorType.ThinLeft,
          }],
        });
        await osmd.load(sourceXml, title);
        if (osmd.Sheet.SourceMeasures.length > 256) throw new Error("musicxml_resource_limit");

        if (cancelled) {
          return;
        }

        osmd.EngravingRules.RenderTitle = showEmbeddedTitle(osmd, containerRef.current.clientWidth, title);
        osmd.Zoom = getMusicXmlRenderScale(zoomRef.current);
        const renderStarted = performance.now();
        osmd.render();
        const renderMilliseconds = performance.now() - renderStarted;
        if (sectionRef.current) {
          sectionRef.current.dataset.osmdFirstRenderMs = String(renderMilliseconds);
          sectionRef.current.dataset.osmdLastRenderMs = String(renderMilliseconds);
        }
        renderedZoomRef.current = zoomRef.current;
        osmdRef.current = osmd;
        updateScoreLayout(osmd);
        onRendered?.(osmd);
        setStatus("ready");
        setMessage(t("interactiveNotationLoaded"));
      } catch {
        if (!cancelled) {
          setStatus("error");
          setMessage(
            navigator.onLine
              ? t("interactiveNotationError")
              : t("interactiveNotationOfflineUnavailable"),
          );
        }
      }
    }

    void renderMusicXml();

    return () => {
      cancelled = true;
      controller.abort();
      onRendered?.(null);
      osmdRef.current?.cursor.hide();
      osmdRef.current?.clear();
      osmdRef.current = null;
      renderedZoomRef.current = null;
    };
  }, [onRendered, src, t, title, updateScoreLayout]);

  useEffect(() => {
    const container = containerRef.current;
    const osmd = osmdRef.current;
    if (!container || !osmd || status !== "ready") return;

    let frame: number | null = null;
    let lastWidth = container.getBoundingClientRect().width;
    const observer = new ResizeObserver(([entry]) => {
      const width = entry.contentRect.width;
      if (width <= 0 || Math.abs(width - lastWidth) < 0.5) return;
      lastWidth = width;
      if (frame !== null) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = null;
        if (osmdRef.current !== osmd) return;
        try {
          const renderStarted = performance.now();
          osmd.EngravingRules.RenderTitle = showEmbeddedTitle(osmd, container.clientWidth, title);
          osmd.renderAndScrollBack();
          if (sectionRef.current) {
            sectionRef.current.dataset.osmdLastRenderMs = String(
              performance.now() - renderStarted,
            );
          }
          renderedZoomRef.current = zoomRef.current;
          updateScoreLayout(osmd);
          onRendered?.(osmd);
        } catch {
          setStatus("error");
          setMessage(t("interactiveNotationError"));
        }
      });
    });
    observer.observe(container);
    return () => {
      observer.disconnect();
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, [onRendered, status, t, title, updateScoreLayout]);

  useEffect(() => {
    if (!adaptiveHeight || status !== "ready") return;
    const handleViewportResize = () => {
      if (osmdRef.current) updateScoreLayout(osmdRef.current);
    };
    window.addEventListener("resize", handleViewportResize);
    return () => window.removeEventListener("resize", handleViewportResize);
  }, [adaptiveHeight, status, updateScoreLayout]);

  const viewportStyle = scoreLayout === "bounded" && viewportMaxHeight !== null
    ? ({ maxHeight: viewportMaxHeight } satisfies CSSProperties)
    : undefined;

  return (
    <section
      className="space-y-3 rounded-lg border border-slate-200 bg-white p-4 shadow-sm"
      data-musicxml-render-status={status}
      data-score-layout={scoreLayout}
      data-score-measures={scoreMetrics.measures}
      data-score-pages={scoreMetrics.pages}
      data-score-rendered-height={Math.round(scoreMetrics.renderedHeight)}
      data-score-systems={scoreMetrics.systems}
      ref={sectionRef}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Heading className="text-xl font-semibold text-slate-950 [overflow-wrap:anywhere]">
            {title ?? t("interactiveNotationTitle")}
          </Heading>
          <p
            className={`mt-1 text-sm ${
              status === "error" ? "text-amber-800" : "text-slate-600"
            }`}
          >
            {message}
          </p>
        </div>
        {headerAction}
      </div>
      <MusicXmlZoomControl value={zoomPercent} onChange={setZoomPercent} />
      <div
        aria-label={title ?? t("interactiveNotationTitle")}
        className={`rounded-lg border border-slate-100 bg-[#e0e1dd] p-2 text-[#0d1b2a] ${
          status === "loading" ? "min-h-64" : ""
        } ${
          scoreLayout === "bounded"
            ? "touch-pan-y overflow-auto overscroll-contain"
            : "overflow-x-auto"
        }`}
        data-score-viewport
        ref={containerRef}
        role="region"
        style={viewportStyle}
        tabIndex={0}
      />
    </section>
  );
}

function scoreViewportMaxHeight() {
  const compact = window.matchMedia("(max-width: 639px)").matches;
  const ratio = compact ? 0.42 : 0.48;
  return Math.max(288, Math.min(704, Math.round(window.innerHeight * ratio)));
}
