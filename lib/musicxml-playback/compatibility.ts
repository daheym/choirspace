import type {
  MusicXmlPlaybackCompatibility,
  MusicXmlPlaybackScore,
} from "@/lib/musicxml-playback/types";

export type MusicXmlCompatibilityClassification =
  | "BLOCKED"
  | "PASS"
  | "PASS WITH WARNINGS";

export type MusicXmlSourceMetadata = Readonly<{
  compressed: boolean;
  detectedPartIds: readonly string[];
  detectedStaves: number;
  fileExtension: ".musicxml" | ".mxl" | ".xml" | "unknown";
  musicXmlVersion: string | null;
  sourceApplication: string | null;
}>;

export function classifyMusicXmlCompatibility(
  compatibility: MusicXmlPlaybackCompatibility,
): MusicXmlCompatibilityClassification {
  if (!compatibility.playable || compatibility.reasons.length > 0) {
    return "BLOCKED";
  }
  return compatibility.warnings.length > 0 ? "PASS WITH WARNINGS" : "PASS";
}

export function inspectMusicXmlSource(
  source: string,
  sourceFileName?: string | null,
): MusicXmlSourceMetadata {
  const fileExtension = musicXmlFileExtension(sourceFileName);
  const compressed =
    fileExtension === ".mxl" || source.startsWith("PK\u0003\u0004");
  const rootAttributes = source.match(/<score-partwise\b([^>]*)>/iu)?.[1] ?? "";
  const detectedPartIds = [
    ...source.matchAll(/<score-part\b([^>]*)>/giu),
  ].map((match, index) => attributeValue(match[1], "id") || `part-${index + 1}`);
  const firstMeasureByPart = [
    ...source.matchAll(/<part(?=\s|>)[^>]*>([\s\S]*?)<\/part>/giu),
  ].map((match) => match[1].match(/<measure\b[^>]*>([\s\S]*?)<\/measure>/iu)?.[1] ?? "");
  const detectedStaves = firstMeasureByPart.reduce((count, measure) => {
    const staves = Number.parseInt(elementText(measure, "staves") || "1", 10);
    return count + (Number.isFinite(staves) && staves > 0 ? staves : 1);
  }, 0);

  return {
    compressed,
    detectedPartIds,
    detectedStaves,
    fileExtension,
    musicXmlVersion: attributeValue(rootAttributes, "version") || null,
    sourceApplication: elementText(source, "software") || null,
  };
}

export function playbackEventCount(
  score: Pick<MusicXmlPlaybackScore, "parts">,
) {
  return score.parts.reduce((count, part) => count + part.events.length, 0);
}

function musicXmlFileExtension(sourceFileName?: string | null) {
  const lower = sourceFileName?.toLowerCase() ?? "";
  if (lower.endsWith(".musicxml")) return ".musicxml" as const;
  if (lower.endsWith(".mxl")) return ".mxl" as const;
  if (lower.endsWith(".xml")) return ".xml" as const;
  return "unknown" as const;
}

function elementText(source: string, localName: string) {
  const pattern = new RegExp(
    `<${localName}\\b[^>]*>([\\s\\S]*?)<\\/${localName}>`,
    "iu",
  );
  return decodeXmlEntities(
    (source.match(pattern)?.[1] ?? "").replace(/<[^>]+>/gu, " "),
  )
    .replace(/[\s\u00a0]+/gu, " ")
    .trim();
}

function attributeValue(source: string, attributeName: string) {
  const pattern = new RegExp(
    `\\b${attributeName}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`,
    "iu",
  );
  const match = source.match(pattern);
  return decodeXmlEntities(match?.[1] ?? match?.[2] ?? "");
}

function decodeXmlEntities(value: string) {
  return value
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");
}
