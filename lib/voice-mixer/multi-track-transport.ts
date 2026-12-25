import { pitchWorkletUrl } from "./pitch-worklet";
import { clampMixerGain, type MixerTrackSource } from "@/lib/voice-mixer/model";
import {
  isAppleMobilePlaybackDevice,
  requestPlaybackAudioSession,
} from "@/lib/practice/tone-playback";

export type TransportTrackInput = Readonly<{
  encodedAudio?: ArrayBuffer | null;
  id: string;
  prepareSource?: MixerTrackSource;
  signedUrl?: string | null;
}>;

export type TransportLoop = Readonly<{
  enabled: boolean;
  endSeconds: number;
  startSeconds: number;
}>;

export type MultiTrackTransportStatus =
  | "idle"
  | "loading"
  | "ready"
  | "playing"
  | "paused"
  | "error"
  | "disposed";

export type MultiTrackTransportSnapshot = Readonly<{
  decodedBytes: number;
  duration: number;
  error:
    | "audio_context"
    | "audio_processing"
    | "decode"
    | "load"
    | "memory"
    | "signed_url"
    | "synchronization"
    | null;
  isPlaying: boolean;
  loadedTracks: number;
  loop: TransportLoop | null;
  playbackRate: number;
  position: number;
  status: MultiTrackTransportStatus;
  totalTracks: number;
}>;

type LoadedTrack = {
  buffer: AudioBuffer;
  gain: number;
  gainNode: GainNode | null;
  id: string;
  muted: boolean;
  pitchProcessor: PitchPreservingNode | null;
  source: AudioBufferSourceNode | null;
};

type PitchPreservingNode = AudioNode & Readonly<{
  pitch: AudioParam;
  playbackRate: AudioParam;
}>;

type MultiTrackTransportOptions = Readonly<{
  createAudioContext?: () => AudioContext;
  createDecodingContext?: () => Pick<BaseAudioContext, "decodeAudioData">;
  createMediaElement?: () => HTMLAudioElement;
  isAppleMobileDevice?: () => boolean;
  createPitchPreservingNode?: (
    context: AudioContext,
    outputChannelCount: 1 | 2,
  ) => PitchPreservingNode;
  fetcher?: typeof fetch;
  maxDecodedBytes?: number;
  scheduleLeadSeconds?: number;
}>;

const defaultMaxDecodedBytes = 1024 * 1024 * 1024;

export class MultiTrackTransport {
  private readonly createAudioContext: () => AudioContext;
  private readonly fetcher: typeof fetch;
  private readonly listeners = new Set<() => void>();
  private readonly maxDecodedBytes: number;
  private readonly isAppleMobile: boolean;
  private readonly scheduleLeadSeconds: number;
  private abortController: AbortController | null = null;
  private context: AudioContext | null = null;
  private mediaOutput: HTMLAudioElement | null = null;
  private mediaDestination: MediaStreamAudioDestinationNode | null = null;
  private cancelStart: (() => void) | null = null;
  private decodedBytes = 0;
  private disposed = false;
  private duration = 0;
  private error: MultiTrackTransportSnapshot["error"] = null;
  private generation = 0;
  private loadedTracks = new Map<string, LoadedTrack>();
  private logicalOffset = 0;
  private loop: TransportLoop | null = null;
  private masterGain: GainNode | null = null;
  private playbackRate = 1;
  private pitchProcessorFactory: MultiTrackTransportOptions["createPitchPreservingNode"];
  private startedAt = 0;
  private status: MultiTrackTransportStatus = "idle";
  private totalTracks = 0;

  constructor(private readonly options: MultiTrackTransportOptions = {}) {
    this.isAppleMobile = options.isAppleMobileDevice?.() ?? isAppleMobilePlaybackDevice();
    this.createAudioContext =
      options.createAudioContext ??
      (() => {
        const AudioContextConstructor =
          window.AudioContext ??
          (window as typeof window & {
            webkitAudioContext?: typeof AudioContext;
          }).webkitAudioContext;
        if (!AudioContextConstructor) throw new Error("web_audio_unavailable");
        return new AudioContextConstructor();
      });
    // Browser fetch requires its Window receiver, not this transport instance.
    this.fetcher = options.fetcher ?? globalThis.fetch.bind(globalThis);
    this.pitchProcessorFactory = options.createPitchPreservingNode;
    this.maxDecodedBytes = options.maxDecodedBytes ?? defaultMaxDecodedBytes;
    this.scheduleLeadSeconds = options.scheduleLeadSeconds ?? 0.02;
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): MultiTrackTransportSnapshot => ({
    decodedBytes: this.decodedBytes,
    duration: this.duration,
    error: this.error,
    isPlaying: this.status === "playing",
    loadedTracks: this.loadedTracks.size,
    loop: this.loop,
    playbackRate: this.playbackRate,
    position: this.currentPosition(),
    status: this.status,
    totalTracks: this.totalTracks,
  });

  async load(inputs: readonly TransportTrackInput[]) {
    this.assertActive();
    this.abortLoading();
    this.stopSources();
    if (this.isAppleMobile) void this.releaseContext();
    this.clearLoadedTracks();
    this.decodedBytes = 0;
    this.duration = 0;
    this.error = null;
    this.logicalOffset = 0;
    this.loop = null;
    this.totalTracks = inputs.length;
    this.status = "loading";
    this.emit();

    const controller = new AbortController();
    this.abortController = controller;

    try {
      // On Apple mobile, loading must not open hardware output before Play.
      // Other devices retain their existing decode context and sample rate.
      const context = this.isAppleMobile ? null : this.ensureContext();
      const decoder = this.options.createDecodingContext?.() ??
        context ?? new OfflineAudioContext(1, 1, 44100);
      if (context) {
        try {
          await this.preparePitchPreservation(context);
        } catch {
          throw new TransportLoadError("audio_processing");
        }
        controller.signal.throwIfAborted();
        this.masterGain!.gain.setValueAtTime(
          Math.min(0.62, 0.72 / Math.sqrt(Math.max(1, inputs.length))),
          context.currentTime,
        );
      }
      const loaded = await Promise.all(
        inputs.map(async (input) => {
          let encoded: ArrayBuffer;
          if (input.encodedAudio) {
            encoded = input.encodedAudio.slice(0);
          } else {
            let prepared: Awaited<ReturnType<MixerTrackSource>> | undefined;
            try {
              prepared = await input.prepareSource?.(controller.signal);
              const url = prepared?.url ?? input.signedUrl;
              if (!url) throw new TransportLoadError("load");
              controller.signal.throwIfAborted();
              const response = await this.fetcher(url, {
                cache: "no-store",
                signal: controller.signal,
              });
              if (!response.ok) {
                throw new TransportLoadError(
                  [400, 401, 403].includes(response.status) ? "signed_url" : "load",
                );
              }
              encoded = await response.arrayBuffer();
            } catch (error) {
              if (error instanceof TransportLoadError) throw error;
              throw new TransportLoadError("load");
            } finally {
              prepared?.release();
            }
          }
          controller.signal.throwIfAborted();
          let buffer: AudioBuffer;
          try {
            buffer = await decoder.decodeAudioData(encoded);
          } catch {
            throw new TransportLoadError("decode");
          }
          if (controller.signal.aborted || this.disposed) {
            throw new DOMException("Loading was aborted", "AbortError");
          }
          const decodedBytes =
            buffer.length * Math.max(1, buffer.numberOfChannels) * 4;
          this.decodedBytes += decodedBytes;
          if (this.decodedBytes > this.maxDecodedBytes) {
            throw new TransportLoadError("memory");
          }
          const gainNode = context?.createGain() ?? null;
          gainNode?.connect(this.masterGain!);
          const track: LoadedTrack = {
            buffer,
            gain: 0.7,
            gainNode,
            id: input.id,
            muted: false,
            pitchProcessor: null,
            source: null,
          };
          this.applyTrackGain(track);
          this.loadedTracks.set(track.id, track);
          this.emit();
          return track;
        }),
      );

      if (loaded.length === 0) throw new TransportLoadError("load");
      const durations = loaded.map((track) => track.buffer.duration);
      const shortest = Math.min(...durations);
      const longest = Math.max(...durations);
      const tolerance = Math.max(0.25, longest * 0.001);
      if (!Number.isFinite(shortest) || shortest <= 0 || longest - shortest > tolerance) {
        throw new TransportLoadError("synchronization");
      }
      this.duration = shortest;
      this.abortController = null;
      this.status = "ready";
      this.emit();
    } catch (error) {
      // A cancelled load can reject after its successor is already ready.
      if (controller.signal.aborted || this.disposed || isAbortError(error)) return;
      controller.abort();
      this.stopSources();
      this.clearLoadedTracks();
      this.abortController = null;
      this.status = "error";
      this.error =
        error instanceof TransportLoadError
          ? error.code
          : error instanceof Error && error.message === "web_audio_unavailable"
            ? "audio_context"
            : "load";
      console.warn("[voice-mixer] Track loading failed", { code: this.error });
      this.emit();
    }
  }

  async play() {
    this.assertActive();
    if (
      this.status !== "ready" &&
      this.status !== "paused"
    ) return;
    if (this.cancelStart) return;
    const generation = this.generation;
    let startingSources = false;
    let preparingProcessor = false;
    this.error = null;
    try {
      requestPlaybackAudioSession();
      const context = this.ensureContext();
      requestPlaybackAudioSession();
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error("audio_start_timeout")), 5000);
        const finish = () => { clearTimeout(timeout); resolve(); };
        const fail = (error: unknown) => { clearTimeout(timeout); reject(error); };
        this.cancelStart = finish;
        try {
          // Both calls must run in the original Play gesture, before any await.
          const resumed = context.resume();
          void resumed.catch(fail);
          const mediaStarted = this.mediaOutput?.play();
          Promise.all([resumed, mediaStarted]).then(finish, fail);
        } catch (error) {
          fail(error);
        }
      });
      if (this.disposed || generation !== this.generation) return;
      requestPlaybackAudioSession();
      if (context.state !== "running" || this.mediaOutput?.paused) {
        throw new Error("audio_not_running");
      }
      if (this.playbackRate !== 1) {
        preparingProcessor = true;
        await this.preparePitchPreservation(context);
        if (this.disposed || generation !== this.generation) return;
        preparingProcessor = false;
      }
      if (context.state !== "running" || this.mediaOutput?.paused) {
        throw new Error("audio_interrupted_during_start");
      }
      this.cancelStart = null;
      if (this.logicalOffset >= this.duration) this.logicalOffset = 0;
      startingSources = true;
      this.startSources(this.logicalOffset, context.currentTime + this.scheduleLeadSeconds);
    } catch {
      if (this.disposed || (!startingSources && generation !== this.generation)) return;
      this.stopSources();
      void this.releaseContext();
      // Retain decoded offline tracks and allow another explicit Play gesture.
      this.status = "paused";
      this.error = preparingProcessor ? "audio_processing" : "audio_context";
      this.emit();
    }
  }

  pause() {
    if (this.status !== "playing" && !this.cancelStart) return;
    this.logicalOffset = this.currentPosition();
    this.stopSources();
    this.status = "paused";
    this.emit();
  }

  stop() {
    if (this.disposed || this.status === "loading") return;
    this.stopSources();
    this.logicalOffset = this.loop?.enabled ? this.loop.startSeconds : 0;
    this.status = this.loadedTracks.size > 0 ? "ready" : "idle";
    this.emit();
  }

  seek(position: number) {
    if (this.disposed || this.loadedTracks.size === 0) return;
    const wasPlaying = this.status === "playing";
    this.logicalOffset = clamp(position, 0, this.duration);
    if (wasPlaying) {
      this.stopSources(false);
      if (this.logicalOffset >= this.duration) {
        this.mediaOutput?.pause();
        this.status = "ready";
        this.emit();
        return;
      }
      this.startSources(
        this.logicalOffset,
        this.ensureContext().currentTime + this.scheduleLeadSeconds,
      );
    } else {
      this.emit();
    }
  }

  setPlaybackRate(rate: number) {
    if (!Number.isFinite(rate) || rate < 0.5 || rate > 2) return;
    const wasPlaying = this.status === "playing";
    if (wasPlaying) this.logicalOffset = this.currentPosition();
    this.playbackRate = rate;
    if (wasPlaying) {
      if (rate !== 1 && !this.pitchProcessorFactory) {
        // Unlock/resume synchronously in the tempo-change gesture, then load DSP.
        this.stopSources();
        this.status = "paused";
        void this.play();
        return;
      }
      this.stopSources(false);
      this.startSources(
        this.logicalOffset,
        this.ensureContext().currentTime + this.scheduleLeadSeconds,
      );
    } else {
      this.emit();
    }
  }

  setLoop(loop: TransportLoop | null) {
    const validLoop =
      loop?.enabled &&
      Number.isFinite(loop.startSeconds) &&
      Number.isFinite(loop.endSeconds) &&
      loop.startSeconds >= 0 &&
      loop.endSeconds > loop.startSeconds &&
      loop.endSeconds <= this.duration
        ? loop
        : loop && !loop.enabled
          ? { ...loop, enabled: false }
          : null;
    const wasPlaying = this.status === "playing";
    if (wasPlaying) this.logicalOffset = this.currentPosition();
    this.loop = validLoop;
    if (wasPlaying) {
      this.stopSources(false);
      this.startSources(
        this.logicalOffset,
        this.ensureContext().currentTime + this.scheduleLeadSeconds,
      );
    } else {
      this.emit();
    }
  }

  setTrackGain(trackId: string, gain: number) {
    const track = this.loadedTracks.get(trackId);
    if (!track) return;
    track.gain = clampMixerGain(gain);
    this.applyTrackGain(track);
    this.emit();
  }

  setTrackMuted(trackId: string, muted: boolean) {
    const track = this.loadedTracks.get(trackId);
    if (!track) return;
    track.muted = muted;
    this.applyTrackGain(track);
    this.emit();
  }

  getTrackLevel(trackId: string) {
    const track = this.loadedTracks.get(trackId);
    return track ? { gain: track.gain, muted: track.muted } : null;
  }

  abortLoading() {
    this.abortController?.abort();
    this.abortController = null;
  }

  async dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.abortLoading();
    this.stopSources();
    this.clearLoadedTracks();
    this.status = "disposed";
    this.emit();
    await this.releaseContext();
    this.listeners.clear();
  }

  private async releaseContext() {
    const context = this.context;
    this.context = null;
    this.masterGain?.disconnect();
    this.masterGain = null;
    for (const track of this.loadedTracks.values()) {
      track.gainNode?.disconnect();
      track.gainNode = null;
    }
    // Worklet registration belongs to its context; a replacement must register again.
    this.pitchProcessorFactory = this.options.createPitchPreservingNode;
    if (context) context.onstatechange = null;
    const audio = this.mediaOutput;
    this.mediaOutput = null;
    if (audio) {
      audio.onpause = null;
      audio.onerror = null;
      audio.pause();
      audio.srcObject = null;
      audio.removeAttribute("src");
      audio.load();
    }
    this.mediaDestination?.stream.getTracks().forEach((track) => track.stop());
    this.mediaDestination?.disconnect();
    this.mediaDestination = null;
    if (context && context.state !== "closed") {
      await context.close().catch(() => undefined);
    }
  }

  private ensureContext() {
    if (this.context) return this.context;
    const context = this.createAudioContext();
    const masterGain = context.createGain();
    masterGain.gain.value = Math.min(0.62, 0.72 / Math.sqrt(Math.max(1, this.totalTracks)));
    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -3;
    limiter.knee.value = 0;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.25;
    masterGain.connect(limiter);
    this.context = context;
    this.masterGain = masterGain;
    if (this.isAppleMobile) {
      // Carry the actual mix through iOS media output, as for interactive scores.
      // Do not also connect to the default ambient/silent-switch destination.
      this.mediaDestination = context.createMediaStreamDestination();
      limiter.connect(this.mediaDestination);
      const audio = this.options.createMediaElement?.() ?? document.createElement("audio");
      this.mediaOutput = audio;
      audio.controls = false;
      audio.disableRemotePlayback = true;
      audio.setAttribute("playsinline", "");
      audio.setAttribute("x-webkit-airplay", "deny");
      audio.srcObject = this.mediaDestination.stream;
      audio.onpause = () => {
        if (audio.paused) this.interruptPlayback();
      };
      audio.onerror = () => this.interruptPlayback();
    } else {
      limiter.connect(context.destination);
    }
    context.onstatechange = () => {
      if (this.status === "playing" && context.state !== "running") {
        this.interruptPlayback();
      }
    };
    for (const track of this.loadedTracks.values()) {
      track.gainNode = context.createGain();
      track.gainNode.connect(masterGain);
      this.applyTrackGain(track);
    }
    return context;
  }

  handleLifecycleInterruption() {
    if (this.disposed || !this.isAppleMobile) return;
    if (this.status === "playing" || this.cancelStart) {
      this.interruptPlayback();
    } else {
      void this.releaseContext();
    }
  }

  private interruptPlayback(error: "audio_context" | "audio_processing" = "audio_context") {
    if (this.status !== "playing" && !this.cancelStart) return;
    this.logicalOffset = this.currentPosition();
    this.stopSources();
    void this.releaseContext();
    this.status = "paused";
    this.error = error;
    this.emit();
  }

  private startSources(offset: number, when: number) {
    const context = this.ensureContext();
    const generation = ++this.generation;
    this.startedAt = when;
    this.logicalOffset = clamp(offset, 0, this.duration);
    const loop = this.loop?.enabled ? this.loop : null;

    for (const track of this.loadedTracks.values()) {
      const source = context.createBufferSource();
      source.buffer = track.buffer;
      source.playbackRate.value = this.playbackRate;
      track.source = source;
      // Unity playback needs no pitch correction. Running one SoundTouch DSP
      // per stem adds buffering and render-thread work even at its neutral rate.
      // Keep the native path at 1x; tempo changes recreate the appropriate graph.
      if (this.playbackRate === 1) {
        source.connect(track.gainNode!);
      } else {
        const pitchProcessor = this.pitchProcessorFactory!(
          context,
          track.buffer.numberOfChannels === 1 ? 1 : 2,
        );
        track.pitchProcessor = pitchProcessor;
        pitchProcessor.addEventListener("processorerror", () => {
          if (track.pitchProcessor === pitchProcessor) this.interruptPlayback("audio_processing");
        }, { once: true });
        pitchProcessor.playbackRate.value = this.playbackRate;
        pitchProcessor.pitch.value = 1;
        source.connect(pitchProcessor);
        pitchProcessor.connect(track.gainNode!);
      }
      if (loop) {
        source.loop = true;
        source.loopStart = loop.startSeconds;
        source.loopEnd = loop.endSeconds;
      }
      source.start(when, Math.min(this.logicalOffset, track.buffer.duration));
      if (!loop) {
        source.stop(when + Math.max(0, this.duration - this.logicalOffset) / this.playbackRate);
      }
    }

    const first = this.loadedTracks.values().next().value as LoadedTrack | undefined;
    if (first?.source && !loop) {
      first.source.onended = () => {
        if (generation !== this.generation || this.status !== "playing") return;
        this.logicalOffset = this.duration;
        this.stopSources();
        this.status = "ready";
        this.emit();
      };
    }
    this.status = "playing";
    this.emit();
  }

  private stopSources(pauseOutput = true) {
    this.generation += 1;
    this.cancelStart?.();
    this.cancelStart = null;
    for (const track of this.loadedTracks.values()) {
      const source = track.source;
      const pitchProcessor = track.pitchProcessor;
      track.source = null;
      track.pitchProcessor = null;
      if (!source) continue;
      source.onended = null;
      try {
        source.stop();
      } catch {
        // A source may already have reached its scheduled end.
      }
      source.disconnect();
      pitchProcessor?.disconnect();
    }
    if (pauseOutput) this.mediaOutput?.pause();
  }

  private clearLoadedTracks() {
    for (const track of this.loadedTracks.values()) {
      track.gainNode?.disconnect();
    }
    this.loadedTracks.clear();
  }

  private currentPosition() {
    if (this.status !== "playing" || !this.context) {
      return clamp(this.logicalOffset, 0, this.duration);
    }
    const elapsed =
      Math.max(0, this.context.currentTime - this.startedAt) * this.playbackRate;
    const position = this.logicalOffset + elapsed;
    if (this.loop?.enabled && position >= this.loop.endSeconds) {
      return (
        this.loop.startSeconds +
        ((position - this.loop.startSeconds) %
          (this.loop.endSeconds - this.loop.startSeconds))
      );
    }
    return clamp(position, 0, this.duration);
  }

  private applyTrackGain(track: LoadedTrack) {
    const value = track.muted ? 0 : track.gain;
    track.gainNode?.gain.setValueAtTime(
      value,
      this.context?.currentTime ?? 0,
    );
  }

  private async preparePitchPreservation(context: AudioContext) {
    if (this.pitchProcessorFactory) return;
    const { SoundTouchNode } = await import("@soundtouchjs/audio-worklet");
    const processorUrl = new URL(
      "@soundtouchjs/audio-worklet/processor",
      import.meta.url,
    );
    const moduleUrl = await pitchWorkletUrl(processorUrl);
    try {
      await SoundTouchNode.register(context, moduleUrl);
    } catch (error) {
      // A host can restrict data URLs. Preserve the ordinary URL path there.
      if (moduleUrl === processorUrl) throw error;
      await SoundTouchNode.register(context, processorUrl);
    }
    if (this.context !== context || this.disposed) return;
    this.pitchProcessorFactory = (audioContext, outputChannelCount) =>
      new SoundTouchNode({ context: audioContext, outputChannelCount });
  }

  private assertActive() {
    if (this.disposed) throw new Error("transport_disposed");
  }

  private emit() {
    for (const listener of this.listeners) listener();
  }
}

class TransportLoadError extends Error {
  constructor(readonly code: NonNullable<MultiTrackTransportSnapshot["error"]>) {
    super(code);
  }
}

function isAbortError(error: unknown) {
  return error instanceof DOMException && error.name === "AbortError";
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}
