import { clampMixerGain } from "@/lib/voice-mixer/model";
import { PlaybackSoundBank, type PlaybackSound } from "@/lib/practice/playback-sounds";
import {
  isAppleMobilePlaybackDevice,
  requestPlaybackAudioSession,
} from "@/lib/practice/tone-playback";
import type {
  MusicXmlPlaybackLoop,
  MusicXmlPlaybackPart,
  MusicXmlPlaybackScore,
} from "@/lib/musicxml-playback/types";

export const musicXmlSchedulerDefaults = Object.freeze({
  lookAheadIntervalMs: 50,
  scheduleLeadSeconds: 0.03,
  scheduleWindowSeconds: 0.35,
});

export type MusicXmlTransportStatus =
  | "ready"
  | "playing"
  | "paused"
  | "disposed"
  | "error";

export type MusicXmlPartLevel = Readonly<{
  gain: number;
  muted: boolean;
}>;

export type MusicXmlTransportSnapshot = Readonly<{
  duration: number;
  error: "audio_context" | null;
  isPlaying: boolean;
  loop: MusicXmlPlaybackLoop | null;
  partLevels: Readonly<Record<string, MusicXmlPartLevel>>;
  position: number;
  status: MusicXmlTransportStatus;
  sound: PlaybackSound;
  tempoScale: number;
  volume: number;
}>;

type ScheduledVoice = Readonly<{
  gain: GainNode;
  oscillator: OscillatorNode | AudioBufferSourceNode;
}>;

type MutablePartLevel = {
  gain: number;
  gainNode: GainNode | null;
  muted: boolean;
};

export type MusicXmlTransportOptions = Readonly<{
  initialTempoScale?: number;
  minTempoScale?: number;
  maxTempoScale?: number;
  clearTimer?: (timer: ReturnType<typeof setTimeout>) => void;
  createAudioContext?: () => AudioContext;
  createMediaElement?: () => HTMLAudioElement;
  isAppleMobileDevice?: () => boolean;
  audioStartTimeoutMs?: number;
  lookAheadIntervalMs?: number;
  scheduleLeadSeconds?: number;
  scheduleWindowSeconds?: number;
  setTimer?: (
    callback: () => void,
    milliseconds: number,
  ) => ReturnType<typeof setTimeout>;
}>;

export class MusicXmlTransport {
  private anchorAudioTime = 0;
  private anchorScorePosition = 0;
  private context: AudioContext | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private mediaOutput: HTMLAudioElement | null = null;
  private mediaDestination: MediaStreamAudioDestinationNode | null = null;
  private cancelStart: (() => void) | null = null;
  private disposed = false;
  private error: MusicXmlTransportSnapshot["error"] = null;
  private generation = 0;
  private readonly listeners = new Set<() => void>();
  private loop: MusicXmlPlaybackLoop | null = null;
  private masterGain: GainNode | null = null;
  private readonly partLevels = new Map<string, MutablePartLevel>();
  private scheduleCursorAudioTime = 0;
  private scheduleCursorIncludesOverlap = true;
  private scheduleCursorScorePosition = 0;
  private readonly scheduledVoices = new Set<ScheduledVoice>();
  private status: MusicXmlTransportStatus = "ready";
  private sound: PlaybackSound = "warm";
  private soundBank: PlaybackSoundBank | null = null;
  private tempoScale = 1;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private volume = 0.5;

  private readonly clearTimer: NonNullable<MusicXmlTransportOptions["clearTimer"]>;
  private readonly createAudioContext: () => AudioContext;
  private readonly lookAheadIntervalMs: number;
  private readonly scheduleLeadSeconds: number;
  private readonly scheduleWindowSeconds: number;
  private readonly setTimer: NonNullable<MusicXmlTransportOptions["setTimer"]>;

  constructor(
    private readonly score: MusicXmlPlaybackScore,
    private readonly options: MusicXmlTransportOptions = {},
  ) {
    this.tempoScale = this.boundedTempoScale(options.initialTempoScale ?? 1);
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
    this.setTimer = options.setTimer ?? globalThis.setTimeout.bind(globalThis);
    this.clearTimer = options.clearTimer ?? globalThis.clearTimeout.bind(globalThis);
    this.lookAheadIntervalMs = positive(
      options.lookAheadIntervalMs,
      musicXmlSchedulerDefaults.lookAheadIntervalMs,
    );
    this.scheduleLeadSeconds = positive(
      options.scheduleLeadSeconds,
      musicXmlSchedulerDefaults.scheduleLeadSeconds,
    );
    this.scheduleWindowSeconds = positive(
      options.scheduleWindowSeconds,
      musicXmlSchedulerDefaults.scheduleWindowSeconds,
    );
    for (const part of score.parts) {
      this.partLevels.set(part.id, { gain: 0.72, gainNode: null, muted: false });
    }
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): MusicXmlTransportSnapshot => ({
    duration: this.score.duration,
    error: this.error,
    isPlaying: this.status === "playing",
    loop: this.loop,
    partLevels: Object.fromEntries(
      [...this.partLevels].map(([id, level]) => [
        id,
        { gain: level.gain, muted: level.muted },
      ]),
    ),
    position: this.currentPosition(),
    status: this.status,
    sound: this.sound,
    tempoScale: this.tempoScale,
    volume: this.volume,
  });

  async play() {
    if (
      this.disposed ||
      this.status === "playing" ||
      this.cancelStart ||
      !this.score.compatibility.playable
    ) {
      return;
    }
    const generation = this.generation;
    let startingVoices = false;
    this.error = null;
    try {
      requestPlaybackAudioSession();
      const context = this.ensureContext();
      requestPlaybackAudioSession();
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(
          () => reject(new Error("audio_start_timeout")),
          this.options.audioStartTimeoutMs ?? 5000,
        );
        const finish = () => { clearTimeout(timeout); resolve(); };
        const fail = (error: unknown) => { clearTimeout(timeout); reject(error); };
        this.cancelStart = finish;
        try {
          // Keep both calls inside the original Play gesture on every browser.
          const resumed = context.resume();
          void resumed.catch(fail);
          const mediaStarted = this.mediaOutput?.play();
          Promise.all([resumed, mediaStarted]).then(finish, fail);
        } catch (error) {
          fail(error);
        }
      });
      if (this.disposed || generation !== this.generation) return;
      this.cancelStart = null;
      requestPlaybackAudioSession();
      if (context.state !== "running" || this.mediaOutput?.paused) {
        throw new Error("audio_not_running");
      }
      let position = this.anchorScorePosition;
      if (position >= this.score.duration) position = this.loop?.startScoreTime ?? 0;
      if (
        this.loop &&
        (position < this.loop.startScoreTime || position >= this.loop.endScoreTime)
      ) {
        position = this.loop.startScoreTime;
      }
      startingVoices = true;
      this.startAt(position, context.currentTime + this.scheduleLeadSeconds);
    } catch {
      if (this.disposed || (!startingVoices && generation !== this.generation)) return;
      this.interruptPlayback();
    }
  }

  pause() {
    if (this.status !== "playing" && !this.cancelStart) return;
    this.anchorScorePosition = this.currentPosition();
    this.cancelSchedule();
    this.status = "paused";
    this.mediaOutput?.pause();
    this.emit();
  }

  stop() {
    if (this.disposed) return;
    this.cancelSchedule();
    this.anchorScorePosition = this.loop?.startScoreTime ?? 0;
    this.status = "ready";
    this.mediaOutput?.pause();
    this.emit();
  }

  seek(scoreTime: number) {
    if (this.disposed || !Number.isFinite(scoreTime)) return;
    const wasPlaying = this.status === "playing";
    let position = clamp(scoreTime, 0, this.score.duration);
    if (
      this.loop &&
      (position < this.loop.startScoreTime || position >= this.loop.endScoreTime)
    ) {
      position = this.loop.startScoreTime;
    }
    this.cancelSchedule();
    this.anchorScorePosition = position;
    if (wasPlaying) {
      const context = this.ensureContext();
      this.startAt(position, context.currentTime + this.scheduleLeadSeconds);
    } else {
      this.mediaOutput?.pause();
      this.emit();
    }
  }

  setTempoScale(value: number) {
    if (this.disposed || !Number.isFinite(value)) return;
    const next = this.boundedTempoScale(value);
    if (next === this.tempoScale) return;
    const wasPlaying = this.status === "playing";
    const position = this.currentPosition();
    this.cancelSchedule();
    this.tempoScale = next;
    this.anchorScorePosition = position;
    if (wasPlaying) {
      const context = this.ensureContext();
      this.startAt(position, context.currentTime + this.scheduleLeadSeconds);
    } else {
      this.mediaOutput?.pause();
      this.emit();
    }
  }

  private boundedTempoScale(value: number) {
    const min = positive(this.options.minTempoScale, 0.5);
    const max = Math.max(min, positive(this.options.maxTempoScale, 2));
    return clamp(positive(value, 1), min, max);
  }

  setLoop(loop: MusicXmlPlaybackLoop | null) {
    if (this.disposed) return;
    const validLoop =
      loop &&
      Number.isFinite(loop.startScoreTime) &&
      Number.isFinite(loop.endScoreTime) &&
      loop.startScoreTime >= 0 &&
      loop.endScoreTime <= this.score.duration &&
      loop.endScoreTime > loop.startScoreTime
        ? loop
        : null;
    const wasPlaying = this.status === "playing";
    let position = this.currentPosition();
    this.cancelSchedule();
    this.loop = validLoop;
    if (
      validLoop &&
      (position < validLoop.startScoreTime || position >= validLoop.endScoreTime)
    ) {
      position = validLoop.startScoreTime;
    }
    this.anchorScorePosition = position;
    if (wasPlaying) {
      const context = this.ensureContext();
      this.startAt(position, context.currentTime + this.scheduleLeadSeconds);
    } else {
      this.mediaOutput?.pause();
      this.emit();
    }
  }

  clearLoop() {
    this.setLoop(null);
  }

  setSound(sound: PlaybackSound) {
    if (this.disposed || sound === this.sound) return;
    const wasPlaying = this.status === "playing";
    const position = this.currentPosition();
    this.sound = sound;
    if (wasPlaying) {
      this.cancelSchedule();
      this.startAt(position, this.context!.currentTime + this.scheduleLeadSeconds);
    } else {
      // A pending Play uses the new sound once startup completes.
      this.emit();
    }
  }

  setVolume(value: number) {
    if (this.disposed || !Number.isFinite(value)) return;
    const next = clamp(value, 0, 1);
    if (next === this.volume) return;
    this.volume = next;
    if (this.masterGain && this.context) {
      this.masterGain.gain.setTargetAtTime(
        this.masterGainValue(),
        this.context.currentTime,
        0.012,
      );
    }
    this.emit();
  }

  handleLifecycleInterruption() {
    if (this.disposed) return;
    if (this.status === "playing" || this.cancelStart) {
      this.interruptPlayback();
    } else {
      this.releaseContext();
    }
  }

  setPartGain(partId: string, gain: number) {
    const level = this.partLevels.get(partId);
    if (!level) return;
    level.gain = clampMixerGain(gain);
    this.applyPartLevel(level);
    this.emit();
  }

  setPartMuted(partId: string, muted: boolean) {
    const level = this.partLevels.get(partId);
    if (!level) return;
    level.muted = muted;
    this.applyPartLevel(level);
    this.emit();
  }

  setPartLevels(levels: Readonly<Record<string, MusicXmlPartLevel>>) {
    for (const [partId, next] of Object.entries(levels)) {
      const level = this.partLevels.get(partId);
      if (!level) continue;
      level.gain = clampMixerGain(next.gain);
      level.muted = next.muted;
      this.applyPartLevel(level);
    }
    this.emit();
  }

  currentPosition() {
    if (this.status !== "playing" || !this.context) {
      return this.anchorScorePosition;
    }
    const elapsed =
      Math.max(0, this.context.currentTime - this.anchorAudioTime) * this.tempoScale;
    if (this.loop) {
      const duration = this.loop.endScoreTime - this.loop.startScoreTime;
      return (
        this.loop.startScoreTime +
        ((this.anchorScorePosition - this.loop.startScoreTime + elapsed) % duration)
      );
    }
    return Math.min(this.score.duration, this.anchorScorePosition + elapsed);
  }

  async dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.cancelSchedule();
    this.status = "disposed";
    this.emit();
    await this.releaseContext();
    this.listeners.clear();
  }

  private startAt(position: number, audioTime: number) {
    this.generation += 1;
    const generation = this.generation;
    this.anchorScorePosition = position;
    this.anchorAudioTime = audioTime;
    this.scheduleCursorAudioTime = audioTime;
    this.scheduleCursorScorePosition = position;
    this.scheduleCursorIncludesOverlap = true;
    this.error = null;
    this.status = "playing";
    this.advanceSchedule(generation);
    this.emit();
  }

  private advanceSchedule(generation: number) {
    if (
      generation !== this.generation ||
      this.status !== "playing" ||
      !this.context
    ) {
      return;
    }
    if (this.context.state !== "running" || this.mediaOutput?.paused) {
      this.interruptPlayback();
      return;
    }
    // A delayed main-thread timer must resume at today's audio clock, rather
    // than scheduling a backlog of notes whose start and stop are in the past.
    if (this.scheduleCursorAudioTime < this.context.currentTime) {
      const position = this.currentPosition();
      const audioTime = this.context.currentTime + this.scheduleLeadSeconds;
      this.cancelSchedule();
      this.startAt(position, audioTime);
      return;
    }
    const targetAudioTime = this.context.currentTime + this.scheduleWindowSeconds;
    let guard = 0;
    while (this.scheduleCursorAudioTime < targetAudioTime && guard < 100) {
      guard += 1;
      const boundary = this.loop?.endScoreTime ?? this.score.duration;
      const remainingScore = boundary - this.scheduleCursorScorePosition;
      if (remainingScore <= 0.000001) {
        if (!this.loop) break;
        this.scheduleCursorScorePosition = this.loop.startScoreTime;
        this.scheduleCursorIncludesOverlap = true;
        continue;
      }
      const segmentEndAudio = Math.min(
        targetAudioTime,
        this.scheduleCursorAudioTime + remainingScore / this.tempoScale,
      );
      const segmentEndScore = Math.min(
        boundary,
        this.scheduleCursorScorePosition +
          (segmentEndAudio - this.scheduleCursorAudioTime) * this.tempoScale,
      );
      this.scheduleRange(
        this.scheduleCursorScorePosition,
        segmentEndScore,
        boundary,
        this.scheduleCursorAudioTime,
        this.scheduleCursorIncludesOverlap,
      );
      this.scheduleCursorIncludesOverlap = false;
      this.scheduleCursorAudioTime = segmentEndAudio;
      this.scheduleCursorScorePosition = segmentEndScore;
      if (segmentEndScore >= boundary - 0.000001 && this.loop) {
        this.scheduleCursorScorePosition = this.loop.startScoreTime;
        this.scheduleCursorIncludesOverlap = true;
      }
    }

    if (!this.loop && this.currentPosition() >= this.score.duration) {
      this.anchorScorePosition = this.score.duration;
      this.cancelSchedule();
      this.status = "ready";
      this.mediaOutput?.pause();
      this.emit();
      return;
    }
    this.timer = this.setTimer(
      () => {
        try {
          this.advanceSchedule(generation);
        } catch {
          this.interruptPlayback();
        }
      },
      this.lookAheadIntervalMs,
    );
  }

  private scheduleRange(
    rangeStart: number,
    rangeEnd: number,
    playbackBoundary: number,
    audioStart: number,
    includeOverlapping: boolean,
  ) {
    if (rangeEnd <= rangeStart) return;
    const context = this.ensureContext();
    for (const part of this.score.parts) {
      const partGain = this.ensurePartGain(part);
      for (const event of part.events) {
        const eventEnd = event.startScoreTime + event.durationScoreTime;
        const eligibleStart = includeOverlapping
          ? eventEnd > rangeStart
          : event.startScoreTime >= rangeStart;
        if (!eligibleStart || event.startScoreTime >= rangeEnd) continue;
        const clippedStart = Math.max(rangeStart, event.startScoreTime);
        const clippedEnd = Math.min(playbackBoundary, eventEnd);
        if (clippedEnd <= clippedStart) continue;
        const start = audioStart + (clippedStart - rangeStart) / this.tempoScale;
        const end = audioStart + (clippedEnd - rangeStart) / this.tempoScale;
        const oscillator = this.soundBank!.createSource(this.sound, event.pitch);
        const gain = context.createGain();
        const voice = { gain, oscillator };
        this.scheduledVoices.add(voice);
        const amplitude = Math.max(0.00001, (event.velocity / 127) * 0.13);
        const attackEnd = Math.min(end, start + (this.sound === "piano" ? 0.003 : 0.012));
        const releaseStart = Math.max(attackEnd, end - (this.sound === "piano" ? 0.06 : 0.025));
        gain.gain.setValueAtTime(0.00001, start);
        let sampleOffset = 0;
        if ("playbackRate" in oscillator) {
          const age = (clippedStart - event.startScoreTime) / this.tempoScale;
          const decaySeconds = Math.max(0.7, Math.min(2, 1.5 * 2 ** ((60 - event.pitch) / 24)));
          gain.gain.exponentialRampToValueAtTime(Math.max(0.00001, amplitude * Math.exp(-age / decaySeconds)), attackEnd);
          gain.gain.exponentialRampToValueAtTime(
            Math.max(0.00001, amplitude * Math.exp(-(age + releaseStart - start) / decaySeconds)), releaseStart,
          );
          sampleOffset = age * oscillator.playbackRate.value;
          if (sampleOffset >= oscillator.loopEnd) {
            sampleOffset = oscillator.loopStart +
              (sampleOffset - oscillator.loopStart) % (oscillator.loopEnd - oscillator.loopStart);
          }
        } else {
          gain.gain.exponentialRampToValueAtTime(amplitude, attackEnd);
          gain.gain.setValueAtTime(amplitude, releaseStart);
        }
        gain.gain.exponentialRampToValueAtTime(0.00001, end);
        oscillator.connect(gain);
        gain.connect(partGain);
        oscillator.onended = () => {
          oscillator.disconnect();
          gain.disconnect();
          this.scheduledVoices.delete(voice);
        };
        if ("playbackRate" in oscillator) oscillator.start(start, sampleOffset);
        else oscillator.start(start);
        oscillator.stop(end + 0.005);
      }
    }
  }

  private ensureContext() {
    if (this.context) return this.context;
    const context = this.createAudioContext();
    this.context = context;
    this.soundBank = new PlaybackSoundBank(context);
    const masterGain = context.createGain();
    this.masterGain = masterGain;
    const limiter = context.createDynamicsCompressor();
    this.limiter = limiter;
    masterGain.gain.value = this.masterGainValue();
    limiter.threshold.value = -5;
    limiter.knee.value = 0;
    limiter.ratio.value = 16;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.15;
    masterGain.connect(limiter);
    if (this.options.isAppleMobileDevice?.() ?? isAppleMobilePlaybackDevice()) {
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
        if (audio.paused && (this.status === "playing" || this.cancelStart)) {
          this.interruptPlayback();
        }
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
    return context;
  }

  private interruptPlayback() {
    if (this.disposed) return;
    this.anchorScorePosition = this.currentPosition();
    this.cancelSchedule();
    this.status = "paused";
    this.error = "audio_context";
    void this.releaseContext();
    this.emit();
  }

  private releaseContext() {
    const context = this.context;
    this.context = null;
    this.soundBank = null;
    if (context) context.onstatechange = null;
    for (const level of this.partLevels.values()) {
      level.gainNode?.disconnect();
      level.gainNode = null;
    }
    this.masterGain?.disconnect();
    this.masterGain = null;
    this.limiter?.disconnect();
    this.limiter = null;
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
    return context && context.state !== "closed"
      ? context.close().catch(() => undefined)
      : Promise.resolve();
  }

  private ensurePartGain(part: MusicXmlPlaybackPart) {
    const context = this.ensureContext();
    const level = this.partLevels.get(part.id)!;
    if (!level.gainNode) {
      level.gainNode = context.createGain();
      level.gainNode.connect(this.masterGain!);
      this.applyPartLevel(level);
    }
    return level.gainNode;
  }

  private masterGainValue() {
    const balancedGain = Math.min(
      0.7,
      0.9 / Math.sqrt(Math.max(1, this.score.parts.length)),
    );
    // Preserve the existing mix level at the UI's 50% default while still
    // allowing the member to reduce to silence or raise quieter scores.
    return Math.min(1, balancedGain * this.volume * 2);
  }

  private applyPartLevel(level: MutablePartLevel) {
    if (!level.gainNode || !this.context) return;
    level.gainNode.gain.setTargetAtTime(
      level.muted ? 0 : level.gain,
      this.context.currentTime,
      0.012,
    );
  }

  private cancelSchedule() {
    this.generation += 1;
    this.cancelStart?.();
    this.cancelStart = null;
    if (this.timer !== null) this.clearTimer(this.timer);
    this.timer = null;
    for (const voice of this.scheduledVoices) {
      voice.oscillator.onended = null;
      try {
        voice.oscillator.stop();
      } catch {
        // The voice may already have ended.
      }
      voice.oscillator.disconnect();
      voice.gain.disconnect();
    }
    this.scheduledVoices.clear();
  }

  private emit() {
    for (const listener of this.listeners) listener();
  }
}

function clamp(value: number, minimum: number, maximum: number) {
  return Math.min(maximum, Math.max(minimum, value));
}

function positive(value: number | undefined, fallback: number) {
  return Number.isFinite(value) && Number(value) > 0 ? Number(value) : fallback;
}
