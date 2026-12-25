"use client";

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { useTranslations } from "next-intl";
import { scoreSourcesInvalidatedEvent } from "@/lib/offline/score-source-events";
import {
  approximateMeasureRangeForTimes,
  isSupportedLoopMeasure,
  measureForLoopOccurrence,
  occurrencesForMeasure,
  resolveMeasureRangeToLoop,
  type MeasureMapEntry,
} from "@/lib/measure-maps";
import {
  advanceLoopControl,
  clearPlayerLoop,
  createBarLoopState,
  createInitialLoopState,
  formatLoopBarReference,
  hasLoopData,
  hasValidLoop,
  hasValidMeasureMap,
  isLoopActive,
  setQuickLoopEnd,
  setQuickLoopStart,
  shouldBypassLoopAfterSeek,
  stepLoopBarValue,
  stopTargetTime,
  tempoPercentToPlaybackRate,
  type PlayerLoopState,
} from "@/lib/practice-audio-loop";

type PracticePlayerOptions = {
  title?: string;
  positionNote?: string;
  loopStart?: number | null;
  loopEnd?: number | null;
  loopEndTrimMs?: number | null;
  defaultPlaybackRate?: number;
  mapEntries?: MeasureMapEntry[];
  allowCustomLoopEditing?: boolean;
  showLoopDebugControls?: boolean;
  embedded?: boolean;
  transportOnly?: boolean;
};

type PreparePracticeAudioSource = (signal: AbortSignal) => Promise<{
  url: string;
  release: () => void;
}>;

type PreparedPracticeAudio = {
  controller: AbortController;
  source?: Awaited<ReturnType<PreparePracticeAudioSource>>;
};

type PracticeAudioPlayerProps = PracticePlayerOptions & {
  src: string;
  prepareSource?: PreparePracticeAudioSource;
};

export type PracticePlaybackTransport = Readonly<{
  currentTime: number;
  duration: number;
  playing: boolean;
  ready: boolean;
  pause: () => void;
  play: () => void | Promise<void>;
  seek: (seconds: number) => void;
  stop?: () => void;
  setPlaybackRate: (rate: number) => void;
  setLoop: (loop: { startSeconds: number; endSeconds: number; enabled: boolean } | null) => void;
}>;

export function PracticeAudioPlayer(props: PracticeAudioPlayerProps) {
  return <PracticePlayer {...props} />;
}

// The mixer uses exactly the same controls and loop state as single recordings.
export function PracticePlaybackControls({
  transport,
  ...options
}: PracticePlayerOptions & { transport: PracticePlaybackTransport }) {
  return <PracticePlayer {...options} transport={transport} />;
}

type LoopMode = "quick" | "bars";
type LoopFeedback = {
  kind: "error" | "status";
  message: string;
} | null;

const tempoOptions = [60, 75, 90, 100, 110, 120];
const transportButtonClass =
  "flex size-11 shrink-0 items-center justify-center rounded-lg bg-teal-700 text-white shadow-sm outline-none hover:bg-teal-800 focus-visible:ring-2 focus-visible:ring-teal-700 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50";
const secondaryButtonClass =
  "min-h-11 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800 outline-none hover:border-slate-400 focus-visible:ring-2 focus-visible:ring-teal-700 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50";

function PracticePlayer({
  src,
  title,
  positionNote,
  loopStart = null,
  loopEnd = null,
  loopEndTrimMs = null,
  defaultPlaybackRate = 1,
  mapEntries = [],
  allowCustomLoopEditing = true,
  showLoopDebugControls = false,
  embedded = false,
  transportOnly = false,
  transport,
  prepareSource,
}: PracticePlayerOptions & {
  src?: string;
  transport?: PracticePlaybackTransport;
  prepareSource?: PreparePracticeAudioSource;
}) {
  const t = useTranslations("practice.audioPlayer");
  const loopT = useTranslations("practice.loopMapping");
  const assetT = useTranslations("offline.assets");
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const preparedSource = useRef<PreparedPracticeAudio | null>(null);
  const [sourceState, setSourceState] = useState<{
    prepare: PreparePracticeAudioSource;
    status: "loading" | "error";
  } | null>(null);
  const sourceStatus = sourceState?.prepare === prepareSource ? sourceState?.status : null;
  const loopBypassedRef = useRef(false);
  const loopPanelId = useId();
  const [audioPlaying, setPlaying] = useState(false);
  const [audioDuration, setDuration] = useState(0);
  const [audioTime, setCurrentTime] = useState(0);
  const playing = transport?.playing ?? audioPlaying;
  const duration = transport?.duration ?? audioDuration;
  const currentTime = transport?.currentTime ?? audioTime;
  const ready = transport?.ready ?? true;
  const [mixerLoopBypassed, setMixerLoopBypassed] = useState(false);
  const initialMixerSeek = useRef(false);
  const setTransportRate = transport?.setPlaybackRate;
  const setTransportLoop = transport?.setLoop;
  const seekTransport = transport?.seek;
  const [loopState, setLoopState] = useState<PlayerLoopState>(() =>
    createInitialLoopState(loopStart, loopEnd),
  );
  const [loopPanelOpen, setLoopPanelOpen] = useState(
    () => loopStart !== null || loopEnd !== null,
  );
  const [loopMode, setLoopMode] = useState<LoopMode>("quick");
  const [tempoPercent, setTempoPercent] = useState(
    Math.round(defaultPlaybackRate * 100),
  );
  const [startMeasure, setStartMeasure] = useState("");
  const [endMeasure, setEndMeasure] = useState("");
  const [startOccurrence, setStartOccurrence] = useState(1);
  const [endOccurrence, setEndOccurrence] = useState(1);
  const [loopFeedback, setLoopFeedback] = useState<LoopFeedback>(null);

  useEffect(() => {
    if (!prepareSource) return;
    const audio = audioRef.current;
    const clearSource = () => {
      const current = preparedSource.current;
      preparedSource.current = null;
      current?.controller.abort();
      current?.source?.release();
      if (current?.source && audio?.getAttribute("src") === current.source.url) {
        audio.pause();
        audio.removeAttribute("src");
        audio.load();
      }
    };
    const invalidate = () => {
      clearSource();
      setSourceState(null);
    };
    window.addEventListener(scoreSourcesInvalidatedEvent, invalidate);
    return () => {
      window.removeEventListener(scoreSourcesInvalidatedEvent, invalidate);
      clearSource();
    };
  }, [prepareSource]);

  const hasLoop = hasValidLoop(loopState);
  const effectiveLoopEnabled = isLoopActive(loopState);
  const showLoopMarkers = effectiveLoopEnabled || loopPanelOpen;
  const measureMapAvailable = hasValidMeasureMap(mapEntries);
  const selectedLoopMode =
    loopMode === "bars" && measureMapAvailable ? "bars" : "quick";
  const startOccurrenceMeasure = measureForLoopOccurrence(Number(startMeasure));
  const endOccurrenceMeasure = measureForLoopOccurrence(Number(endMeasure));
  const startOccurrences = occurrencesForMeasure(mapEntries, startOccurrenceMeasure);
  const endOccurrences = occurrencesForMeasure(mapEntries, endOccurrenceMeasure);
  const loopStartPercent = timePositionPercent(loopState.startTime, duration);
  const loopEndPercent = timePositionPercent(loopState.endTime, duration);
  const playbackRate = tempoPercentToPlaybackRate(tempoPercent);
  const activeLoopEndTrimMs = loopEndTrimMs ?? 100;
  const loopEndTiming = calculateLoopEndTiming({
    loopStart: loopState.startTime,
    loopEnd: loopState.endTime,
    loopEndTrimMs: activeLoopEndTrimMs,
    playbackRate,
  });
  const stopLabel = effectiveLoopEnabled
    ? t("stopReturnLoopStart")
    : t("stopReturnStart");
  const loopControlState = !effectiveLoopEnabled
    ? "off"
    : loopPanelOpen
      ? "on-open"
      : "on-closed";
  const loopButtonLabel =
    loopControlState === "on-open"
      ? t("loopOnControlsShown")
      : loopControlState === "on-closed"
        ? t("loopOnControlsHidden")
        : t("loopOff");
  const approximateQuickBars = useMemo(
    () =>
      loopState.source === "quick" &&
      loopState.startTime !== null &&
      loopState.endTime !== null
        ? approximateMeasureRangeForTimes({
            mapEntries,
            startSeconds: loopState.startTime,
            endSeconds: loopState.endTime,
          })
        : null,
    [mapEntries, loopState.endTime, loopState.source, loopState.startTime],
  );
  const approximateQuickStart = approximateQuickBars?.start ?? null;
  const approximateQuickEnd = approximateQuickBars?.end ?? null;
  const loopSummary =
    hasLoop &&
    loopState.source === "bars" &&
    loopState.startBar !== null &&
    loopState.endBar !== null
      ? t("loopBarsWithTime", {
          start: formatLoopBarReference(
            loopState.startBar,
            loopState.startOccurrence,
            isRepeatedLoopBar(mapEntries, loopState.startBar),
          ),
          end: formatLoopBarReference(
            loopState.endBar,
            loopState.endOccurrence,
            isRepeatedLoopBar(mapEntries, loopState.endBar),
          ),
          startTime: formatSeconds(loopState.startTime),
          endTime: formatSeconds(loopState.endTime),
        })
      : hasLoop &&
          approximateQuickStart !== null &&
          approximateQuickEnd !== null
        ? t("loopTimeWithBars", {
            start: formatSeconds(loopState.startTime),
            end: formatSeconds(loopState.endTime),
            startBar: formatLoopBarReference(
              approximateQuickStart.measure,
              approximateQuickStart.occurrence,
              approximateQuickStart.repeated,
            ),
            endBar: formatLoopBarReference(
              approximateQuickEnd.measure,
              approximateQuickEnd.occurrence,
              approximateQuickEnd.repeated,
            ),
          })
        : hasLoop
        ? t("loopTime", {
            start: formatSeconds(loopState.startTime),
            end: formatSeconds(loopState.endTime),
          })
        : t("noLoopSet");

  useEffect(() => {
    if (transportOnly) return;
    if (setTransportRate) setTransportRate(playbackRate);
    const audio = audioRef.current;
    if (audio) audio.playbackRate = playbackRate;
  }, [playbackRate, setTransportRate, transportOnly]);

  useEffect(() => {
    if (!ready || !setTransportLoop) return;
    setTransportLoop(
      effectiveLoopEnabled &&
      !mixerLoopBypassed &&
      loopState.startTime !== null &&
      loopState.endTime !== null
        ? {
            startSeconds: loopState.startTime,
            endSeconds: loopState.endTime,
            enabled: true,
          }
        : null,
    );
  }, [
    effectiveLoopEnabled,
    loopState.startTime,
    loopState.endTime,
    mixerLoopBypassed,
    ready,
    setTransportLoop,
  ]);

  useEffect(() => {
    if (!ready) {
      initialMixerSeek.current = false;
      return;
    }
    if (!seekTransport || initialMixerSeek.current) return;
    initialMixerSeek.current = true;
    if (loopStart !== null && loopEnd !== null) seekTransport(loopStart);
  }, [loopEnd, loopStart, ready, seekTransport]);

  useEffect(() => {
    const audio = audioRef.current;
    if (
      !audio ||
      !playing ||
      !effectiveLoopEnabled ||
      loopState.startTime === null ||
      loopEndTiming.effectiveLoopEnd === null
    ) {
      return;
    }

    let animationFrameId = 0;

    const checkLoop = () => {
      if (
        !loopBypassedRef.current &&
        audio.currentTime >= loopEndTiming.effectiveLoopEnd!
      ) {
        audio.currentTime = loopState.startTime!;
        void audio.play();
      }

      setCurrentTime(audio.currentTime);
      animationFrameId = window.requestAnimationFrame(checkLoop);
    };

    animationFrameId = window.requestAnimationFrame(checkLoop);

    return () => window.cancelAnimationFrame(animationFrameId);
  }, [
    effectiveLoopEnabled,
    loopEndTiming.effectiveLoopEnd,
    loopState.startTime,
    playing,
  ]);

  function togglePlayback() {
    if (transport) {
      if (playing) transport.pause();
      else void transport.play();
      return;
    }
    const audio = audioRef.current;
    if (!audio) {
      return;
    }

    if (prepareSource && !audio.hasAttribute("src")) {
      if (preparedSource.current) return;
      const attempt: PreparedPracticeAudio = { controller: new AbortController() };
      preparedSource.current = attempt;
      setSourceState({ prepare: prepareSource, status: "loading" });
      void prepareSource(attempt.controller.signal).then((source) => {
        if (attempt.controller.signal.aborted) {
          source.release();
          return;
        }
        attempt.source = source;
        audio.src = source.url;
        setSourceState(null);
        // Browsers that require another user gesture can play the prepared
        // source on the next press without downloading it again.
        void audio.play().catch(() => undefined);
      }, () => {
        if (attempt.controller.signal.aborted) return;
        preparedSource.current = null;
        setSourceState({ prepare: prepareSource, status: "error" });
      });
      return;
    }

    if (audio.paused) void audio.play();
    else audio.pause();
  }

  function stopAudio() {
    if (transport) {
      if (transport.stop) transport.stop();
      else transport.pause();
      setMixerLoopBypassed(false);
      if (!transport.stop) transport.seek(stopTargetTime(loopState));
      return;
    }
    const audio = audioRef.current;
    if (!audio) {
      return;
    }

    audio.pause();
    loopBypassedRef.current = false;
    setMixerLoopBypassed(false);
    seek(stopTargetTime(loopState));
  }

  function toggleLoopPanel() {
    const next = advanceLoopControl(loopState, loopPanelOpen);

    if (isLoopActive(next.state) !== effectiveLoopEnabled) {
      loopBypassedRef.current = false;
      setMixerLoopBypassed(false);
    }
    setLoopPanelOpen(next.panelOpen);
    setLoopState(next.state);
  }

  function seek(value: number) {
    if (transport) {
      transport.seek(value);
      return;
    }
    const audio = audioRef.current;
    if (!audio) {
      return;
    }

    audio.currentTime = value;
    setCurrentTime(value);
  }

  function seekFromTimeline(value: number) {
    loopBypassedRef.current = shouldBypassLoopAfterSeek(loopState, value);
    if (transport) {
      setMixerLoopBypassed(loopBypassedRef.current);
      // Disable the native loop before seeking beyond B; otherwise Web Audio
      // immediately wraps back to A before React can update the controls.
      transport.setLoop(effectiveLoopEnabled && !loopBypassedRef.current &&
        loopState.startTime !== null && loopState.endTime !== null
        ? { startSeconds: loopState.startTime, endSeconds: loopState.endTime, enabled: true }
        : null);
    }
    seek(value);
  }

  function onTimeUpdate() {
    const audio = audioRef.current;
    if (!audio) {
      return;
    }

    if (
      effectiveLoopEnabled &&
      !loopBypassedRef.current &&
      loopState.startTime !== null &&
      loopEndTiming.effectiveLoopEnd !== null &&
      audio.currentTime >= loopEndTiming.effectiveLoopEnd
    ) {
      audio.currentTime = loopState.startTime;
    }

    setCurrentTime(audio.currentTime);
  }

  function onLoadedMetadata() {
    const audio = audioRef.current;
    if (!audio) {
      return;
    }

    setDuration(audio.duration || 0);

    if (effectiveLoopEnabled && loopState.startTime !== null) {
      audio.currentTime = loopState.startTime;
      setCurrentTime(loopState.startTime);
    }
  }

  function markLoopStart() {
    const nextState = setQuickLoopStart(loopState, currentTime);

    loopBypassedRef.current = false;
    setMixerLoopBypassed(false);
    setLoopState(nextState);
    setLoopFeedback({
      kind: "status",
      message:
        nextState.endTime !== null ? t("loopStartUpdated") : t("loopStartSet"),
    });
  }

  function markLoopEnd() {
    const result = setQuickLoopEnd(loopState, currentTime);

    if (!result.valid) {
      setLoopFeedback({
        kind: "error",
        message: t("chooseLoopEndAfterStart"),
      });
      return;
    }

    loopBypassedRef.current = false;
    setMixerLoopBypassed(false);
    setLoopState(result.state);
    setLoopFeedback({ kind: "status", message: t("loopEndSet") });
  }

  function clearLoop() {
    loopBypassedRef.current = false;
    setMixerLoopBypassed(false);
    setLoopState(clearPlayerLoop());
    setStartMeasure("");
    setEndMeasure("");
    setStartOccurrence(1);
    setEndOccurrence(1);
    setLoopFeedback({ kind: "status", message: t("loopCleared") });
  }

  function setLoopFromBars() {
    const numericStartMeasure = Number(startMeasure);
    const numericEndMeasure = Number(endMeasure);
    const selectedEndOccurrence =
      startOccurrenceMeasure !== null &&
      startOccurrenceMeasure === endOccurrenceMeasure
        ? startOccurrence
        : endOccurrence;

    if (
      !isSupportedLoopMeasure(numericStartMeasure) ||
      !isSupportedLoopMeasure(numericEndMeasure)
    ) {
      setLoopFeedback({
        kind: "error",
        message: loopT("enterSupportedBars"),
      });
      return;
    }

    if (numericEndMeasure < numericStartMeasure) {
      setLoopFeedback({
        kind: "error",
        message: t("chooseEndBarAfterStart"),
      });
      return;
    }

    const resolved = resolveMeasureRangeToLoop({
      mapEntries,
      startMeasure: numericStartMeasure,
      endMeasure: numericEndMeasure,
      startOccurrence,
      endOccurrence: selectedEndOccurrence,
    });
    if (resolved.startSeconds === null || resolved.endSeconds === null) {
      setLoopFeedback({
        kind: "error",
        message: t("barRangeCouldNotBeSet"),
      });
      return;
    }

    const nextState = createBarLoopState({
      startTime: resolved.startSeconds,
      endTime: resolved.endSeconds,
      startBar: numericStartMeasure,
      endBar: numericEndMeasure,
      startOccurrence,
      endOccurrence: selectedEndOccurrence,
    });
    if (!nextState) {
      setLoopFeedback({
        kind: "error",
        message: t("barRangeCouldNotBeSet"),
      });
      return;
    }

    loopBypassedRef.current = false;
    setMixerLoopBypassed(false);
    setLoopState(nextState);
    seek(nextState.startTime!);
    setLoopFeedback({
      kind: "status",
      message: resolved.needsReview
        ? t("loopSetNeedsReview")
        : t("loopSetFromBars"),
    });
  }

  return (
    <div
      className={
        embedded
          ? "isolate"
          : "isolate rounded-lg border border-slate-200 bg-white p-3 shadow-sm sm:p-4"
      }
    >
      {title ? <p className="mb-3 font-semibold text-slate-950">{title}</p> : null}
      {!transport ? <audio
        ref={audioRef}
        preload={prepareSource ? "none" : "metadata"}
        src={prepareSource ? undefined : src}
        onDurationChange={(event) =>
          setDuration(event.currentTarget.duration || 0)
        }
        onLoadedMetadata={onLoadedMetadata}
        onPause={() => setPlaying(false)}
        onPlay={() => setPlaying(true)}
        onTimeUpdate={onTimeUpdate}
      /> : null}
      {sourceStatus ? <p className="mb-2 text-sm text-slate-600" role="status">
        {assetT(sourceStatus === "loading" ? "loading" : "unavailable")}
      </p> : null}

      <div className="space-y-3">
        {!transportOnly ? (
          <div>
          <div
            className="relative h-12 overflow-visible"
            data-loop-markers-visible={showLoopMarkers}
          >
            {showLoopMarkers &&
            loopStartPercent !== null &&
            loopState.startTime !== null ? (
              <LoopMarker
                label="A"
                percent={loopStartPercent}
                side="top"
                time={loopState.startTime}
              />
            ) : null}
            {showLoopMarkers &&
            loopEndPercent !== null &&
            loopState.endTime !== null ? (
              <LoopMarker
                label="B"
                percent={loopEndPercent}
                side="bottom"
                time={loopState.endTime}
              />
            ) : null}
            {showLoopMarkers &&
            loopStartPercent !== null &&
            loopEndPercent !== null ? (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-6 h-1.5 -translate-y-1/2 rounded-full bg-teal-200/90"
                style={{
                  left: `${Math.min(loopStartPercent, loopEndPercent)}%`,
                  width: `${Math.abs(loopEndPercent - loopStartPercent)}%`,
                }}
              />
            ) : null}
            <input
              aria-label={t("playbackPosition")}
              disabled={!ready}
              className="absolute inset-x-0 top-4 z-10 w-full accent-teal-700 outline-none focus-visible:ring-2 focus-visible:ring-teal-700 focus-visible:ring-offset-2"
              max={duration || 0}
              min={0}
              onChange={(event) =>
                seekFromTimeline(Number(event.target.value))
              }
              step="0.1"
              type="range"
              value={currentTime}
            />
          </div>
          <div className="mt-1 flex justify-between text-xs text-slate-500">
            <span>{formatSeconds(currentTime)}{positionNote ? ` · ${positionNote}` : ""}</span>
            <span>{formatSeconds(duration)}</span>
          </div>
          </div>
        ) : null}

        <div
          aria-label={t("playbackControls")}
          className="flex w-full flex-nowrap items-center gap-2 sm:w-fit"
          role="group"
        >
          <button
            aria-label={playing ? t("pause") : t("play")}
            className={transportButtonClass}
            data-control="play"
            data-playing={playing}
            disabled={!ready || sourceStatus === "loading"}
            onClick={togglePlayback}
            title={playing ? t("pause") : t("play")}
            type="button"
          >
            {playing ? <PauseIcon /> : <PlayIcon />}
          </button>
          <button
            aria-label={stopLabel}
            className={transportButtonClass}
            data-control="stop"
            disabled={!ready || (transportOnly && !playing && currentTime <= 0)}
            onClick={stopAudio}
            title={stopLabel}
            type="button"
          >
            <StopIcon />
          </button>
          <button
            aria-label={loopButtonLabel}
            aria-controls={loopPanelId}
            aria-expanded={loopPanelOpen}
            aria-pressed={effectiveLoopEnabled}
            className={`inline-flex min-h-11 min-w-0 items-center justify-center gap-1.5 overflow-hidden whitespace-nowrap rounded-lg border px-3 py-2 text-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-teal-700 focus-visible:ring-offset-2 ${
              transportOnly ? "flex-none" : "flex-1 sm:flex-none"
            } ${
              loopPanelOpen
                ? "border-teal-600 bg-teal-50 text-teal-900"
                : "border-slate-300 bg-white text-slate-800 hover:border-slate-400"
            }`}
            data-control="loop"
            data-loop-control-state={loopControlState}
            onClick={toggleLoopPanel}
            title={loopButtonLabel}
            type="button"
          >
            <LoopIcon />
            <span className={transportOnly ? undefined : "hidden min-[380px]:inline"}>
              {t("loop")}
            </span>
            {effectiveLoopEnabled ? <ActiveLoopIndicator /> : null}
          </button>
          {!transportOnly ? (
            <label className="flex shrink-0 items-center gap-2">
              <span
                className="sr-only sm:not-sr-only sm:text-sm sm:font-semibold sm:text-slate-800"
                data-desktop-only-label="tempo"
              >
                {t("tempo")}
              </span>
              <select
                aria-label={t("tempo")}
                className="min-h-11 w-[4.75rem] rounded-lg border border-slate-300 bg-white px-2 text-sm font-semibold text-slate-800 outline-none focus-visible:ring-2 focus-visible:ring-teal-700 focus-visible:ring-offset-2"
                data-control="tempo"
                onChange={(event) => setTempoPercent(Number(event.target.value))}
                value={tempoPercent}
              >
                {Array.from(new Set([...tempoOptions, tempoPercent])).sort((a, b) => a - b).map((tempo) => (
                  <option key={tempo} value={tempo}>
                    {tempo}%
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>

        {loopPanelOpen ? (
          <section
            aria-label={t("loopSettings")}
            className="rounded-lg border border-slate-200 bg-slate-50 p-3 sm:p-4"
            id={loopPanelId}
          >
            <p
              aria-live="polite"
              className="text-sm font-semibold text-slate-800"
            >
              {loopSummary}
            </p>

            {allowCustomLoopEditing ? (
              <div className="mt-3 space-y-3">
                {measureMapAvailable ? (
                  <div
                    aria-label={t("loopMode")}
                    className="grid grid-cols-2 rounded-lg bg-slate-200 p-1"
                    role="group"
                  >
                    <LoopModeButton
                      active={selectedLoopMode === "quick"}
                      label={t("quickLoop")}
                      onClick={() => {
                        setLoopMode("quick");
                        setLoopFeedback(null);
                      }}
                    />
                    <LoopModeButton
                      active={selectedLoopMode === "bars"}
                      label={t("byBars")}
                      onClick={() => {
                        setLoopMode("bars");
                        setLoopFeedback(null);
                      }}
                    />
                  </div>
                ) : null}

                {selectedLoopMode === "quick" ? (
                  <QuickLoopControls
                    disabled={!ready}
                    canClear={hasLoopData(loopState)}
                    onClear={clearLoop}
                    onSetEnd={markLoopEnd}
                    onSetStart={markLoopStart}
                  />
                ) : (
                  <BarLoopControls
                    canClear={hasLoopData(loopState)}
                    endMeasure={endMeasure}
                    endOccurrence={endOccurrence}
                    endOccurrenceMeasure={endOccurrenceMeasure}
                    endOccurrences={endOccurrences}
                    onClear={clearLoop}
                    onEndMeasureChange={(value) => {
                      setEndMeasure(value);
                      setEndOccurrence(1);
                    }}
                    onEndOccurrenceChange={setEndOccurrence}
                    onSetLoop={setLoopFromBars}
                    onStartMeasureChange={(value) => {
                      setStartMeasure(value);
                      setStartOccurrence(1);
                    }}
                    onStartOccurrenceChange={setStartOccurrence}
                    startMeasure={startMeasure}
                    startOccurrence={startOccurrence}
                    startOccurrenceMeasure={startOccurrenceMeasure}
                    startOccurrences={startOccurrences}
                  />
                )}
              </div>
            ) : null}

            {loopFeedback ? (
              <p
                className={`mt-3 text-xs font-medium ${
                  loopFeedback.kind === "error"
                    ? "text-red-700"
                    : "text-slate-600"
                }`}
                role={loopFeedback.kind === "error" ? "alert" : "status"}
              >
                {loopFeedback.message}
              </p>
            ) : null}

            {showLoopDebugControls ? (
              <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-3 text-xs text-amber-950">
                <dl className="grid gap-1 sm:grid-cols-3">
                  <div>
                    <dt className="font-semibold">{t("playbackRate")}</dt>
                    <dd>{playbackRate.toFixed(2)}</dd>
                  </div>
                  <div>
                    <dt className="font-semibold">{t("effectiveTrim")}</dt>
                    <dd>{formatDebugSeconds(loopEndTiming.effectiveTrimSeconds)} s</dd>
                  </div>
                  <div>
                    <dt className="font-semibold">{t("effectiveLoopEnd")}</dt>
                    <dd>{formatDebugSeconds(loopEndTiming.effectiveLoopEnd)} s</dd>
                  </div>
                </dl>
              </div>
            ) : null}
          </section>
        ) : null}
      </div>
    </div>
  );
}

function LoopModeButton({
  active,
  label,
  onClick,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      aria-pressed={active}
      className={`min-h-10 rounded-md px-3 py-2 text-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-teal-700 focus-visible:ring-offset-2 ${
        active
          ? "bg-white text-slate-950 shadow-sm"
          : "text-slate-600 hover:text-slate-900"
      }`}
      onClick={onClick}
      type="button"
    >
      {label}
    </button>
  );
}

function QuickLoopControls({
  canClear,
  onClear,
  onSetStart,
  onSetEnd,
  disabled = false,
}: {
  disabled?: boolean;
  canClear: boolean;
  onClear: () => void;
  onSetStart: () => void;
  onSetEnd: () => void;
}) {
  const t = useTranslations("practice.audioPlayer");

  return (
    <div
      aria-label={t("quickLoop")}
      className={`grid gap-2 ${
        canClear
          ? "grid-cols-[minmax(0,1fr)_minmax(0,1fr)_2.75rem]"
          : "grid-cols-2"
      }`}
      data-loop-action-row="quick"
    >
      <button
        className={`${secondaryButtonClass} w-full`}
        disabled={disabled}
        onClick={onSetStart}
        type="button"
      >
        {t("setA")}
      </button>
      <button
        className={`${secondaryButtonClass} w-full`}
        disabled={disabled}
        onClick={onSetEnd}
        type="button"
      >
        {t("setB")}
      </button>
      {canClear ? <ClearLoopButton iconOnly onClick={onClear} /> : null}
    </div>
  );
}

function BarLoopControls({
  canClear,
  startMeasure,
  endMeasure,
  startOccurrence,
  endOccurrence,
  startOccurrenceMeasure,
  endOccurrenceMeasure,
  startOccurrences,
  endOccurrences,
  onStartMeasureChange,
  onEndMeasureChange,
  onStartOccurrenceChange,
  onEndOccurrenceChange,
  onClear,
  onSetLoop,
}: {
  canClear: boolean;
  startMeasure: string;
  endMeasure: string;
  startOccurrence: number;
  endOccurrence: number;
  startOccurrenceMeasure: number | null;
  endOccurrenceMeasure: number | null;
  startOccurrences: number[];
  endOccurrences: number[];
  onStartMeasureChange: (value: string) => void;
  onEndMeasureChange: (value: string) => void;
  onStartOccurrenceChange: (value: number) => void;
  onEndOccurrenceChange: (value: number) => void;
  onClear: () => void;
  onSetLoop: () => void;
}) {
  const t = useTranslations("practice.audioPlayer");
  const loopT = useTranslations("practice.loopMapping");

  return (
    <div aria-label={t("byBars")} className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="text-sm font-semibold text-slate-800">{t("fromBar")}</span>
          <input
            className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-teal-700 focus-visible:ring-offset-2"
            data-arrow-step="1"
            min={1}
            onChange={(event) => onStartMeasureChange(event.target.value)}
            onKeyDown={(event) =>
              handleBarArrowKey(
                event,
                startMeasure,
                onStartMeasureChange,
              )
            }
            step="any"
            type="number"
            value={startMeasure}
          />
        </label>
        <label className="block">
          <span className="text-sm font-semibold text-slate-800">{t("toBar")}</span>
          <input
            className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-teal-700 focus-visible:ring-offset-2"
            data-arrow-step="1"
            min={1}
            onChange={(event) => onEndMeasureChange(event.target.value)}
            onKeyDown={(event) =>
              handleBarArrowKey(event, endMeasure, onEndMeasureChange)
            }
            step="any"
            type="number"
            value={endMeasure}
          />
        </label>
      </div>
      {startOccurrences.length > 1 && startOccurrenceMeasure !== null ? (
        <OccurrenceSelect
          label={loopT("barAppearsMoreThanOnce", {
            bar: startOccurrenceMeasure,
          })}
          onChange={onStartOccurrenceChange}
          occurrences={startOccurrences}
          value={startOccurrence}
        />
      ) : null}
      {endOccurrences.length > 1 &&
      endOccurrenceMeasure !== null &&
      endOccurrenceMeasure !== startOccurrenceMeasure ? (
        <OccurrenceSelect
          label={loopT("barAppearsMoreThanOnce", {
            bar: endOccurrenceMeasure,
          })}
          onChange={onEndOccurrenceChange}
          occurrences={endOccurrences}
          value={endOccurrence}
        />
      ) : null}
      <div className="flex items-center gap-2" data-loop-action-row="bars">
        <button
          className={secondaryButtonClass}
          onClick={onSetLoop}
          type="button"
        >
          {t("setLoop")}
        </button>
        {canClear ? <ClearLoopButton onClick={onClear} /> : null}
      </div>
    </div>
  );
}

function ClearLoopButton({
  iconOnly = false,
  onClick,
}: {
  iconOnly?: boolean;
  onClick: () => void;
}) {
  const t = useTranslations("practice.audioPlayer");

  return (
    <button
      aria-label={t("clearLoop")}
      className={`inline-flex min-h-11 shrink-0 items-center justify-center rounded-lg text-sm font-semibold text-slate-600 outline-none hover:bg-slate-200 hover:text-slate-900 focus-visible:ring-2 focus-visible:ring-teal-700 focus-visible:ring-offset-2 ${
        iconOnly ? "size-11 p-0" : "gap-2 px-2 py-2"
      }`}
      data-clear-loop-variant={iconOnly ? "icon-only" : "labelled"}
      onClick={onClick}
      title={t("clearLoop")}
      type="button"
    >
      <ClearLoopIcon />
      {iconOnly ? null : <span>{t("clearLoop")}</span>}
    </button>
  );
}

function LoopMarker({
  label,
  percent,
  side,
  time,
}: {
  label: "A" | "B";
  percent: number;
  side: "top" | "bottom";
  time: number;
}) {
  const t = useTranslations("practice.audioPlayer");
  const labelEdgeClass = side === "top" ? "-top-1" : "-bottom-1";
  const lineEdgeClass = side === "top" ? "top-4" : "bottom-4";
  const labelCenterPosition = markerLabelCenterPosition(percent);

  return (
    <span
      aria-label={t("loopMarkerAt", { label, time: formatSeconds(time) })}
      className="pointer-events-none absolute inset-x-0 inset-y-0 z-20"
      title={`${label}: ${formatSeconds(time)}`}
    >
      <span
        className={`absolute ${labelEdgeClass} flex h-5 min-w-5 -translate-x-1/2 items-center justify-center rounded bg-teal-700 px-1 text-[10px] font-bold text-white shadow-sm ring-2 ring-white`}
        style={{ left: labelCenterPosition }}
      >
        {label}
      </span>
      <span
        aria-hidden="true"
        className={`absolute ${lineEdgeClass} block h-4 w-0.5 -translate-x-1/2 rounded-full bg-teal-700 shadow-sm`}
        style={{ left: `${percent}%` }}
      />
    </span>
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

function LoopIcon() {
  return (
    <svg
      aria-hidden="true"
      className="size-5 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={2}
      viewBox="0 0 24 24"
    >
      <path d="M17 7H7a4 4 0 0 0-4 4v1" />
      <path d="m14 4 3 3-3 3" />
      <path d="M7 17h10a4 4 0 0 0 4-4v-1" />
      <path d="m10 20-3-3 3-3" />
    </svg>
  );
}

function ActiveLoopIndicator() {
  return (
    <svg
      aria-hidden="true"
      className="size-4 shrink-0"
      data-loop-active-indicator
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={2.5}
      viewBox="0 0 16 16"
    >
      <path d="m3 8 3 3 7-7" />
    </svg>
  );
}

function ClearLoopIcon() {
  return (
    <svg
      aria-hidden="true"
      className="size-5"
      data-loop-reset-icon
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={2}
      viewBox="0 0 24 24"
    >
      <path d="M17.65 18.05A8 8 0 1 1 20 12" />
      <path d="M20 12 17.8 10.5" />
      <path d="M20 12 21.5 9.8" />
      <path d="m8.75 8.75 6.5 6.5" />
      <path d="m15.25 8.75-6.5 6.5" />
    </svg>
  );
}

function markerLabelCenterPosition(percent: number) {
  const halfLabelWidth = "calc(0.625rem + 2px)";

  return `clamp(${halfLabelWidth}, ${percent}%, calc(100% - ${halfLabelWidth}))`;
}

function timePositionPercent(value: number | null, duration: number) {
  if (value === null || !Number.isFinite(value) || duration <= 0) {
    return null;
  }

  return Math.min(100, Math.max(0, (value / duration) * 100));
}

function calculateLoopEndTiming({
  loopStart,
  loopEnd,
  loopEndTrimMs,
  playbackRate,
}: {
  loopStart: number | null;
  loopEnd: number | null;
  loopEndTrimMs: number;
  playbackRate: number;
}) {
  const loopEndTrimSeconds = loopEndTrimMs / 1000;
  const safePlaybackRate = playbackRate > 0 ? playbackRate : 1;
  const effectiveTrimSeconds = loopEndTrimSeconds / safePlaybackRate;

  if (loopStart === null || loopEnd === null) {
    return {
      effectiveTrimSeconds,
      effectiveLoopEnd: null,
    };
  }

  const trimmedLoopEnd = loopEnd - effectiveTrimSeconds;

  return {
    effectiveTrimSeconds,
    effectiveLoopEnd: trimmedLoopEnd > loopStart ? trimmedLoopEnd : loopEnd,
  };
}

function formatDebugSeconds(value: number | null) {
  return value === null || !Number.isFinite(value) ? "-" : value.toFixed(3);
}

function OccurrenceSelect({
  label,
  occurrences,
  value,
  onChange,
}: {
  label: string;
  occurrences: number[];
  value: number;
  onChange: (value: number) => void;
}) {
  const t = useTranslations("practice.loopMapping");

  return (
    <label className="block">
      <span className="text-sm font-semibold text-slate-800">{label}</span>
      <select
        className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-teal-700 focus-visible:ring-offset-2"
        onChange={(event) => onChange(Number(event.target.value))}
        value={value}
      >
        {occurrences.map((occurrence) => (
          <option key={occurrence} value={occurrence}>
            {t("occurrenceTime", { occurrence })}
          </option>
        ))}
      </select>
    </label>
  );
}

function formatSeconds(value: number | null) {
  if (value === null || !Number.isFinite(value) || value <= 0) {
    return "0:00";
  }

  const minutes = Math.floor(value / 60);
  const seconds = Math.floor(value % 60)
    .toString()
    .padStart(2, "0");

  return `${minutes}:${seconds}`;
}

function isRepeatedLoopBar(mapEntries: MeasureMapEntry[], value: number) {
  return (
    occurrencesForMeasure(mapEntries, measureForLoopOccurrence(value)).length > 1
  );
}

function handleBarArrowKey(
  event: KeyboardEvent<HTMLInputElement>,
  value: string,
  onChange: (value: string) => void,
) {
  const direction = event.key === "ArrowUp" ? 1 : event.key === "ArrowDown" ? -1 : null;
  if (direction === null) {
    return;
  }

  event.preventDefault();
  onChange(stepLoopBarValue(value, direction));
}
