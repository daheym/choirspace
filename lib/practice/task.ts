import { resolveMeasureRangeToLoop, type MeasureMapEntry } from "@/lib/measure-maps";

export type PracticeTaskRange = {
  rangeMode: "none" | "new" | "existing";
  practiceSectionId: string;
  startMeasure: number | null;
  endMeasure: number | null;
  playbackTarget: string;
  defaultTempoPercent: number;
  publishPassage: boolean;
};
export const emptyTaskRange: PracticeTaskRange = {
  rangeMode: "none", practiceSectionId: "", startMeasure: null, endMeasure: null,
  playbackTarget: "", defaultTempoPercent: 100, publishPassage: false,
};
export type PracticeTaskPlaybackOptions = {
  passages?: { id: string; piece_id: string | null; title: string; is_standalone?: boolean }[];
  audioFiles: { id: string; piece_id: string; title: string; signedUrl: string | null; playbackSetId: string | null }[];
  sets: { id: string; piece_id: string; name: string; mode: "traditional" | "mixer_ready"; fileIds: string[] }[];
  maps: Record<string, MeasureMapEntry[]>;
};
export function parsePracticeTaskRange(input: unknown): PracticeTaskRange | null {
  if (!input || typeof input !== "object") return null;
  const r = input as PracticeTaskRange;
  if (!["none", "new", "existing"].includes(r.rangeMode) || typeof r.practiceSectionId !== "string" ||
      typeof r.playbackTarget !== "string" || typeof r.publishPassage !== "boolean" ||
      !Number.isFinite(r.defaultTempoPercent) || r.defaultTempoPercent < 25 || r.defaultTempoPercent > 200) return null;
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
  if (r.rangeMode === "existing" && !uuid.test(r.practiceSectionId)) return null;
  if (r.playbackTarget && !/^(set|audio):[0-9a-f-]{36}$/iu.test(r.playbackTarget)) return null;
  if (r.rangeMode === "new" && (r.startMeasure === null || r.endMeasure === null ||
      !Number.isFinite(r.startMeasure) || !Number.isFinite(r.endMeasure) ||
      r.startMeasure < 1 || r.endMeasure < r.startMeasure || !Number.isInteger(r.startMeasure * 2) || !Number.isInteger(r.endMeasure * 2))) return null;
  return { rangeMode: r.rangeMode, practiceSectionId: r.practiceSectionId, startMeasure: r.startMeasure,
    endMeasure: r.endMeasure, playbackTarget: r.playbackTarget, defaultTempoPercent: r.defaultTempoPercent, publishPassage: r.publishPassage };
}
export function resolveTaskTarget(options: PracticeTaskPlaybackOptions, target: string) {
  const [kind, id] = target.split(":");
  if (kind === "set") return options.sets.find(set => set.id === id)?.fileIds ?? [];
  if (kind === "audio") return options.audioFiles.some(file => file.id === id) ? [id] : [];
  return [];
}
export function taskRangePayload(range: PracticeTaskRange) {
  return {
    startMeasure: range.startMeasure, endMeasure: range.endMeasure,
    audioFileId: range.playbackTarget.startsWith("audio:") ? range.playbackTarget.slice(6) : null,
    playbackSetId: range.playbackTarget.startsWith("set:") ? range.playbackTarget.slice(4) : null,
    defaultTempoPercent: range.defaultTempoPercent, publishPassage: range.publishPassage,
  };
}
export function mappedTaskLoop(entries: readonly MeasureMapEntry[], start: number | null, end: number | null) {
  if (start === null || end === null) return null;
  const loop = resolveMeasureRangeToLoop({ mapEntries: [...entries], startMeasure: start, endMeasure: end,
    startOccurrence: 1, endOccurrence: 1 });
  return loop.startSeconds !== null && loop.endSeconds !== null && loop.endSeconds > loop.startSeconds ? loop : null;
}
