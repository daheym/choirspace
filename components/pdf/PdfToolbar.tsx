"use client";

import type { ReactNode } from "react";

type PdfViewMode = "scroll" | "page";

type PdfToolbarProps = {
  children?: ReactNode;
  currentPage: number;
  totalPages: number | null;
  mode: PdfViewMode;
  labels: {
    scroll: string;
    page: string;
    openExternally: string;
    pageIndicator: string;
  };
  externalUrl: string;
  onModeChange: (mode: PdfViewMode) => void;
};

export function PdfToolbar({
  children,
  currentPage,
  externalUrl,
  labels,
  mode,
  onModeChange,
  totalPages,
}: PdfToolbarProps) {
  return (
    <div
      className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-xl border border-slate-200 bg-gradient-to-br from-white via-white to-slate-50/80 p-2 text-sm shadow-sm min-[720px]:grid-cols-[auto_minmax(0,1fr)_auto] min-[720px]:gap-0"
      data-testid="pdf-toolbar"
    >
      <div className="flex min-w-0 items-center gap-2 min-[720px]:pr-2">
        <div
          aria-label={labels.pageIndicator}
          className="min-w-9 whitespace-nowrap px-1 font-semibold tabular-nums text-slate-700"
        >
          {currentPage} / {totalPages ?? "-"}
        </div>
        <div
          aria-label={`${labels.scroll} / ${labels.page}`}
          className="inline-flex rounded-lg border border-slate-200 bg-slate-100/80 p-1 shadow-inner"
          role="group"
        >
          <button
            aria-pressed={mode === "scroll"}
            className={`min-h-10 rounded-md px-2.5 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 min-[480px]:px-3 ${
              mode === "scroll"
                ? "bg-teal-700 text-white shadow-sm"
                : "text-slate-700 hover:bg-white"
            }`}
            onClick={() => onModeChange("scroll")}
            type="button"
          >
            {labels.scroll}
          </button>
          <button
            aria-pressed={mode === "page"}
            className={`min-h-10 rounded-md px-2.5 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 min-[480px]:px-3 ${
              mode === "page"
                ? "bg-teal-700 text-white shadow-sm"
                : "text-slate-700 hover:bg-white"
            }`}
            onClick={() => onModeChange("page")}
            type="button"
          >
            {labels.page}
          </button>
        </div>
      </div>

      {children ? (
        <div className="col-span-2 row-start-2 min-w-0 border-t border-slate-200 pt-2 min-[720px]:col-span-1 min-[720px]:col-start-2 min-[720px]:row-start-1 min-[720px]:border-l min-[720px]:border-t-0 min-[720px]:px-2 min-[720px]:pt-0">
          {children}
        </div>
      ) : (
        <div className="hidden min-[720px]:block" />
      )}

      <div className="col-start-2 row-start-1 justify-self-end min-[720px]:col-start-3 min-[720px]:border-l min-[720px]:border-slate-200 min-[720px]:pl-2">
        <a
          aria-label={labels.openExternally}
          className="inline-flex size-11 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 shadow-sm transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-slate-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
          href={externalUrl}
          rel="noreferrer"
          target="_blank"
          title={labels.openExternally}
        >
          <ExternalLinkIcon />
          <span className="sr-only">{labels.openExternally}</span>
        </a>
      </div>
    </div>
  );
}

function ExternalLinkIcon() {
  return (
    <svg
      aria-hidden="true"
      className="size-5"
      fill="none"
      viewBox="0 0 24 24"
    >
      <path
        d="M14 5h5v5m0-5-8 8M19 13v5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.8"
      />
    </svg>
  );
}

export type { PdfViewMode };
