"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import {
  pdfAnnotationPalette,
  type PdfAnnotationLayerType,
  type PdfAnnotationStyle,
  type PdfAnnotationType,
} from "@/lib/pdf-annotations/model";
import type { usePdfAnnotationEditor, PdfAnnotationTool } from "@/components/pdf/usePdfAnnotationEditor";

export type PdfAnnotationToolbarLabels = Readonly<{
  annotationTools: string;
  color: string;
  colorNames: Readonly<Record<string, string>>;
  erase: string;
  highlight: string;
  loadFailed: string;
  loading: string;
  navigate: string;
  offlineReadOnly: string;
  pen: string;
  redo: string;
  retry: string;
  saveFailed: string;
  undo: string;
  width: string;
  widthNames: readonly string[];
}>;

export function PdfAnnotationToolbar({
  layers,
  canRedo,
  canUndo,
  editingAvailable,
  failedCount,
  labels,
  loadStatus,
  onRedo,
  onRetry,
  onStyleChange,
  onToolChange,
  onUndo,
  styles,
  tool,
  variant = "standalone",
}: Readonly<{
  layers: ReturnType<typeof usePdfAnnotationEditor>;
  canRedo: boolean;
  canUndo: boolean;
  editingAvailable: boolean;
  failedCount: number;
  labels: PdfAnnotationToolbarLabels;
  loadStatus: "loading" | "ready" | "read_only" | "load_failed";
  onRedo: () => void;
  onRetry: () => void;
  onStyleChange: (type: PdfAnnotationType, style: PdfAnnotationStyle) => void;
  onToolChange: (tool: PdfAnnotationTool) => void;
  onUndo: () => void;
  styles: Readonly<Record<PdfAnnotationType, PdfAnnotationStyle>>;
  tool: PdfAnnotationTool;
  variant?: "embedded" | "standalone";
}>) {
  const t = useTranslations("pdfAnnotations.layers");
  const activeDrawingType = tool === "pen" || tool === "highlight" ? tool : null;

  return (
    <div data-editing-layer={layers.editingTarget} className={`${layers.editingTarget === "shared" ? "rounded-lg ring-2 ring-amber-400 bg-amber-50 p-1 " : ""}${variant === "embedded"
      ? "min-w-0 space-y-2"
      : "space-y-2 rounded-lg border border-slate-200 bg-white px-2 py-2 shadow-sm"}`}
    >
      <div
        aria-label={labels.annotationTools}
        className="flex flex-wrap items-center justify-center gap-1.5 px-0.5 pb-0.5 min-[720px]:flex-nowrap min-[720px]:justify-start"
        role="toolbar"
      >
        <LayersControl layers={layers} />
        {layers.editingTarget === "shared" ? <span className="sr-only">{t("editingShared")}</span> : null}
        <div className="flex shrink-0 items-center gap-1.5">
          <ToolButton
            active={tool === "navigate"}
            disabled={false}
            icon={<HandIcon />}
            label={labels.navigate}
            onClick={() => onToolChange("navigate")}
          />
          <ToolButton
            active={tool === "pen"}
            disabled={!editingAvailable}
            icon={<PenIcon />}
            label={labels.pen}
            onClick={() => onToolChange("pen")}
          />
          <ToolButton
            active={tool === "highlight"}
            disabled={!editingAvailable}
            icon={<HighlightIcon />}
            label={labels.highlight}
            onClick={() => onToolChange("highlight")}
          />
          <ToolButton
            active={tool === "erase"}
            disabled={!editingAvailable}
            icon={<TrashIcon />}
            label={labels.erase}
            onClick={() => onToolChange("erase")}
          />
        </div>
        <span aria-hidden="true" className="hidden h-7 w-px shrink-0 bg-slate-200 min-[720px]:block" />
        <div className="flex shrink-0 items-center gap-1.5">
          <ToolButton
            active={false}
            disabled={!canUndo}
            icon={<UndoIcon />}
            label={labels.undo}
            onClick={onUndo}
          />
          <ToolButton
            active={false}
            disabled={!canRedo}
            icon={<RedoIcon />}
            label={labels.redo}
            onClick={onRedo}
          />
        </div>

        {activeDrawingType ? (
          <StyleControls
            layerType={layers.editingTarget}
            labels={labels}
            onChange={(style) => onStyleChange(activeDrawingType, style)}
            style={styles[activeDrawingType]}
            type={activeDrawingType}
          />
        ) : null}
      </div>

      {layers.sharedNotice && layers.editingTarget === "shared" ? <p className="text-xs text-amber-950" role="status">{t("firstSharedEdit")}</p> : null}
      {loadStatus === "loading" ? (
        <p className="text-xs text-slate-600" role="status">{labels.loading}</p>
      ) : loadStatus === "read_only" ? (
        <p className="text-xs text-slate-600" role="status">{labels.offlineReadOnly}</p>
      ) : loadStatus === "load_failed" ? (
        <p className="text-xs text-amber-800" role="status">{labels.loadFailed}</p>
      ) : failedCount > 0 ? (
        <div className="flex items-center justify-between gap-2" role="alert">
          <p className="text-xs text-red-700">{labels.saveFailed}</p>
          <button
            className="min-h-9 rounded-md border border-red-200 bg-white px-3 text-xs font-semibold text-red-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
            onClick={onRetry}
            type="button"
          >
            {labels.retry}
          </button>
        </div>
      ) : null}
    </div>
  );
}

function ToolButton({
  active,
  disabled,
  icon,
  label,
  onClick,
}: Readonly<{
  active: boolean;
  disabled: boolean;
  icon?: ReactNode;
  label: string;
  onClick: () => void;
}>) {
  return (
    <button
      aria-label={label}
      aria-pressed={active}
      className={`inline-flex min-h-10 shrink-0 items-center justify-center rounded-lg border text-sm font-semibold shadow-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 disabled:cursor-not-allowed disabled:opacity-45 ${
        icon ? "min-w-10 px-2" : "px-3"
      } ${
        active
          ? "border-teal-700 bg-teal-700 text-white ring-1 ring-teal-700/20"
          : "border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 hover:bg-white"
      }`}
      disabled={disabled}
      onClick={onClick}
      title={label}
      type="button"
    >
      {icon ?? label}
    </button>
  );
}

function TrashIcon() {
  return (
    <svg
      aria-hidden="true"
      className="size-5"
      fill="none"
      viewBox="0 0 24 24"
    >
      <path
        d="M3 6h18M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M5 6l1 14a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1l1-14M10 10v7m4-7v7"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.8"
      />
    </svg>
  );
}

function HandIcon() {
  return (
    <svg
      aria-hidden="true"
      className="size-5"
      fill="none"
      viewBox="0 0 24 24"
    >
      <path
        d="M18 11V6a2 2 0 0 0-4 0v5m0-1V4a2 2 0 0 0-4 0v6m0 .5V6a2 2 0 0 0-4 0v8m12-6a2 2 0 0 1 4 0v5a8 8 0 0 1-8 8h-1.5a8 8 0 0 1-5.7-2.4l-3.4-3.5a2 2 0 0 1 2.8-2.8L8 14"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.8"
      />
    </svg>
  );
}

function PenIcon() {
  return (
    <svg
      aria-hidden="true"
      className="size-5"
      fill="none"
      viewBox="0 0 24 24"
    >
      <path
        d="m14.7 5.3 4 4M5 19l2.2-5.2L15.8 5.2a1.8 1.8 0 0 1 2.5 0l.5.5a1.8 1.8 0 0 1 0 2.5l-8.6 8.6L5 19Zm2.2-5.2 2.7 2.7"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.8"
      />
    </svg>
  );
}

function HighlightIcon() {
  return (
    <svg
      aria-hidden="true"
      className="size-5"
      fill="none"
      viewBox="0 0 24 24"
    >
      <path
        d="m14.5 4.5 5 5-8.2 8.2H6.5v-4.8l8-8.4Z"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.8"
      />
      <path
        d="M4 20h16M8.8 12.5l5 5"
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth="1.8"
      />
    </svg>
  );
}

function UndoIcon() {
  return (
    <svg
      aria-hidden="true"
      className="size-5"
      fill="none"
      viewBox="0 0 24 24"
    >
      <path
        d="M3 12a9 9 0 1 0 3-6.7L3 8m0-5v5h5"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.8"
      />
    </svg>
  );
}

function RedoIcon() {
  return (
    <svg
      aria-hidden="true"
      className="size-5"
      fill="none"
      viewBox="0 0 24 24"
    >
      <path
        d="M21 12a9 9 0 1 1-3-6.7L21 8m0-5v5h-5"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.8"
      />
    </svg>
  );
}

function StyleControls({
  layerType,
  labels,
  onChange,
  style,
  type,
}: Readonly<{
  layerType: PdfAnnotationLayerType;
  labels: PdfAnnotationToolbarLabels;
  onChange: (style: PdfAnnotationStyle) => void;
  style: PdfAnnotationStyle;
  type: PdfAnnotationType;
}>) {
  const options = pdfAnnotationPalette(type, layerType);
  const selectedWidthIndex = Math.max(
    0,
    options.widths.findIndex((width) => width === style.width),
  );
  const previewHeight = type === "highlight"
    ? 4 + selectedWidthIndex * 3
    : 2 + selectedWidthIndex * 2;

  return (
    <div className="flex shrink-0 items-center gap-1.5">
      <label
        className="relative inline-flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white shadow-sm transition-colors hover:border-slate-300 hover:bg-slate-50 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-teal-700"
        title={labels.color}
      >
        <span
          aria-hidden="true"
          className="size-5 rounded-full border border-slate-400/70 shadow-inner"
          data-testid="annotation-color-swatch"
          style={{ backgroundColor: style.color }}
        />
        <select
          aria-label={labels.color}
          className="absolute inset-0 size-full cursor-pointer opacity-0"
          onChange={(event) => onChange({ ...style, color: event.target.value })}
          title={labels.color}
          value={style.color}
        >
          {options.colors.map((color) => (
            <option key={color} value={color}>{labels.colorNames[color]}</option>
          ))}
        </select>
      </label>
      <label
        className="relative inline-flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white shadow-sm transition-colors hover:border-slate-300 hover:bg-slate-50 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-teal-700"
        title={labels.width}
      >
        <span
          aria-hidden="true"
          className="block w-6 rounded-full"
          data-testid="annotation-width-preview"
          style={{
            backgroundColor: style.color,
            height: previewHeight,
            opacity: style.opacity,
          }}
        />
        <select
          aria-label={labels.width}
          className="absolute inset-0 size-full cursor-pointer opacity-0"
          onChange={(event) => onChange({ ...style, width: Number(event.target.value) })}
          title={labels.width}
          value={style.width}
        >
          {options.widths.map((width, index) => (
            <option key={width} value={width}>{labels.widthNames[index]}</option>
          ))}
        </select>
      </label>
    </div>
  );
}

function LayersControl({ layers }: Readonly<{ layers: ReturnType<typeof usePdfAnnotationEditor> }>) {
  const t = useTranslations("pdfAnnotations.layers");
  const [open, setOpen] = useState(false);
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  return (
    <div className="relative shrink-0" onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }} onKeyDown={(event) => {
      if (event.key === "Escape") { setOpen(false); button.current?.focus(); }
    }}>
      <button ref={button} type="button" aria-label={t("label")} title={t("label")}
        aria-expanded={open} aria-controls={id}
        className="flex size-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
        onClick={() => setOpen((value) => !value)}>
        <svg aria-hidden="true" className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"><path d="m12 3 10 5-10 5L2 8l10-5Z M2 12l10 5 10-5 M2 16l10 5 10-5" /></svg>
      </button>
      {open ? <div id={id} className="absolute left-0 top-12 z-30 w-60 max-w-[calc(100vw-2rem)] space-y-3 rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-900 shadow-lg">
        <fieldset className="space-y-2">
          <legend className="mb-2 font-semibold">{t("visible")}</legend>
          {(["personal", "shared"] as const).map((target) => <label key={target} className="flex min-h-9 items-center gap-2">
            <input type="checkbox" checked={layers.visibility[target]}
              onChange={(event) => layers.setVisibility((current) => ({ ...current, [target]: event.target.checked }))} />
            {t(target)}
          </label>)}
          {!layers.hasShared ? <p className="text-xs text-slate-500">{t("emptyShared")}</p> : null}
        </fieldset>
        {layers.canEditShared ? <fieldset className="space-y-2 border-t border-slate-100 pt-2">
          <legend className="font-semibold">{t("editing")}</legend>
          {(["personal", "shared"] as const).map((target) => <label key={target} className="flex min-h-9 items-center gap-2 has-disabled:opacity-50">
            <input type="radio" name={id} value={target} checked={layers.editingTarget === target}
              disabled={target === "shared" && !layers.sharedEditingAvailable}
              onChange={() => layers.setEditingTarget(target)} />
            {t(target)}
          </label>)}
          {!layers.sharedEditingAvailable ? <p className="text-xs text-slate-600">{t("connectionRequired")}</p> : null}
        </fieldset> : null}
      </div> : null}
    </div>
  );
}
