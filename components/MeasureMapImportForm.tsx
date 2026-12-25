"use client";

import { useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  measureMapSpreadsheetRowsToCsv,
  parseMeasureMapCsv,
  resolveMeasureRangeToLoop,
  type MeasureMapEntry,
  type ParsedMeasureMapCsv,
  type ParsedMeasureMapEntry,
} from "@/lib/measure-maps";
import { PracticeAudioPlayer } from "@/components/PracticeAudioPlayer";
import { MobileDisclosure } from "@/components/admin/MobileDisclosure";
import { T } from "@/components/T";

type AudioFileOption = {
  id: string;
  title: string;
  signedUrl: string | null;
};

type ExistingMap = {
  id: string;
  audio_file_id: string;
  entry_count: number;
  has_review_items: boolean;
  is_active: boolean;
  loop_end_trim_ms: number;
  reference_bpm: number | null;
  playback_order_string: string | null;
  imported_at: string;
};

type ImportResponse = {
  success: boolean;
  mapIds?: string[];
  errors?: string[];
  summary?: {
    audioFileCount: number;
    entryCount: number;
    reviewCount: number;
    warningCount: number;
    warnings: string[];
    errors: string[];
  };
};

const inputClass =
  "mt-2 min-h-12 w-full rounded-lg border border-slate-300 bg-white px-4 text-base outline-none focus:border-slate-500";

export function MeasureMapImportForm({
  apiBasePath,
  pieceId,
  pieceTitle,
  audioFiles,
  existingMaps,
}: {
  apiBasePath: string;
  pieceId: string;
  pieceTitle: string;
  audioFiles: AudioFileOption[];
  existingMaps: ExistingMap[];
}) {
  const router = useRouter();
  const t = useTranslations("admin.measureMap");
  const [audioFileId, setAudioFileId] = useState(audioFiles[0]?.id ?? "");
  const [csvText, setCsvText] = useState("");
  const [preview, setPreview] = useState<ParsedMeasureMapCsv | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [allowExportTypeOverride, setAllowExportTypeOverride] = useState(false);
  const [showExportTypeConfirmation, setShowExportTypeConfirmation] =
    useState(false);
  const [applyToAllAudioFiles, setApplyToAllAudioFiles] = useState(true);
  const [noteperformerPlayback, setNoteperformerPlayback] = useState(true);
  const [loopEndTrimMs, setLoopEndTrimMs] = useState("100");
  const [referenceBpm, setReferenceBpm] = useState("");
  const [fileReadError, setFileReadError] = useState<string | null>(null);
  const [result, setResult] = useState<ImportResponse | null>(null);
  const selectedAudioFile = audioFiles.find((file) => file.id === audioFileId);
  const suggestedTrimMs = suggestedTrimForBpm(referenceBpm);
  const previewLoopEndTrimMs = loopEndTrimMsForPlayback(loopEndTrimMs);

  function updateCsvText(value: string) {
    setCsvText(value);
    setPreview(null);
    setResult(null);
    setFileReadError(null);
    setAllowExportTypeOverride(false);
    setShowExportTypeConfirmation(false);
  }

  async function readMeasureMapFile(file: File | undefined) {
    if (!file) {
      return;
    }

    try {
      if (file.name.toLowerCase().endsWith(".xlsx")) {
        const { readSheet } = await import("read-excel-file/browser");
        const rows = await readSheet(file);
        updateCsvText(measureMapSpreadsheetRowsToCsv(rows));
      } else {
        updateCsvText(await file.text());
      }
    } catch {
      setFileReadError(t("fileReadFailed"));
      setPreview(null);
      setResult(null);
    }
  }

  function previewImport() {
    const parsed = parseMeasureMapCsv(csvText, {
      allowUnexpectedExportType: false,
      timestampOffsetSeconds: noteperformerPlayback ? 1 : 0,
    });
    setPreview(parsed);
    setAllowExportTypeOverride(false);
    setShowExportTypeConfirmation(parsed.metadata.exportTypeIssue !== null);
    if (parsed.metadata.format === "minimal") {
      setNoteperformerPlayback(false);
    }
    setResult(null);
  }

  function continueWithUnexpectedExportType() {
    const parsed = parseMeasureMapCsv(csvText, {
      allowUnexpectedExportType: true,
      timestampOffsetSeconds: noteperformerPlayback ? 1 : 0,
    });
    setPreview(parsed);
    setAllowExportTypeOverride(true);
    setShowExportTypeConfirmation(false);
    setResult(null);
  }

  async function importMap() {
    const parsed = parseMeasureMapCsv(csvText, {
      allowUnexpectedExportType: allowExportTypeOverride,
      timestampOffsetSeconds: noteperformerPlayback ? 1 : 0,
    });
    setPreview(parsed);
    if (parsed.metadata.format === "minimal") {
      setNoteperformerPlayback(false);
    }
    setResult(null);
    if (!audioFileId || parsed.errors.length > 0) {
      return;
    }

    setIsImporting(true);
    try {
      const response = await fetch(`${apiBasePath}/pieces/${pieceId}/measure-map/import`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          audioFileId,
          csvText,
          allowExportTypeOverride,
          applyToAllAudioFiles,
          noteperformerPlayback,
          loopEndTrimMs: loopEndTrimMsForSave(loopEndTrimMs),
          referenceBpm: referenceBpmForSave(referenceBpm),
        }),
      });
      const nextResult = (await response.json()) as ImportResponse;
      setResult(nextResult);
      if (nextResult.success) {
        router.refresh();
      }
    } catch {
      setResult({
        success: false,
        errors: [t("importRequestFailed")],
      });
    } finally {
      setIsImporting(false);
    }
  }

  return (
    <div className="space-y-6">
      <section className="space-y-4 rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
        <div>
          <h2 className="text-xl font-semibold text-slate-950"><T id="admin.measureMap.importCsv" /></h2>
          <p className="mt-1 text-sm leading-6 text-slate-600">
            <T id="admin.measureMap.importPrivacyDescription" />
          </p>
        </div>
        <MobileDisclosure label={t("supportedFormatsTitle")}>
          <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
            <p className="hidden font-semibold text-slate-900 sm:block">{t("supportedFormatsTitle")}</p>
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              <section className="space-y-2 rounded-md border border-slate-200 bg-white p-3">
                <h3 className="font-semibold text-slate-900">
                  <T id="admin.measureMap.pluginFormat" />
                </h3>
                <p><T id="admin.measureMap.pluginFormatDescription" /></p>
              </section>
              <section className="space-y-2 rounded-md border border-slate-200 bg-white p-3">
                <h3 className="font-semibold text-slate-900">
                  <T id="admin.measureMap.minimalFormatTitle" />
                </h3>
                <p><T id="admin.measureMap.minimalFormatDescription" /></p>
                <pre className="overflow-x-auto rounded-md bg-slate-900 p-3 text-xs text-slate-50">
                  {t("minimalFormatExample")}
                </pre>
                <p className="font-medium text-amber-900">
                  <T id="admin.measureMap.minimalFormatPrecisionHelp" />
                </p>
                <p><T id="admin.measureMap.minimalFormatEndHelp" /></p>
              </section>
            </div>
            <p><T id="admin.measureMap.formatAutoDetectionHelp" /></p>
          </div>
        </MobileDisclosure>
        {audioFiles.length > 0 ? (
          <>
            <fieldset className="space-y-2">
              <legend className="text-sm font-semibold text-slate-800"><T id="admin.measureMap.applyMapTo" /></legend>
              <label className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
                <input
                  checked={applyToAllAudioFiles}
                  className="mt-0.5 h-5 w-5 shrink-0 accent-teal-700"
                  name="map_scope"
                  onChange={() => {
                    setApplyToAllAudioFiles(true);
                    setResult(null);
                  }}
                  type="radio"
                />
                <span>
                  <span className="block font-semibold text-slate-900">
                    {t("allAudio")}
                  </span>
                  {t("allAudioHelp")}
                </span>
              </label>
              <label className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
                <input
                  checked={!applyToAllAudioFiles}
                  className="mt-0.5 h-5 w-5 shrink-0 accent-teal-700"
                  name="map_scope"
                  onChange={() => {
                    setApplyToAllAudioFiles(false);
                    setResult(null);
                  }}
                  type="radio"
                />
                <span>
                  <span className="block font-semibold text-slate-900">
                    {t("oneAudio")}
                  </span>
                  {t("oneAudioHelp")}
                </span>
              </label>
            </fieldset>
            <label className="block">
              <span className="text-sm font-semibold text-slate-800">
                {applyToAllAudioFiles ? <T id="admin.measureMap.previewAudioFile" /> : <T id="practice.loopMapping.audioFile" />}
              </span>
              <select
                className={inputClass}
                onChange={(event) => {
                  setAudioFileId(event.target.value);
                  setResult(null);
                }}
                value={audioFileId}
              >
                {audioFiles.map((file) => (
                  <option key={file.id} value={file.id}>
                    {file.title}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
              <input
                checked={noteperformerPlayback}
                className="mt-0.5 h-5 w-5 shrink-0 accent-teal-700"
                onChange={(event) => {
                  setNoteperformerPlayback(event.target.checked);
                  setPreview(null);
                  setResult(null);
                }}
                type="checkbox"
              />
              <T id="admin.measureMap.noteperformerDescription" />
            </label>
            <AdvancedLoopOptions
              description={applyToAllAudioFiles ? t("trimAll") : t("trimOne")}
              loopEndTrimMs={loopEndTrimMs}
              onLoopEndTrimMsChange={setLoopEndTrimMs}
              onReferenceBpmChange={setReferenceBpm}
              onUseSuggestion={() => {
                if (suggestedTrimMs !== null) {
                  setLoopEndTrimMs(String(suggestedTrimMs));
                }
              }}
              referenceBpm={referenceBpm}
              suggestedTrimMs={suggestedTrimMs}
            />
            <label className="block">
              <span className="text-sm font-semibold text-slate-800"><T id="admin.measureMap.uploadCsvFile" /></span>
              <input
                accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-4 py-3 text-base file:mr-4 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:font-semibold"
                onChange={(event) => void readMeasureMapFile(event.target.files?.[0])}
                type="file"
              />
            </label>
            {fileReadError ? (
              <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-900">
                {fileReadError}
              </p>
            ) : null}
            <label className="block">
              <span className="text-sm font-semibold text-slate-800"><T id="admin.measureMap.orPasteCsvText" /></span>
              <textarea
                className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-4 py-3 font-mono text-sm outline-none focus:border-slate-500"
                onChange={(event) => updateCsvText(event.target.value)}
                placeholder={t("csvPlaceholder")}
                rows={10}
                value={csvText}
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <button
                className="min-h-12 rounded-lg border border-slate-300 bg-white px-5 py-3 font-semibold text-slate-800 disabled:opacity-50"
                disabled={!csvText.trim()}
                onClick={previewImport}
                type="button"
              >
                <T id="admin.measureMap.previewImportButton" />
              </button>
              <button
                className="min-h-12 rounded-lg bg-teal-700 px-5 py-3 font-semibold text-white disabled:opacity-50"
                disabled={!preview || preview.errors.length > 0 || isImporting}
                onClick={() => void importMap()}
                type="button"
              >
                {isImporting ? <T id="admin.measureMap.importing" /> : <T id="admin.measureMap.importMap" />}
              </button>
            </div>
          </>
        ) : (
          <p className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <T id="admin.measureMap.uploadAudioBeforeImport" />
          </p>
        )}
      </section>

      {preview ? (
        <PreviewPanel
          audioTitle={selectedAudioFile?.title ?? t("noAudioFileSelected")}
          audioUrl={selectedAudioFile?.signedUrl ?? null}
          loopEndTrimMs={previewLoopEndTrimMs}
          importTarget={
            applyToAllAudioFiles
              ? t("allAudioFilesForPiece", { count: audioFiles.length })
              : selectedAudioFile?.title ?? t("noAudioFileSelected")
          }
          pieceTitle={pieceTitle}
          preview={preview}
          noteperformerPlayback={noteperformerPlayback}
        />
      ) : null}

      {result ? <ImportResult result={result} /> : null}

      <ExistingMaps apiBasePath={apiBasePath} audioFiles={audioFiles} maps={existingMaps} pieceId={pieceId} />

      {showExportTypeConfirmation && preview?.metadata.exportTypeIssue ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <section
            aria-describedby="export-type-confirmation-description"
            aria-labelledby="export-type-confirmation-title"
            aria-modal="true"
            className="w-full max-w-lg space-y-4 rounded-xl bg-white p-6 shadow-2xl"
            role="alertdialog"
          >
            <h2
              className="text-xl font-semibold text-slate-950"
              id="export-type-confirmation-title"
            >
              <T id="admin.measureMap.exportTypeConfirmationTitle" />
            </h2>
            <div
              className="space-y-3 text-sm leading-6 text-slate-700"
              id="export-type-confirmation-description"
            >
              <p>
                {preview.metadata.exportTypeIssue === "missing"
                  ? t("missingExportTypeConfirmation")
                  : t("unexpectedExportTypeConfirmation", {
                      value: preview.metadata.exportType ?? t("missing"),
                    })}
              </p>
              <p><T id="admin.measureMap.exportTypeConfirmationSafety" /></p>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                className="min-h-12 rounded-lg border border-slate-300 bg-white px-5 py-3 font-semibold text-slate-800"
                onClick={() => setShowExportTypeConfirmation(false)}
                type="button"
              >
                <T id="admin.measureMap.cancelUnexpectedExportType" />
              </button>
              <button
                className="min-h-12 rounded-lg bg-amber-700 px-5 py-3 font-semibold text-white"
                onClick={continueWithUnexpectedExportType}
                type="button"
              >
                <T id="admin.measureMap.continueUnexpectedExportType" />
              </button>
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
}

function PreviewPanel({
  audioTitle,
  audioUrl,
  importTarget,
  loopEndTrimMs,
  noteperformerPlayback,
  pieceTitle,
  preview,
}: {
  audioTitle: string;
  audioUrl: string | null;
  importTarget: string;
  loopEndTrimMs: number;
  noteperformerPlayback: boolean;
  pieceTitle: string;
  preview: ParsedMeasureMapCsv;
}) {
  const t = useTranslations("admin.measureMap");
  const formatRow = (entry: ParsedMeasureMapEntry | undefined) => entry
    ? t("rowDescription", { index: entry.playIndex, bar: entry.externalMeasure ?? entry.internalMeasure })
    : t("notProvided");
  const diagnostics = useMemo(() => previewDiagnostics(preview), [preview]);
  const tableRows = previewRows(preview.entries);

  return (
    <section className="space-y-4 rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="text-xl font-semibold text-slate-950"><T id="admin.measureMap.importPreview" /></h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <PreviewValue label={t("importTarget")} value={pieceTitle} />
        <PreviewValue label={t("applyMapTo")} value={importTarget} />
        <PreviewValue label={t("previewAudio")} value={audioTitle} />
        <PreviewValue
          label={t("importFormat")}
          value={
            preview.metadata.format === "minimal"
              ? t("minimalFormat")
              : preview.metadata.format === "plugin"
                ? t("pluginFormat")
                : t("unknownFormat")
          }
        />
        <PreviewValue
          label={t("noteperformerPlayback")}
          value={noteperformerPlayback ? t("plusOneSecond") : t("off")}
        />
        <PreviewValue label={t("exportType")} value={preview.metadata.exportType ?? t("missing")} />
        <PreviewValue
          label={t("playbackOrder")}
          value={preview.metadata.playbackOrderString ?? t("notProvided")}
        />
        <PreviewValue label={t("entries")} value={String(preview.entries.length)} />
        <PreviewValue label={t("rowsNeedingReview")} value={String(diagnostics.reviewCount)} />
        <PreviewValue label={t("timesMonotonic")} value={diagnostics.timesMonotonic ? t("yes") : t("no")} />
        <PreviewValue
          label={t("durationsMatch")}
          value={diagnostics.durationsMatch ? t("yes") : t("no")}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <PreviewValue label={t("firstRow")} value={formatRow(preview.entries[0])} />
        <PreviewValue label={t("lastRow")} value={formatRow(preview.entries.at(-1))} />
      </div>
      {preview.errors.length > 0 ? (
        <DiagnosticList items={preview.errors} title={t("fixBeforeImporting")} tone="error" />
      ) : null}
      {preview.warnings.length > 0 ? (
        <DiagnosticList items={preview.warnings} title={t("warningsToReview")} tone="warning" />
      ) : (
        <p className="rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          <T id="admin.measureMap.noValidationWarnings" />
        </p>
      )}
      {tableRows.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="min-w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-2 py-2"><T id="admin.measureMap.row" /></th>
                <th className="px-2 py-2"><T id="admin.measureMap.playbackIndex" /></th>
                <th className="px-2 py-2"><T id="admin.measureMap.internalBar" /></th>
                <th className="px-2 py-2"><T id="admin.measureMap.visibleBar" /></th>
                <th className="px-2 py-2"><T id="admin.measureMap.occurrence" /></th>
                <th className="px-2 py-2"><T id="common.start" /></th>
                <th className="px-2 py-2"><T id="common.end" /></th>
                <th className="px-2 py-2"><T id="admin.measureMap.review" /></th>
              </tr>
            </thead>
            <tbody>
              {tableRows.map((entry) => (
                <tr className="border-b border-slate-100" key={entry.rowNumber}>
                  <td className="px-2 py-2">{entry.rowNumber}</td>
                  <td className="px-2 py-2">{entry.playIndex}</td>
                  <td className="px-2 py-2">{entry.internalMeasure}</td>
                  <td className="px-2 py-2">{entry.externalMeasure ?? "-"}</td>
                  <td className="px-2 py-2">{entry.occurrence}</td>
                  <td className="px-2 py-2">{entry.startSeconds ?? "-"}</td>
                  <td className="px-2 py-2">{entry.endSeconds ?? "-"}</td>
                  <td className="px-2 py-2">{entry.needsReview ? t("yes") : t("no")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {audioUrl && preview.entries.length > 0 ? (
        <AdminBarLoopPreview
          loopEndTrimMs={loopEndTrimMs}
          mapEntries={preview.entries}
          src={audioUrl}
        />
      ) : null}
    </section>
  );
}

function AdminBarLoopPreview({
  loopEndTrimMs,
  mapEntries,
  src,
}: {
  loopEndTrimMs: number;
  mapEntries: MeasureMapEntry[];
  src: string;
}) {
  const [startMeasure, setStartMeasure] = useState("");
  const [endMeasure, setEndMeasure] = useState("");
  const [startOccurrence, setStartOccurrence] = useState(1);
  const [endOccurrence, setEndOccurrence] = useState(1);
  const [loop, setLoop] = useState<ReturnType<typeof resolveMeasureRangeToLoop> | null>(
    null,
  );

  const t = useTranslations("admin.measureMap");

  function calculateLoop() {
    setLoop(
      resolveMeasureRangeToLoop({
        mapEntries,
        startMeasure: Number(startMeasure),
        endMeasure: Number(endMeasure),
        startOccurrence,
        endOccurrence,
      }),
    );
  }

  return (
    <section className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
      <div>
        <h3 className="font-semibold text-slate-950"><T id="admin.measureMap.previewLoop" /></h3>
        <p className="mt-1 text-sm text-slate-600">
          {t("listenBeforeSaving")}
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        <AdminLoopInput
          label={t("startBar")}
          onChange={setStartMeasure}
          step="0.5"
          value={startMeasure}
        />
        <AdminLoopInput
          label={t("startOccurrence")}
          min={1}
          onChange={(value) => setStartOccurrence(Number(value))}
          value={String(startOccurrence)}
        />
        <AdminLoopInput
          label={t("endBar")}
          onChange={setEndMeasure}
          step="0.5"
          value={endMeasure}
        />
        <AdminLoopInput
          label={t("endOccurrence")}
          min={1}
          onChange={(value) => setEndOccurrence(Number(value))}
          value={String(endOccurrence)}
        />
      </div>
      <button
        className="min-h-11 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white"
        onClick={calculateLoop}
        type="button"
      >
        {t("calculateLoop")}
      </button>
      {loop ? (
        loop.startSeconds !== null && loop.endSeconds !== null ? (
          <PracticeAudioPlayer
            allowCustomLoopEditing={false}
            key={`${loop.startSeconds}-${loop.endSeconds}`}
            loopStart={loop.startSeconds}
            loopEnd={loop.endSeconds}
            loopEndTrimMs={loopEndTrimMs}
            showLoopDebugControls
            src={src}
            title={t("loopTitle")}
          />
        ) : (
          <p className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900">
            {t("invalidRange")}
          </p>
        )
      ) : null}
    </section>
  );
}

function AdminLoopInput({
  label,
  min = 1,
  step = "1",
  value,
  onChange,
}: {
  label: string;
  min?: number;
  step?: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="block">
      <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">
        {label}
      </span>
      <input
        className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
        min={min}
        onChange={(event) => onChange(event.target.value)}
        step={step}
        type="number"
        value={value}
      />
    </label>
  );
}

function AdvancedLoopOptions({
  description,
  loopEndTrimMs,
  referenceBpm,
  suggestedTrimMs,
  onLoopEndTrimMsChange,
  onReferenceBpmChange,
  onUseSuggestion,
  saveButton,
}: {
  description: string;
  loopEndTrimMs: string;
  referenceBpm: string;
  suggestedTrimMs: number | null;
  onLoopEndTrimMsChange: (value: string) => void;
  onReferenceBpmChange: (value: string) => void;
  onUseSuggestion: () => void;
  saveButton?: ReactNode;
}) {
  const t = useTranslations("admin.measureMap");

  return (
    <details className="rounded-lg border border-slate-200 bg-white px-4 py-3">
      <summary className="cursor-pointer select-none text-sm font-semibold text-slate-800">
        <T id="admin.measureMap.advancedLoopOptions" />
      </summary>
      <div className="mt-4 space-y-4">
        <p className="max-w-2xl text-sm leading-6 text-slate-600">{description}</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block max-w-48">
            <span className="text-sm font-semibold text-slate-800"><T id="admin.measureMap.loopEndTrim" /></span>
            <span className="mt-1 block text-xs leading-5 text-slate-500">
              <T id="admin.measureMap.loopEndTrimDescription" />
            </span>
            <span className="mt-2 flex items-center gap-2">
              <input
                className="min-h-11 w-28 rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-slate-500"
                max={300}
                min={0}
                name="loop_end_trim_ms"
                onBlur={(event) => onLoopEndTrimMsChange(clampLoopEndTrimMs(event.target.value))}
                onChange={(event) => onLoopEndTrimMsChange(event.target.value)}
                step={5}
                type="number"
                value={loopEndTrimMs}
              />
              <span className="text-sm font-medium text-slate-500">ms</span>
            </span>
          </label>
          <label className="block max-w-48">
            <span className="text-sm font-semibold text-slate-800"><T id="admin.measureMap.referenceBpm" /></span>
            <span className="mt-1 block text-xs leading-5 text-slate-500">
              <T id="admin.measureMap.referenceBpmDescription" />
            </span>
            <input
              className="mt-2 min-h-11 w-28 rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-slate-500"
              max={240}
              min={40}
              name="reference_bpm"
              onBlur={(event) => onReferenceBpmChange(normalizeReferenceBpm(event.target.value))}
              onChange={(event) => onReferenceBpmChange(event.target.value)}
              step={1}
              type="number"
              value={referenceBpm}
            />
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-3 border-t border-slate-200 pt-3">
          <p className="min-w-36 text-sm font-medium text-slate-600">
            {t("suggestedTrim", { value: formatMilliseconds(suggestedTrimMs) })}
          </p>
          <button
            className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800 hover:border-slate-400 disabled:cursor-not-allowed disabled:opacity-50"
            disabled={suggestedTrimMs === null}
            onClick={onUseSuggestion}
            type="button"
          >
            <T id="admin.measureMap.useSuggestion" />
          </button>
          <p className="basis-full text-xs leading-5 text-slate-500 sm:basis-auto">
            <T id="admin.measureMap.useSuggestionDescription" />
          </p>
          {saveButton}
        </div>
      </div>
    </details>
  );
}

function PreviewValue({ label, value }: { label: ReactNode; value: string }) {
  return (
    <div className="rounded-lg bg-slate-50 px-3 py-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 break-words text-sm font-semibold text-slate-900">{value}</p>
    </div>
  );
}

function DiagnosticList({
  items,
  title,
  tone,
}: {
  items: string[];
  title: ReactNode;
  tone: "error" | "warning";
}) {
  const classes =
    tone === "error"
      ? "border-red-200 bg-red-50 text-red-900"
      : "border-amber-200 bg-amber-50 text-amber-900";
  return (
    <div className={`rounded-lg border px-4 py-3 text-sm ${classes}`}>
      <p className="font-semibold">{title}</p>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        {items.slice(0, 20).map((item, index) => (
          <li key={`${item}-${index}`}>{item}</li>
        ))}
      </ul>
      {items.length > 20 ? <p className="mt-2"><T id="admin.measureMap.showingFirst20Messages" /></p> : null}
    </div>
  );
}

function ImportResult({ result }: { result: ImportResponse }) {
  const t = useTranslations("admin.measureMap");

  if (result.success) {
    return (
      <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-900">
        {t("importSuccess", {
          audioFileCount: result.summary?.audioFileCount ?? 0,
          entryCount: result.summary?.entryCount ?? 0,
        })}
      </p>
    );
  }

  return (
    <DiagnosticList
      items={result.errors ?? [t("importFailedFallback")]}
      title={t("importFailed")}
      tone="error"
    />
  );
}

function ExistingMaps({
  apiBasePath,
  audioFiles,
  maps,
  pieceId,
}: {
  apiBasePath: string;
  audioFiles: AudioFileOption[];
  maps: ExistingMap[];
  pieceId: string;
}) {
  const router = useRouter();
  const t = useTranslations("admin.measureMap");
  const [deletingMapId, setDeletingMapId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteMessage, setDeleteMessage] = useState<string | null>(null);
  const titleById = new Map(audioFiles.map((file) => [file.id, file.title]));

  async function deleteMap(map: ExistingMap) {
    if (!window.confirm(t("confirmDeleteMap"))) {
      return;
    }

    setDeletingMapId(map.id);
    setDeleteError(null);
    setDeleteMessage(null);
    try {
      const response = await fetch(
        `${apiBasePath}/pieces/${pieceId}/measure-map/${map.id}`,
        { method: "DELETE" },
      );
      const result = (await response.json()) as {
        success: boolean;
        errors?: string[];
      };
      if (!result.success) {
        setDeleteError(result.errors?.[0] ?? t("deleteMapFailed"));
        return;
      }

      setDeleteMessage(t("deleteMapSuccess"));
      router.refresh();
    } catch {
      setDeleteError(t("deleteRequestFailed"));
    } finally {
      setDeletingMapId(null);
    }
  }

  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-xl font-semibold text-slate-950"><T id="admin.measureMap.importedMaps" /></h2>
        <p className="mt-1 text-sm text-slate-600">
          <T id="admin.measureMap.importedMapsDescription" />
        </p>
      </div>
      {deleteError ? (
        <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">
          {deleteError}
        </p>
      ) : null}
      {deleteMessage ? (
        <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-900">
          {deleteMessage}
        </p>
      ) : null}
      {maps.length > 0 ? (
        maps.map((map) => (
          <div
            className="rounded-lg border border-slate-200 bg-white px-4 py-3 shadow-sm"
            key={map.id}
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-semibold text-slate-950">
                  {titleById.get(map.audio_file_id) ?? t("audioFile")}
                </p>
                <p className="mt-1 text-sm text-slate-600">
                  {t("mapRowSummary", { count: map.entry_count })}
                  {map.has_review_items ? ` - ${t("containsRowsNeedingReview")}` : ""}
                </p>
                {map.playback_order_string ? (
                  <p className="mt-1 text-xs text-slate-500">
                    {t("playbackOrder")}: {map.playback_order_string}
                  </p>
                ) : null}
              </div>
              <div className="flex items-center gap-2">
                <span
                  className={`rounded-full px-3 py-1 text-xs font-semibold ${
                    map.is_active
                      ? "bg-emerald-50 text-emerald-800"
                      : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {map.is_active ? <T id="admin.active" /> : <T id="admin.measureMap.replaced" />}
                </span>
                <button
                  className="rounded-md border border-red-200 px-3 py-2 text-sm font-semibold text-red-700 disabled:opacity-50"
                  disabled={deletingMapId === map.id}
                  onClick={() => void deleteMap(map)}
                  type="button"
                >
                  {deletingMapId === map.id ? <T id="admin.measureMap.deleting" /> : <T id="buttons.delete" />}
                </button>
              </div>
            </div>
            <div className="mt-3">
              <ExistingMapLoopOptions apiBasePath={apiBasePath} map={map} pieceId={pieceId} />
            </div>
          </div>
        ))
      ) : (
        <p className="rounded-lg border border-dashed border-slate-300 px-4 py-5 text-sm text-slate-600">
          <T id="admin.measureMap.noPlaybackMapImported" />
        </p>
      )}
    </section>
  );
}

function ExistingMapLoopOptions({
  apiBasePath,
  map,
  pieceId,
}: {
  apiBasePath: string;
  map: ExistingMap;
  pieceId: string;
}) {
  const router = useRouter();
  const t = useTranslations("admin.measureMap");
  const [loopEndTrimMs, setLoopEndTrimMs] = useState(String(map.loop_end_trim_ms ?? 100));
  const [referenceBpm, setReferenceBpm] = useState(valueString(map.reference_bpm));
  const [isSaving, setIsSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const suggestedTrimMs = suggestedTrimForBpm(referenceBpm);

  async function saveLoopOptions() {
    setIsSaving(true);
    setMessage(null);
    setError(null);
    try {
      const response = await fetch(`${apiBasePath}/pieces/${pieceId}/measure-map/${map.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          loopEndTrimMs: loopEndTrimMsForSave(loopEndTrimMs),
          referenceBpm: referenceBpmForSave(referenceBpm),
        }),
      });
      const result = (await response.json()) as {
        success: boolean;
        errors?: string[];
      };
      if (!result.success) {
        setError(result.errors?.[0] ?? t("loopOptionsSaveFailed"));
        return;
      }

      setMessage(t("loopOptionsSaved"));
      router.refresh();
    } catch {
      setError(t("saveRequestFailed"));
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="space-y-2">
      <AdvancedLoopOptions
        description={t("advancedLoopOptionsDescription")}
        loopEndTrimMs={loopEndTrimMs}
        onLoopEndTrimMsChange={setLoopEndTrimMs}
        onReferenceBpmChange={setReferenceBpm}
        onUseSuggestion={() => {
          if (suggestedTrimMs !== null) {
            setLoopEndTrimMs(String(suggestedTrimMs));
          }
        }}
        referenceBpm={referenceBpm}
        saveButton={
          <button
            className="min-h-10 rounded-lg bg-teal-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
            disabled={isSaving}
            onClick={() => void saveLoopOptions()}
            type="button"
          >
            {isSaving ? <T id="buttons.saving" /> : <T id="admin.measureMap.saveLoopOptions" />}
          </button>
        }
        suggestedTrimMs={suggestedTrimMs}
      />
      {message ? <p className="text-xs font-semibold text-emerald-700">{message}</p> : null}
      {error ? <p className="text-xs font-semibold text-red-700">{error}</p> : null}
    </div>
  );
}

function previewRows(entries: ParsedMeasureMapEntry[]) {
  const rows = [...entries.slice(0, 3), ...entries.slice(-3)];
  return rows.filter(
    (entry, index) => rows.findIndex((item) => item.rowNumber === entry.rowNumber) === index,
  );
}

function previewDiagnostics(preview: ParsedMeasureMapCsv) {
  const ordered = [...preview.entries].sort((a, b) => a.playIndex - b.playIndex);
  return {
    reviewCount: ordered.filter((entry) => entry.needsReview).length,
    timesMonotonic: ordered.every(
      (entry, index) =>
        index === 0 ||
        entry.startSeconds === null ||
        ordered[index - 1].startSeconds === null ||
        entry.startSeconds >= ordered[index - 1].startSeconds!,
    ),
    durationsMatch: ordered.every(
      (entry) =>
        entry.startSeconds === null ||
        entry.endSeconds === null ||
        entry.durationSeconds === null ||
        Math.abs(entry.durationSeconds - (entry.endSeconds - entry.startSeconds)) <= 0.05,
    ),
  };
}

function clampLoopEndTrimMs(value: string) {
  const number = Number(value);
  if (!Number.isFinite(number)) {
    return "100";
  }

  return String(Math.min(300, Math.max(0, Math.round(number))));
}

function normalizeReferenceBpm(value: string) {
  if (!value.trim()) {
    return "";
  }

  const number = Number(value);
  if (!Number.isFinite(number)) {
    return "";
  }

  return String(Math.min(240, Math.max(40, number)));
}

function loopEndTrimMsForPlayback(value: string) {
  const number = Number(value);
  return Number.isInteger(number) && number >= 0 && number <= 300 ? number : 100;
}

function loopEndTrimMsForSave(value: string) {
  return loopEndTrimMsForPlayback(value);
}

function referenceBpmForSave(value: string) {
  const number = Number(value);
  return value.trim() && Number.isFinite(number) && number >= 40 && number <= 240
    ? number
    : null;
}

function suggestedTrimForBpm(value: string) {
  const number = Number(value);
  return value.trim() && Number.isFinite(number) && number > 0
    ? Math.round(10000 / number)
    : null;
}

function formatMilliseconds(value: number | null) {
  return value === null ? "-" : `${value} ms`;
}

function valueString(value: number | null | undefined) {
  return value === null || value === undefined ? "" : String(value);
}
