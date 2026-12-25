import type { midi, model } from "@coderline/alphatab";
import { assertMusicXmlResourceBounds, MUSICXML_MAX_EVENTS, MUSICXML_MAX_ARTIFACT_BYTES } from "./resource-limits";
import {
  musicXmlPlaybackCompilerVersion,
  musicXmlPlaybackSchemaVersion,
  type MeasureOccurrence,
  type MusicXmlCompileOptions,
  type MusicXmlCompatibilityReason,
  type MusicXmlCompatibilityWarning,
  type MusicXmlNoteEvent,
  type MusicXmlPlaybackCompilation,
  type MusicXmlPlaybackPart,
  type MusicXmlPlaybackScore,
} from "@/lib/musicxml-playback/types";

type AlphaTabRuntime = Pick<
  typeof import("@coderline/alphatab"),
  "Settings" | "importer" | "midi"
>;

type MusicXmlPartMetadata = Readonly<{
  instrumentName: string | null;
  name: string;
  sourcePartId: string;
}>;

type CompileInput = Readonly<{
  fallbackTempoBpm?: number;
  mappings?: MusicXmlCompileOptions["mappings"];
  midiFile: midi.MidiFile;
  score: model.Score;
  sourceFileId: string;
  sourceRevision: string;
  sourceXml: string;
  tickLookup: midi.MidiTickLookup;
}>;

type MidiEventTypes = Pick<
  typeof import("@coderline/alphatab").midi.MidiEventType,
  "NoteOff" | "NoteOn" | "TempoChange"
>;

const defaultTempoBpm = 100;

export function compileMusicXmlWithAlphaTab(
  sourceXml: string,
  alphaTab: AlphaTabRuntime,
  options: MusicXmlCompileOptions,
): MusicXmlPlaybackCompilation {
  assertMusicXmlResourceBounds(sourceXml);
  const sourceBytes = new TextEncoder().encode(sourceXml);
  const started = now();
  if (isUnsupportedMxl(sourceXml, options.sourceFileName)) {
    return failedCompilation(
      options,
      sourceBytes.byteLength,
      "unsupported_container",
      now() - started,
    );
  }
  if (
    !/<score-partwise\b/iu.test(sourceXml) ||
    !/<\/score-partwise>/iu.test(sourceXml)
  ) {
    return failedCompilation(
      options,
      sourceBytes.byteLength,
      "corrupt_source",
      now() - started,
    );
  }

  try {
    const settings = new alphaTab.Settings();
    settings.importer.mergePartGroupsInMusicXml = false;
    const parseStarted = now();
    const score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(
      new TextEncoder().encode(normalizePitchedInstrumentReferences(sourceXml)),
      settings,
    );
    const parseMilliseconds = now() - parseStarted;

    const compileStarted = now();
    const midiFile = new alphaTab.midi.MidiFile();
    const addEvent = midiFile.addEvent.bind(midiFile);
    let eventCount = 0;
    midiFile.addEvent = (event) => {
      if (++eventCount > MUSICXML_MAX_EVENTS) throw new Error("musicxml_resource_limit");
      addEvent(event);
    };
    midiFile.format = alphaTab.midi.MidiFileFormat.MultiTrack;
    const handler = new alphaTab.midi.AlphaSynthMidiFileHandler(midiFile);
    const generator = new alphaTab.midi.MidiFileGenerator(
      score,
      settings,
      handler,
    );
    generator.applyTranspositionPitches = false;
    generator.generate();
    const playbackScore = compileAlphaTabPlaybackScore(
      {
        fallbackTempoBpm: options.fallbackTempoBpm,
        mappings: options.mappings,
        midiFile,
        score,
        sourceFileId: options.sourceFileId,
        sourceRevision: options.sourceRevision,
        sourceXml,
        tickLookup: generator.tickLookup,
      },
      alphaTab.midi.MidiEventType,
    );
    const compileMilliseconds = now() - compileStarted;
    const artifactBytes = serializedSize(playbackScore);
    if (artifactBytes > MUSICXML_MAX_ARTIFACT_BYTES) throw new Error("musicxml_resource_limit");

    return {
      metrics: {
        artifactBytes,
        compileMilliseconds,
        parseMilliseconds,
        sourceBytes: sourceBytes.byteLength,
      },
      score: playbackScore,
    };
  } catch {
    return failedCompilation(
      options,
      sourceBytes.byteLength,
      "corrupt_source",
      now() - started,
    );
  }
}

// alphaTab 1.8.3 assigns a percussion articulation to any note with an
// <instrument> reference, even when it has an ordinary <pitch>. Sibelius's
// NotePerformer exports attach this reference to every sung/piano note; absent
// midi-unpitched metadata, the resulting articulation plays MIDI key 0.
// Remove only these redundant pitched-note references in the playback copy.
// Keep the original source for OSMD/metadata and retain real percussion mapping.
export function normalizePitchedInstrumentReferences(sourceXml: string) {
  const percussionInstruments = new Set<string>();
  for (const match of sourceXml.matchAll(/<midi-instrument\b([^>]*)>([\s\S]*?)<\/midi-instrument>/giu)) {
    if (/<midi-unpitched\b/iu.test(match[2])) {
      percussionInstruments.add(attributeValue(match[1], "id"));
    }
  }
  return sourceXml.replace(
    /<part(?=\s|>)[^>]*>[\s\S]*?<\/part>/giu,
    (part) => {
      // Conservatively leave percussion-clef parts (including mixed staves)
      // alone: some exporters represent drum notation with pitched elements.
      if (/<sign\b[^>]*>\s*percussion\s*<\/sign>/iu.test(part)) return part;
      return part.replace(/<note\b[^>]*>[\s\S]*?<\/note>/giu, (note) => {
        if (!/<pitch\b/iu.test(note)) return note;
        return note.replace(
          /<instrument\b([^>]*?)(?:\/\s*>|>\s*<\/instrument>)/giu,
          (reference, attributes: string) =>
            percussionInstruments.has(attributeValue(attributes, "id")) ? reference : "",
        );
      });
    },
  );
}

export function compileAlphaTabPlaybackScore(
  input: CompileInput,
  eventTypes: MidiEventTypes,
): MusicXmlPlaybackScore {
  const fallbackTempoBpm = normalizeTempo(
    input.fallbackTempoBpm ?? input.score.tempo ?? defaultTempoBpm,
  );
  const allEvents = input.midiFile.tracks
    .flatMap((track) => track.events)
    .sort(compareMidiEvents);
  const { invalid: invalidTempoTimeline, values: tempoEvents } =
    buildTempoEvents(allEvents, fallbackTempoBpm, eventTypes);
  const tickToSeconds = createTickToSeconds(
    input.midiFile.division,
    tempoEvents,
  );
  const partMetadata = extractMusicXmlPartMetadata(input.sourceXml);
  const writtenMeasureNumbers = extractWrittenMeasureNumbers(input.sourceXml);
  const measureOccurrences = buildMeasureOccurrences(
    input.tickLookup,
    input.midiFile.tickShift,
    writtenMeasureNumbers,
    tickToSeconds,
  );
  const parts = input.score.tracks.map((track, trackIndex) =>
    buildPlaybackPart({
      allEvents,
      eventTypes,
      mappings: input.mappings,
      measureOccurrences,
      metadata: partMetadata[trackIndex],
      tickToSeconds,
      track,
      trackIndex,
    }),
  );
  const durationTicks = Math.max(
    0,
    ...measureOccurrences.map((measure) => measure.endTick),
    ...parts.flatMap((part) =>
      part.events.map((event) => event.startTick + event.durationTicks),
    ),
    ...allEvents.map((event) => event.tick),
  );
  const reasons = analyzeCompatibility(
    input.sourceXml,
    partMetadata.length,
    parts,
    invalidTempoTimeline,
  );
  const warnings: MusicXmlCompatibilityWarning[] = [];
  if (/<fermata\b/iu.test(input.sourceXml)) {
    warnings.push("fermata_timing_simplified");
  }
  if (parts.some((part) => part.events.length > 0)) {
    warnings.push("source_note_ids_unavailable");
  }

  return {
    compatibility: {
      playable: reasons.length === 0,
      reasons,
      warnings,
    },
    compiler: "alphatab",
    compilerVersion: musicXmlPlaybackCompilerVersion,
    duration: tickToSeconds(durationTicks),
    durationTicks,
    measureOccurrences,
    midiDivision: input.midiFile.division,
    parts,
    sourceFileId: input.sourceFileId,
    sourceRevision: input.sourceRevision,
    tempoMap: tempoEvents.map((event) => ({
      ...event,
      scoreTime: tickToSeconds(event.tick),
    })),
    version: musicXmlPlaybackSchemaVersion,
  };
}

function analyzeCompatibility(
  sourceXml: string,
  metadataPartCount: number,
  parts: readonly MusicXmlPlaybackPart[],
  invalidTempoTimeline: boolean,
) {
  const reasons = new Set<MusicXmlCompatibilityReason>();
  if (invalidTempoTimeline) reasons.add("invalid_tempo_timeline");
  if (!parts.some((part) => part.events.length > 0)) {
    reasons.add("no_playable_events");
  }
  const sourceStructure = analyzePartStructures(sourceXml);
  if (
    sourceStructure.partTimelineMismatch ||
    metadataPartCount !== parts.length
  ) {
    reasons.add("part_timeline_mismatch");
  }
  if (sourceStructure.unsupportedRepeatStructure) {
    reasons.add("unsupported_repeat_structure");
  }
  if (
    /<sound\b[^>]*(?:dacapo|dalsegno|tocoda|segno|coda)\s*=/iu.test(
      sourceXml,
    )
  ) {
    reasons.add("unsupported_navigation");
  }
  return [...reasons];
}

function analyzePartStructures(sourceXml: string) {
  const partBodies: string[] = [];
  const partPattern = /<part(?=\s|>)[^>]*>([\s\S]*?)<\/part>/giu;
  let partMatch: RegExpExecArray | null;
  while ((partMatch = partPattern.exec(sourceXml))) {
    partBodies.push(partMatch[1]);
  }
  if (partBodies.length < 2) {
    return { partTimelineMismatch: false, unsupportedRepeatStructure: false };
  }

  const signatures = partBodies.map(partStructureSignature);
  return {
    partTimelineMismatch: signatures.some(
      (signature) => signature.timeline !== signatures[0].timeline,
    ),
    unsupportedRepeatStructure: signatures.some(
      (signature) => signature.nestedRepeat,
    ),
  };
}

function partStructureSignature(partBody: string) {
  const measures: string[] = [];
  let repeatDepth = 0;
  let nestedRepeat = false;
  const measurePattern = /<measure\b([^>]*)>([\s\S]*?)<\/measure>/giu;
  let measureMatch: RegExpExecArray | null;
  while ((measureMatch = measurePattern.exec(partBody))) {
    const body = measureMatch[2];
    const directions = [...body.matchAll(/<repeat\b[^>]*\bdirection\s*=\s*["']([^"']+)["'][^>]*\/?>/giu)]
      .map((match) => match[1].toLowerCase());
    for (const direction of directions) {
      if (direction === "forward") {
        repeatDepth += 1;
        if (repeatDepth > 1) nestedRepeat = true;
      } else if (direction === "backward") {
        repeatDepth = Math.max(0, repeatDepth - 1);
      }
    }
    const endings = [...body.matchAll(/<ending\b([^>]*)>/giu)]
      .map((match) => {
        const number = attributeValue(match[1], "number");
        const type = attributeValue(match[1], "type");
        return `${number}:${type}`;
      })
      .sort();
    measures.push(
      JSON.stringify({
        endings,
        number: attributeValue(measureMatch[1], "number"),
        repeats: directions,
      }),
    );
  }
  return { nestedRepeat, timeline: measures.join("|") };
}

function buildTempoEvents(
  events: readonly midi.MidiEvent[],
  fallbackTempoBpm: number,
  eventTypes: MidiEventTypes,
) {
  const byTick = new Map<number, number>();
  let invalid = false;
  for (const event of events) {
    if (event.type !== eventTypes.TempoChange) continue;
    const bpm = (event as midi.TempoChangeEvent).beatsPerMinute;
    if (!Number.isFinite(bpm) || bpm <= 0 || event.tick < 0) {
      invalid = true;
      continue;
    }
    byTick.set(event.tick, bpm);
  }
  if (!byTick.has(0)) byTick.set(0, fallbackTempoBpm);
  return {
    invalid,
    values: [...byTick]
      .map(([tick, bpm]) => ({ bpm, tick }))
      .sort((left, right) => left.tick - right.tick),
  };
}

function createTickToSeconds(
  division: number,
  tempoEvents: readonly Readonly<{ bpm: number; tick: number }>[],
) {
  const safeDivision = Number.isFinite(division) && division > 0 ? division : 960;
  const segments: Array<{ bpm: number; seconds: number; tick: number }> = [];
  let seconds = 0;
  for (const event of tempoEvents) {
    const previous = segments.at(-1);
    if (previous) {
      seconds += ((event.tick - previous.tick) * 60) / (previous.bpm * safeDivision);
    }
    segments.push({ bpm: event.bpm, seconds, tick: event.tick });
  }
  return (tick: number) => {
    const safeTick = Math.max(0, tick);
    let segment = segments[0];
    for (const candidate of segments) {
      if (candidate.tick > safeTick) break;
      segment = candidate;
    }
    return segment.seconds + ((safeTick - segment.tick) * 60) / (segment.bpm * safeDivision);
  };
}

function buildMeasureOccurrences(
  tickLookup: midi.MidiTickLookup,
  tickShift: number,
  writtenMeasureNumbers: readonly string[],
  tickToSeconds: (tick: number) => number,
): MeasureOccurrence[] {
  const occurrenceByMeasure = new Map<number, number>();
  return tickLookup.masterBars.map((lookup) => {
    const sourceMeasureIndex = lookup.masterBar.index;
    const occurrence = (occurrenceByMeasure.get(sourceMeasureIndex) ?? 0) + 1;
    occurrenceByMeasure.set(sourceMeasureIndex, occurrence);
    const startTick = Math.max(0, lookup.start + tickShift);
    const endTick = Math.max(startTick, lookup.end + tickShift);
    const writtenMeasure =
      writtenMeasureNumbers[sourceMeasureIndex] ?? String(sourceMeasureIndex + 1);
    return {
      endScoreTime: tickToSeconds(endTick),
      endTick,
      id: `measure-${sourceMeasureIndex + 1}-occurrence-${occurrence}`,
      occurrence,
      sourceMeasureIndex,
      startScoreTime: tickToSeconds(startTick),
      startTick,
      writtenMeasure,
    };
  });
}

function buildPlaybackPart({
  allEvents,
  eventTypes,
  mappings,
  measureOccurrences,
  metadata,
  tickToSeconds,
  track,
  trackIndex,
}: {
  allEvents: readonly midi.MidiEvent[];
  eventTypes: MidiEventTypes;
  mappings: MusicXmlCompileOptions["mappings"];
  measureOccurrences: readonly MeasureOccurrence[];
  metadata: MusicXmlPartMetadata | undefined;
  tickToSeconds: (tick: number) => number;
  track: model.Track;
  trackIndex: number;
}): MusicXmlPlaybackPart {
  const sourcePartId = metadata?.sourcePartId || `track-${trackIndex + 1}`;
  const partId = sourcePartId;
  const activeNotes = new Map<string, Array<{ startTick: number; velocity: number }>>();
  const events: MusicXmlNoteEvent[] = [];
  const midiChannels = new Set<number>();
  let eventOrdinal = 0;

  const finishNote = (channel: number, pitch: number, endTick: number) => {
    const key = `${channel}:${pitch}`;
    const active = activeNotes.get(key);
    const started = active?.shift();
    if (!started) return;
    if (active?.length === 0) activeNotes.delete(key);
    if (endTick <= started.startTick) return;
    const measure = measureAtTick(measureOccurrences, started.startTick);
    if (!measure) return;
    const startScoreTime = tickToSeconds(started.startTick);
    eventOrdinal += 1;
    events.push({
      durationScoreTime: tickToSeconds(endTick) - startScoreTime,
      durationTicks: endTick - started.startTick,
      id: `${partId}:event:${eventOrdinal}`,
      partId,
      pitch,
      playbackOccurrence: measure.occurrence,
      sourceNoteId: null,
      startScoreTime,
      startTick: started.startTick,
      velocity: started.velocity,
      writtenMeasure: measure.writtenMeasure,
    });
  };

  for (const event of allEvents) {
    if (event.track !== trackIndex) continue;
    if (event.type === eventTypes.NoteOn) {
      const note = event as midi.NoteOnEvent;
      midiChannels.add(note.channel);
      if (note.noteVelocity === 0) {
        finishNote(note.channel, note.noteKey, note.tick);
      } else {
        const key = `${note.channel}:${note.noteKey}`;
        const active = activeNotes.get(key) ?? [];
        active.push({ startTick: note.tick, velocity: note.noteVelocity });
        activeNotes.set(key, active);
      }
    } else if (event.type === eventTypes.NoteOff) {
      const note = event as midi.NoteOffEvent;
      midiChannels.add(note.channel);
      finishNote(note.channel, note.noteKey, note.tick);
    }
  }

  events.sort((left, right) => left.startTick - right.startTick || left.pitch - right.pitch);
  const voices = new Set<string>();
  track.staves.forEach((staff, staffIndex) => {
    staff.bars.forEach((bar) => {
      bar.voices.forEach((voice) => {
        if (!voice.isEmpty) voices.add(`${staffIndex}:${voice.index}`);
      });
    });
  });
  const mapping = mappings?.[sourcePartId];
  return {
    displayName: normalizeText(metadata?.name || track.name) || sourcePartId,
    events,
    id: partId,
    instrumentName: metadata?.instrumentName ?? null,
    midiChannels: [...midiChannels].sort((left, right) => left - right),
    role: mapping?.role ?? "unspecified",
    sourcePartId,
    staffCount: track.staves.length,
    trackIndex,
    voiceCount: voices.size,
    voiceGroupId: mapping?.voiceGroupId ?? null,
  };
}

function measureAtTick(measures: readonly MeasureOccurrence[], tick: number) {
  let candidate: MeasureOccurrence | null = null;
  for (const measure of measures) {
    if (measure.startTick > tick) break;
    candidate = measure;
    if (tick < measure.endTick) return measure;
  }
  return candidate;
}

function extractMusicXmlPartMetadata(sourceXml: string) {
  const partList = sourceXml.match(/<part-list\b[^>]*>([\s\S]*?)<\/part-list>/iu)?.[1];
  if (!partList) return [];
  const parts: MusicXmlPartMetadata[] = [];
  const pattern = /<score-part\b([^>]*)>([\s\S]*?)<\/score-part>/giu;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(partList))) {
    const sourcePartId = attributeValue(match[1], "id") || `part-${parts.length + 1}`;
    const body = match[2];
    parts.push({
      instrumentName: elementText(body, "instrument-name") || null,
      name: elementText(body, "part-name") || sourcePartId,
      sourcePartId,
    });
  }
  return parts;
}

function extractWrittenMeasureNumbers(sourceXml: string) {
  const firstPart = sourceXml.match(/<part(?=\s|>)[^>]*>([\s\S]*?)<\/part>/iu)?.[1];
  if (!firstPart) return [];
  const numbers: string[] = [];
  const pattern = /<measure\b([^>]*)>/giu;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(firstPart))) {
    numbers.push(attributeValue(match[1], "number") || String(numbers.length + 1));
  }
  return numbers;
}

function elementText(source: string, localName: string) {
  const pattern = new RegExp(`<${localName}\\b[^>]*>([\\s\\S]*?)<\\/${localName}>`, "iu");
  const value = source.match(pattern)?.[1] ?? "";
  return normalizeText(decodeXmlEntities(value.replace(/<[^>]+>/gu, " ")));
}

function attributeValue(source: string, attributeName: string) {
  const pattern = new RegExp(`\\b${attributeName}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "iu");
  const match = source.match(pattern);
  return decodeXmlEntities(match?.[1] ?? match?.[2] ?? "");
}

function decodeXmlEntities(value: string) {
  return value
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&")
    .replace(/&#(\d+);/gu, (_, code: string) => String.fromCodePoint(Number.parseInt(code, 10)))
    .replace(/&#x([\da-f]+);/giu, (_, code: string) => String.fromCodePoint(Number.parseInt(code, 16)));
}

function failedCompilation(
  options: MusicXmlCompileOptions,
  sourceBytes: number,
  reason: MusicXmlCompatibilityReason,
  parseMilliseconds: number,
): MusicXmlPlaybackCompilation {
  const score: MusicXmlPlaybackScore = {
    compatibility: { playable: false, reasons: [reason], warnings: [] },
    compiler: "alphatab",
    compilerVersion: musicXmlPlaybackCompilerVersion,
    duration: 0,
    durationTicks: 0,
    measureOccurrences: [],
    midiDivision: 960,
    parts: [],
    sourceFileId: options.sourceFileId,
    sourceRevision: options.sourceRevision,
    tempoMap: [],
    version: musicXmlPlaybackSchemaVersion,
  };
  return {
    metrics: {
      artifactBytes: serializedSize(score),
      compileMilliseconds: 0,
      parseMilliseconds,
      sourceBytes,
    },
    score,
  };
}

function isUnsupportedMxl(sourceXml: string, sourceFileName?: string | null) {
  return sourceFileName?.toLowerCase().endsWith(".mxl") === true || sourceXml.startsWith("PK\u0003\u0004");
}

function serializedSize(value: unknown) {
  return new TextEncoder().encode(JSON.stringify(value)).byteLength;
}

function normalizeText(value: string) {
  return value.replace(/[\s\u00a0]+/gu, " ").trim();
}

function compareMidiEvents(left: midi.MidiEvent, right: midi.MidiEvent) {
  return left.tick - right.tick || left.track - right.track;
}

function normalizeTempo(value: number) {
  return Number.isFinite(value) && value > 0 ? value : defaultTempoBpm;
}

function now() {
  return globalThis.performance?.now() ?? Date.now();
}
