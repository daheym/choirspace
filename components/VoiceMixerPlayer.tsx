"use client";

import { useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { PracticePlaybackControls } from "@/components/PracticeAudioPlayer";
import { resolveMeasureRangeToLoop } from "@/lib/measure-maps";
import {
  levelsForMixerPreset,
  mixerPresets,
  resolveInitialMixerVoice,
  type MixerPreset,
  type MixerTrackLevel,
  type VoiceMixerPlaybackSet,
  type VoiceMixerTrack,
} from "@/lib/voice-mixer/model";
import { useVoiceMixer } from "@/lib/voice-mixer/use-voice-mixer";

export type VoiceMixerInitialPassage = Readonly<{
  defaultTempoPercent: number;
  endMeasure: number;
  id: string;
  playbackSetId: string;
  startMeasure: number;
  title: string;
}>;

type PresetSelection = MixerPreset | "custom";
type VoiceTrackGroup = Readonly<{
  id: string;
  label: string;
  tracks: readonly VoiceMixerTrack[];
}>;
const emptyMixerTracks: readonly VoiceMixerTrack[] = [];
const focusClass =
  "outline-none focus-visible:ring-2 focus-visible:ring-teal-700 focus-visible:ring-offset-2";

export function VoiceMixerPlayer({
  initialPassage = null,
  memberVoiceGroupId,
  playbackSets,
}: {
  initialPassage?: VoiceMixerInitialPassage | null;
  memberVoiceGroupId: string | null;
  playbackSets: readonly VoiceMixerPlaybackSet[];
}) {
  const t = useTranslations("voiceMixer");
  const [selectedSetId, setSelectedSetId] = useState(
    initialPassage?.playbackSetId ?? playbackSets[0]?.id ?? "",
  );
  const playbackSet =
    playbackSets.find((set) => set.id === selectedSetId) ?? playbackSets[0];
  const tracks = playbackSet?.tracks ?? emptyMixerTracks;
  const [selectedVoiceGroupId, setSelectedVoiceGroupId] = useState<string | null>(
    () => resolveInitialMixerVoice(tracks, memberVoiceGroupId),
  );
  const [preset, setPreset] = useState<PresetSelection>("learn_my_voice");
  const [levels, setLevels] = useState<Readonly<Record<string, MixerTrackLevel>>>(
    () => levelsForMixerPreset(tracks, selectedVoiceGroupId, "learn_my_voice"),
  );
  const mixer = useVoiceMixer(tracks);
  const {
    setTrackGain,
    setTrackMuted,
  } = mixer;
  const ready = mixer.status === "ready" || mixer.status === "paused" || mixer.status === "playing";
  const {
    accompanimentTracks,
    otherVoiceGroups,
    otherVoiceTrackCount,
    selectedVoiceGroup,
    voiceOptions,
  } = useMemo(() => {
    const nextAccompanimentTracks: VoiceMixerTrack[] = [];
    const voiceGroupMap = new Map<
      string,
      { id: string; label: string; tracks: VoiceMixerTrack[] }
    >();

    for (const track of tracks) {
      if (track.role === "accompaniment") {
        nextAccompanimentTracks.push(track);
        continue;
      }
      if (!track.voiceGroupId || !track.voiceGroupLabel) {
        continue;
      }

      const existingGroup = voiceGroupMap.get(track.voiceGroupId);
      if (existingGroup) {
        existingGroup.tracks.push(track);
      } else {
        voiceGroupMap.set(track.voiceGroupId, {
          id: track.voiceGroupId,
          label: track.voiceGroupLabel,
          tracks: [track],
        });
      }
    }

    const nextVoiceGroups = Array.from(voiceGroupMap.values());
    const nextOtherVoiceGroups = nextVoiceGroups.filter(
      (group) => group.id !== selectedVoiceGroupId,
    );
    return {
      accompanimentTracks: nextAccompanimentTracks,
      otherVoiceGroups: nextOtherVoiceGroups,
      otherVoiceTrackCount: nextOtherVoiceGroups.reduce(
        (count, group) => count + group.tracks.length,
        0,
      ),
      selectedVoiceGroup: nextVoiceGroups.find(
        (group) => group.id === selectedVoiceGroupId,
      ) ?? null,
      voiceOptions: nextVoiceGroups.map(
        (group) => [group.id, group.label] as const,
      ),
    };
  }, [selectedVoiceGroupId, tracks]);
  const currentBar = useMemo(() => {
    const entry = playbackSet?.mapEntries.find(
      (candidate) =>
        candidate.startSeconds !== null &&
        candidate.endSeconds !== null &&
        mixer.position >= candidate.startSeconds &&
        mixer.position < candidate.endSeconds,
    );
    return entry?.internalMeasure ?? null;
  }, [mixer.position, playbackSet?.mapEntries]);

  useEffect(() => {
    if (!ready) return;
    for (const [trackId, level] of Object.entries(levels)) {
      setTrackGain(trackId, level.gain);
      setTrackMuted(trackId, level.muted);
    }
  }, [levels, ready, setTrackGain, setTrackMuted]);

  if (!playbackSet) return null;

  function applyPreset(nextPreset: MixerPreset) {
    const nextLevels = levelsForMixerPreset(
      tracks,
      selectedVoiceGroupId,
      nextPreset,
    );
    setPreset(nextPreset);
    setLevels(nextLevels);
  }

  function changePlaybackSet(playbackSetId: string) {
    const nextSet = playbackSets.find((set) => set.id === playbackSetId);
    if (!nextSet) return;
    const nextVoice = resolveInitialMixerVoice(nextSet.tracks, memberVoiceGroupId);
    setSelectedSetId(playbackSetId);
    setSelectedVoiceGroupId(nextVoice);
    setPreset("learn_my_voice");
    setLevels(levelsForMixerPreset(nextSet.tracks, nextVoice, "learn_my_voice"));
  }

  function selectVoice(voiceGroupId: string) {
    const nextVoice = voiceGroupId || null;
    setSelectedVoiceGroupId(nextVoice);
    const effectivePreset = preset === "custom" ? "learn_my_voice" : preset;
    setPreset(effectivePreset);
    setLevels(levelsForMixerPreset(tracks, nextVoice, effectivePreset));
  }

  function updateLevel(trackId: string, patch: Partial<MixerTrackLevel>) {
    setPreset("custom");
    setLevels((current) => ({
      ...current,
      [trackId]: {
        gain: current[trackId]?.gain ?? 0.7,
        muted: current[trackId]?.muted ?? false,
        ...patch,
      },
    }));
  }

  const activePassage = initialPassage?.playbackSetId === playbackSet.id ? initialPassage : null;
  const initialLoopRange = resolveInitialPassageRange(playbackSet, activePassage);

  const statusMessage = transportStatusMessage(t, mixer);

  return (
    <section
      aria-labelledby="voice-mixer-title"
      className="min-w-0 space-y-3 rounded-xl border border-teal-200 bg-teal-50/40 p-3 shadow-sm sm:p-4"
      data-testid="voice-mixer"
      id="voice-mixer"
    >
      <header className="space-y-1">
        <h3 className="text-xl font-semibold text-slate-950" id="voice-mixer-title">
          {t("title")}
        </h3>
        <p className="text-sm leading-6 text-slate-700">{t("description")}</p>
      </header>

      {playbackSets.length > 1 ? (
        <label className="block min-w-0 text-sm font-semibold text-slate-800">
          {t("playbackSet")}
          <select
            className={`mt-1 min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 ${focusClass}`}
            onChange={(event) => changePlaybackSet(event.target.value)}
            value={playbackSet.id}
          >
            {playbackSets.map((set) => <option key={set.id} value={set.id}>{set.name}</option>)}
          </select>
        </label>
      ) : (
        <p className="font-semibold text-slate-900">{playbackSet.name}</p>
      )}

      {activePassage ? (
        <p className="rounded-lg border border-teal-200 bg-white px-3 py-2 text-sm text-teal-950">
          {t.rich("passageReady", {
            end: activePassage.endMeasure,
            start: activePassage.startMeasure,
            title: activePassage.title,
            name: (chunks) => <strong className="font-semibold">{chunks}</strong>,
          })}
        </p>
      ) : null}

      {statusMessage ? (
        <div
          aria-live="polite"
          className={`rounded-lg border px-3 py-2 text-sm ${
            mixer.error
              ? "border-red-200 bg-red-50 text-red-800"
              : "border-slate-200 bg-white text-slate-700"
          }`}
          role={mixer.error ? "alert" : "status"}
        >
          {statusMessage}
        </div>
      ) : null}

      <PracticePlaybackControls
        key={`${playbackSet.id}:${activePassage?.id ?? ""}`}
        defaultPlaybackRate={(activePassage?.defaultTempoPercent ?? 100) / 100}
        loopStart={initialLoopRange?.startSeconds ?? null}
        loopEnd={initialLoopRange?.endSeconds ?? null}
        mapEntries={[...playbackSet.mapEntries]}
        positionNote={currentBar !== null ? t("bar", { bar: currentBar }) : undefined}
        transport={{
          currentTime: mixer.position,
          duration: mixer.duration,
          playing: mixer.isPlaying,
          ready,
          pause: mixer.pause,
          play: mixer.play,
          seek: mixer.seek,
          setLoop: mixer.setLoop,
          setPlaybackRate: mixer.setPlaybackRate,
        }}
      />

      <div className="grid grid-cols-2 gap-3">
        <label className="block min-w-0 text-sm font-semibold text-slate-800">
          {t("myVoice")}
          <select
            aria-label={t("myVoice")}
            className={`mt-1 min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 ${focusClass}`}
            onChange={(event) => selectVoice(event.target.value)}
            value={selectedVoiceGroupId ?? ""}
          >
            <option value="">{t("chooseVoice")}</option>
            {voiceOptions.map(([voiceGroupId, voiceGroupLabel]) => (
              <option key={voiceGroupId} value={voiceGroupId}>{voiceGroupLabel}</option>
            ))}
          </select>
        </label>
        <label className="block min-w-0 text-sm font-semibold text-slate-800">
          {t("preset")}
          <select
            aria-label={t("preset")}
            className={`mt-1 min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 ${focusClass}`}
            onChange={(event) => {
              const value = event.target.value as PresetSelection;
              if (value !== "custom") applyPreset(value);
            }}
            value={preset}
          >
            {mixerPresets.map((value) => <option key={value} value={value}>{t(`presets.${value}`)}</option>)}
            {preset === "custom" ? <option value="custom">{t("presets.custom")}</option> : null}
          </select>
        </label>
      </div>

      {!selectedVoiceGroup ? (
        <p className="text-sm text-slate-700">{t("voiceRequired")}</p>
      ) : null}
      <div className="max-w-full overflow-x-auto pb-1" tabIndex={0} role="group" aria-label={t("trackControls")}>
        <div className="flex min-w-full items-stretch gap-2">
          {selectedVoiceGroup ? (
            <div
              className="flex min-w-max basis-0 flex-col rounded-xl border border-teal-300 bg-white p-2 shadow-sm"
              data-mixer-area="selected-voice"
              style={{ flex: `${selectedVoiceGroup.tracks.length} 1 0%` }}
            >
              <h4 className="min-h-10 text-center text-xs font-semibold text-teal-800">{t("myVoice")}</h4>
              <MixerVoiceGroupCard
                group={selectedVoiceGroup}
                levels={levels}
                onChange={updateLevel}
                selected
                t={t}
              />
            </div>
          ) : null}
          {otherVoiceGroups.length > 0 ? (
            <div
              className="flex min-w-max basis-0 flex-col rounded-xl border border-slate-200 bg-white p-2 shadow-sm"
              data-mixer-area="other-voices"
              style={{ flex: `${otherVoiceTrackCount} 1 0%` }}
            >
              <h4 className="min-h-10 text-center text-xs font-semibold text-slate-700">{t("otherVoices", { count: otherVoiceTrackCount })}</h4>
              <div className="flex flex-1 items-stretch justify-start gap-2">
                {otherVoiceGroups.map((group) => (
                  <MixerVoiceGroupCard
                    group={group}
                    key={group.id}
                    levels={levels}
                    onChange={updateLevel}
                    selected={false}
                    t={t}
                  />
                ))}
              </div>
            </div>
          ) : null}
          {accompanimentTracks.length > 0 ? (
            <div
              className="flex min-w-max basis-0 flex-col rounded-xl border border-slate-200 bg-white p-2"
              data-mixer-area="accompaniment"
              style={{ flex: `${accompanimentTracks.length} 1 0%` }}
            >
              <h4 className="min-h-10 text-center text-xs font-semibold text-slate-700">{t("accompaniment")}</h4>
              <div className="flex flex-1 justify-around gap-2">
                {accompanimentTracks.map((track) => <MixerTrackControl key={track.id} level={levels[track.id]} onChange={(patch) => updateLevel(track.id, patch)} track={track} t={t} />)}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}

function MixerVoiceGroupCard({
  group,
  levels,
  onChange,
  selected,
  t,
}: {
  group: VoiceTrackGroup;
  levels: Readonly<Record<string, MixerTrackLevel>>;
  onChange: (trackId: string, patch: Partial<MixerTrackLevel>) => void;
  selected: boolean;
  t: ReturnType<typeof useTranslations<"voiceMixer">>;
}) {
  return (
    <section
      aria-label={t("voiceGroupTracks", { voice: group.label })}
      className={`flex min-w-max flex-col rounded-lg border px-2 pb-2 pt-2 ${
        selected ? "shrink-0" : "basis-0"
      } ${
        selected
          ? "border-teal-200 bg-teal-50/80"
          : "border-sky-200 bg-sky-50/70"
      }`}
      data-mixer-track-count={group.tracks.length}
      data-mixer-voice-group={group.id}
      style={selected ? undefined : { flex: `${group.tracks.length} 1 0%` }}
    >
      <div className="flex min-h-8 items-start justify-center gap-2 px-1 text-center">
        {group.tracks.length > 1 ? (
          <>
            <h5 className={`text-xs font-semibold ${selected ? "text-teal-900" : "text-sky-950"}`}>
              {group.label}
            </h5>
            <span className={`rounded-full px-2 py-0.5 text-[0.65rem] font-semibold tabular-nums ${
              selected
                ? "bg-teal-100 text-teal-800"
                : "bg-sky-100 text-sky-800"
            }`}>
              {t("playbackCount", { count: group.tracks.length })}
            </span>
          </>
        ) : null}
      </div>
      <div className="flex flex-1 justify-around gap-2">
        {group.tracks.map((track) => (
          <MixerTrackControl
            key={track.id}
            level={levels[track.id]}
            onChange={(patch) => onChange(track.id, patch)}
            track={track}
            t={t}
          />
        ))}
      </div>
    </section>
  );
}

function MixerTrackControl({
  level = { gain: 0.7, muted: false },
  onChange,
  t,
  track,
}: {
  level?: MixerTrackLevel;
  onChange: (patch: Partial<MixerTrackLevel>) => void;
  t: ReturnType<typeof useTranslations<"voiceMixer">>;
  track: VoiceMixerTrack;
}) {
  const percent = Math.round(level.gain * 100);
  return (
    <div className="flex w-20 shrink-0 flex-col items-center gap-2" data-mixer-track={track.id}>
      <span className="flex h-10 w-full items-center justify-center break-words text-center text-xs font-semibold text-slate-900" title={track.label}>{track.label}</span>
      <label className="flex flex-col items-center gap-2">
        <input
          aria-label={t("trackVolume", { track: track.label })}
          aria-orientation="vertical"
          aria-valuetext={t("volumeValue", { value: percent })}
          className={`h-40 w-11 cursor-pointer accent-teal-700 [direction:rtl] [writing-mode:vertical-lr] ${focusClass}`}
          max={100}
          min={0}
          onChange={(event) => onChange({ gain: Number(event.target.value) / 100 })}
          step={1}
          type="range"
          value={percent}
        />
        <span className="text-center text-xs tabular-nums text-slate-600">{percent}%</span>
      </label>
      <button
        aria-label={level.muted ? t("unmuteTrack", { track: track.label }) : t("muteTrack", { track: track.label })}
        aria-pressed={level.muted}
        className={`min-h-11 w-full rounded-lg border px-1 py-2 text-xs font-semibold ${focusClass} ${level.muted ? "border-amber-400 bg-amber-50 text-amber-900" : "border-slate-300 bg-white text-slate-800"}`}
        onClick={() => onChange({ muted: !level.muted })}
        type="button"
      >
        {level.muted ? t("muted") : t("mute")}
      </button>
    </div>
  );
}

function transportStatusMessage(
  t: ReturnType<typeof useTranslations<"voiceMixer">>,
  mixer: ReturnType<typeof useVoiceMixer>,
) {
  if (mixer.status === "loading") return t("loading", { loaded: mixer.loadedTracks, total: mixer.totalTracks });
  if (!mixer.error) return null;
  return t(`errors.${mixer.error ?? "load"}`);
}

function resolveInitialPassageRange(
  playbackSet: VoiceMixerPlaybackSet | undefined,
  passage: VoiceMixerInitialPassage | null,
) {
  if (!playbackSet || !passage || passage.playbackSetId !== playbackSet.id) return null;
  const resolved = resolveMeasureRangeToLoop({
    mapEntries: [...playbackSet.mapEntries],
    startMeasure: passage.startMeasure,
    endMeasure: passage.endMeasure,
    startOccurrence: 1,
    endOccurrence: 1,
  });
  return resolved.startSeconds === null || resolved.endSeconds === null
    ? null
    : {
        endSeconds: resolved.endSeconds,
        startSeconds: resolved.startSeconds,
      };
}
