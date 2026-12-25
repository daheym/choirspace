import {
  musicXmlPlaybackCompilerVersion,
  musicXmlPlaybackSchemaVersion,
  type MusicXmlCompatibilityReason,
  type MusicXmlCompatibilityWarning,
  type MusicXmlPartMapping,
} from "@/lib/musicxml-playback/types";
import type {
  MusicXmlPartMappingRow,
  MusicXmlPlaybackAnalysis,
} from "@/types/database";

export type MusicXmlDetectedPart = Readonly<{
  displayName: string;
  instrumentName: string | null;
  sourcePartId: string;
  staffCount: number;
  voiceCount: number;
}>;

export type MusicXmlAnalysisStatus = MusicXmlPlaybackAnalysis["status"];

export type MusicXmlPlaybackAnalysisRelation =
  | MusicXmlPlaybackAnalysis
  | readonly MusicXmlPlaybackAnalysis[]
  | null
  | undefined;

/**
 * PostgREST exposes this reverse composite-FK relationship as an array even
 * though piece_file_id is the analysis table's primary key. Keep the boundary
 * explicit so UI and offline callers always reason about one analysis row.
 */
export function musicXmlPlaybackAnalysisFromRelation(
  relation: MusicXmlPlaybackAnalysisRelation,
): MusicXmlPlaybackAnalysis | null {
  if (Array.isArray(relation)) return relation[0] ?? null;
  return (relation ?? null) as MusicXmlPlaybackAnalysis | null;
}

export function isCurrentMusicXmlAnalysis(
  analysisRelation: MusicXmlPlaybackAnalysisRelation,
  sourceRevision: string,
) {
  const analysis = musicXmlPlaybackAnalysisFromRelation(analysisRelation);
  return Boolean(
    analysis &&
      analysis.source_revision === sourceRevision &&
      analysis.schema_version === musicXmlPlaybackSchemaVersion &&
      analysis.compiler_version === musicXmlPlaybackCompilerVersion,
  );
}

export function musicXmlDetectedParts(value: unknown): MusicXmlDetectedPart[] {
  if (!Array.isArray(value)) return [];

  return value.flatMap((part) => {
    if (
      !part ||
      typeof part !== "object" ||
      typeof (part as MusicXmlDetectedPart).sourcePartId !== "string" ||
      typeof (part as MusicXmlDetectedPart).displayName !== "string"
    ) {
      return [];
    }

    const candidate = part as MusicXmlDetectedPart;
    return [{
      displayName: candidate.displayName,
      instrumentName:
        typeof candidate.instrumentName === "string"
          ? candidate.instrumentName
          : null,
      sourcePartId: candidate.sourcePartId,
      staffCount: Number.isInteger(candidate.staffCount)
        ? candidate.staffCount
        : 0,
      voiceCount: Number.isInteger(candidate.voiceCount)
        ? candidate.voiceCount
        : 0,
    }];
  });
}

export function musicXmlMappingsForCompiler(
  rows: readonly MusicXmlPartMappingRow[] | null | undefined,
  sourceRevision: string,
): Readonly<Record<string, MusicXmlPartMapping>> {
  return Object.fromEntries(
    (rows ?? [])
      .filter((row) => row.source_revision === sourceRevision)
      .map((row) => [
        row.source_part_id,
        {
          role: row.role === "other" ? "ensemble" : row.role,
          voiceGroupId: row.role === "voice" ? row.voice_group_id : null,
        } satisfies MusicXmlPartMapping,
      ]),
  );
}

export function musicXmlAnalysisStatus(input: Readonly<{
  playable: boolean;
  warnings: readonly MusicXmlCompatibilityWarning[];
}>): MusicXmlAnalysisStatus {
  if (!input.playable) return "unavailable";
  return input.warnings.length > 0 ? "ready_with_limitations" : "ready";
}

export function isMusicXmlCompatibilityReason(
  value: string,
): value is MusicXmlCompatibilityReason {
  return [
    "corrupt_source",
    "invalid_tempo_timeline",
    "no_playable_events",
    "part_timeline_mismatch",
    "unsupported_container",
    "unsupported_navigation",
    "unsupported_repeat_structure",
  ].includes(value);
}
