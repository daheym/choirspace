"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type { OpenSheetMusicDisplay } from "opensheetmusicdisplay";
import { useTranslations } from "next-intl";
import { MusicXmlViewer } from "@/components/MusicXmlViewer";
import {
  PracticePlaybackControls,
  type PracticePlaybackTransport,
} from "@/components/PracticeAudioPlayer";
import type { MeasureMapEntry } from "@/lib/measure-maps";
import {
  readSessionMusicXmlPlaybackArtifact,
  writeSessionMusicXmlPlaybackArtifact,
} from "@/lib/musicxml-playback/artifact";
import { compileMusicXmlInBrowser } from "@/lib/musicxml-playback/browser-compile";
import { assertMusicXmlResourceBounds, MUSICXML_MAX_BYTES } from "@/lib/musicxml-playback/resource-limits";
import { readBoundedText } from "@/lib/bounded-text";
import { OsmdCursorSynchronizer } from "@/lib/musicxml-playback/cursor-synchronizer";
import {
  writtenMeasureRangeCandidates,
  type WrittenMeasureRangeCandidate,
} from "@/lib/musicxml-playback/measures";
import {
  levelsForMusicXmlPreset,
  musicXmlMixerPresets,
  resolveMappedMusicXmlVoice,
} from "@/lib/musicxml-playback/mixer";
import { MusicXmlTransport } from "@/lib/musicxml-playback/transport";
import { resolveMusicXmlPlaybackTempo, type MusicXmlPlaybackTempoSettings } from "@/lib/musicxml-playback/tempo";
import type { PlaybackSound } from "@/lib/practice/playback-sounds";
import type {
  MusicXmlPartMapping,
  MusicXmlPlaybackCompilation,
  MusicXmlPlaybackPart,
} from "@/lib/musicxml-playback/types";
import type { MusicXmlTransportSnapshot } from "@/lib/musicxml-playback/transport";
import type { MixerPreset, MixerTrackLevel } from "@/lib/voice-mixer/model";

const focusClass =
  "outline-none focus-visible:ring-2 focus-visible:ring-teal-700 focus-visible:ring-offset-2";

type PresetSelection = MixerPreset | "custom";
type MusicXmlMixerTrack = Readonly<{
  id: string;
  label: string;
  role: "voice" | "accompaniment";
  voiceGroupId: string | null;
  voiceGroupLabel: string | null;
}>;
type MusicXmlVoiceGroup = Readonly<{
  id: string;
  label: string;
  tracks: readonly MusicXmlMixerTrack[];
}>;
type InitialControlLoop = Readonly<{
  endSeconds: number;
  key: string;
  startSeconds: number;
}>;
type OsmdRenderState = Readonly<{
  osmd: OpenSheetMusicDisplay;
  sourceRevision: string;
}>;

export function MusicXmlPracticePlayer({
  adminDiagnostics = false,
  defaultTempoBpm,
  minTempoBpm,
  maxTempoBpm,
  initialWrittenRange = null,
  mappings,
  memberVoiceGroupId = null,
  scoreFollowingEnabled = false,
  showNotation = true,
  sourceFileId,
  sourceFileName,
  sourceRevision,
  src,
  title,
}: MusicXmlPlaybackTempoSettings & {
  adminDiagnostics?: boolean;
  initialWrittenRange?: Readonly<{
    endMeasure: number | string;
    id: string;
    startMeasure: number | string;
    title: string;
  }> | null;
  mappings?: Readonly<Record<string, MusicXmlPartMapping>>;
  memberVoiceGroupId?: string | null;
  scoreFollowingEnabled?: boolean;
  showNotation?: boolean;
  sourceFileId: string;
  sourceFileName?: string | null;
  sourceRevision: string;
  src: string;
  title: string;
}) {
  const t = useTranslations("musicXmlPlayback");
  const mixerT = useTranslations("voiceMixer");
  const exerciseT = useTranslations("practice.exerciseViewer");
  const mixerPanelId = useId();
  const tempoHelpId = useId();
  const transportRef = useRef<MusicXmlTransport | null>(null);
  const [activeTransport, setActiveTransport] =
    useState<MusicXmlTransport | null>(null);
  const [compilation, setCompilation] =
    useState<MusicXmlPlaybackCompilation | null>(null);
  const [initialControlLoop, setInitialControlLoop] =
    useState<InitialControlLoop | null>(null);
  const [mixerOpen, setMixerOpen] = useState(false);
  const [occurrenceCandidates, setOccurrenceCandidates] = useState<
    readonly WrittenMeasureRangeCandidate[]
  >([]);
  const [osmdRenderState, setOsmdRenderState] =
    useState<OsmdRenderState | null>(null);
  const [preset, setPreset] = useState<PresetSelection>("all_voices");
  const [scoreUrl, setScoreUrl] = useState<string | null>(null);
  const [selectedManualPartId, setSelectedManualPartId] = useState<string | null>(null);
  const [selectedVoiceGroupId, setSelectedVoiceGroupId] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<MusicXmlTransportSnapshot | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const initialRangeEnd = initialWrittenRange?.endMeasure;
  const initialRangeId = initialWrittenRange?.id;
  const initialRangeStart = initialWrittenRange?.startMeasure;
  const handleOsmdRendered = useCallback(
    (osmd: OpenSheetMusicDisplay | null) => {
      setOsmdRenderState(osmd ? { osmd, sourceRevision } : null);
    },
    [sourceRevision],
  );

  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;
    let unsubscribe: () => void = () => undefined;
    let transport: MusicXmlTransport | null = null;
    const controller = new AbortController();

    async function load() {
      setStatus("loading");
      setCompilation(null);
      setSnapshot(null);
      setScoreUrl(null);
      setInitialControlLoop(null);
      setMixerOpen(false);
      setActiveTransport(null);
      try {
        const cacheable = !mappings || Object.keys(mappings).length === 0;
        let nextCompilation = cacheable
          ? readSessionMusicXmlPlaybackArtifact(sourceFileId, sourceRevision)
          : null;
        const response = await fetch(src, {
          cache: "no-store",
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]),
        });
        if (!response.ok) throw new Error("musicxml_source_unavailable");
        const sourceXml = await readBoundedText(response, MUSICXML_MAX_BYTES);
        assertMusicXmlResourceBounds(sourceXml);
        const blob = new Blob([sourceXml], { type: "application/xml" });
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setScoreUrl(objectUrl);

        if (!nextCompilation) {
          if (cancelled) return;
          nextCompilation = await compileMusicXmlInBrowser(sourceXml, {
            mappings,
            sourceFileId,
            sourceFileName,
            sourceRevision,
          }, controller.signal);
          if (cacheable) writeSessionMusicXmlPlaybackArtifact(nextCompilation);
        }
        if (cancelled) return;

        setCompilation(nextCompilation);
        if (nextCompilation.score.compatibility.playable) {
          const tempo = resolveMusicXmlPlaybackTempo(nextCompilation.score.tempoMap[0]?.bpm ?? 120, { defaultTempoBpm, minTempoBpm, maxTempoBpm });
          transport = new MusicXmlTransport(nextCompilation.score, tempo);
          transportRef.current = transport;
          setActiveTransport(transport);
          const refresh = () => {
            if (!cancelled && transport) setSnapshot(transport.getSnapshot());
          };
          unsubscribe = transport.subscribe(refresh);
          const mappedVoice = resolveMappedMusicXmlVoice(
            nextCompilation.score.parts,
            memberVoiceGroupId,
          );
          setSelectedVoiceGroupId(mappedVoice);
          setSelectedManualPartId(null);
          const initialPreset: MixerPreset = mappedVoice
            ? "learn_my_voice"
            : "all_voices";
          setPreset(initialPreset);
          transport.setPartLevels(
            levelsForMusicXmlPreset(
              nextCompilation.score.parts,
              mappedVoice,
              initialPreset,
            ),
          );
          if (
            initialRangeEnd !== undefined &&
            initialRangeId !== undefined &&
            initialRangeStart !== undefined
          ) {
            const candidates = writtenMeasureRangeCandidates(
              nextCompilation.score,
              initialRangeStart,
              initialRangeEnd,
            );
            setOccurrenceCandidates(candidates);
            if (candidates.length === 1) {
              transport.setLoop(candidates[0].loop);
              transport.seek(candidates[0].loop.startScoreTime);
              setInitialControlLoop({
                endSeconds: candidates[0].loop.endScoreTime,
                key: `${initialRangeId}:${candidates[0].startMeasureId}`,
                startSeconds: candidates[0].loop.startScoreTime,
              });
            }
          } else {
            setOccurrenceCandidates([]);
          }
          setSnapshot(transport.getSnapshot());
        }
        setStatus("ready");
      } catch (error) {
        if (!cancelled && !controller.signal.aborted) {
          console.error("MusicXML practice player failed", error);
          setStatus("error");
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
      controller.abort();
      unsubscribe();
      if (transportRef.current === transport) transportRef.current = null;
      void transport?.dispose();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [
    defaultTempoBpm,
    minTempoBpm,
    maxTempoBpm,
    initialRangeEnd,
    initialRangeId,
    initialRangeStart,
    mappings,
    memberVoiceGroupId,
    sourceFileId,
    sourceFileName,
    sourceRevision,
    src,
  ]);

  useEffect(() => {
    if (!snapshot?.isPlaying) return;
    const timer = window.setInterval(() => {
      const transport = transportRef.current;
      if (transport) setSnapshot(transport.getSnapshot());
    }, 100);
    return () => window.clearInterval(timer);
  }, [snapshot?.isPlaying]);

  useEffect(() => {
    const handleHidden = () => {
      if (document.hidden) transportRef.current?.handleLifecycleInterruption();
    };
    const handlePageHide = () => transportRef.current?.handleLifecycleInterruption();
    document.addEventListener("visibilitychange", handleHidden);
    window.addEventListener("pagehide", handlePageHide);
    return () => {
      document.removeEventListener("visibilitychange", handleHidden);
      window.removeEventListener("pagehide", handlePageHide);
    };
  }, []);

  const score = compilation?.score ?? null;
  const scorePlayable = score?.compatibility.playable ?? false;
  const tempo = resolveMusicXmlPlaybackTempo(score?.tempoMap[0]?.bpm ?? 120, { defaultTempoBpm, minTempoBpm, maxTempoBpm });

  useEffect(() => {
    if (
      !scoreFollowingEnabled ||
      !showNotation ||
      !score?.compatibility.playable ||
      !activeTransport ||
      !osmdRenderState ||
      osmdRenderState.sourceRevision !== sourceRevision ||
      score.sourceRevision !== sourceRevision
    ) {
      return;
    }

    const scrollContainer = osmdRenderState.osmd.cursor.cursorElement.closest<HTMLElement>("[data-score-viewport]");
    if (!scrollContainer) return;

    const synchronizer = new OsmdCursorSynchronizer(
      osmdRenderState.osmd,
      score,
      { scrollContainer },
    );
    const disconnect = synchronizer.connect(activeTransport);
    return () => {
      disconnect();
      synchronizer.dispose();
    };
  }, [
    activeTransport,
    osmdRenderState,
    score,
    scoreFollowingEnabled,
    showNotation,
    sourceRevision,
  ]);

  const manuallyMappedParts = useMemo(
    () =>
      score?.parts.map((part) =>
        part.id === selectedManualPartId
          ? { ...part, role: "voice" as const, voiceGroupId: "manual-selection" }
          : part,
      ) ?? [],
    [score?.parts, selectedManualPartId],
  );
  const selectedMixerVoiceGroupId = selectedManualPartId
    ? "manual-selection"
    : selectedVoiceGroupId;
  const mixerTracks = useMemo(
    () =>
      score?.parts.map((part) =>
        musicXmlMixerTrack(part, selectedManualPartId),
      ) ?? [],
    [score?.parts, selectedManualPartId],
  );
  const mixerLayout = useMemo(
    () => groupMusicXmlMixerTracks(mixerTracks, selectedMixerVoiceGroupId),
    [mixerTracks, selectedMixerVoiceGroupId],
  );
  const measureMapEntries = useMemo(
    () => musicXmlMeasureMapEntries(score?.measureOccurrences ?? []),
    [score?.measureOccurrences],
  );
  const pausePlayback = useCallback(() => {
    activeTransport?.pause();
  }, [activeTransport]);
  const playPlayback = useCallback(async () => {
    await activeTransport?.play();
  }, [activeTransport]);
  const seekPlayback = useCallback((seconds: number) => {
    activeTransport?.seek(seconds);
  }, [activeTransport]);
  const stopPlayback = useCallback(() => {
    activeTransport?.stop();
  }, [activeTransport]);
  const setPlaybackLoop = useCallback(
    (
      loop: {
        startSeconds: number;
        endSeconds: number;
        enabled: boolean;
      } | null,
    ) => {
      activeTransport?.setLoop(
        loop?.enabled
          ? {
              endScoreTime: loop.endSeconds,
              startScoreTime: loop.startSeconds,
            }
          : null,
      );
    },
    [activeTransport],
  );
  const setPlaybackRate = useCallback((rate: number) => {
    activeTransport?.setTempoScale(rate);
  }, [activeTransport]);
  const playbackTransport = useMemo<PracticePlaybackTransport | null>(
    () =>
      snapshot
        ? {
            currentTime: snapshot.position,
            duration: snapshot.duration,
            pause: pausePlayback,
            play: playPlayback,
            playing: snapshot.isPlaying,
            ready:
              scorePlayable &&
              snapshot.status !== "disposed" &&
              snapshot.status !== "error",
            seek: seekPlayback,
            stop: stopPlayback,
            setLoop: setPlaybackLoop,
            setPlaybackRate,
          }
        : null,
    [
      pausePlayback,
      playPlayback,
      seekPlayback,
      setPlaybackLoop,
      setPlaybackRate,
      scorePlayable,
      snapshot,
      stopPlayback,
    ],
  );

  function applyPreset(nextPreset: MixerPreset) {
    if (!score) return;
    const effectiveVoiceGroupId = selectedManualPartId
      ? "manual-selection"
      : selectedVoiceGroupId;
    activeTransport?.setPartLevels(
      levelsForMusicXmlPreset(
        selectedManualPartId ? manuallyMappedParts : score.parts,
        effectiveVoiceGroupId,
        nextPreset,
      ),
    );
    setPreset(nextPreset);
  }

  function selectManualPart(partId: string) {
    const nextPartId = partId || null;
    setSelectedManualPartId(nextPartId);
    if (!score) return;
    const parts = score.parts.map((part) =>
      part.id === nextPartId
        ? { ...part, role: "voice" as const, voiceGroupId: "manual-selection" }
        : part,
    );
    const nextPreset: MixerPreset = nextPartId ? "learn_my_voice" : "all_voices";
    activeTransport?.setPartLevels(
      levelsForMusicXmlPreset(
        parts,
        nextPartId ? "manual-selection" : null,
        nextPreset,
      ),
    );
    setPreset(nextPreset);
  }

  function chooseOccurrence(candidate: WrittenMeasureRangeCandidate) {
    const transport = activeTransport;
    if (!transport) return;
    transport.setLoop(candidate.loop);
    transport.seek(candidate.loop.startScoreTime);
    setInitialControlLoop({
      endSeconds: candidate.loop.endScoreTime,
      key: `${initialRangeId ?? "passage"}:${candidate.startMeasureId}`,
      startSeconds: candidate.loop.startScoreTime,
    });
  }

  function updatePartLevel(
    partId: string,
    patch: Partial<MixerTrackLevel>,
  ) {
    setPreset("custom");
    if (patch.gain !== undefined) {
      activeTransport?.setPartGain(partId, patch.gain);
    }
    if (patch.muted !== undefined) {
      activeTransport?.setPartMuted(partId, patch.muted);
    }
  }

  return (
    <div
      className="space-y-4"
      data-source-file-id={sourceFileId}
      data-testid="musicxml-practice-player"
    >
      <section
        className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"
        data-persistent-transport
      >
        {adminDiagnostics ? (
          <p className="text-xs font-semibold uppercase tracking-wide text-teal-800">
            {t("internalPreview")}
          </p>
        ) : null}
        <h2 className="text-xl font-semibold text-slate-950">
          {t("generatedPlaybackTitle", { title })}
        </h2>
        {score && snapshot ? (
          <>
            {initialWrittenRange ? (
              <p className="rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-sm text-teal-950">
                {t.rich("passageReady", {
                  end: initialWrittenRange.endMeasure,
                  start: initialWrittenRange.startMeasure,
                  title: initialWrittenRange.title,
                  name: (chunks) => <strong className="font-semibold">{chunks}</strong>,
                })}
              </p>
            ) : null}
            {occurrenceCandidates.length > 1 ? (
              <fieldset className="rounded-lg border border-amber-200 bg-amber-50 p-3">
                <legend className="px-1 text-sm font-semibold text-amber-950">
                  {t("ambiguousPassage")}
                </legend>
                <p className="text-sm text-amber-900">{t("chooseOccurrence")}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {occurrenceCandidates.map((candidate) => (
                    <button
                      className="rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm font-semibold text-amber-950"
                      key={candidate.startMeasureId}
                      onClick={() => chooseOccurrence(candidate)}
                      type="button"
                    >
                      {candidate.occurrence === 1
                        ? t("firstTime")
                        : candidate.occurrence === 2
                          ? t("secondTime")
                          : t("occurrenceTime", { occurrence: candidate.occurrence })}
                    </button>
                  ))}
                </div>
              </fieldset>
            ) : null}

            <div className="space-y-3">
              <h3 className="font-semibold text-slate-900">
                {exerciseT("playbackControls")}
              </h3>
              {playbackTransport ? (
                <PracticePlaybackControls
                  defaultPlaybackRate={1}
                  embedded
                  key={`${sourceFileId}:${initialControlLoop?.key ?? "default"}`}
                  loopEnd={initialControlLoop?.endSeconds ?? null}
                  loopStart={initialControlLoop?.startSeconds ?? null}
                  mapEntries={measureMapEntries}
                  transport={playbackTransport}
                  transportOnly
                />
              ) : null}
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 lg:items-start">
              <label className="block min-w-0 text-sm font-semibold text-slate-800">
                <span data-control="score-tempo" data-base-bpm={score.tempoMap[0]?.bpm ?? 120} data-bpm={(score.tempoMap[0]?.bpm ?? 120) * snapshot.tempoScale}>
                  {t("startingTempo", {
                    bpm: roundedTempo((score.tempoMap[0]?.bpm ?? 120) * snapshot.tempoScale),
                  })}
                </span>
                <input
                  aria-describedby={tempoHelpId}
                  aria-label={t("startingTempo", {
                    bpm: roundedTempo((score.tempoMap[0]?.bpm ?? 120) * snapshot.tempoScale),
                  })}
                  className="mt-2 block h-11 w-full cursor-pointer accent-teal-700"
                  data-control="tempo"
                  max={tempo.maxTempoBpm}
                  min={tempo.minTempoBpm}
                  onChange={(event) =>
                    activeTransport?.setTempoScale(
                      Number(event.target.value) / (score.tempoMap[0]?.bpm ?? 120),
                    )
                  }
                  step={1}
                  type="range"
                  value={roundedTempo((score.tempoMap[0]?.bpm ?? 120) * snapshot.tempoScale)}
                />
                <span className="sr-only" id={tempoHelpId}>{t("tempoSourceHelp")}</span>
              </label>

              <label className="block min-w-0 text-sm font-semibold text-slate-800">
                <span>{exerciseT("playbackVolume", { percent: Math.round(snapshot.volume * 100) })}</span>
                <input
                  aria-label={exerciseT("playbackVolume", { percent: Math.round(snapshot.volume * 100) })}
                  className="mt-2 block h-11 w-full cursor-pointer accent-teal-700"
                  data-control="volume"
                  max={100}
                  min={0}
                  onChange={(event) => activeTransport?.setVolume(Number(event.target.value) / 100)}
                  step={5}
                  type="range"
                  value={Math.round(snapshot.volume * 100)}
                />
              </label>

              <label className="block min-w-0 text-sm font-semibold text-slate-800">
                {exerciseT("playbackSound")}
                <select
                  className={`mt-2 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-base ${focusClass}`}
                  data-control="sound"
                  onChange={(event) => activeTransport?.setSound(event.target.value as PlaybackSound)}
                  value={snapshot.sound}
                >
                  <option value="warm">{exerciseT("soundWarm")}</option>
                  <option value="organ">{exerciseT("soundOrgan")}</option>
                  <option value="piano">{exerciseT("soundPiano")}</option>
                </select>
              </label>
            </div>

            <p
              className="flex items-center gap-2 text-sm text-slate-600"
              data-playback-status={status}
              role="status"
            >
              <span aria-hidden="true" className="size-2 rounded-full bg-green-600" />
              {exerciseT("generatedPlaybackReady")}
            </p>

            <details className="border-t border-slate-200 pt-3 text-sm text-slate-600">
              <summary className="cursor-pointer font-semibold text-slate-800">
                {exerciseT("playbackHelp")}
              </summary>
              <div className="mt-3 space-y-3">
                <p>{t("tempoSourceHelp")}</p>
                <p>
                  <span className="font-semibold text-slate-800">
                    {exerciseT("soundHelpTitle")}
                  </span>{" "}
                  {exerciseT("soundHelpDescription")}
                </p>
              </div>
            </details>
          </>
        ) : (
          <p className="text-sm text-slate-700" data-playback-status={status}>
            {status === "loading"
              ? t("compiling")
              : status === "error"
                ? t("sourceError")
                : t("unavailable")}
          </p>
        )}
      </section>

      {snapshot?.error ? (
        <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800" role="alert">
          {mixerT(`errors.${snapshot.error}`)}
        </p>
      ) : null}

      {score && !score.compatibility.playable ? (
        <section className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
          <p className="font-semibold">{t("unavailable")}</p>
          {adminDiagnostics ? (
            <ul className="mt-2 list-disc space-y-1 pl-5">
              {score.compatibility.reasons.map((reason) => (
                <li key={reason}>{t(`compatibility.${reason}`)}</li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      {adminDiagnostics && score?.compatibility.playable ? (
        <section className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-700">
          <p className="font-semibold text-slate-950">{t("diagnosticsReady")}</p>
          {score.compatibility.warnings.length > 0 ? (
            <ul className="mt-2 list-disc space-y-1 pl-5">
              {score.compatibility.warnings.map((warning) => (
                <li key={warning}>{t(`warnings.${warning}`)}</li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      {score && snapshot ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            {showNotation ? (
              <h2 className="text-xl font-semibold text-slate-950">
                {t("sheetMusic")}
              </h2>
            ) : null}
            <button
              aria-controls={mixerPanelId}
              aria-expanded={mixerOpen}
              className={`min-h-11 rounded-lg border px-3 py-2 text-sm font-semibold ${focusClass} ${
                mixerOpen
                  ? "border-teal-400 bg-teal-50 text-teal-900"
                  : "border-slate-300 bg-white text-slate-800"
              }`}
              data-control="mixer-toggle"
              onClick={() => setMixerOpen((open) => !open)}
              type="button"
            >
              {t("parts")}
            </button>
          </div>

          {mixerOpen ? (
          <section
            aria-label={t("parts")}
            className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
            data-mixer-panel
            id={mixerPanelId}
          >
            <h3 className="text-lg font-semibold text-slate-950">{t("parts")}</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              {selectedVoiceGroupId ? (
                <p className="rounded-lg bg-teal-50 px-3 py-2 text-sm font-semibold text-teal-900">
                  {t("mappedMyVoice")}
                </p>
              ) : (
                <label className="text-sm font-semibold text-slate-800">
                  {mixerT("myVoice")}
                  <select
                    className="mt-1 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3"
                    onChange={(event) => selectManualPart(event.target.value)}
                    value={selectedManualPartId ?? ""}
                  >
                    <option value="">{t("choosePart")}</option>
                    {score.parts.map((part) => (
                      <option key={part.id} value={part.id}>{part.displayName}</option>
                    ))}
                  </select>
                </label>
              )}
              <label className="text-sm font-semibold text-slate-800">
                {mixerT("preset")}
                <select
                  className="mt-1 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3"
                  onChange={(event) => {
                    const value = event.target.value as PresetSelection;
                    if (value !== "custom") applyPreset(value);
                  }}
                  value={preset}
                >
                  {musicXmlMixerPresets.map((value) => (
                    <option key={value} value={value}>{mixerT(`presets.${value}`)}</option>
                  ))}
                  {preset === "custom" ? (
                    <option value="custom">{mixerT("presets.custom")}</option>
                  ) : null}
                </select>
              </label>
            </div>
            {!mixerLayout.selectedVoiceGroup ? (
              <p className="text-sm text-slate-700">{mixerT("voiceRequired")}</p>
            ) : null}
            <div
              aria-label={mixerT("trackControls")}
              className="max-w-full overflow-x-auto pb-1"
              role="group"
              tabIndex={0}
            >
              <div className="flex min-w-full items-stretch gap-2">
                {mixerLayout.selectedVoiceGroup ? (
                  <div
                    className="flex min-w-max basis-0 flex-col rounded-xl border border-teal-300 bg-white p-2 shadow-sm"
                    data-mixer-area="selected-voice"
                    style={{
                      flex: `${mixerLayout.selectedVoiceGroup.tracks.length} 1 0%`,
                    }}
                  >
                    <h3 className="min-h-10 text-center text-xs font-semibold text-teal-800">
                      {mixerT("myVoice")}
                    </h3>
                    <MusicXmlVoiceGroupCard
                      group={mixerLayout.selectedVoiceGroup}
                      levels={snapshot.partLevels}
                      onChange={updatePartLevel}
                      selected
                      t={mixerT}
                    />
                  </div>
                ) : null}
                {mixerLayout.otherVoiceGroups.length > 0 ? (
                  <div
                    className="flex min-w-max basis-0 flex-col rounded-xl border border-slate-200 bg-white p-2 shadow-sm"
                    data-mixer-area="other-voices"
                    style={{ flex: `${mixerLayout.otherVoiceTrackCount} 1 0%` }}
                  >
                    <h3 className="min-h-10 text-center text-xs font-semibold text-slate-700">
                      {mixerT("otherVoices", {
                        count: mixerLayout.otherVoiceTrackCount,
                      })}
                    </h3>
                    <div className="flex flex-1 items-stretch justify-start gap-2">
                      {mixerLayout.otherVoiceGroups.map((group) => (
                        <MusicXmlVoiceGroupCard
                          group={group}
                          key={group.id}
                          levels={snapshot.partLevels}
                          onChange={updatePartLevel}
                          selected={false}
                          t={mixerT}
                        />
                      ))}
                    </div>
                  </div>
                ) : null}
                {mixerLayout.accompanimentTracks.length > 0 ? (
                  <div
                    className="flex min-w-max basis-0 flex-col rounded-xl border border-slate-200 bg-white p-2"
                    data-mixer-area="accompaniment"
                    style={{
                      flex: `${mixerLayout.accompanimentTracks.length} 1 0%`,
                    }}
                  >
                    <h3 className="min-h-10 text-center text-xs font-semibold text-slate-700">
                      {mixerT("accompaniment")}
                    </h3>
                    <div className="flex flex-1 justify-around gap-2">
                      {mixerLayout.accompanimentTracks.map((track) => (
                        <MusicXmlMixerTrackControl
                          key={track.id}
                          level={snapshot.partLevels[track.id]}
                          onChange={(patch) => updatePartLevel(track.id, patch)}
                          t={mixerT}
                          track={track}
                        />
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
            {adminDiagnostics ? (
              <div className="grid gap-2 text-xs text-slate-600 sm:grid-cols-2">
                {score.parts.map((part) => (
                  <p key={part.id}>
                    <span className="font-semibold text-slate-800">
                      {part.displayName}:
                    </span>{" "}
                    {t("partDetails", {
                      events: part.events.length,
                      id: part.sourcePartId,
                    })}
                    {part.instrumentName ? ` · ${part.instrumentName}` : ""}
                  </p>
                ))}
              </div>
            ) : null}
          </section>
          ) : null}
        </>
      ) : null}

      {showNotation && scoreUrl ? (
        <MusicXmlViewer
          adaptiveHeight
          headingLevel="h3"
          onRendered={scoreFollowingEnabled ? handleOsmdRendered : undefined}
          src={scoreUrl}
          title={title}
        />
      ) : null}
    </div>
  );
}

function roundedTempo(value: number) {
  return Math.round(value * 10) / 10;
}

function MusicXmlVoiceGroupCard({
  group,
  levels,
  onChange,
  selected,
  t,
}: {
  group: MusicXmlVoiceGroup;
  levels: MusicXmlTransportSnapshot["partLevels"];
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
            <h4
              className={`text-xs font-semibold ${
                selected ? "text-teal-900" : "text-sky-950"
              }`}
            >
              {group.label}
            </h4>
            <span
              className={`rounded-full px-2 py-0.5 text-[0.65rem] font-semibold tabular-nums ${
                selected
                  ? "bg-teal-100 text-teal-800"
                  : "bg-sky-100 text-sky-800"
              }`}
            >
              {t("playbackCount", { count: group.tracks.length })}
            </span>
          </>
        ) : null}
      </div>
      <div className="flex flex-1 justify-around gap-2">
        {group.tracks.map((track) => (
          <MusicXmlMixerTrackControl
            key={track.id}
            level={levels[track.id]}
            onChange={(patch) => onChange(track.id, patch)}
            t={t}
            track={track}
          />
        ))}
      </div>
    </section>
  );
}

function MusicXmlMixerTrackControl({
  level = { gain: 0.7, muted: false },
  onChange,
  t,
  track,
}: {
  level?: MixerTrackLevel;
  onChange: (patch: Partial<MixerTrackLevel>) => void;
  t: ReturnType<typeof useTranslations<"voiceMixer">>;
  track: MusicXmlMixerTrack;
}) {
  const percent = Math.round(level.gain * 100);

  return (
    <div
      className="flex w-20 shrink-0 flex-col items-center gap-2"
      data-mixer-track={track.id}
      data-part-id={track.id}
    >
      <span
        className="flex h-10 w-full items-center justify-center break-words text-center text-xs font-semibold text-slate-900"
        title={track.label}
      >
        {track.label}
      </span>
      <label className="flex flex-col items-center gap-2">
        <input
          aria-label={t("trackVolume", { track: track.label })}
          aria-orientation="vertical"
          aria-valuetext={t("volumeValue", { value: percent })}
          className={`h-40 w-11 cursor-pointer accent-teal-700 [direction:rtl] [writing-mode:vertical-lr] ${focusClass}`}
          max={100}
          min={0}
          onChange={(event) =>
            onChange({ gain: Number(event.target.value) / 100 })
          }
          step={1}
          type="range"
          value={percent}
        />
        <span className="text-center text-xs tabular-nums text-slate-600">
          {percent}%
        </span>
      </label>
      <button
        aria-label={
          level.muted
            ? t("unmuteTrack", { track: track.label })
            : t("muteTrack", { track: track.label })
        }
        aria-pressed={level.muted}
        className={`min-h-11 w-full rounded-lg border px-1 py-2 text-xs font-semibold ${focusClass} ${
          level.muted
            ? "border-amber-400 bg-amber-50 text-amber-900"
            : "border-slate-300 bg-white text-slate-800"
        }`}
        data-control="part-mute"
        onClick={() => onChange({ muted: !level.muted })}
        type="button"
      >
        {level.muted ? t("muted") : t("mute")}
      </button>
    </div>
  );
}

function musicXmlMixerTrack(
  part: MusicXmlPlaybackPart,
  selectedManualPartId: string | null,
): MusicXmlMixerTrack {
  const isManualSelection = part.id === selectedManualPartId;
  const voiceGroupId = isManualSelection
    ? "manual-selection"
    : part.voiceGroupId ?? `musicxml-part:${part.id}`;

  return {
    id: part.id,
    label: part.displayName,
    role: part.role === "accompaniment" ? "accompaniment" : "voice",
    voiceGroupId: part.role === "accompaniment" ? null : voiceGroupId,
    voiceGroupLabel: part.role === "accompaniment" ? null : part.displayName,
  };
}

function groupMusicXmlMixerTracks(
  tracks: readonly MusicXmlMixerTrack[],
  selectedVoiceGroupId: string | null,
) {
  const accompanimentTracks: MusicXmlMixerTrack[] = [];
  const voiceGroupMap = new Map<
    string,
    { id: string; label: string; tracks: MusicXmlMixerTrack[] }
  >();

  for (const track of tracks) {
    if (track.role === "accompaniment") {
      accompanimentTracks.push(track);
      continue;
    }
    if (!track.voiceGroupId || !track.voiceGroupLabel) continue;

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

  const voiceGroups = Array.from(voiceGroupMap.values());
  const otherVoiceGroups = voiceGroups.filter(
    (group) => group.id !== selectedVoiceGroupId,
  );

  return {
    accompanimentTracks,
    otherVoiceGroups,
    otherVoiceTrackCount: otherVoiceGroups.reduce(
      (count, group) => count + group.tracks.length,
      0,
    ),
    selectedVoiceGroup:
      voiceGroups.find((group) => group.id === selectedVoiceGroupId) ?? null,
  };
}

function musicXmlMeasureMapEntries(
  measures: readonly {
    endScoreTime: number;
    id: string;
    occurrence: number;
    startScoreTime: number;
    writtenMeasure: string;
  }[],
): MeasureMapEntry[] {
  return measures.flatMap((measure, index) => {
    const internalMeasure = Number(measure.writtenMeasure);
    if (!Number.isInteger(internalMeasure) || internalMeasure <= 0) return [];

    return [{
      durationSeconds: measure.endScoreTime - measure.startScoreTime,
      endSeconds: measure.endScoreTime,
      externalMeasure: measure.writtenMeasure,
      id: measure.id,
      internalMeasure,
      needsReview: false,
      occurrence: measure.occurrence,
      playIndex: index + 1,
      startSeconds: measure.startScoreTime,
    }];
  });
}
