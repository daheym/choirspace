import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { build } from "esbuild";

const { outputFiles } = await build({
  entryPoints: ["lib/practice/tone-playback.ts"],
  bundle: true, platform: "node", format: "esm", write: false,
});
const {
  TonePlayback,
  buildPlaybackTimeline,
  isAppleMobilePlaybackDevice,
  requestPlaybackAudioSession,
} = await import(
  `data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString("base64")}`
);

const timeline = {
  durationMs: 2000,
  tones: [
    { startMs: 0, endMs: 1000, midiNote: 69, velocity: 100 },
    { startMs: 1000, endMs: 2000, midiNote: 57, velocity: 50 },
    { startMs: 0, endMs: 1000, midiNote: 60, velocity: 0 },
  ],
};
const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
const originalTimeout = globalThis.setTimeout;
const originalClearTimeout = globalThis.clearTimeout;
const timers = new Map();
let timerId = 0;
globalThis.setTimeout = (callback, delay) => {
  timers.set(++timerId, { callback, delay });
  return timerId;
};
globalThis.clearTimeout = (id) => timers.delete(id);
function fireTimers(delay) {
  for (const [id, timer] of [...timers]) {
    if (timer.delay === delay && timers.delete(id)) timer.callback();
  }
}
function navigatorWith(value) {
  Object.defineProperty(globalThis, "navigator", { configurable: true, value });
}
function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
class Param {
  value = 0;
  events = [];
  setValueAtTime(value, time) { this.events.push({ value, time }); }
  linearRampToValueAtTime(value, time) { this.events.push({ value, time }); }
  exponentialRampToValueAtTime(value, time) { this.events.push({ value, time, curve: "exponential" }); }
  setTargetAtTime(value) { this.value = value; }
}
class Node {
  gain = new Param();
  frequency = new Param();
  threshold = new Param();
  knee = new Param();
  ratio = new Param();
  attack = new Param();
  release = new Param();
  connections = [];
  disconnected = false;
  connect(node) { this.connections.push(node); }
  disconnect() { this.disconnected = true; }
  start(time, offset = 0) { this.startTime = time; this.startOffset = offset; }
  stop(time) { this.stopTime = time; this.stopped = true; }
  setPeriodicWave(wave) { this.wave = wave; this.type = "custom"; }
}
class Context {
  sampleRate = 48000;
  currentTime = 0;
  state = "suspended";
  destination = new Node();
  oscillators = [];
  bufferSources = [];
  gains = [];
  resumeCalls = 0;
  resumeGate = null;
  resumeError = null;
  leaveSuspended = false;
  createGain() { const node = new Node(); this.gains.push(node); return node; }
  createDynamicsCompressor() { this.compressor = new Node(); return this.compressor; }
  createOscillator() { const node = new Node(); this.oscillators.push(node); return node; }
  createPeriodicWave(real, imag) { return { real: [...real], imag: [...imag] }; }
  createBuffer(channels, length, sampleRate) {
    const data = new Float32Array(length);
    return { sampleRate, length, getChannelData: () => data };
  }
  createBufferSource() {
    const node = new Node();
    delete node.frequency;
    node.playbackRate = new Param();
    this.bufferSources.push(node);
    return node;
  }
  createMediaStreamDestination() {
    const node = new Node();
    const track = { stopped: false, stop() { this.stopped = true; } };
    node.stream = { getTracks: () => [track] };
    this.mediaDestination = node;
    return node;
  }
  resume() {
    this.resumeCalls++;
    assert.equal(globalThis.navigator.audioSession?.type ?? "playback", "playback");
    if (this.resumeError) throw this.resumeError;
    if (this.resumeGate) return this.resumeGate.promise;
    if (!this.leaveSuspended) this.state = "running";
    return Promise.resolve();
  }
  close() { this.closed = true; this.state = "closed"; return Promise.resolve(); }
}
class MediaElement {
  controls = true;
  currentTime = 0;
  disableRemotePlayback = false;
  loop = false;
  paused = true;
  preload = "none";
  src = "";
  srcObject = null;
  playGate = null;
  playError = null;
  leavePaused = false;
  attributes = new Map();
  loadCalls = 0;
  pauseCalls = 0;
  playCalls = 0;
  events = null;
  load() { this.loadCalls++; this.events?.push("media-load"); }
  pause() { this.pauseCalls++; this.paused = true; this.events?.push("media-pause"); }
  play() {
    this.playCalls++;
    if (this.playError) throw this.playError;
    if (!this.leavePaused) this.paused = false;
    this.events?.push("media-play");
    return this.playGate?.promise ?? Promise.resolve();
  }
  removeAttribute(name) {
    this.attributes.delete(name);
    if (name === "src") this.src = "";
  }
  setAttribute(name, value) { this.attributes.set(name, value); }
}
function setup(
  context = new Context(),
  createContext = () => context,
  extraOptions = {},
) {
  const states = [];
  const errors = [];
  let ended = 0;
  const player = new TonePlayback({
    createContext,
    ...extraOptions,
    onStateChange: (value) => states.push(value),
    onError: (value) => errors.push(value),
    onEnded: () => ended++,
  });
  return { player, context, states, errors, ended: () => ended };
}

try {
  const eventTypes = { TempoChange: 1, NoteOn: 2, NoteOff: 3 };
  const zeroVelocityNoteOffTimeline = buildPlaybackTimeline({
    division: 480,
    tracks: [{
      events: [
        { type: eventTypes.NoteOn, tick: 0, channel: 0, noteKey: 69, noteVelocity: 100 },
        { type: eventTypes.NoteOn, tick: 480, channel: 0, noteKey: 69, noteVelocity: 0 },
      ],
    }],
  }, 120, eventTypes);
  assert.deepEqual(zeroVelocityNoteOffTimeline, {
    initialTempoBpm: 120,
    durationMs: 500,
    tones: [{ startMs: 0, endMs: 500, midiNote: 69, velocity: 100 }],
  }, "zero-velocity Note On closes the active audible note");
  assert.deepEqual(buildPlaybackTimeline({
    division: 480,
    tracks: [{
      events: [
        { type: eventTypes.NoteOn, tick: 0, channel: 0, noteKey: 69, noteVelocity: 0 },
        { type: eventTypes.NoteOff, tick: 480, channel: 0, noteKey: 69 },
      ],
    }],
  }, 120, eventTypes).tones, [], "a standalone zero-velocity Note On is not a silent active note");

  navigatorWith({});
  assert.doesNotThrow(requestPlaybackAudioSession);
  navigatorWith({ audioSession: { set type(_) { throw new Error("unsupported"); } } });
  assert.doesNotThrow(requestPlaybackAudioSession);
  navigatorWith({ audioSession: { type: "auto" } });
  assert.equal(isAppleMobilePlaybackDevice({ userAgent: "Mozilla/5.0 (iPhone)" }), true);
  assert.equal(isAppleMobilePlaybackDevice({
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X)",
    platform: "MacIntel",
    maxTouchPoints: 5,
  }), true, "desktop-mode iPad is detected");
  assert.equal(isAppleMobilePlaybackDevice({
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X)",
    platform: "MacIntel",
    maxTouchPoints: 0,
  }), false, "desktop Safari does not get the iOS media bridge");

  const bridgeEvents = [];
  const bridgeContext = new Context();
  const originalBridgeResume = bridgeContext.resume.bind(bridgeContext);
  bridgeContext.resume = () => {
    bridgeEvents.push("context-resume");
    return originalBridgeResume();
  };
  const mediaElement = new MediaElement();
  mediaElement.events = bridgeEvents;
  navigatorWith({
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X)",
    platform: "iPhone",
    maxTouchPoints: 5,
  });
  const apple = setup(bridgeContext, () => bridgeContext, {
    createMediaElement: () => mediaElement,
  });
  const appleStart = apple.player.play(timeline, 1, 0);
  assert.deepEqual(
    bridgeEvents,
    ["context-resume", "media-play"],
    "audible media playback and AudioContext resume both begin in the tap call stack",
  );
  await appleStart;
  assert.equal(mediaElement.controls, false);
  assert.equal(mediaElement.disableRemotePlayback, true);
  assert.equal(mediaElement.loop, false);
  assert.equal(mediaElement.src, "", "no silent file stands in for the actual notes");
  assert.equal(mediaElement.srcObject, bridgeContext.mediaDestination.stream);
  assert.deepEqual(bridgeContext.compressor.connections, [bridgeContext.mediaDestination],
    "the only output carries the notes into the media stream, never context.destination");
  assert.ok(mediaElement.attributes.has("playsinline"));
  assert.equal(mediaElement.attributes.get("x-webkit-airplay"), "deny");
  apple.player.pause();
  assert.equal(mediaElement.paused, true);
  await apple.player.play(timeline, 1, 0);
  assert.equal(mediaElement.playCalls, 2, "the unlocked audible output is reused on resume");
  apple.player.dispose();
  assert.equal(mediaElement.srcObject, null, "disposal clears native media state");
  assert.equal(bridgeContext.mediaDestination.stream.getTracks()[0].stopped, true);
  assert.equal(bridgeContext.mediaDestination.disconnected, true);

  for (const failure of ["throw", "reject", "timeout", "paused"]) {
    const output = new MediaElement();
    if (failure === "throw") output.playError = new Error("blocked");
    if (failure === "reject" || failure === "timeout") output.playGate = deferred();
    if (failure === "paused") output.leavePaused = true;
    const attempt = setup(new Context(), undefined, {
      isAppleMobileDevice: () => true, createMediaElement: () => output,
    });
    const starting = attempt.player.play(timeline, 1, 0);
    if (failure === "reject") output.playGate.reject(new Error("blocked"));
    if (failure === "timeout") fireTimers(5000);
    await starting;
    assert.deepEqual(attempt.errors, ["startFailed"], `media ${failure} cannot report success`);
    assert.equal(attempt.context.oscillators.length, 0);
    assert.equal(attempt.context.closed, true);
    assert.equal(output.srcObject, null);
    if (failure === "timeout") output.playGate.resolve();
    attempt.player.dispose();
  }

  const waitingOutput = new MediaElement();
  waitingOutput.playGate = deferred();
  const waiting = setup(new Context(), undefined, {
    isAppleMobileDevice: () => true, createMediaElement: () => waitingOutput,
  });
  const waitingStart = waiting.player.play(timeline, 1, 0);
  await Promise.resolve();
  assert.deepEqual(waiting.states, ["starting"], "running Web Audio is insufficient while media is pending");
  waiting.player.stop();
  await waitingStart;
  waitingOutput.playGate.resolve();
  await Promise.resolve();
  assert.equal(waiting.context.oscillators.length, 0, "late media startup cannot play after Stop");
  assert.deepEqual(waiting.errors, []);
  waiting.player.dispose();

  for (const interruption of ["pause", "error", "lifecycle"]) {
    const output = new MediaElement();
    const attempt = setup(new Context(), undefined, {
      isAppleMobileDevice: () => true, createMediaElement: () => output,
    });
    await attempt.player.play(timeline, 1, 0);
    attempt.context.currentTime = 0.53;
    if (interruption === "pause") { output.paused = true; output.onpause(); }
    if (interruption === "error") output.onerror();
    if (interruption === "lifecycle") attempt.player.handleLifecycleInterruption();
    assert.deepEqual(attempt.errors, ["interrupted"]);
    assert.equal(attempt.player.positionMs, 500);
    assert.equal(output.srcObject, null);
    assert.equal(attempt.context.mediaDestination.stream.getTracks()[0].stopped, true);
    assert.equal(attempt.ended(), 0);
    attempt.player.dispose();
  }
  let sessionType = "auto";
  let sessionRequests = 0;
  navigatorWith({
    audioSession: {
      get type() { return sessionType; },
      set type(value) { sessionRequests++; sessionType = value; },
    },
  });

  const normal = setup();
  const start = normal.player.play(timeline, 2, 12);
  assert.equal(normal.context.resumeCalls, 1, "resume starts within the click call stack");
  assert.deepEqual(normal.states, ["starting"]);
  await start;
  assert.equal(
    sessionRequests,
    3,
    "playback session is asserted before context creation, after creation and after resume",
  );
  assert.deepEqual(normal.states, ["starting", "playing"]);
  assert.equal(normal.context.oscillators.length, 2, "zero-velocity notes stay silent");
  const voice = normal.context.oscillators[0];
  assert.equal(voice.type, "triangle");
  assert.equal(voice.frequency.value, 880);
  assert.equal(voice.startTime, 0.03);
  assert.equal(voice.stopTime, 0.54);
  assert.ok(normal.context.gains[1].gain.events[1].value > 100 / 127 * 0.12);
  assert.equal(normal.context.gains[1].connections[0], normal.context.gains[0]);
  assert.equal(normal.context.gains[0].connections[0], normal.context.compressor);
  assert.equal(normal.context.compressor.connections[0], normal.context.destination);
  assert.equal(normal.context.gains[0].gain.value, 0.5, "playback starts at 50% volume");
  normal.player.setVolume(0);
  assert.equal(normal.context.gains[0].gain.value, 0);
  normal.player.setVolume(2);
  assert.equal(normal.context.gains[0].gain.value, 1, "volume cannot exceed 100%");
  normal.context.currentTime = 0.28;
  normal.player.pause();
  assert.ok(Math.abs(normal.player.positionMs - 500) < 0.001);
  assert.ok(voice.disconnected);
  await normal.player.play(timeline, 1, 0);
  assert.equal(normal.context.oscillators[2].frequency.value, 440);
  normal.context.currentTime = 1.82;
  fireTimers(100);
  assert.equal(normal.ended(), 1);
  assert.equal(normal.player.positionMs, 0);
  normal.player.dispose();
  assert.equal(normal.context.closed, true);

  const firstSoundContext = new Context();
  const freshSoundContext = new Context();
  const sounds = setup(firstSoundContext, () => firstSoundContext.closed ? freshSoundContext : firstSoundContext);
  sounds.player.setSound("piano");
  await sounds.player.play(timeline, 2, 12);
  assert.equal(firstSoundContext.oscillators.length, 0, "piano uses samples, not synthesized vowel oscillators");
  assert.equal(firstSoundContext.bufferSources.length, 2);
  const firstVoice = firstSoundContext.bufferSources[0];
  assert.equal(firstVoice.loop, true);
  assert.ok(firstVoice.loopEnd > firstVoice.loopStart);
  assert.ok(firstVoice.loopEnd <= firstVoice.buffer.length / firstVoice.buffer.sampleRate);
  assert.ok(Math.abs(firstVoice.playbackRate.value - 1) < 0.00001,
    "transposing A4 up an octave selects the unshifted A5 root at double tempo");
  assert.ok(firstVoice.buffer.getChannelData(0).some(value => Math.abs(value) > 0.1));
  const pianoEnvelope = firstSoundContext.gains[1].gain.events;
  assert.equal(pianoEnvelope[2].curve, "exponential", "held piano notes decay instead of sustaining like an organ");
  assert.ok(pianoEnvelope[2].value < pianoEnvelope[1].value);
  sounds.context.currentTime = 0.28;
  await sounds.player.setSound("organ");
  assert.equal(sounds.player.positionMs, 500, "live sound changes preserve score position");
  assert.ok(firstVoice.stopped && firstVoice.disconnected, "replaced sample voices are cleaned up");
  assert.equal(firstSoundContext.oscillators.length, 2, "remaining notes are rescheduled");
  assert.equal(firstSoundContext.oscillators[0].frequency.value, 880);
  await sounds.player.setSound("piano");
  assert.equal(firstSoundContext.bufferSources.at(-2).buffer, firstVoice.buffer, "PCM is reused within a context");
  assert.ok(firstSoundContext.bufferSources.at(-2).startOffset > 0, "resumed notes do not replay the piano attack");
  sounds.player.handleLifecycleInterruption();
  await sounds.player.play(timeline, 1, 0);
  assert.equal(freshSoundContext.bufferSources.length, 2, "piano choice survives interruption");
  assert.notEqual(freshSoundContext.bufferSources[0].buffer, firstVoice.buffer, "buffers are rebuilt for the fresh context");
  await sounds.player.setSound("warm");
  assert.equal(freshSoundContext.oscillators.at(-1).type, "triangle");
  sounds.player.dispose();

  const pending = setup();
  const tempoChange = setup();
  await tempoChange.player.play(timeline, 1, 12);
  tempoChange.context.currentTime = 0.53;
  await tempoChange.player.setSpeed(2);
  assert.equal(tempoChange.player.positionMs, 500, "changing tempo captures position with the old speed");
  const rescheduled = tempoChange.context.oscillators.at(-2);
  assert.equal(rescheduled.frequency.value, 880, "tempo changes do not change pitch");
  assert.ok(Math.abs(rescheduled.stopTime - 0.82) < 0.001, "remaining half quarter-note is scheduled at double speed");
  assert.equal(tempoChange.context.oscillators[0].stopped, true);
  tempoChange.player.dispose();
  pending.context.resumeGate = deferred();
  const pendingStart = pending.player.play(timeline, 1, 0);
  await pending.player.play(timeline, 1, 0);
  assert.equal(pending.context.resumeCalls, 1, "double taps cannot duplicate audio");
  pending.player.stop();
  pending.context.state = "running";
  pending.context.resumeGate.resolve();
  await pendingStart;
  assert.equal(pending.context.oscillators.length, 0, "Stop cancels pending startup");
  assert.deepEqual(pending.errors, []);
  pending.player.dispose();

  const abandoned = setup();
  abandoned.context.resumeGate = deferred();
  const abandonedStart = abandoned.player.play(timeline, 1, 0);
  abandoned.player.dispose();
  await abandonedStart;
  abandoned.context.resumeGate.reject(new Error("closed"));
  await Promise.resolve();
  assert.equal(abandoned.context.oscillators.length, 0);
  assert.deepEqual(abandoned.errors, []);

  for (const failure of ["throw", "reject", "timeout", "suspended"]) {
    const broken = new Context();
    const fresh = new Context();
    const attempt = setup(broken, () => broken.closed ? fresh : broken);
    if (failure === "throw") broken.resumeError = new Error("blocked");
    if (failure === "suspended") broken.leaveSuspended = true;
    if (failure === "reject" || failure === "timeout") broken.resumeGate = deferred();
    const trying = attempt.player.play(timeline, 1, 0);
    if (failure === "reject") broken.resumeGate.reject(new Error("blocked"));
    if (failure === "timeout") fireTimers(5000);
    await trying;
    assert.deepEqual(attempt.errors, ["startFailed"], failure);
    assert.equal(broken.closed, true);
    await attempt.player.play(timeline, 1, 0);
    if (failure === "timeout") broken.resumeGate.resolve();
    assert.equal(fresh.oscillators.length, 2, "retry creates a working context");
    assert.equal(broken.oscillators.length, 0, "late resume cannot start old playback");
    attempt.player.dispose();
  }

  const interruptedContext = new Context();
  const recoveredContext = new Context();
  const interrupted = setup(
    interruptedContext,
    () => interruptedContext.closed ? recoveredContext : interruptedContext,
  );
  await interrupted.player.play(timeline, 1, 0);
  interruptedContext.currentTime = 0.53;
  interruptedContext.state = "interrupted";
  interruptedContext.onstatechange();
  assert.deepEqual(interrupted.errors, ["interrupted"]);
  assert.equal(interrupted.player.positionMs, 500);
  assert.equal(interruptedContext.closed, true, "interrupted contexts are discarded");
  fireTimers(100);
  assert.equal(interrupted.ended(), 0, "interruption must not advance warmups/loops");
  await interrupted.player.play(timeline, 1, 0);
  assert.equal(interrupted.states.at(-1), "playing");
  assert.equal(recoveredContext.oscillators.length, 2, "retry uses a fresh context");
  interrupted.player.dispose();

  const poisonedContext = new Context();
  const lifecycleContext = new Context();
  const lifecycle = setup(
    poisonedContext,
    () => poisonedContext.closed ? lifecycleContext : poisonedContext,
  );
  await lifecycle.player.play(timeline, 1, 0);
  poisonedContext.currentTime = 0.53;
  assert.equal(poisonedContext.state, "running");
  lifecycle.player.handleLifecycleInterruption();
  assert.deepEqual(lifecycle.errors, ["interrupted"]);
  assert.equal(lifecycle.player.positionMs, 500);
  assert.equal(
    poisonedContext.closed,
    true,
    "backgrounding invalidates even a context whose clock still advances",
  );
  await lifecycle.player.play(timeline, 1, 0);
  assert.equal(lifecycleContext.oscillators.length, 2);
  lifecycle.player.dispose();

  const clock = setup();
  await clock.player.play(timeline, 1, 0);
  fireTimers(100);
  fireTimers(100);
  assert.equal(clock.ended(), 0, "wall-clock time cannot finish stalled audio");
  clock.context.state = "interrupted";
  fireTimers(100);
  assert.deepEqual(clock.errors, ["interrupted"], "timer covers missing statechange events");
  clock.player.dispose();

  const unavailable = setup(undefined, () => { throw new Error("no audio"); });
  await unavailable.player.play(timeline, 1, 0);
  assert.deepEqual(unavailable.errors, ["unavailable"]);
  unavailable.player.dispose();
  const viewer = readFileSync("components/MusicExerciseViewer.tsx", "utf8");
  assert.match(viewer, /handleLifecycleInterruption/);
  assert.match(viewer, /visibilitychange/);
  assert.match(viewer, /pagehide/);
  assert.equal(timers.size, 0, "all startup and completion timers are released");
  console.log("PASS tone playback: audible Apple media stream, media failure/cancellation, lifecycle recovery, session fallback, gain, pitch/tempo, pause/resume, startup failures/retry, interruptions, completion and cleanup");
} finally {
  globalThis.setTimeout = originalTimeout;
  globalThis.clearTimeout = originalClearTimeout;
  if (originalNavigator) Object.defineProperty(globalThis, "navigator", originalNavigator);
  else delete globalThis.navigator;
}
