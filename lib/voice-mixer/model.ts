import type { MeasureMapEntry } from "@/lib/measure-maps";

export type MixerTrackRole = "voice" | "accompaniment";
export type MixerPreset =
  | "learn_my_voice"
  | "ensemble_practice"
  | "my_voice_only"
  | "all_voices";

export type MixerTrackSource = (signal: AbortSignal) => Promise<{
  url: string;
  release: () => void;
}>;

export type VoiceMixerTrack = Readonly<{
  durationSeconds: number;
  encodedAudio?: ArrayBuffer | null;
  id: string;
  label: string;
  pieceFileId: string;
  prepareSource?: MixerTrackSource;
  role: MixerTrackRole;
  signedUrl: string | null;
  voiceGroupId: string | null;
  voiceGroupLabel: string | null;
}>;

export type VoiceMixerPlaybackSet = Readonly<{
  id: string;
  mapEntries: readonly MeasureMapEntry[];
  measureMapId: string | null;
  name: string;
  tracks: readonly VoiceMixerTrack[];
}>;

export type VoiceMixerAvailability = Readonly<{
  issue:
    | "invalid"
    | "load_failed"
    | "tracks_unavailable"
    | "unverified"
    | null;
  sets: readonly VoiceMixerPlaybackSet[];
}>;

export type MixerTrackLevel = Readonly<{
  gain: number;
  muted: boolean;
}>;

export const mixerPresets: readonly MixerPreset[] = [
  "learn_my_voice",
  "ensemble_practice",
  "my_voice_only",
  "all_voices",
];

export function resolveInitialMixerVoice(
  tracks: readonly Pick<VoiceMixerTrack, "role" | "voiceGroupId">[],
  memberVoiceGroupId: string | null,
) {
  if (!memberVoiceGroupId) return null;

  return tracks.some(
    (track) =>
      track.role === "voice" && track.voiceGroupId === memberVoiceGroupId,
  )
    ? memberVoiceGroupId
    : null;
}

export function levelsForMixerPreset(
  tracks: readonly Pick<VoiceMixerTrack, "id" | "role" | "voiceGroupId">[],
  selectedVoiceGroupId: string | null,
  preset: MixerPreset,
): Readonly<Record<string, MixerTrackLevel>> {
  return Object.fromEntries(
    tracks.map((track) => {
      const isMyVoice =
        track.role === "voice" &&
        selectedVoiceGroupId !== null &&
        track.voiceGroupId === selectedVoiceGroupId;
      const gain = presetGain(preset, track.role, isMyVoice);

      return [track.id, { gain, muted: gain === 0 }];
    }),
  );
}

function presetGain(
  preset: MixerPreset,
  role: MixerTrackRole,
  isMyVoice: boolean,
) {
  if (preset === "learn_my_voice") {
    if (isMyVoice) return 1;
    return role === "accompaniment" ? 0.72 : 0.45;
  }
  if (preset === "ensemble_practice") {
    if (isMyVoice) return 0.85;
    return role === "accompaniment" ? 0.72 : 0.62;
  }
  if (preset === "my_voice_only") {
    return isMyVoice ? 1 : 0;
  }

  return role === "accompaniment" ? 0.68 : 0.7;
}

export function clampMixerGain(value: number) {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}
