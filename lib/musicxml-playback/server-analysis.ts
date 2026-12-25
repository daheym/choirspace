import "server-only";

import { withSignedUrls } from "@/lib/files";
import {
  musicXmlAnalysisStatus,
  musicXmlDetectedParts,
  type MusicXmlDetectedPart,
} from "@/lib/musicxml-playback/analysis";
import { compileMusicXmlIsolated, withMusicXmlAnalysisBudget } from "./server-compile";
import { MUSICXML_MAX_BYTES } from "./resource-limits";
import { readBoundedText } from "@/lib/bounded-text";
import {
  musicXmlPlaybackCompilerVersion,
  musicXmlPlaybackSchemaVersion,
} from "@/lib/musicxml-playback/types";
import type { createClient } from "@/lib/supabase/server";
import type { ChoirContext } from "@/lib/access/choir-context";
import type { PieceFile } from "@/types/database";

type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>;

export type MusicXmlServerAnalysisResult = Readonly<{
  errorCode: string | null;
  playable: boolean | null;
  status: "analysis_failed" | "ready" | "ready_with_limitations" | "unavailable";
}>;

export async function analyzeAndPersistMusicXmlPieceFile(
  supabase: SupabaseServerClient,
  choirContext: Pick<
    ChoirContext,
    "guestAccessExpiresAt" | "organizationId" | "role" | "status"
  >,
  file: PieceFile,
): Promise<MusicXmlServerAnalysisResult> {
  if (file.file_type !== "musicxml") {
    return { errorCode: "not_musicxml", playable: null, status: "analysis_failed" };
  }

  try {
    const { data: previous } = await supabase
      .from("musicxml_playback_analyses")
      .select("source_revision, compiler_version, schema_version, status, playable, detected_parts")
      .eq("piece_file_id", file.id)
      .maybeSingle();
    // A playable revision without usable parts cannot populate the mapping
    // editor. Let an admin rebuild it even when the compiler version matches.
    if (
      previous?.source_revision === file.storage_path &&
      previous.compiler_version === musicXmlPlaybackCompilerVersion &&
      previous.schema_version === musicXmlPlaybackSchemaVersion &&
      (previous.status === "unavailable" ||
        (["ready", "ready_with_limitations"].includes(previous.status) &&
          musicXmlDetectedParts(previous.detected_parts).length > 0))
    ) {
      return {
        errorCode: null,
        playable: previous.playable,
        status: previous.status as MusicXmlServerAnalysisResult["status"],
      };
    }

    return await withMusicXmlAnalysisBudget(async () => {
      const [signedFile] = await withSignedUrls(supabase, [file], choirContext);
      if (!signedFile?.signedUrl) throw new Error("source_unavailable");

      const response = await fetch(signedFile.signedUrl, { cache: "no-store", signal: AbortSignal.timeout(10_000) });
      if (!response.ok) throw new Error("source_unavailable");

      const sourceXml = await readBoundedText(response, MUSICXML_MAX_BYTES);
      const compilation = await compileMusicXmlIsolated(
        sourceXml,
        {
          fallbackTempoBpm: file.musicxml_default_tempo_bpm,
          sourceFileId: file.id,
          sourceFileName: file.storage_path.split("/").at(-1),
          sourceRevision: file.storage_path,
        },
      );
      const compatibility = compilation.score.compatibility;
      const detectedParts: MusicXmlDetectedPart[] = compilation.score.parts.map(
        (part) => ({
          displayName: part.displayName,
          instrumentName: part.instrumentName,
          sourcePartId: part.sourcePartId,
          staffCount: part.staffCount,
          voiceCount: part.voiceCount,
        }),
      );
      const status = musicXmlAnalysisStatus(compatibility);
      const { error } = await supabase
        .from("musicxml_playback_analyses")
        .upsert({
          analysis_error_code: null,
          analyzed_at: new Date().toISOString(),
          compiler_version: musicXmlPlaybackCompilerVersion,
          detected_parts: detectedParts,
          piece_file_id: file.id,
          playable: compatibility.playable,
          reasons: [...compatibility.reasons],
          schema_version: musicXmlPlaybackSchemaVersion,
          source_revision: file.storage_path,
          status,
          warnings: [...compatibility.warnings],
        }, { onConflict: "piece_file_id" });
      if (error) throw new Error(error.message);

      return { errorCode: null, playable: compatibility.playable, status };
    });
  } catch (error) {
    console.error("MusicXML Piece analysis failed", {
      error,
      pieceFileId: file.id,
      sourceRevision: file.storage_path,
    });
    return {
      errorCode: "analysis_failed",
      playable: null,
      status: "analysis_failed",
    };
  }
}
