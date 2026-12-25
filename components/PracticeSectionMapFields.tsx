"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { PracticeAudioPlayer } from "@/components/PracticeAudioPlayer";
import {
  isSupportedLoopMeasure,
  measureForLoopOccurrence,
  occurrencesForMeasure,
  resolveMeasureRangeToLoop,
  type MeasureMapEntry,
} from "@/lib/measure-maps";
import type { PieceFile, PracticeSection } from "@/types/database";

type AudioFileWithUrl = PieceFile & {
  signedUrl?: string | null;
};

const inputClass =
  "mt-2 min-h-12 w-full rounded-lg border border-slate-300 bg-white px-4 text-base outline-none focus:border-slate-500";

export function PracticeSectionMapFields({
  audioFiles,
  loopEndTrimMsByAudioFileId = {},
  measureMapsByAudioFileId,
  section,
}: {
  audioFiles: AudioFileWithUrl[];
  loopEndTrimMsByAudioFileId?: Record<string, number | null>;
  measureMapsByAudioFileId: Record<string, MeasureMapEntry[]>;
  section?: PracticeSection;
}) {
  const t = useTranslations("practice.loopMapping");
  const [audioFileId, setAudioFileId] = useState(section?.audio_file_id ?? "");
  const [startMeasure, setStartMeasure] = useState(valueString(section?.start_measure));
  const [endMeasure, setEndMeasure] = useState(valueString(section?.end_measure));
  const [startOccurrence, setStartOccurrence] = useState(1);
  const [endOccurrence, setEndOccurrence] = useState(1);
  const [audioStartSeconds, setAudioStartSeconds] = useState(
    valueString(section?.audio_start_seconds),
  );
  const [audioEndSeconds, setAudioEndSeconds] = useState(
    valueString(section?.audio_end_seconds),
  );
  const [message, setMessage] = useState<string | null>(null);
  const mapEntries = measureMapsByAudioFileId[audioFileId] ?? [];
  const loopEndTrimMs = loopEndTrimMsByAudioFileId[audioFileId];
  const audioFile = audioFiles.find((file) => file.id === audioFileId);
  const startOccurrenceMeasure = measureForLoopOccurrence(Number(startMeasure));
  const endOccurrenceMeasure = measureForLoopOccurrence(Number(endMeasure));
  const startOccurrences = occurrencesForMeasure(mapEntries, startOccurrenceMeasure);
  const endOccurrences = occurrencesForMeasure(mapEntries, endOccurrenceMeasure);

  function calculateLoop() {
    const numericStartMeasure = Number(startMeasure);
    const numericEndMeasure = Number(endMeasure);
    const selectedEndOccurrence =
      startOccurrenceMeasure !== null && startOccurrenceMeasure === endOccurrenceMeasure
        ? startOccurrence
        : endOccurrence;

    if (
      !isSupportedLoopMeasure(numericStartMeasure) ||
      !isSupportedLoopMeasure(numericEndMeasure)
    ) {
      setMessage(t("enterSupportedBars"));
      return;
    }

    const result = resolveMeasureRangeToLoop({
      mapEntries,
      startMeasure: numericStartMeasure,
      endMeasure: numericEndMeasure,
      startOccurrence,
      endOccurrence: selectedEndOccurrence,
    });
    if (result.startSeconds === null || result.endSeconds === null) {
      setMessage(t("rangeCouldNotBeCalculated"));
      return;
    }

    setAudioStartSeconds(String(result.startSeconds));
    setAudioEndSeconds(String(result.endSeconds));
    setMessage(
      result.needsReview
        ? t("loopFilledNeedsReview")
        : t("loopFilled"),
    );
  }

  const numericStart = numberOrNull(audioStartSeconds);
  const numericEnd = numberOrNull(audioEndSeconds);
  const canPreview =
    Boolean(audioFile?.signedUrl) &&
    numericStart !== null &&
    numericEnd !== null &&
    numericEnd > numericStart;

  return (
    <>
      <label className="block">
        <span className="text-sm font-semibold text-slate-800">{t("audioFile")}</span>
        <select
          className={inputClass}
          name="audio_file_id"
          onChange={(event) => {
            setAudioFileId(event.target.value);
            setMessage(null);
          }}
          value={audioFileId}
        >
          <option value="">{t("noAudioLoopYet")}</option>
          {audioFiles.map((file) => (
            <option key={file.id} value={file.id}>
              {file.title}
            </option>
          ))}
        </select>
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="text-sm font-semibold text-slate-800">{t("startBar")}</span>
          <input
            className={inputClass}
            min={1}
            name="start_measure"
            onChange={(event) => {
              setStartMeasure(event.target.value);
              setStartOccurrence(1);
            }}
            step="0.5"
            type="number"
            value={startMeasure}
          />
        </label>
        <label className="block">
          <span className="text-sm font-semibold text-slate-800">{t("endBar")}</span>
          <input
            className={inputClass}
            min={1}
            name="end_measure"
            onChange={(event) => {
              setEndMeasure(event.target.value);
              setEndOccurrence(1);
            }}
            step="0.5"
            type="number"
            value={endMeasure}
          />
        </label>
      </div>
      {startOccurrences.length > 1 && startOccurrenceMeasure !== null ? (
        <OccurrenceSelect
          label={t("barAppearsMoreThanOnce", { bar: startOccurrenceMeasure })}
          onChange={setStartOccurrence}
          occurrences={startOccurrences}
          value={startOccurrence}
        />
      ) : null}
      {endOccurrences.length > 1 && endOccurrenceMeasure !== null && endOccurrenceMeasure !== startOccurrenceMeasure ? (
        <OccurrenceSelect
          label={t("barAppearsMoreThanOnce", { bar: endOccurrenceMeasure })}
          onChange={setEndOccurrence}
          occurrences={endOccurrences}
          value={endOccurrence}
        />
      ) : null}
      {mapEntries.length > 0 ? (
        <button
          className="min-h-11 rounded-lg border border-teal-700 px-4 py-2 text-sm font-semibold text-teal-700"
          onClick={calculateLoop}
          type="button"
        >
          {t("setLoopFromBars")}
        </button>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="text-sm font-semibold text-slate-800">{t("loopStart")}</span>
          <input
            className={inputClass}
            min={0}
            name="audio_start_seconds"
            onChange={(event) => setAudioStartSeconds(event.target.value)}
            step="0.1"
            type="number"
            value={audioStartSeconds}
          />
        </label>
        <label className="block">
          <span className="text-sm font-semibold text-slate-800">{t("loopEnd")}</span>
          <input
            className={inputClass}
            min={0}
            name="audio_end_seconds"
            onChange={(event) => setAudioEndSeconds(event.target.value)}
            step="0.1"
            type="number"
            value={audioEndSeconds}
          />
        </label>
      </div>
      {message ? <p className="text-sm text-slate-600">{message}</p> : null}
      {canPreview && audioFile?.signedUrl ? (
        <PracticeAudioPlayer
          allowCustomLoopEditing={false}
          key={`${audioFile.id}-${numericStart}-${numericEnd}`}
          loopStart={numericStart}
          loopEnd={numericEnd}
          loopEndTrimMs={loopEndTrimMs}
          src={audioFile.signedUrl}
          title={t("previewLoopBeforeSaving")}
        />
      ) : null}
    </>
  );
}

function valueString(value: number | null | undefined) {
  return value === null || value === undefined ? "" : String(value);
}

function numberOrNull(value: string) {
  const number = Number(value);
  return value.trim() && Number.isFinite(number) ? number : null;
}

function OccurrenceSelect({
  label,
  occurrences,
  value,
  onChange,
}: {
  label: string;
  occurrences: number[];
  value: number;
  onChange: (value: number) => void;
}) {
  const t = useTranslations("practice.loopMapping");

  return (
    <label className="block">
      <span className="text-sm font-semibold text-slate-800">{label}</span>
      <select
        className={inputClass}
        onChange={(event) => onChange(Number(event.target.value))}
        value={value}
      >
        {occurrences.map((occurrence) => (
          <option key={occurrence} value={occurrence}>
            {t("occurrenceTime", { occurrence })}
          </option>
        ))}
      </select>
    </label>
  );
}
