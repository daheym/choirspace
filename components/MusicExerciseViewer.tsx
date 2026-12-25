"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import type { AlphaTabApi, model } from "@coderline/alphatab";
import type { OpenSheetMusicDisplay } from "opensheetmusicdisplay";
import {
  buildPlaybackTimeline,
  getPlaybackSpeed,
  TonePlayback,
  type PlaybackTimeline,
  type PlaybackSound,
} from "@/lib/practice/tone-playback";
import {
  defaultWarmupPassCount,
  isWarmupPassCountValid,
  maxWarmupPassCount,
  minWarmupPassCount,
  normalizeWarmupPassCount,
  warmupDirectionValue,
  type AutomaticWarmupDirection,
  type WarmupDirection,
} from "@/lib/practice/automatic-warmup";
import { MusicXmlZoomControl } from "@/components/MusicXmlZoomControl";
import {
  getOsmdDefaultFontFamily,
  getMusicXmlRenderScale,
  type MusicXmlZoomPercent,
} from "@/components/osmdOptions";

export type MusicExerciseRendererType = "osmd" | "alphatab";

type MusicExerciseViewerProps = {
  src: string;
  title: string;
  rendererType: MusicExerciseRendererType;
  defaultTempoBpm: number;
  minTempoBpm?: number;
  maxTempoBpm?: number;
  allowLooping: boolean;
  allowTransposition: boolean;
  minTransposeSemitones: number;
  maxTransposeSemitones: number;
  defaultTransposeSemitones: number;
  defaultWarmupDirection?: AutomaticWarmupDirection;
  embedded?: boolean;
  showNotation?: boolean;
  showTitle?: boolean;
};

type RendererStatus = "loading" | "ready" | "error";

type WarmupProgress = {
  active: boolean;
  currentPass: number;
  direction: WarmupDirection;
  repeatCount: number;
};

const alphaTabAssetRoot = "/alphatab";
const alphaTabModuleUrl = `${alphaTabAssetRoot}/alphaTab.mjs`;
const percussionMidiChannel = 9;
const minSupportedTempoBpm = 20;
const maxSupportedTempoBpm = 400;
const secondaryButtonClass =
  "inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--workspace-border)] bg-[var(--workspace-surface)] px-3 py-2 text-sm font-semibold text-[var(--workspace-text)] shadow-sm transition hover:border-[var(--workspace-border-strong)] hover:bg-[var(--workspace-surface-muted)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--workspace-focus)] disabled:cursor-not-allowed disabled:opacity-50";
const transportButtonClass =
  "flex size-11 shrink-0 items-center justify-center rounded-lg bg-[var(--workspace-accent)] text-[var(--workspace-on-accent)] shadow-sm transition hover:bg-[var(--workspace-accent-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--workspace-focus)] disabled:cursor-not-allowed disabled:opacity-45";

export function MusicExerciseViewer({
  src,
  title,
  rendererType,
  defaultTempoBpm,
  minTempoBpm,
  maxTempoBpm,
  allowLooping,
  allowTransposition,
  minTransposeSemitones,
  maxTransposeSemitones,
  defaultTransposeSemitones,
  defaultWarmupDirection = "up",
  embedded = false,
  showNotation = true,
  showTitle = true,
}: MusicExerciseViewerProps) {
  const tempoRange = normalizedTempoRange(
    defaultTempoBpm,
    minTempoBpm,
    maxTempoBpm,
  );
  const [transposeSemitones, setTransposeSemitones] = useState(
    defaultTransposeSemitones,
  );
  const [zoomPercent, setZoomPercent] = useState<MusicXmlZoomPercent>(100);

  return (
    <section
      className={
        embedded
          ? "space-y-5"
          : "space-y-5 overflow-hidden rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)] p-4 shadow-[var(--workspace-shadow)] sm:p-5"
      }
    >
      {showTitle ? (
        <h2 className="text-lg font-bold tracking-tight text-[var(--workspace-text)]">
          {title}
        </h2>
      ) : null}

      {allowTransposition && rendererType === "osmd" ? (
        <TransposeControls
          max={maxTransposeSemitones}
          min={minTransposeSemitones}
          value={transposeSemitones}
          onChange={setTransposeSemitones}
        />
      ) : null}

      {rendererType === "alphatab" ? (
        <AlphaTabExerciseRenderer
          allowLooping={allowLooping}
          allowTransposition={allowTransposition}
          defaultTempoBpm={tempoRange.defaultTempoBpm}
          defaultWarmupDirection={defaultWarmupDirection}
          maxTempoBpm={tempoRange.maxTempoBpm}
          maxTransposeSemitones={maxTransposeSemitones}
          minTempoBpm={tempoRange.minTempoBpm}
          minTransposeSemitones={minTransposeSemitones}
          onTransposeChange={setTransposeSemitones}
          onZoomChange={setZoomPercent}
          showNotation={showNotation}
          src={src}
          transposeSemitones={transposeSemitones}
          zoomPercent={zoomPercent}
        />
      ) : (
        <OsmdExerciseRenderer
          onZoomChange={setZoomPercent}
          src={src}
          transposeSemitones={transposeSemitones}
          zoomPercent={zoomPercent}
        />
      )}
    </section>
  );
}

function normalizedTempoRange(
  defaultTempoBpm: number,
  minTempoBpm = minSupportedTempoBpm,
  maxTempoBpm = maxSupportedTempoBpm,
) {
  const minTempo = clampTempo(Math.round(minTempoBpm));
  const maxTempo = clampTempo(Math.round(maxTempoBpm));
  const normalizedMinTempoBpm = Math.min(minTempo, maxTempo);
  const normalizedMaxTempoBpm = Math.max(minTempo, maxTempo);

  return {
    defaultTempoBpm: clampTempo(
      Math.round(defaultTempoBpm),
      normalizedMinTempoBpm,
      normalizedMaxTempoBpm,
    ),
    minTempoBpm: normalizedMinTempoBpm,
    maxTempoBpm: normalizedMaxTempoBpm,
  };
}

function clampTempo(
  value: number,
  min = minSupportedTempoBpm,
  max = maxSupportedTempoBpm,
) {
  if (!Number.isFinite(value)) {
    return min;
  }

  return Math.min(max, Math.max(min, value));
}

function TransposeControls({
  min,
  max,
  value,
  onChange,
}: {
  min: number;
  max: number;
  value: number;
  onChange: (value: number) => void;
}) {
  const t = useTranslations("practice.exerciseViewer");

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <span className="text-sm font-semibold text-[var(--workspace-text)]">
        {t("transpose", { value: formatSemitones(value, t) })}
      </span>
      <div className="flex min-w-0 flex-wrap gap-2">
        <button
          className={`${secondaryButtonClass} flex-1 whitespace-nowrap sm:flex-none`}
          disabled={value <= min}
          onClick={() => onChange(value - 1)}
          type="button"
        >
          <span aria-hidden="true" className="mr-1.5 text-base">&#8722;</span>
          {t("downSemitone")}
        </button>
        <button
          className={`${secondaryButtonClass} flex-1 whitespace-nowrap sm:flex-none`}
          disabled={value >= max}
          onClick={() => onChange(value + 1)}
          type="button"
        >
          <span aria-hidden="true" className="mr-1.5 text-base">+</span>
          {t("upSemitone")}
        </button>
        {value !== 0 ? (
          <button
            className={`${secondaryButtonClass} w-full sm:w-auto`}
            onClick={() => onChange(Math.min(max, Math.max(min, 0)))}
            type="button"
          >
            {t("reset")}
          </button>
        ) : null}
      </div>
    </div>
  );
}

function OsmdExerciseRenderer({
  src,
  transposeSemitones,
  zoomPercent,
  onZoomChange,
}: {
  src: string;
  transposeSemitones: number;
  zoomPercent: MusicXmlZoomPercent;
  onZoomChange: (value: MusicXmlZoomPercent) => void;
}) {
  const t = useTranslations("practice.exerciseViewer");
  const containerRef = useRef<HTMLDivElement | null>(null);
  const osmdRef = useRef<OpenSheetMusicDisplay | null>(null);
  const transposeRef = useRef(transposeSemitones);
  const zoomRef = useRef<MusicXmlZoomPercent>(zoomPercent);
  const [status, setStatus] = useState<RendererStatus>("loading");

  useEffect(() => {
    transposeRef.current = transposeSemitones;

    if (!osmdRef.current) {
      return;
    }

    try {
      osmdRef.current.Sheet.Transpose = transposeSemitones;
      osmdRef.current.updateGraphic();
      osmdRef.current.render();
    } catch {
      queueMicrotask(() => setStatus("error"));
    }
  }, [transposeSemitones]);

  useEffect(() => {
    zoomRef.current = zoomPercent;

    if (!osmdRef.current) {
      return;
    }

    try {
      osmdRef.current.Zoom = getMusicXmlRenderScale(zoomPercent);
      osmdRef.current.render();
    } catch {
      queueMicrotask(() => setStatus("error"));
    }
  }, [zoomPercent]);

  useEffect(() => {
    let cancelled = false;
    const container = containerRef.current;

    async function renderMusicXml() {
      if (!container) {
        return;
      }

      setStatus("loading");
      container.innerHTML = "";

      try {
        const [{ OpenSheetMusicDisplay, TransposeCalculator }, response] =
          await Promise.all([import("opensheetmusicdisplay"), fetch(src)]);

        if (!response.ok) {
          throw new Error("MusicXML file could not be loaded.");
        }

        const osmd = new OpenSheetMusicDisplay(container, {
          autoResize: true,
          backend: "svg",
          drawMeasureNumbersOnlyAtSystemStart: true,
          drawTitle: false,
          defaultFontFamily: getOsmdDefaultFontFamily(),
          followCursor: false,
        });
        osmd.TransposeCalculator = new TransposeCalculator();
        await osmd.load(await response.blob());

        if (cancelled) {
          return;
        }

        osmd.Zoom = getMusicXmlRenderScale(zoomRef.current);
        osmd.Sheet.Transpose = transposeRef.current;
        osmd.render();
        osmdRef.current = osmd;
        setStatus("ready");
      } catch {
        if (!cancelled) {
          setStatus("error");
        }
      }
    }

    void renderMusicXml();

    return () => {
      cancelled = true;
      osmdRef.current = null;
      if (container) {
        container.innerHTML = "";
      }
    };
  }, [src]);

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface-muted)] px-3 py-2.5 sm:px-4">
        <RendererMessage status={status} readyMessage={t("osmdReady")} />
      </div>
      <div className="flex justify-end">
        <MusicXmlZoomControl value={zoomPercent} onChange={onZoomChange} />
      </div>
      <div
        className="min-h-64 overflow-x-auto rounded-xl border border-[var(--workspace-border)] bg-[#fbfaf6] p-2 text-[#0d1b2a] shadow-inner sm:p-4"
        ref={containerRef}
      />
    </div>
  );
}

function AlphaTabExerciseRenderer({
  src,
  defaultTempoBpm,
  defaultWarmupDirection,
  minTempoBpm,
  maxTempoBpm,
  allowLooping,
  allowTransposition,
  minTransposeSemitones,
  maxTransposeSemitones,
  onTransposeChange,
  onZoomChange,
  showNotation,
  transposeSemitones,
  zoomPercent,
}: {
  src: string;
  defaultTempoBpm: number;
  defaultWarmupDirection: AutomaticWarmupDirection;
  minTempoBpm: number;
  maxTempoBpm: number;
  allowLooping: boolean;
  allowTransposition: boolean;
  minTransposeSemitones: number;
  maxTransposeSemitones: number;
  onTransposeChange: (value: number) => void;
  onZoomChange: (value: MusicXmlZoomPercent) => void;
  showNotation: boolean;
  transposeSemitones: number;
  zoomPercent: MusicXmlZoomPercent;
}) {
  const t = useTranslations("practice.exerciseViewer");
  const containerRef = useRef<HTMLDivElement | null>(null);
  const apiRef = useRef<AlphaTabApi | null>(null);
  const transposeRef = useRef(transposeSemitones);
  const minTransposeRef = useRef(minTransposeSemitones);
  const maxTransposeRef = useRef(maxTransposeSemitones);
  const onTransposeChangeRef = useRef(onTransposeChange);
  const tonePlaybackRef = useRef<TonePlayback | null>(null);
  const playbackTimelineRef = useRef<PlaybackTimeline | null>(null);
  const finishPlaybackRef = useRef<() => void>(() => undefined);
  const tempoBpmRef = useRef(defaultTempoBpm);
  const loopingRef = useRef(false);
  const schedulePlaybackRef = useRef<() => void>(() => undefined);
  const warmupRef = useRef<WarmupProgress>({
    active: false,
    currentPass: 1,
    direction: warmupDirectionValue(defaultWarmupDirection),
    repeatCount: defaultWarmupPassCount,
  });
  const [status, setStatus] = useState<RendererStatus>("loading");
  const [playbackReady, setPlaybackReady] = useState(false);
  const [playbackUnavailable, setPlaybackUnavailable] = useState(false);
  const [playbackStatus, setPlaybackStatus] = useState(
    t("initializingPlaybackAudio"),
  );
  const [playbackDiagnostic, setPlaybackDiagnostic] = useState<string | null>(
    null,
  );
  const [isPlaying, setIsPlaying] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [volumePercent, setVolumePercent] = useState(50);
  const [playbackSound, setPlaybackSound] = useState<PlaybackSound>("warm");
  const [hasPlaybackPosition, setHasPlaybackPosition] = useState(false);
  const [isLooping, setIsLooping] = useState(false);
  const [tempoBpm, setTempoBpm] = useState(defaultTempoBpm);
  const [warmupDirection, setWarmupDirection] = useState<WarmupDirection>(() =>
    warmupDirectionValue(defaultWarmupDirection),
  );
  const [warmupRepeatCount, setWarmupRepeatCount] = useState(
    defaultWarmupPassCount,
  );
  const [warmupRepeatCountInput, setWarmupRepeatCountInput] = useState(
    String(defaultWarmupPassCount),
  );
  const [warmupPass, setWarmupPass] = useState<number | null>(null);
  const [warmupMessage, setWarmupMessage] = useState<string | null>(null);

  useEffect(() => {
    transposeRef.current = transposeSemitones;

    if (apiRef.current?.score) {
      apiRef.current.changeTrackTranspositionPitch(
        apiRef.current.score.tracks,
        transposeSemitones,
      );
    }
  }, [transposeSemitones]);

  useEffect(() => {
    minTransposeRef.current = minTransposeSemitones;
    maxTransposeRef.current = maxTransposeSemitones;
    onTransposeChangeRef.current = onTransposeChange;
  }, [maxTransposeSemitones, minTransposeSemitones, onTransposeChange]);

  useEffect(() => {
    tempoBpmRef.current = tempoBpm;
    const timeline = playbackTimelineRef.current;
    if (timeline) tonePlaybackRef.current?.setSpeed(getPlaybackSpeed(timeline, tempoBpm));
  }, [tempoBpm]);

  useEffect(() => {
    loopingRef.current = allowLooping && isLooping;
  }, [allowLooping, isLooping]);

  useEffect(() => {
    tonePlaybackRef.current?.setVolume(volumePercent / 100);
  }, [volumePercent]);

  useEffect(() => {
    tonePlaybackRef.current?.setSound(playbackSound);
  }, [playbackSound]);

  useEffect(() => {
    const handleHidden = () => {
      if (document.visibilityState === "hidden") {
        tonePlaybackRef.current?.handleLifecycleInterruption();
      }
    };
    const handlePageHide = () => {
      tonePlaybackRef.current?.handleLifecycleInterruption();
    };

    document.addEventListener("visibilitychange", handleHidden);
    window.addEventListener("pagehide", handlePageHide);
    return () => {
      document.removeEventListener("visibilitychange", handleHidden);
      window.removeEventListener("pagehide", handlePageHide);
    };
  }, []);

  function stopNativeAudio(resetPosition = true) {
    tonePlaybackRef.current?.stop(resetPosition);
  }

  function finishNativePlayback() {
    stopNativeAudio(true);
    const warmup = warmupRef.current;

    if (warmup.active) {
      if (warmup.currentPass >= warmup.repeatCount) {
        warmup.active = false;
        setWarmupPass(null);
        setWarmupMessage(t("completedWarmupPasses", { count: warmup.repeatCount }));
        return;
      }

      const nextTranspose = transposeRef.current + warmup.direction;

      if (
        nextTranspose < minTransposeRef.current ||
        nextTranspose > maxTransposeRef.current
      ) {
        warmup.active = false;
        setWarmupPass(null);
        setWarmupMessage(
          t("stoppedAtTranspositionLimit", { count: warmup.currentPass }),
        );
        return;
      }

      warmup.currentPass += 1;
      transposeRef.current = nextTranspose;
      onTransposeChangeRef.current(nextTranspose);
      setWarmupPass(warmup.currentPass);
      schedulePlaybackRef.current();
      return;
    }

    if (loopingRef.current) {
      schedulePlaybackRef.current();
    }
  }

  function scheduleNativePlayback() {
    const timeline = playbackTimelineRef.current;
    if (!timeline || timeline.tones.length === 0) return;

    if (!tonePlaybackRef.current) {
      tonePlaybackRef.current = new TonePlayback({
        onStateChange: (state) => {
          setIsPlaying(state === "playing");
          setIsStarting(state === "starting");
          setHasPlaybackPosition(
            state === "paused" && (tonePlaybackRef.current?.positionMs ?? 0) > 0,
          );
          if (state === "starting") setPlaybackError(null);
        },
        onError: (error) => {
          warmupRef.current.active = false;
          setWarmupPass(null);
          setPlaybackError(t(
            error === "unavailable"
              ? "webAudioUnavailable"
              : error === "interrupted"
                ? "playbackInterrupted"
                : "playbackStartFailed",
          ));
        },
        onEnded: () => finishPlaybackRef.current(),
      });
    }
    tonePlaybackRef.current.setVolume(volumePercent / 100);
    tonePlaybackRef.current.setSound(playbackSound);
    void tonePlaybackRef.current.play(
      timeline,
      getPlaybackSpeed(timeline, tempoBpmRef.current),
      transposeRef.current,
    );
  }

  useEffect(() => {
    schedulePlaybackRef.current = scheduleNativePlayback;
    finishPlaybackRef.current = finishNativePlayback;
  });

  function toggleNativePlayback() {
    if (isPlaying) {
      tonePlaybackRef.current?.pause();
      return;
    }

    scheduleNativePlayback();
  }

  function stopNativePlayback() {
    warmupRef.current.active = false;
    setWarmupPass(null);
    stopNativeAudio(true);
  }

  useEffect(() => {
    let cancelled = false;
    const container = containerRef.current;

    async function renderMusicXml() {
      if (!container) {
        return;
      }

      setStatus("loading");
      setPlaybackReady(false);
      setPlaybackUnavailable(false);
      setPlaybackStatus(
        showNotation
          ? t("generatingExercisePlayback")
          : t("generatingPlaybackFromMusicXml"),
      );
      setPlaybackDiagnostic(null);
      setIsPlaying(false);
      setHasPlaybackPosition(false);
      playbackTimelineRef.current = null;
      setPlaybackError(null);
      container.innerHTML = "";

      try {
        const alphaTab = (await import(
          /* webpackIgnore: true */ alphaTabModuleUrl
        )) as typeof import("@coderline/alphatab");

        if (cancelled) {
          return;
        }

        const api = new alphaTab.AlphaTabApi(container, {
          core: {
            file: src,
            fontDirectory: `${alphaTabAssetRoot}/font/`,
            useWorkers: false,
          },
          display: {
            scale: getMusicXmlRenderScale(zoomPercent),
          },
          player: {
            playerMode: alphaTab.PlayerMode.Disabled,
            scrollElement: container,
          },
        });
        apiRef.current = api;
        const markPlaybackReady = () => {
          setPlaybackReady(true);
          setPlaybackUnavailable(false);
          setPlaybackStatus(
            showNotation
              ? t("notationAndTonePlaybackReady")
              : t("generatedPlaybackReady"),
          );
        };
        api.error.on((error) => {
          setStatus("error");
          setPlaybackError(t("alphaTabCouldNotInitialize"));
          console.error("alphaTab score loading failed", error);
        });
        api.renderFinished.on(() => setStatus("ready"));
        api.midiLoad.on((midi) => {
          const eventCount = midi.tracks.reduce(
            (count, track) => count + track.events.length,
            0,
          );
          const timeline = buildPlaybackTimeline(
            midi,
            defaultTempoBpm,
            alphaTab.midi.MidiEventType,
          );
          const noteKeys = timeline.tones.map((tone) => tone.midiNote);
          playbackTimelineRef.current = timeline;

          setPlaybackDiagnostic(
            noteKeys.length > 0
              ? t("generatedPitchRange", {
                  from: formatMidiNote(Math.min(...noteKeys)),
                  to: formatMidiNote(Math.max(...noteKeys)),
                })
              : t("noPitchedMidiNotes"),
          );
          setPlaybackStatus(
            t("exercisePlaybackGenerated", { count: eventCount }),
          );
          if (timeline.tones.length > 0) {
            markPlaybackReady();
          } else {
            setPlaybackUnavailable(true);
            setPlaybackStatus(t("noPitchedNotesForTonePlayback"));
          }
        });
        api.scoreLoaded.on((score) => {
          repairPitchedMusicXmlPlayback(score);

          if (transposeRef.current !== 0) {
            api.changeTrackTranspositionPitch(score.tracks, transposeRef.current);
          }
        });
      } catch {
        if (!cancelled) {
          setStatus("error");
          setPlaybackUnavailable(true);
          setPlaybackStatus(t("alphaTabCouldNotInitialize"));
        }
      }
    }

    void renderMusicXml();

    return () => {
      cancelled = true;
      stopNativeAudio(true);
      tonePlaybackRef.current?.dispose();
      tonePlaybackRef.current = null;
      warmupRef.current.active = false;
      setWarmupPass(null);
      apiRef.current?.destroy();
      apiRef.current = null;
      if (container) {
        container.innerHTML = "";
      }
    };
  }, [defaultTempoBpm, showNotation, src, t, zoomPercent]);

  function startWarmup() {
    const api = apiRef.current;

    if (!api?.score || !playbackReady) {
      return;
    }

    const repeatCount = normalizeWarmupPassCount(warmupRepeatCountInput);
    setWarmupRepeatCount(repeatCount);
    setWarmupRepeatCountInput(String(repeatCount));
    warmupRef.current = {
      active: true,
      currentPass: 1,
      direction: warmupDirection,
      repeatCount,
    };
    setIsLooping(false);
    setWarmupMessage(null);
    setWarmupPass(1);
    stopNativeAudio(true);
    scheduleNativePlayback();
  }

  function stopWarmup() {
    warmupRef.current.active = false;
    setWarmupPass(null);
    setWarmupMessage(t("warmupStopped"));

    stopNativeAudio(true);
  }

  return (
    <div className="relative space-y-4">
      <section aria-label={t("playbackControls")} className="space-y-4">
        <h3 className="font-semibold text-[var(--workspace-text)]">{t("playbackControls")}</h3>
        <div
          aria-label={t("playbackControls")}
          className="flex flex-wrap items-center gap-2"
          role="group"
        >
          <button
            aria-label={isPlaying ? t("pause") : t("play")}
            className={transportButtonClass}
            disabled={isStarting || (!isPlaying && (!playbackReady || playbackUnavailable))}
            onClick={toggleNativePlayback}
            title={isPlaying ? t("pause") : t("play")}
            type="button"
          >
            {isPlaying ? <PauseIcon /> : <PlayIcon />}
          </button>
          <button
            aria-label={t("stop")}
            className={`${transportButtonClass} border border-[var(--workspace-border-strong)] bg-[var(--workspace-surface)] text-[var(--workspace-text)] hover:bg-[var(--workspace-surface-muted)]`}
            disabled={!playbackReady || playbackUnavailable || (!isStarting && !isPlaying && !hasPlaybackPosition)}
            onClick={stopNativePlayback}
            title={t("stop")}
            type="button"
          >
            <StopIcon />
          </button>
          {allowLooping ? (
            <label className="flex min-h-11 items-center gap-2 rounded-lg px-1 text-sm font-semibold text-[var(--workspace-text)]">
              <input
                checked={isLooping}
                className="size-5 rounded accent-[var(--workspace-accent)]"
                disabled={warmupPass !== null}
                onChange={(event) => setIsLooping(event.target.checked)}
                type="checkbox"
              />
              {t("loop")}
            </label>
          ) : null}
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 lg:items-start">
          <label className="block min-w-0 text-sm font-semibold text-[var(--workspace-text)]">
            <span>{t("tempoBpm", { bpm: tempoBpm })}</span>
            <input
              className="mt-2 block h-11 w-full cursor-pointer accent-[var(--workspace-accent)]"
              max={maxTempoBpm}
              min={minTempoBpm}
              onChange={(event) => {
                const bpm = clampTempo(Number(event.target.value), minTempoBpm, maxTempoBpm);
                tempoBpmRef.current = bpm;
                const timeline = playbackTimelineRef.current;
                if (timeline) tonePlaybackRef.current?.setSpeed(getPlaybackSpeed(timeline, bpm));
                setTempoBpm(bpm);
              }}
              step={1}
              type="range"
              value={tempoBpm}
            />
          </label>
          <label className="block min-w-0 text-sm font-semibold text-[var(--workspace-text)]">
            <span>{t("playbackVolume", { percent: volumePercent })}</span>
            <input
              className="mt-2 block h-11 w-full cursor-pointer accent-[var(--workspace-accent)]"
              max={100}
              min={0}
              onChange={(event) => setVolumePercent(Number(event.target.value))}
              step={5}
              type="range"
              value={volumePercent}
            />
          </label>

          <label className="block min-w-0 text-sm font-semibold text-[var(--workspace-text)]">
            {t("playbackSound")}
            <select
              className="mt-2 block min-h-11 w-full min-w-0 rounded-lg border border-[var(--workspace-border-strong)] bg-[var(--workspace-surface)] px-3 text-base outline-none focus:border-[var(--workspace-focus)]"
              onChange={(event) => {
                const sound = event.target.value as PlaybackSound;
                tonePlaybackRef.current?.setSound(sound);
                setPlaybackSound(sound);
              }}
              value={playbackSound}
            >
              <option value="warm">{t("soundWarm")}</option>
              <option value="organ">{t("soundOrgan")}</option>
              <option value="piano">{t("soundPiano")}</option>
            </select>
          </label>
        </div>

        <div className="space-y-1">
          <RendererMessage
            status={status}
            readyMessage={
              playbackReady
                ? showNotation
                  ? t("notationAndTonePlaybackReady")
                  : t("generatedPlaybackReady")
                : playbackStatus
            }
          />
          {playbackError ? (
            <p className="mt-1 pl-5 text-sm text-amber-800" role="alert">
              {playbackError}
            </p>
          ) : null}
          {isStarting ? (
            <p className="mt-1 pl-5 text-sm text-[var(--workspace-text-muted)]" role="status">
              {t("startingPlayback")}
            </p>
          ) : null}

        </div>

      </section>

      {allowTransposition ? (
        <div className="grid gap-5 border-t border-[var(--workspace-border)] pt-4 lg:grid-cols-2 lg:gap-6">
          <TransposeControls
            max={maxTransposeSemitones}
            min={minTransposeSemitones}
            value={transposeSemitones}
            onChange={onTransposeChange}
          />
          {allowLooping && allowTransposition ? (
            <section className="min-w-0">
              <div>
                <h3 className="font-bold text-[var(--workspace-text)]">{t("automaticWarmup")}</h3>
                <p className="mt-1 text-sm leading-5 text-[var(--workspace-text-muted)]">
                  {t("automaticWarmupDescription")}
                </p>
              </div>
              <div className="mt-3 grid grid-cols-1 items-end gap-3 sm:grid-cols-[5rem_minmax(0,1fr)]">
                <label className="min-w-0 text-sm font-semibold text-[var(--workspace-text)]">
                  {t("passes")}
                  <input
                    className="mt-1 block min-h-11 w-full rounded-lg border border-[var(--workspace-border-strong)] bg-[var(--workspace-surface)] px-3 text-base outline-none focus:border-[var(--workspace-focus)]"
                    disabled={warmupPass !== null}
                    inputMode="numeric"
                    max={maxWarmupPassCount}
                    min={minWarmupPassCount}
                    onBlur={() => {
                      const count = normalizeWarmupPassCount(warmupRepeatCountInput);
                      setWarmupRepeatCount(count);
                      setWarmupRepeatCountInput(String(count));
                    }}
                    onChange={(event) => {
                      const value = event.target.value;
                      setWarmupRepeatCountInput(value);
                      if (isWarmupPassCountValid(value)) {
                        setWarmupRepeatCount(Number(value));
                      }
                    }}
                    step={1}
                    type="number"
                    value={warmupRepeatCountInput}
                  />
                </label>
                <label className="min-w-0 text-sm font-semibold text-[var(--workspace-text)]">
                  {t("direction")}
                  <select
                    className="mt-1 block min-h-11 w-full rounded-lg border border-[var(--workspace-border-strong)] bg-[var(--workspace-surface)] px-3 text-base outline-none focus:border-[var(--workspace-focus)]"
                    disabled={warmupPass !== null}
                    onChange={(event) =>
                      setWarmupDirection(Number(event.target.value) as WarmupDirection)
                    }
                    value={warmupDirection}
                  >
                    <option value={1}>{t("upOneSemitone")}</option>
                    <option value={-1}>{t("downOneSemitone")}</option>
                  </select>
                </label>
                {warmupPass === null ? (
                  <button
                    className="min-h-11 sm:col-span-2 rounded-lg bg-[var(--workspace-accent)] px-5 py-2 text-sm font-semibold text-[var(--workspace-on-accent)] shadow-sm transition hover:bg-[var(--workspace-accent-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--workspace-focus)] disabled:cursor-not-allowed disabled:opacity-50"
                    disabled={
                      isStarting ||
                      !playbackReady ||
                      playbackUnavailable ||
                      !isWarmupPassCountValid(warmupRepeatCountInput)
                    }
                    onClick={startWarmup}
                    type="button"
                  >
                    {t("startWarmup")}
                  </button>
                ) : (
                  <button
                    className={`${secondaryButtonClass} sm:col-span-2`}
                    onClick={stopWarmup}
                    type="button"
                  >
                    {t("stopWarmup")}
                  </button>
                )}
              </div>
              {warmupPass !== null ? (
                <p role="status" className="mt-3 rounded-lg bg-[var(--workspace-accent-soft)] px-3 py-2 text-sm font-semibold text-[var(--workspace-accent-text)]">
                  {t("warmupPass", {
                    pass: warmupPass,
                    count: warmupRepeatCount,
                    key: formatSemitones(transposeSemitones, t),
                  })}
                </p>
              ) : warmupMessage ? (
                <p role="status" className="mt-3 text-sm text-[var(--workspace-text-muted)]">{warmupMessage}</p>
              ) : null}
            </section>
          ) : null}
        </div>
      ) : null}
      <details className="border-t border-[var(--workspace-border)] pt-3 text-sm text-[var(--workspace-text-muted)]">
        <summary className="cursor-pointer font-semibold text-[var(--workspace-text)]">{t("playbackHelp")}</summary>
        <div className="mt-3 space-y-2">
          <p className="text-xs leading-5">{t("tempoHelp")}</p>
          <p className="font-semibold">{t("soundHelpTitle")}</p>
          <p className="text-xs leading-5">{t("soundHelpDescription")}</p>
          {playbackDiagnostic ? (
            <p className="mt-1 pl-5 text-xs text-[var(--workspace-text-muted)]">
              {playbackDiagnostic}
            </p>
          ) : null}
        </div>
      </details>
      {showNotation ? (
        <div className="border-t border-[var(--workspace-border)] pt-4">
          <MusicXmlZoomControl value={zoomPercent} onChange={onZoomChange} />
        </div>
      ) : null}
      <div
        aria-hidden={!showNotation}
        className={
          showNotation
            ? "alphatab-exercise min-h-64 overflow-x-auto rounded-xl border border-[var(--workspace-border)] bg-[#fbfaf6] p-2 text-[#0d1b2a] shadow-inner sm:p-4"
            : "alphatab-exercise absolute -left-[10000px] top-0 h-px w-[960px] overflow-hidden"
        }
        ref={containerRef}
      />
    </div>
  );
}
function PlayIcon() {
  return (
    <svg aria-hidden="true" className="size-5" fill="currentColor" viewBox="0 0 24 24">
      <path d="M8 5.75v12.5L18 12 8 5.75Z" />
    </svg>
  );
}

function PauseIcon() {
  return (
    <svg aria-hidden="true" className="size-5" fill="currentColor" viewBox="0 0 24 24">
      <path d="M7 5h3v14H7V5Z" />
      <path d="M14 5h3v14h-3V5Z" />
    </svg>
  );
}

function StopIcon() {
  return (
    <svg aria-hidden="true" className="size-5" fill="currentColor" viewBox="0 0 24 24">
      <path d="M7 7h10v10H7V7Z" />
    </svg>
  );
}

function RendererMessage({
  status,
  readyMessage,
}: {
  status: RendererStatus;
  readyMessage: string;
}) {
  const t = useTranslations("practice.exerciseViewer");
  const message =
    status === "loading"
      ? t("loadingInteractiveNotation")
      : status === "error"
        ? t("interactiveNotationError")
        : readyMessage;

  return (
    <p
      className={`flex items-start gap-2 text-sm leading-5 ${
        status === "error"
          ? "text-amber-800"
          : "text-[var(--workspace-text-muted)]"
      }`}
      role={status === "error" ? "alert" : "status"}
    >
      <span
        aria-hidden="true"
        className={`mt-1.5 size-2 shrink-0 rounded-full ${
          status === "error"
            ? "bg-amber-800"
            : status === "loading"
              ? "animate-pulse bg-[var(--workspace-text-muted)]"
              : "bg-[var(--workspace-success)]"
        }`}
      />
      <span>{message}</span>
    </p>
  );
}

function formatSemitones(value: number, t: ReturnType<typeof useTranslations>) {
  if (value === 0) {
    return t("originalKey");
  }

  return t("semitones", { value: `${value > 0 ? "+" : ""}${value}` });
}

function formatMidiNote(value: number) {
  const noteNames = [
    "C",
    "C#",
    "D",
    "D#",
    "E",
    "F",
    "F#",
    "G",
    "G#",
    "A",
    "A#",
    "B",
  ];

  return `${noteNames[value % 12]}${Math.floor(value / 12) - 1}`;
}

function repairPitchedMusicXmlPlayback(score: model.Score) {
  const usedMelodicChannels = new Set<number>();

  for (const track of score.tracks) {
    if (track.playbackInfo.primaryChannel !== percussionMidiChannel) {
      usedMelodicChannels.add(track.playbackInfo.primaryChannel);
    }

    if (track.playbackInfo.secondaryChannel !== percussionMidiChannel) {
      usedMelodicChannels.add(track.playbackInfo.secondaryChannel);
    }
  }

  function nextAvailableMelodicChannel() {
    for (let channel = 0; channel < 16; channel += 1) {
      if (
        channel !== percussionMidiChannel &&
        !usedMelodicChannels.has(channel)
      ) {
        usedMelodicChannels.add(channel);
        return channel;
      }
    }

    return 0;
  }

  for (const track of score.tracks) {
    const pitchedStaves = track.staves.filter((staff) => !staff.isPercussion);

    if (pitchedStaves.length === 0) {
      continue;
    }

    for (const staff of pitchedStaves) {
      for (const bar of staff.bars) {
        for (const voice of bar.voices) {
          for (const beat of voice.beats) {
            for (const note of beat.notes) {
              note.percussionArticulation = -1;
            }
          }
        }
      }
    }

    if (
      track.playbackInfo.primaryChannel === percussionMidiChannel ||
      track.playbackInfo.secondaryChannel === percussionMidiChannel
    ) {
      const channel = nextAvailableMelodicChannel();
      track.playbackInfo.primaryChannel = channel;
      track.playbackInfo.secondaryChannel = channel;
    }
  }
}
