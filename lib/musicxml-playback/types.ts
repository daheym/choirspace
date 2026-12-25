export const musicXmlPlaybackSchemaVersion = 1 as const;
export const musicXmlPlaybackCompilerVersion = "alphatab-1.8.3-choirspace-3" as const;

export type MusicXmlCompatibilityReason =
  | "corrupt_source"
  | "invalid_tempo_timeline"
  | "no_playable_events"
  | "part_timeline_mismatch"
  | "unsupported_container"
  | "unsupported_navigation"
  | "unsupported_repeat_structure";

export type MusicXmlCompatibilityWarning =
  | "fermata_timing_simplified"
  | "source_note_ids_unavailable";

export type MusicXmlPlaybackCompatibility = Readonly<{
  playable: boolean;
  reasons: readonly MusicXmlCompatibilityReason[];
  warnings: readonly MusicXmlCompatibilityWarning[];
}>;

export type MusicXmlPartRole = "voice" | "accompaniment" | "ensemble" | "unspecified";

export type MusicXmlPartMapping = Readonly<{
  role?: MusicXmlPartRole;
  voiceGroupId?: string | null;
}>;

export type MusicXmlNoteEvent = Readonly<{
  durationScoreTime: number;
  durationTicks: number;
  id: string;
  partId: string;
  pitch: number;
  playbackOccurrence: number;
  sourceNoteId: string | null;
  startScoreTime: number;
  startTick: number;
  velocity: number;
  writtenMeasure: string;
}>;

export type MusicXmlPlaybackPart = Readonly<{
  events: readonly MusicXmlNoteEvent[];
  id: string;
  instrumentName: string | null;
  midiChannels: readonly number[];
  displayName: string;
  role: MusicXmlPartRole;
  sourcePartId: string;
  staffCount: number;
  trackIndex: number;
  voiceCount: number;
  voiceGroupId: string | null;
}>;

export type MeasureOccurrence = Readonly<{
  endScoreTime: number;
  endTick: number;
  id: string;
  occurrence: number;
  sourceMeasureIndex: number;
  startScoreTime: number;
  startTick: number;
  writtenMeasure: string;
}>;

export type MusicXmlTempoEvent = Readonly<{
  bpm: number;
  scoreTime: number;
  tick: number;
}>;

export type MusicXmlPlaybackScore = Readonly<{
  compatibility: MusicXmlPlaybackCompatibility;
  compiler: "alphatab";
  compilerVersion: typeof musicXmlPlaybackCompilerVersion;
  duration: number;
  durationTicks: number;
  measureOccurrences: readonly MeasureOccurrence[];
  midiDivision: number;
  parts: readonly MusicXmlPlaybackPart[];
  sourceFileId: string;
  sourceRevision: string;
  tempoMap: readonly MusicXmlTempoEvent[];
  version: typeof musicXmlPlaybackSchemaVersion;
}>;

export type MusicXmlPlaybackCompilationMetrics = Readonly<{
  artifactBytes: number;
  compileMilliseconds: number;
  parseMilliseconds: number;
  sourceBytes: number;
}>;

export type MusicXmlPlaybackCompilation = Readonly<{
  metrics: MusicXmlPlaybackCompilationMetrics;
  score: MusicXmlPlaybackScore;
}>;

export type MusicXmlPlaybackLoop = Readonly<{
  endScoreTime: number;
  startScoreTime: number;
}>;

export type MusicXmlCompileOptions = Readonly<{
  fallbackTempoBpm?: number;
  mappings?: Readonly<Record<string, MusicXmlPartMapping>>;
  sourceFileId: string;
  sourceFileName?: string | null;
  sourceRevision: string;
}>;
