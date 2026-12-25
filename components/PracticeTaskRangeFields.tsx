"use client";

import { useTranslations } from "next-intl";
import { PracticeAudioPlayer } from "@/components/PracticeAudioPlayer";
import { mappedTaskLoop, resolveTaskTarget, type PracticeTaskRange, type PracticeTaskPlaybackOptions } from "@/lib/practice/task";

const inputClass = "mt-2 min-h-12 w-full rounded-lg border border-slate-300 bg-white px-3 text-base";
export function PracticeTaskRangeFields({ value, onChange, pieceId, options, passages = options.passages ?? [] }: {
  value: PracticeTaskRange;
  onChange: (value: PracticeTaskRange) => void;
  pieceId: string;
  options: PracticeTaskPlaybackOptions;
  passages?: { id: string; piece_id: string | null; title: string; is_standalone?: boolean; created_for_assignment_id?: string | null }[];
}) {
  const t = useTranslations("practiceTask");
  const update = (next: Partial<PracticeTaskRange>) => onChange({ ...value, ...next });
  const sets = options.sets.filter(set => set.piece_id === pieceId);
  const files = options.audioFiles.filter(file => file.piece_id === pieceId &&
    !options.sets.some(set => set.mode === "mixer_ready" && set.fileIds.includes(file.id)));
  const targets = resolveTaskTarget(options, value.playbackTarget);
  const missing = targets.filter(id => !mappedTaskLoop(options.maps[id] ?? [], value.startMeasure, value.endMeasure));
  const preview = targets.map(id => options.audioFiles.find(file => file.id === id)).find(file => file?.signedUrl);
  const loop = preview ? mappedTaskLoop(options.maps[preview.id] ?? [], value.startMeasure, value.endMeasure) : null;
  return <fieldset className="min-w-0 max-w-full space-y-4 rounded-xl border border-slate-200 p-4" disabled={!pieceId}>
    <legend className="px-1 font-semibold">{t("rangeTitle")}</legend>
    <p className="text-sm text-slate-600">{pieceId ? t("rangeHelp") : t("choosePiece")}</p>
    <label className="block text-sm font-semibold">{t("rangeMode")}
      <select className={inputClass} value={value.rangeMode} onChange={e => update({ rangeMode: e.target.value as PracticeTaskRange["rangeMode"] })}>
        <option value="none">{t("noRange")}</option>
        <option value="new">{t("enterRange")}</option>
        {passages.length > 0 && <option value="existing">{t("existingPassage")}</option>}
      </select>
    </label>
    {value.rangeMode === "existing" && <label className="block text-sm font-semibold">{t("existingPassage")}
      <select className={inputClass} value={value.practiceSectionId} required onChange={e => update({ practiceSectionId: e.target.value })}>
        <option value="">{t("choosePassage")}</option>
        {passages.filter(p => p.piece_id === pieceId && p.is_standalone !== false).map(p => <option key={p.id} value={p.id}>{p.title}</option>)}
      </select>
      <p className="mt-2 text-sm font-normal text-slate-600">{t("existingHelp")}</p>
    </label>}
    {value.rangeMode === "new" && <>
      <div className="grid gap-4 sm:grid-cols-2">
        {(["startMeasure", "endMeasure"] as const).map(field => <label key={field} className="block text-sm font-semibold">{t(field)}
          <input className={inputClass} type="number" min={field === "endMeasure" ? value.startMeasure ?? 1 : 1} step="0.5" required
            value={value[field] ?? ""} onChange={e => update({ [field]: e.target.value ? Number(e.target.value) : null })} />
        </label>)}
      </div>
      <label className="block text-sm font-semibold">{t("playback")}
        <select className={inputClass} value={value.playbackTarget} onChange={e => update({ playbackTarget: e.target.value })}>
          <option value="">{t("noPlayback")}</option>
          {sets.map(set => <option key={set.id} value={`set:${set.id}`}>{set.name} · {t(set.mode === "traditional" ? "traditionalSet" : "mixerSet")}</option>)}
          {files.map(file => <option key={file.id} value={`audio:${file.id}`}>{file.title}</option>)}
        </select>
      </label>
      <p className="text-sm text-slate-600">{t("playbackHelp")}</p>
      <label className="block text-sm font-semibold">{t("tempo")}
        <input className={inputClass} type="number" min="25" max="200" required value={value.defaultTempoPercent}
          onChange={e => update({ defaultTempoPercent: Number(e.target.value) })} />
      </label>
      <label className="flex min-h-12 items-center gap-3 text-sm font-semibold">
        <input type="checkbox" className="h-5 w-5" checked={value.publishPassage} onChange={e => update({ publishPassage: e.target.checked })} />{t("publishPassage")}
      </label>
      <p className="text-sm text-slate-600">{t("publishHelp")}</p>
      {value.playbackTarget && value.startMeasure !== null && value.endMeasure !== null && missing.length > 0 &&
        <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{t("missingMaps", { count: missing.length })}</p>}
      {loop && preview?.signedUrl && <PracticeAudioPlayer key={`${preview.id}:${loop.startSeconds}:${loop.endSeconds}`}
        src={preview.signedUrl} title={t("preview", { title: preview.title })} loopStart={loop.startSeconds} loopEnd={loop.endSeconds}
        defaultPlaybackRate={value.defaultTempoPercent / 100} mapEntries={options.maps[preview.id]} allowCustomLoopEditing={false} />}
    </>}
  </fieldset>;
}
