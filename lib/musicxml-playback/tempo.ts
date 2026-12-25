export type MusicXmlPlaybackTempoSettings = Readonly<{
  defaultTempoBpm?: number;
  minTempoBpm?: number;
  maxTempoBpm?: number;
}>;

/** File settings use absolute quarter-note BPM; the source timeline stays intact. */
export function musicXmlPlaybackTempoSettings(file: Readonly<{
  musicxml_default_tempo_bpm?: number | null;
  musicxml_min_tempo_bpm?: number | null;
  musicxml_max_tempo_bpm?: number | null;
}>) {
  const minTempoBpm = boundedBpm(file.musicxml_min_tempo_bpm, 40);
  const maxTempoBpm = Math.max(minTempoBpm, boundedBpm(file.musicxml_max_tempo_bpm, 200));
  const defaultTempoBpm = Math.max(minTempoBpm, Math.min(maxTempoBpm, boundedBpm(file.musicxml_default_tempo_bpm, 100)));
  return { defaultTempoBpm, minTempoBpm, maxTempoBpm };
}

export function resolveMusicXmlPlaybackTempo(baseTempoBpm: number, settings: MusicXmlPlaybackTempoSettings) {
  const base = positiveBpm(baseTempoBpm, 120);
  const minTempoBpm = positiveBpm(settings.minTempoBpm, base * 0.5);
  const maxTempoBpm = Math.max(minTempoBpm, positiveBpm(settings.maxTempoBpm, base * 2));
  const defaultTempoBpm = Math.max(minTempoBpm, Math.min(maxTempoBpm, positiveBpm(settings.defaultTempoBpm, base)));
  return { baseTempoBpm: base, defaultTempoBpm, minTempoBpm, maxTempoBpm,
    initialTempoScale: defaultTempoBpm / base, minTempoScale: minTempoBpm / base, maxTempoScale: maxTempoBpm / base };
}

function positiveBpm(value: number | null | undefined, fallback: number) {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback;
}

function boundedBpm(value: number | null | undefined, fallback: number) {
  return Math.max(40, Math.min(200, positiveBpm(value, fallback)));
}
