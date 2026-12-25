import type {
  MeasureOccurrence,
  MusicXmlPlaybackLoop,
  MusicXmlPlaybackScore,
} from "@/lib/musicxml-playback/types";

export function findMeasureOccurrence(
  score: Pick<MusicXmlPlaybackScore, "measureOccurrences">,
  writtenMeasure: string,
  occurrence = 1,
) {
  return (
    score.measureOccurrences.find(
      (measure) =>
        measure.writtenMeasure === writtenMeasure &&
        measure.occurrence === occurrence,
    ) ?? null
  );
}

export function resolveMeasureOccurrenceRange(
  score: Pick<MusicXmlPlaybackScore, "measureOccurrences">,
  startMeasureId: string,
  endMeasureId: string,
): MusicXmlPlaybackLoop | null {
  const startIndex = score.measureOccurrences.findIndex(
    (measure) => measure.id === startMeasureId,
  );
  const endIndex = score.measureOccurrences.findIndex(
    (measure) => measure.id === endMeasureId,
  );
  if (startIndex < 0 || endIndex < startIndex) return null;
  return occurrenceRange(
    score.measureOccurrences[startIndex],
    score.measureOccurrences[endIndex],
  );
}

export type WrittenMeasureRangeResolution =
  | Readonly<{ loop: MusicXmlPlaybackLoop; ok: true }>
  | Readonly<{ ok: false; reason: "ambiguous" | "not_found" }>;

export type WrittenMeasureRangeCandidate = Readonly<{
  endMeasureId: string;
  loop: MusicXmlPlaybackLoop;
  occurrence: number;
  startMeasureId: string;
}>;

export function writtenMeasureRangeCandidates(
  score: Pick<MusicXmlPlaybackScore, "measureOccurrences">,
  startWrittenMeasure: string | number,
  endWrittenMeasure: string | number,
): readonly WrittenMeasureRangeCandidate[] {
  const start = String(startWrittenMeasure);
  const end = String(endWrittenMeasure);
  const candidates: WrittenMeasureRangeCandidate[] = [];

  score.measureOccurrences.forEach((measure, startIndex) => {
    if (measure.writtenMeasure !== start) return;
    for (
      let endIndex = startIndex;
      endIndex < score.measureOccurrences.length;
      endIndex += 1
    ) {
      const endMeasure = score.measureOccurrences[endIndex];
      if (endMeasure.writtenMeasure !== end) continue;
      candidates.push({
        endMeasureId: endMeasure.id,
        loop: occurrenceRange(measure, endMeasure),
        occurrence: candidates.length + 1,
        startMeasureId: measure.id,
      });
      break;
    }
  });

  return candidates;
}

/**
 * Resolves Difficult Passage written bars against the native playback map.
 * A repeated written range is deliberately rejected unless callers supply
 * explicit occurrence IDs through resolveMeasureOccurrenceRange.
 */
export function resolveWrittenMeasureRange(
  score: Pick<MusicXmlPlaybackScore, "measureOccurrences">,
  startWrittenMeasure: string | number,
  endWrittenMeasure: string | number,
): WrittenMeasureRangeResolution {
  const candidates = writtenMeasureRangeCandidates(
    score,
    startWrittenMeasure,
    endWrittenMeasure,
  );

  if (candidates.length === 0) return { ok: false, reason: "not_found" };
  if (candidates.length > 1) return { ok: false, reason: "ambiguous" };
  return { loop: candidates[0].loop, ok: true };
}

function occurrenceRange(
  start: MeasureOccurrence,
  end: MeasureOccurrence,
): MusicXmlPlaybackLoop {
  return {
    endScoreTime: end.endScoreTime,
    startScoreTime: start.startScoreTime,
  };
}
