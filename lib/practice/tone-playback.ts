import type { midi } from "@coderline/alphatab";
import { PlaybackSoundBank, type PlaybackSound } from "./playback-sounds";
export type { PlaybackSound } from "./playback-sounds";

export type PlaybackTone = {
  startMs: number;
  endMs: number;
  midiNote: number;
  velocity: number;
};

export type PlaybackTimeline = {
  initialTempoBpm: number;
  durationMs: number;
  tones: PlaybackTone[];
};

type AlphaTabMidiEventTypes = Pick<
  typeof import("@coderline/alphatab").midi.MidiEventType,
  "NoteOff" | "NoteOn" | "TempoChange"
>;

export function buildPlaybackTimeline(
  midiFile: midi.MidiFile,
  fallbackTempoBpm: number,
  eventTypes: AlphaTabMidiEventTypes,
): PlaybackTimeline {
  const events = midiFile.tracks
    .flatMap((track) => track.events)
    .sort((left, right) => left.tick - right.tick);
  const activeNotes = new Map<
    string,
    Array<{ startMs: number; velocity: number }>
  >();
  const tones: PlaybackTone[] = [];
  let currentTempoBpm = fallbackTempoBpm;
  let initialTempoBpm = fallbackTempoBpm;
  let currentTick = 0;
  let currentTimeMs = 0;

  const finishNote = (channel: number, noteKey: number) => {
    const key = `${channel}:${noteKey}`;
    const active = activeNotes.get(key);
    if (!active) return;
    const started = active.shift();
    if (!started) return;
    if (active.length === 0) activeNotes.delete(key);

    tones.push({
      startMs: started.startMs,
      endMs: currentTimeMs,
      midiNote: noteKey,
      velocity: started.velocity,
    });
  };

  for (const event of events) {
    currentTimeMs +=
      ((event.tick - currentTick) * 60_000) /
      (currentTempoBpm * midiFile.division);
    currentTick = event.tick;

    if (event.type === eventTypes.TempoChange) {
      const tempo = (event as midi.TempoChangeEvent).beatsPerMinute;
      if (Number.isFinite(tempo) && tempo > 0) {
        currentTempoBpm = tempo;
        if (event.tick === 0) initialTempoBpm = tempo;
      }
      continue;
    }

    if (event.type === eventTypes.NoteOn) {
      const note = event as midi.NoteOnEvent;
      if (note.noteVelocity === 0) {
        // MIDI permits Note On with velocity zero as the canonical compact
        // encoding of Note Off. Treating it as a new silent note can leave the
        // audible note unclosed and produce an empty-but-advancing timeline.
        finishNote(note.channel, note.noteKey);
        continue;
      }

      const key = `${note.channel}:${note.noteKey}`;
      const active = activeNotes.get(key) ?? [];
      active.push({ startMs: currentTimeMs, velocity: note.noteVelocity });
      activeNotes.set(key, active);
      continue;
    }

    if (event.type === eventTypes.NoteOff) {
      const note = event as midi.NoteOffEvent;
      finishNote(note.channel, note.noteKey);
    }
  }

  return {
    initialTempoBpm,
    durationMs: Math.max(currentTimeMs, ...tones.map((tone) => tone.endMs)),
    tones,
  };
}

// MIDI tempo is quarter notes per minute. Keep later written changes in the
// same proportion, but anchor the control to the tempo actually used at tick 0.
export function getPlaybackSpeed(timeline: PlaybackTimeline, targetBpm: number) {
  return targetBpm / timeline.initialTempoBpm;
}

type PlaybackState = "starting" | "playing" | "paused" | "stopped";
type PlaybackError = "unavailable" | "startFailed" | "interrupted";

type Options = {
  onStateChange: (state: PlaybackState) => void;
  onError: (error: PlaybackError) => void;
  onEnded: () => void;
  createContext?: () => AudioContext;
  createMediaElement?: () => HTMLAudioElement;
  isAppleMobileDevice?: () => boolean;
};

type PlaybackNavigator = {
  audioSession?: { type: string };
  maxTouchPoints?: number;
  platform?: string;
  userAgent?: string;
};

function currentNavigator(): PlaybackNavigator | null {
  return typeof navigator === "undefined" ? null : navigator;
}

export function isAppleMobilePlaybackDevice(
  playbackNavigator: PlaybackNavigator | null = currentNavigator(),
) {
  if (!playbackNavigator) return false;
  const userAgent = playbackNavigator.userAgent ?? "";

  return (
    /iPad|iPhone|iPod/i.test(userAgent) ||
    (playbackNavigator.platform === "MacIntel" &&
      (playbackNavigator.maxTouchPoints ?? 0) > 1)
  );
}

// Optional hint. On Apple mobile devices the audible signal itself is routed
// through a media element, rather than relying on this category override.
export function requestPlaybackAudioSession(
  playbackNavigator: PlaybackNavigator | null = currentNavigator(),
) {
  try {
    const session = playbackNavigator?.audioSession;
    if (session) session.type = "playback";
  } catch {
    // Audio Session is optional and must not prevent Web Audio from starting.
  }
}

export class TonePlayback {
  private context: AudioContext | null = null;
  private output: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private mediaOutput: HTMLAudioElement | null = null;
  private mediaDestination: MediaStreamAudioDestinationNode | null = null;
  private voices = new Map<OscillatorNode | AudioBufferSourceNode, GainNode>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private cancelResume: (() => void) | null = null;
  private generation = 0;
  private state: PlaybackState = "stopped";
  private offsetMs = 0;
  private startedAt = 0;
  private speed = 1;
  private durationMs = 0;
  private volume = 0.5;
  private sound: PlaybackSound = "warm";
  private soundBank: PlaybackSoundBank | null = null;
  private timeline: PlaybackTimeline | null = null;
  private transpose = 0;

  constructor(private readonly options: Options) {}

  get positionMs() {
    if (this.state !== "playing" || !this.context) return this.offsetMs;
    return Math.min(this.durationMs, this.offsetMs +
      Math.max(0, this.context.currentTime - this.startedAt) * 1000 * this.speed);
  }

  setVolume(volume: number) {
    this.volume = Number.isFinite(volume) ? Math.min(1, Math.max(0, volume)) : 0.5;
    if (this.output && this.context) {
      this.output.gain.setTargetAtTime(this.volume, this.context.currentTime, 0.015);
    }
  }

  setSound(sound: PlaybackSound) {
    if (sound === this.sound) return;
    this.sound = sound;
    // Oscillators and sampled voices use different source nodes. Rebuild the
    // remaining pass at the current score position using the same unlocked
    // output, including future notes and automatic warmup passes.
    if (this.state === "playing" && this.timeline) {
      this.stop(false);
      return this.play(this.timeline, this.speed, this.transpose);
    }
  }

  setSpeed(speed: number) {
    if (!Number.isFinite(speed) || speed <= 0 || speed === this.speed) return;
    if (this.timeline && (this.state === "playing" || this.state === "starting")) {
      // Capture position with the OLD speed before rescheduling the remainder.
      this.stop(false);
      return this.play(this.timeline, speed, this.transpose);
    }
    this.speed = speed;
  }

  // Called directly by the Play/Warmup click: resume must precede any await.
  async play(timeline: PlaybackTimeline, speed: number, transpose: number) {
    if (this.state === "playing" || this.state === "starting" || !timeline.tones.length) return;
    const generation = ++this.generation;
    this.timeline = timeline;
    this.transpose = transpose;
    this.durationMs = timeline.durationMs;
    this.speed = speed;
    this.setState("starting");
    requestPlaybackAudioSession();
    try {
      if (!this.context || this.context.state === "closed") this.createContext();
      // WebKit can recompute the platform audio category when a context is
      // created, so reassert the requested media-style session afterward.
      requestPlaybackAudioSession();
    } catch {
      this.releaseContext();
      this.setState("paused");
      this.options.onError("unavailable");
      return;
    }

    const context = this.context!;
    try {
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error("audio_resume_timeout")), 5000);
        const finish = () => {
          clearTimeout(timeout);
          resolve();
        };
        this.cancelResume = finish;
        const fail = (error: unknown) => {
          clearTimeout(timeout);
          reject(error);
        };
        try {
          // Start BOTH operations in the tap call stack. A running context
          // alone is not success: the actual media output must also start.
          const resumed = context.resume();
          // Observe resume even if media.play() throws synchronously.
          void resumed.catch(fail);
          const mediaStarted = this.mediaOutput?.play();
          Promise.all([resumed, mediaStarted]).then(finish, fail);
        } catch (error) {
          fail(error);
        }
      });
      if (generation !== this.generation) return;
      this.cancelResume = null;
      // Resume can trigger another category recomputation on Apple platforms.
      requestPlaybackAudioSession();
      if (context.state !== "running") throw new Error("audio_not_running");
      if (this.mediaOutput?.paused) throw new Error("media_not_playing");

      this.startedAt = context.currentTime + 0.03;
      for (const tone of timeline.tones) {
        if (tone.endMs <= this.offsetMs || tone.velocity <= 0) continue;
        const oscillator = this.soundBank!.createSource(this.sound, tone.midiNote + transpose);
        const gain = context.createGain();
        this.voices.set(oscillator, gain);
        const start = this.startedAt + Math.max(0, tone.startMs - this.offsetMs) / speed / 1000;
        const end = this.startedAt + (tone.endMs - this.offsetMs) / speed / 1000;
        const amplitude = Math.min(1, tone.velocity / 127) * 0.22;
        const attackEnd = Math.min(end, start + (this.sound === "piano" ? 0.003 : 0.01));
        gain.gain.setValueAtTime(0, start);
        let sampleOffset = 0;
        if ("playbackRate" in oscillator) {
          // Piano strings decay even while the key stays held. Preserve the
          // elapsed decay/sample position when resuming a partially played note.
          const age = Math.max(0, this.offsetMs - tone.startMs) / speed / 1000;
          const decaySeconds = Math.max(0.7, Math.min(2, 1.5 * 2 ** ((60 - tone.midiNote - transpose) / 24)));
          const releaseStart = Math.max(attackEnd, end - 0.06);
          gain.gain.linearRampToValueAtTime(Math.max(0.00001, amplitude * Math.exp(-age / decaySeconds)), attackEnd);
          gain.gain.exponentialRampToValueAtTime(
            Math.max(0.00001, amplitude * Math.exp(-(age + releaseStart - start) / decaySeconds)),
            releaseStart,
          );
          sampleOffset = age * oscillator.playbackRate.value;
          if (sampleOffset >= oscillator.loopEnd) {
            sampleOffset = oscillator.loopStart +
              (sampleOffset - oscillator.loopStart) % (oscillator.loopEnd - oscillator.loopStart);
          }
        } else {
          gain.gain.linearRampToValueAtTime(amplitude, attackEnd);
          gain.gain.setValueAtTime(amplitude, Math.max(attackEnd, end - 0.02));
        }
        gain.gain.linearRampToValueAtTime(0, end);
        oscillator.connect(gain);
        gain.connect(this.output!);
        oscillator.onended = () => {
          oscillator.disconnect();
          gain.disconnect();
          this.voices.delete(oscillator);
        };
        if ("playbackRate" in oscillator) oscillator.start(start, sampleOffset);
        else oscillator.start(start);
        oscillator.stop(end + 0.01);
      }
      this.setState("playing");
      this.checkCompletion(generation);
    } catch {
      if (generation !== this.generation) return;
      this.stop(false);
      // Discard a stuck context so the next explicit tap can create a fresh one.
      this.releaseContext();
      this.options.onError("startFailed");
    }
  }

  pause() {
    this.stop(false);
  }

  // WebKit can leave a context reporting `running` (with an advancing clock)
  // after backgrounding even though its hardware output is permanently silent.
  // Discarding it while the page is hidden makes the next tap create a new one.
  handleLifecycleInterruption() {
    if (this.state === "playing" || this.state === "starting") {
      this.interruptPlayback();
      return;
    }

    this.releaseContext();
  }

  stop(resetPosition = true) {
    const position = this.positionMs;
    ++this.generation;
    this.cancelResume?.();
    this.cancelResume = null;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    for (const [oscillator, gain] of this.voices) {
      oscillator.onended = null;
      try { oscillator.stop(); } catch { /* Already ended. */ }
      oscillator.disconnect();
      gain.disconnect();
    }
    this.voices.clear();
    this.offsetMs = resetPosition ? 0 : position;
    this.setState(resetPosition ? "stopped" : "paused");
    this.mediaOutput?.pause();
  }

  dispose() {
    this.stop();
    this.releaseContext();
    this.timeline = null;
  }

  private setState(state: PlaybackState) {
    this.state = state;
    this.options.onStateChange(state);
  }

  private createContext() {
    if (this.options.createContext) {
      this.context = this.options.createContext();
    } else {
      const Constructor = window.AudioContext ?? (window as Window & {
        webkitAudioContext?: typeof AudioContext;
      }).webkitAudioContext;
      if (!Constructor) throw new Error("web_audio_unavailable");
      this.context = new Constructor();
    }
    const context = this.context;
    this.soundBank = new PlaybackSoundBank(context);
    this.output = context.createGain();
    this.output.gain.value = this.volume;
    this.compressor = context.createDynamicsCompressor();
    this.compressor.threshold.value = -6;
    this.compressor.knee.value = 0;
    this.compressor.ratio.value = 20;
    this.compressor.attack.value = 0.003;
    this.compressor.release.value = 0.1;
    this.output.connect(this.compressor);
    if (this.options.isAppleMobileDevice?.() ?? isAppleMobilePlaybackDevice()) {
      // Send the notes themselves through iOS's media output. There must be
      // NO parallel connection to context.destination (double/ambient output).
      this.mediaDestination = context.createMediaStreamDestination();
      this.compressor.connect(this.mediaDestination);
      const audio = this.options.createMediaElement?.() ?? document.createElement("audio");
      this.mediaOutput = audio;
      audio.controls = false;
      audio.disableRemotePlayback = true;
      audio.setAttribute("playsinline", "");
      audio.setAttribute("x-webkit-airplay", "deny");
      audio.srcObject = this.mediaDestination.stream;
      audio.onpause = () => {
        // Ignore a queued pause event after a newer Play gesture.
        if (audio.paused) this.interruptPlayback();
      };
      audio.onerror = () => this.interruptPlayback();
    } else {
      this.compressor.connect(context.destination);
    }
    context.onstatechange = () => {
      if (this.state === "playing" && context.state !== "running") {
        this.interruptPlayback();
      }
    };
  }

  private interruptPlayback() {
    if (this.state !== "playing" && this.state !== "starting") return;
    this.stop(false);
    this.releaseContext();
    this.options.onError("interrupted");
  }

  private releaseContext() {
    const context = this.context;
    this.context = null;
    this.soundBank = null;
    this.output?.disconnect();
    this.compressor?.disconnect();
    this.output = null;
    this.compressor = null;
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
    if (context) {
      context.onstatechange = null;
      void context.close().catch(() => undefined);
    }
  }

  private checkCompletion(generation: number) {
    if (generation !== this.generation || this.state !== "playing") return;
    // Use the audio clock: wall-clock timers keep advancing during iOS suspension.
    if (this.context?.state !== "running" || this.mediaOutput?.paused) {
      this.interruptPlayback();
    } else if (this.positionMs >= this.durationMs) {
      this.stop();
      this.options.onEnded();
    } else {
      this.timer = setTimeout(() => this.checkCompletion(generation), 100);
    }
  }
}
