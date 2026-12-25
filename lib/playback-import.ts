/** Set identity shown alongside admin files; manual uploads have no track links. */
export type PlaybackFileMetadata = {
  playback_tracks?: Array<{
    playback_sets: { id: string; name: string; mode: PlaybackImportMode } | null;
  }>;
};

export type PlaybackImportMode = "traditional" | "mixer_ready";
export type PlaybackTrackRole = "voice" | "accompaniment";
export type PlaybackSynchronizationStatus =
  | "unverified"
  | "duration_validated"
  | "invalid";

export type PlaybackVoiceGroupOption = Readonly<{
  id: string;
  name: string;
  shortName?: string | null;
}>;

export type VoiceSuggestion = Readonly<{
  voiceGroupId: string | null;
  confidence: "high" | "unresolved";
  reason: string;
}>;

export type DurationValidation = Readonly<{
  status: PlaybackSynchronizationStatus;
  spreadSeconds: number | null;
  toleranceSeconds: number | null;
}>;

const accompanimentHints = new Set([
  "accomp",
  "accompaniment",
  "backing",
  "begleitung",
  "klavier",
  "piano",
  "keyboard",
  "guitar",
  "gitarre",
  "bassgitarre",
  "ebass",
  "kontrabass",
  "doublebass",
  "organ",
  "orgel",
  "orchestra",
  "orchester",
  "instrumental",
  "drums",
  "schlagzeug",
  "percussion",
  "violin",
  "violine",
  "geige",
  "cello",
  "violoncello",
  "strings",
  "streicher",
  "flute",
  "flote",
  "clarinet",
  "klarinette",
  "saxophone",
  "saxophon",
  "sax",
  "trumpet",
  "trompete",
  "trombone",
  "posaune",
  "harp",
  "harfe",
  "bassoon",
  "fagott",
  "oboe",
  "horn",
  "ukulele",
]);

// Filename aliases are advisory; configured Ensemble Voice Groups remain the
// authority. Never use substring matching (e.g. Alt in Waltz or S in Strings).
const voiceAliases: Readonly<Record<string, string>> = {
  sopran: "soprano", soprano: "soprano", sop: "soprano", sopr: "soprano",
  alt: "alto", alto: "alto", contralto: "alto",
  tenor: "tenor", ten: "tenor",
  bass: "bass", basso: "bass", bas: "bass",
};

function normalizePlaybackText(value: string) {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/gu, "")
    .toLowerCase()
    .replace(/([a-z])([0-9])/gu, "$1 $2")
    .replace(/([0-9])([a-z])/gu, "$1 $2")
    .replace(/[^a-z0-9]+/gu, " ")
    .replace(/\b(?:one|i)\b/gu, "1")
    .replace(/\b(?:two|ii)\b/gu, "2")
    .replace(/\b(?:three|iii)\b/gu, "3")
    .trim()
    .replace(/\s+/gu, " ");
}

export function normalizePlaybackFilename(value: string) {
  return normalizePlaybackText(stripExtension(value));
}

export function suggestPlaybackTrackRole(fileName: string): PlaybackTrackRole {
  const normalized = normalizePlaybackFilename(fileName);
  // A voice WITH accompaniment is a traditional voice playback, not a stem.
  if (/\b(?:with|mit) (?:piano|klavier|accompaniment|begleitung)\b/u.test(normalized)) {
    return "voice";
  }
  const tokens = new Set(normalized.split(" "));
  if (/\b(?:double|upright|electric|e) bass\b/u.test(normalized)) return "accompaniment";
  return [...accompanimentHints].some((hint) => tokens.has(hint))
    ? "accompaniment"
    : "voice";
}

/**
 * Advisory-only matching against the exact Voice Groups configured for the
 * selected Ensemble. A suggestion is returned only when one candidate has a
 * unique, strong lexical match; ties and generic filenames remain unresolved.
 */
export function suggestVoiceGroup(
  fileName: string,
  voiceGroups: readonly PlaybackVoiceGroupOption[],
): VoiceSuggestion {
  const normalizedFile = normalizePlaybackFilename(fileName);
  const fileTokens = canonicalTokens(normalizedFile);
  const scored = voiceGroups
    .map((voiceGroup) => ({
      voiceGroup,
      score: voiceGroupScore(voiceGroup, fileTokens),
    }))
    .sort((left, right) =>
      right.score - left.score || left.voiceGroup.id.localeCompare(right.voiceGroup.id)
    );
  const best = scored[0];
  const runnerUp = scored[1];

  if (!best || best.score < 0.82 || best.score === runnerUp?.score) {
    return {
      voiceGroupId: null,
      confidence: "unresolved",
      reason: best?.score === runnerUp?.score
        ? "ambiguous"
        : "no_strong_match",
    };
  }

  return {
    voiceGroupId: best.voiceGroup.id,
    confidence: "high",
    reason: best.score >= 0.95 ? "exact_name_or_short_name" : "unique_name_tokens",
  };
}

export function validateMixerDurations(
  durations: readonly (number | null)[],
): DurationValidation {
  if (
    durations.length === 0
    || durations.some(
      (duration) => duration === null || !Number.isFinite(duration) || duration <= 0,
    )
  ) {
    return { status: "unverified", spreadSeconds: null, toleranceSeconds: null };
  }

  const numericDurations = durations as number[];
  const minimum = Math.min(...numericDurations);
  const maximum = Math.max(...numericDurations);
  const spreadSeconds = maximum - minimum;
  const toleranceSeconds = Math.max(0.25, maximum * 0.001);

  return {
    status: spreadSeconds <= toleranceSeconds ? "duration_validated" : "invalid",
    spreadSeconds,
    toleranceSeconds,
  };
}

function voiceGroupScore(
  voiceGroup: PlaybackVoiceGroupOption,
  fileTokens: readonly string[],
) {
  const name = canonicalTokens(normalizePlaybackText(voiceGroup.name));
  const shortName = canonicalTokens(normalizePlaybackText(voiceGroup.shortName ?? ""));
  const aliases = [name, shortName].filter((tokens) => tokens.length > 0);
  const number = name.find((token) => /^\d+$/u.test(token));
  if (name[0] && ["soprano", "alto", "tenor", "bass"].includes(name[0])) {
    aliases.push(number ? [name[0][0], number] : [name[0][0]]);
  }
  if (number && name[0]?.length >= 3) {
    for (const length of [3, 4]) aliases.push([name[0].slice(0, length), number]);
  }
  let best = 0;
  for (const alias of aliases) {
    for (let index = 0; index <= fileTokens.length - alias.length; index += 1) {
      if (!alias.every((token, offset) => fileTokens[index + offset] === token)) continue;
      const end = index + alias.length;
      // An unspecified division must not win over a numbered candidate.
      if (/^\d+$/u.test(fileTokens[end] ?? "") && !/^\d+$/u.test(alias.at(-1) ?? "")) continue;
      if (alias.length === 1 && alias[0].length === 1 && end !== fileTokens.length) continue;
      best = Math.max(best, 1);
    }
  }
  // Retain unique configured names such as "Upper Voices" -> "upper", but
  // never guess a numbered division from its unnumbered family name.
  if (!best && !number && name.length > 1 && name[0].length >= 3 && fileTokens.includes(name[0])) {
    best = 0.82;
  }
  return best;
}

function canonicalTokens(normalized: string) {
  return normalized.split(" ").filter(Boolean).map((token) => voiceAliases[token] ?? token);
}

function stripExtension(value: string) {
  const lastSlash = Math.max(value.lastIndexOf("/"), value.lastIndexOf("\\"));
  const name = value.slice(lastSlash + 1);
  const dotIndex = name.lastIndexOf(".");
  return dotIndex > 0 ? name.slice(0, dotIndex) : name;
}
