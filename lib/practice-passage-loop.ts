import { resolveMeasureRangeToLoop, type MeasureMapEntry } from "@/lib/measure-maps";

// Explicit recording boundaries are authoritative; bar-only passages use that
// recording's map, never the timestamps of another recording or mixer set.
export function resolvePracticePassageLoop({
  audioStartSeconds,
  audioEndSeconds,
  startMeasure,
  endMeasure,
  mapEntries = [],
}: {
  audioStartSeconds: number | null;
  audioEndSeconds: number | null;
  startMeasure: number | null;
  endMeasure: number | null;
  mapEntries?: readonly MeasureMapEntry[];
}): { startSeconds: number | null; endSeconds: number | null } {
  if (
    audioStartSeconds !== null && audioEndSeconds !== null &&
    Number.isFinite(audioStartSeconds) && Number.isFinite(audioEndSeconds) &&
    audioStartSeconds >= 0 && audioEndSeconds > audioStartSeconds
  ) {
    return { startSeconds: audioStartSeconds, endSeconds: audioEndSeconds };
  }
  if (startMeasure !== null && endMeasure !== null) {
    const resolved = resolveMeasureRangeToLoop({
      mapEntries: [...mapEntries], startMeasure, endMeasure,
      startOccurrence: 1, endOccurrence: 1,
    });
    if (resolved.startSeconds !== null && resolved.endSeconds !== null &&
        resolved.endSeconds > resolved.startSeconds) {
      return { startSeconds: resolved.startSeconds, endSeconds: resolved.endSeconds };
    }
  }
  return { startSeconds: null, endSeconds: null };
}
