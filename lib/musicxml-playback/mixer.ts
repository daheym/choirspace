import type { MixerPreset } from "@/lib/voice-mixer/model";
import type {
  MusicXmlPlaybackPart,
} from "@/lib/musicxml-playback/types";
import type { MusicXmlPartLevel } from "@/lib/musicxml-playback/transport";

export const musicXmlMixerPresets: readonly MixerPreset[] = [
  "learn_my_voice",
  "ensemble_practice",
  "my_voice_only",
  "all_voices",
];

export function resolveMappedMusicXmlVoice(
  parts: readonly Pick<MusicXmlPlaybackPart, "role" | "voiceGroupId">[],
  memberVoiceGroupId: string | null,
) {
  if (!memberVoiceGroupId) return null;
  return parts.some(
    (part) =>
      part.role === "voice" && part.voiceGroupId === memberVoiceGroupId,
  )
    ? memberVoiceGroupId
    : null;
}

export function levelsForMusicXmlPreset(
  parts: readonly Pick<
    MusicXmlPlaybackPart,
    "id" | "role" | "voiceGroupId"
  >[],
  selectedVoiceGroupId: string | null,
  preset: MixerPreset,
): Readonly<Record<string, MusicXmlPartLevel>> {
  return Object.fromEntries(
    parts.map((part) => {
      const isMyVoice =
        part.role === "ensemble" ||
        (part.role === "voice" &&
          selectedVoiceGroupId !== null &&
          part.voiceGroupId === selectedVoiceGroupId);
      const isAccompaniment = part.role === "accompaniment";
      let gain: number;
      if (preset === "learn_my_voice") {
        gain = isMyVoice ? 1 : isAccompaniment ? 0.72 : 0.45;
      } else if (preset === "ensemble_practice") {
        gain = isMyVoice ? 0.85 : isAccompaniment ? 0.72 : 0.62;
      } else if (preset === "my_voice_only") {
        gain = isMyVoice ? 1 : 0;
      } else {
        gain = isAccompaniment ? 0.68 : 0.7;
      }
      return [part.id, { gain, muted: gain === 0 }];
    }),
  );
}
