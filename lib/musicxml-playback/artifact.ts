import { musicXmlPlaybackCompilerVersion, musicXmlPlaybackSchemaVersion } from "@/lib/musicxml-playback/types";
import type { MusicXmlPlaybackCompilation } from "@/lib/musicxml-playback/types";

const maximumSessionArtifacts = 8;
const sessionArtifacts = new Map<string, MusicXmlPlaybackCompilation>();

export function musicXmlPlaybackArtifactKey(
  sourceFileId: string,
  sourceRevision: string,
) {
  return `musicxml-playback/v${musicXmlPlaybackSchemaVersion}/${encodeURIComponent(sourceFileId)}/${encodeURIComponent(sourceRevision)}`;
}

export function readSessionMusicXmlPlaybackArtifact(
  sourceFileId: string,
  sourceRevision: string,
) {
  const key = musicXmlPlaybackArtifactKey(sourceFileId, sourceRevision);
  const artifact = sessionArtifacts.get(key) ?? null;
  if (artifact && artifact.score.compilerVersion !== musicXmlPlaybackCompilerVersion) {
    sessionArtifacts.delete(key);
    return null;
  }
  if (artifact) {
    sessionArtifacts.delete(key);
    sessionArtifacts.set(key, artifact);
  }
  return artifact;
}

export function writeSessionMusicXmlPlaybackArtifact(
  compilation: MusicXmlPlaybackCompilation,
) {
  const key = musicXmlPlaybackArtifactKey(
    compilation.score.sourceFileId,
    compilation.score.sourceRevision,
  );
  sessionArtifacts.delete(key);
  sessionArtifacts.set(key, compilation);
  while (sessionArtifacts.size > maximumSessionArtifacts) {
    const oldest = sessionArtifacts.keys().next().value;
    if (oldest === undefined) break;
    sessionArtifacts.delete(oldest);
  }
}

export function clearSessionMusicXmlPlaybackArtifacts() {
  sessionArtifacts.clear();
}
