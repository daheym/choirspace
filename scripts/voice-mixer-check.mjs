import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { unlink } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json" with { type: "json" };

async function run() {
const modules = await build({
  bundle: true,
  entryPoints: [
    "lib/voice-mixer/model.ts",
    "lib/voice-mixer/multi-track-transport.ts",
  ],
  format: "esm",
  outdir: "out",
  platform: "node",
  write: false,
});
const model = await importOutput(modules.outputFiles, "model.js");
const transportModule = await importOutput(
  modules.outputFiles,
  "multi-track-transport.js",
);

const tracks = [
  voiceTrack("upper", "Upper Voices"),
  voiceTrack("children-1", "Kinderstimme 1"),
  voiceTrack("baritone", "Bariton"),
  accompanimentTrack("piano", "Piano"),
];

assert.equal(
  model.resolveInitialMixerVoice(tracks, "children-1"),
  "children-1",
);
assert.equal(model.resolveInitialMixerVoice(tracks, "missing"), null);
assert.equal(model.resolveInitialMixerVoice(tracks, null), null);

const learn = model.levelsForMixerPreset(
  tracks,
  "children-1",
  "learn_my_voice",
);
assert.equal(learn["children-1"].gain, 1);
assert.equal(learn.upper.gain, 0.45);
assert.equal(learn.piano.gain, 0.72);
const only = model.levelsForMixerPreset(
  tracks,
  "children-1",
  "my_voice_only",
);
assert.equal(only["children-1"].muted, false);
assert.equal(only.upper.muted, true);
assert.equal(only.piano.muted, true);
const acappella = model.levelsForMixerPreset(
  tracks.filter((track) => track.role === "voice"),
  "upper",
  "ensemble_practice",
);
assert.equal(Object.keys(acappella).length, 3);
const sharedGroupTracks = [
  voiceTrack("children-1-high", "Soprano 1", "children-1", "Soprano"),
  voiceTrack("children-1-low", "Soprano 2", "children-1", "Soprano"),
  voiceTrack("baritone-layer", "Baritone", "baritone", "Baritone"),
];
const sharedGroupOnly = model.levelsForMixerPreset(
  sharedGroupTracks,
  "children-1",
  "my_voice_only",
);
assert.equal(sharedGroupOnly["children-1-high"].muted, false);
assert.equal(sharedGroupOnly["children-1-low"].muted, false);
assert.equal(sharedGroupOnly["baritone-layer"].muted, true);

const context = new FakeAudioContext();
const transport = new transportModule.MultiTrackTransport({
  createAudioContext: () => context,
  createDecodingContext: () => context,
  createPitchPreservingNode: () => context.createPitchPreservingNode(),
  fetcher: async () => new Response(new Uint8Array([1, 2, 3, 4])),
  maxDecodedBytes: 100_000_000,
  scheduleLeadSeconds: 0.01,
});
const inputs = tracks.map((track) => ({
  id: track.id,
  signedUrl: `https://private.example/${track.id}`,
}));
await transport.load(inputs);
assert.equal(transport.getSnapshot().status, "ready");
assert.equal(transport.getSnapshot().loadedTracks, 4);
assert.equal(context.gains.length, 5, "desktop retains its existing preloaded graph");

await transport.play();
assert.deepEqual(context.compressor.connections, [context.destination], "desktop retains direct output");
let active = context.sources.slice(-4);
assert.equal(new Set(active.map((source) => source.startWhen)).size, 1);
assert.equal(new Set(active.map((source) => source.startOffset)).size, 1);
assert.equal(active[0].startOffset, 0);
assert.equal(context.pitchProcessors.length, 0, "normal speed must not run pitch DSP");
assert.ok(active.every(source => source.connections[0] instanceof FakeGainNode));

context.currentTime = 10.01;
transport.pause();
assert.ok(Math.abs(transport.getSnapshot().position - 10) < 0.001);
await transport.play();
active = context.sources.slice(-4);
assert.equal(new Set(active.map((source) => source.startWhen)).size, 1);
assert.ok(active.every((source) => Math.abs(source.startOffset - 10) < 0.001));

transport.seek(30);
active = context.sources.slice(-4);
assert.ok(active.every((source) => source.startOffset === 30));
assert.equal(new Set(active.map((source) => source.startWhen)).size, 1);

transport.setPlaybackRate(0.9);
active = context.sources.slice(-4);
assert.ok(active.every((source) => source.playbackRate.value === 0.9));
assert.ok(
  context.pitchProcessors
    .slice(-4)
    .every((processor) =>
      processor.playbackRate.value === 0.9 && processor.pitch.value === 1
    ),
);

const changedRateProcessors = context.pitchProcessors.slice(-4);
transport.setPlaybackRate(1);
active = context.sources.slice(-4);
assert.ok(active.every(source => source.playbackRate.value === 1));
assert.ok(active.every(source => source.connections[0] instanceof FakeGainNode));
assert.ok(changedRateProcessors.every(processor => processor.connections.length === 0));
assert.equal(context.pitchProcessors.length, 4, "returning to 1x creates no processors");
transport.setPlaybackRate(0.9);

transport.setLoop({ enabled: true, startSeconds: 36, endSeconds: 44 });
active = context.sources.slice(-4);
assert.ok(active.every((source) => source.loop));
assert.ok(active.every((source) => source.loopStart === 36));
assert.ok(active.every((source) => source.loopEnd === 44));

transport.setTrackGain("upper", 0.33);
assert.equal(transport.getTrackLevel("upper").gain, 0.33);
transport.setTrackMuted("upper", true);
assert.equal(transport.getTrackLevel("upper").muted, true);
const upperGain = context.gains[1];
assert.equal(upperGain.gain.value, 0);
transport.setTrackMuted("upper", false);
assert.equal(upperGain.gain.value, 0.33);

transport.pause();
transport.seek(37);
await transport.play();
active = context.sources.slice(-4);
assert.ok(active.every((source) => source.startOffset === 37));

await transport.dispose();
await transport.dispose();
assert.equal(transport.getSnapshot().status, "disposed");
assert.equal(context.closeCount, 1);

// Offline bytes need the same audible iOS route as interactive score playback.
const contexts = [];
const outputs = [];
let appleContext, media;
let inGesture = false;
let resolveResume;
let resume = function () { this.state = "running"; return Promise.resolve(); };
let mediaPlay = FakeMediaElement.prototype.play;
let decodeCount = 0;
const appleTransport = new transportModule.MultiTrackTransport({
  createDecodingContext: () => ({ decodeAudioData: async () => {
    decodeCount++;
    return new FakeAudioContext().decodeAudioData();
  } }),
  createAudioContext: () => {
    assert.ok(inGesture, "live context must be CREATED in the Play gesture, not during loading");
    appleContext = new FakeAudioContext();
    appleContext.resume = () => {
      assert.ok(inGesture, "resume must be called synchronously in the Play gesture");
      assert.notEqual(appleContext.state, "closed", "never resurrect a dead context");
      return resume.call(appleContext);
    };
    contexts.push(appleContext);
    return appleContext;
  },
  createPitchPreservingNode: context => context.createPitchPreservingNode(),
  createMediaElement: () => {
    assert.ok(inGesture);
    media = new FakeMediaElement();
    media.play = function () {
      assert.ok(inGesture, "media play must not wait for context resume");
      return mediaPlay.call(this);
    };
    outputs.push(media);
    return media;
  },
  isAppleMobileDevice: () => true,
  fetcher: () => { throw new Error("offline playback must not fetch audio"); },
});
function playApple() {
  inGesture = true;
  const pending = appleTransport.play();
  inGesture = false;
  return pending;
}
const offlineInputs = inputs.map(({ id }) => ({ id, encodedAudio: new Uint8Array([1, 2]).buffer }));
await appleTransport.load(offlineInputs);
assert.equal(appleTransport.getSnapshot().status, "ready");
assert.equal(contexts.length, 0, "preloading creates no hardware context");
assert.equal(outputs.length, 0, "preloading creates no media stream");
appleTransport.setTrackGain("upper", 0.4);
resume = function () { return new Promise(resolve => { resolveResume = () => { this.state = "running"; resolve(); }; }); };
const firstPlay = playApple();
assert.equal(media.srcObject, appleContext.mediaDestination.stream);
assert.deepEqual(appleContext.compressor.connections, [appleContext.mediaDestination]);
assert.equal(media.attributes.playsinline, "");
assert.equal(media.paused, false);
assert.equal(appleContext.sources.length, 0, "wait for both startup operations");
resolveResume();
await firstPlay;
resume = function () { this.state = "running"; return Promise.resolve(); };
assert.equal(appleTransport.getSnapshot().status, "playing");
assert.equal(appleContext.gains[1].gain.value, 0.4, "pre-play presets survive lazy output setup");
assert.equal(new Set(appleContext.sources.map(source => source.startWhen)).size, 1);
appleTransport.seek(12);
appleTransport.setPlaybackRate(0.8);
appleTransport.setLoop({ enabled: true, startSeconds: 10, endSeconds: 20 });
assert.equal(media.paused, false, "seek, prepared tempo and loop edits keep media output playing");
appleContext.currentTime = 1;
media.pause();
media.onpause();
assert.equal(appleTransport.getSnapshot().status, "paused");
assert.equal(appleTransport.getSnapshot().error, "audio_context");
assert.equal(appleContext.state, "closed");
assert.equal(media.srcObject, null);
assert.equal(appleContext.mediaDestination.track.stopped, true);
const interruptedPosition = appleTransport.getSnapshot().position;
assert.ok(interruptedPosition > 12);
appleContext.currentTime = 10;
assert.equal(appleTransport.getSnapshot().position, interruptedPosition);
await playApple();
assert.equal(contexts.length, 2, "interruption requires a fresh output, not another resume on the old one");
assert.equal(decodeCount, inputs.length, "recovery reuses decoded buffers");
assert.equal(appleTransport.getSnapshot().error, null);
assert.equal(appleContext.sources.at(-1).startOffset, interruptedPosition);
assert.equal(appleContext.gains[1].gain.value, 0.4);
assert.equal(appleTransport.getSnapshot().playbackRate, 0.8);
assert.equal(appleTransport.getSnapshot().loop.startSeconds, 10);
const failedProcessor = appleContext.pitchProcessors.at(-1);
failedProcessor.dispatchEvent(new Event("processorerror"));
assert.equal(appleTransport.getSnapshot().status, "paused");
assert.equal(appleTransport.getSnapshot().error, "audio_processing");
assert.equal(appleContext.state, "closed");
await playApple();
failedProcessor.dispatchEvent(new Event("processorerror"));
assert.equal(appleTransport.getSnapshot().status, "playing", "a retired processor cannot interrupt the replacement");
appleContext.state = "interrupted";
appleContext.onstatechange();
assert.equal(appleTransport.getSnapshot().status, "paused");
await playApple();
media.onerror();
assert.equal(appleTransport.getSnapshot().status, "paused");
await playApple();
appleTransport.handleLifecycleInterruption(); // Safari can remain running but inaudible after hiding.
assert.equal(appleContext.state, "closed");
assert.equal(appleTransport.getSnapshot().status, "paused");
await playApple();
const reusedContext = appleContext;
appleTransport.pause();
media.onpause();
assert.equal(appleTransport.getSnapshot().error, null);
await playApple();
assert.equal(appleContext, reusedContext, "ordinary pause/resume has no context recreation cost");
appleTransport.pause();
appleTransport.handleLifecycleInterruption();
assert.equal(appleContext.state, "closed", "hidden paused output is discarded too");

for (const failingPlay of [
  () => Promise.reject(new Error("blocked media")),
  () => { throw new Error("synchronous media failure"); },
  () => Promise.resolve(),
]) {
  mediaPlay = failingPlay;
  await playApple();
  assert.equal(appleTransport.getSnapshot().status, "paused");
  assert.equal(appleTransport.getSnapshot().error, "audio_context");
  assert.equal(appleContext.sources.length, 0);
  assert.equal(appleContext.state, "closed");
  assert.equal(appleTransport.getSnapshot().loadedTracks, inputs.length);
}
mediaPlay = FakeMediaElement.prototype.play;
await playApple();
assert.equal(appleTransport.getSnapshot().status, "playing", "startup failures can be retried");
appleTransport.stop();

const originalSetTimeout = globalThis.setTimeout;
let expireStartup;
globalThis.setTimeout = (callback, milliseconds) => {
  assert.equal(milliseconds, 5000);
  expireStartup = callback;
  return 0;
};
try {
  mediaPlay = () => new Promise(() => {});
  const pending = playApple();
  expireStartup();
  await pending;
  assert.equal(appleTransport.getSnapshot().error, "audio_context");
  assert.equal(appleTransport.getSnapshot().status, "paused");
  assert.equal(appleContext.state, "closed");
} finally {
  globalThis.setTimeout = originalSetTimeout;
  mediaPlay = FakeMediaElement.prototype.play;
}
await playApple();
appleTransport.pause();
let pitchNodeCount = 0;
appleContext.createPitchPreservingNode = () => {
  if (++pitchNodeCount === 2) throw new Error("processor startup failed");
  return new FakePitchPreservingNode();
};
await playApple();
assert.equal(appleTransport.getSnapshot().status, "paused");
assert.equal(media.paused, true);
assert.ok(appleContext.sources.every(source => source.connections.length === 0));

for (const cancel of [() => appleTransport.stop(), () => appleTransport.load(offlineInputs), () => appleTransport.dispose()]) {
  let completeResume;
  resume = () => new Promise(resolve => { completeResume = resolve; });
  const pending = playApple();
  const pendingContext = appleContext;
  const sourceCount = pendingContext.sources.length;
  await cancel();
  await pending;
  completeResume();
  await Promise.resolve();
  assert.equal(pendingContext.sources.length, sourceCount);
  assert.equal(media.paused, true);
}
assert.ok(outputs.every(audio => audio.srcObject === null && audio.onpause === null && audio.onerror === null));
assert.ok(contexts.every(context => context.closeCount === 1 && context.mediaDestination.track.stopped));

const memoryContext = new FakeAudioContext({ length: 1000, channels: 2 });
const memoryTransport = new transportModule.MultiTrackTransport({
  createAudioContext: () => memoryContext,
  createDecodingContext: () => memoryContext,
  createPitchPreservingNode: () => memoryContext.createPitchPreservingNode(),
  fetcher: async () => new Response(new Uint8Array([1])),
  maxDecodedBytes: 100,
});
await memoryTransport.load([{ id: "large", signedUrl: "https://private.example/large" }]);
assert.equal(memoryTransport.getSnapshot().error, "memory");
await memoryTransport.dispose();

// A 6 MB MP3 at 128 kbps lasts about 375 seconds. Model decoded stereo
// buffers at 48 kHz without allocating hundreds of MiB in the test process.
for (const durationSeconds of [375, 600]) {
  const setContext = new FakeAudioContext({
    length: durationSeconds * 48_000,
    channels: 2,
  });
  setContext.decodeAudioData = async () => ({
    duration: durationSeconds,
    length: setContext.bufferLength,
    numberOfChannels: setContext.bufferChannels,
  });
  const setTransport = new transportModule.MultiTrackTransport({
    createAudioContext: () => setContext,
    createDecodingContext: () => setContext,
    createPitchPreservingNode: () => setContext.createPitchPreservingNode(),
  });
  await setTransport.load(Array.from({ length: 5 }, (_, index) => ({
    id: `voice-${index}`,
    encodedAudio: new ArrayBuffer(1),
  })));
  const snapshot = setTransport.getSnapshot();
  if (durationSeconds === 375) {
    assert.equal(snapshot.status, "ready", "five typical 6 MB MP3s fit the default budget");
    assert.equal(snapshot.error, null);
    assert.equal(snapshot.loadedTracks, 5);
    assert.equal(snapshot.decodedBytes, 720_000_000);
  } else {
    assert.equal(snapshot.status, "error");
    assert.equal(snapshot.error, "memory", "oversized sets still exceed the default budget");
    assert.equal(snapshot.loadedTracks, 0);
  }
  await setTransport.dispose();
}

// A detached Window.fetch rejects before sending a request. Exercise the
// default loader with a receiver-sensitive browser-style fetch, not an arrow mock.
const originalFetch = globalThis.fetch;
const receiverContext = new FakeAudioContext();
let requestCount = 0;
globalThis.fetch = function (_url, options) {
  assert.equal(this, globalThis, "native fetch must retain its global receiver");
  assert.equal(options.cache, "no-store");
  requestCount += 1;
  return Promise.resolve(new Response(new Uint8Array([1])));
};
try {
  const receiverTransport = new transportModule.MultiTrackTransport({
    createAudioContext: () => receiverContext,
  createDecodingContext: () => receiverContext,
    createPitchPreservingNode: () => receiverContext.createPitchPreservingNode(),
  });
  await receiverTransport.load(inputs);
  assert.equal(receiverTransport.getSnapshot().status, "ready");
  assert.equal(requestCount, inputs.length);
  await receiverTransport.dispose();
} finally {
  globalThis.fetch = originalFetch;
}

for (const [fetcher, decoder, expected] of [
  [async () => { throw new TypeError("Failed to fetch"); }, null, "load"],
  [async () => new Response("expired", { status: 403 }), null, "signed_url"],
  [async () => new Response(new Uint8Array([1])), async () => { throw new DOMException("bad audio", "EncodingError"); }, "decode"],
]) {
  const errorContext = new FakeAudioContext();
  if (decoder) errorContext.decodeAudioData = decoder;
  const errorTransport = new transportModule.MultiTrackTransport({
    createAudioContext: () => errorContext,
  createDecodingContext: () => errorContext,
    createPitchPreservingNode: () => errorContext.createPitchPreservingNode(),
    fetcher,
  });
  await errorTransport.load(inputs.slice(0, 1));
  assert.equal(errorTransport.getSnapshot().error, expected);
  assert.equal(errorTransport.getSnapshot().loadedTracks, 0);
  await errorTransport.dispose();
}

// A late generic failure from an aborted request must not clear the new set.
const raceContext = new FakeAudioContext();
let rejectOldRequest;
const oldRequestStarted = Promise.withResolvers();
const raceTransport = new transportModule.MultiTrackTransport({
  createAudioContext: () => raceContext,
  createDecodingContext: () => raceContext,
  createPitchPreservingNode: () => raceContext.createPitchPreservingNode(),
  fetcher: (url) => url.endsWith("old")
    ? new Promise((_resolve, reject) => { rejectOldRequest = reject; oldRequestStarted.resolve(); })
    : Promise.resolve(new Response(new Uint8Array([1]))),
});
const oldLoad = raceTransport.load([{ id: "old", signedUrl: "https://private.example/old" }]);
await oldRequestStarted.promise;
await raceTransport.load([{ id: "new", signedUrl: "https://private.example/new" }]);
rejectOldRequest(new TypeError("cancelled request"));
await oldLoad;
assert.equal(raceTransport.getSnapshot().status, "ready");
assert.equal(raceTransport.getSnapshot().loadedTracks, 1);
assert.ok(raceTransport.getTrackLevel("new"));
await raceTransport.dispose();

const migration = read("supabase/migrations/20261223084618_choirspace.sql");
const server = read("lib/voice-mixer/server.ts");
const component = read("components/VoiceMixerPlayer.tsx");
const piece = read("components/PieceMemberPreview.tsx");
const difficultPassageRoute = read(
  "app/o/[organizationId]/e/[ensembleId]/practice/difficult-passages/page.tsx",
);

assert.match(migration, /private\.can_read_mixer_playback_set/);
assert.match(migration, /synchronization_status = 'duration_validated'/);
assert.match(migration, /private\.has_exact_ensemble_access/);
assert.match(migration, /private\.can_read_piece_file/);
assert.doesNotMatch(server, /createPrivilegedDatabaseClient|service_role/);
assert.match(server, /withSignedUrls/);
assert.match(server, /\.eq\("ensemble_id", context\.ensembleId\)/);
assert.match(server, /track\.role === "voice" && !voiceGroup/);
assert.match(server, /label: file\.title/);
assert.match(server, /voiceGroupLabel: voiceGroup\?\.name \?\? null/);
assert.match(component, /voiceGroupId/);
assert.match(component, /aria-valuetext/);
assert.match(component, /aria-pressed/);
assert.match(component, /PracticePlaybackControls/);
assert.match(component, /resolveMeasureRangeToLoop/);

assert.match(piece, /mode|VoiceMixerPlayer|voiceMixer\.sets/);
assert.match(difficultPassageRoute, /new URLSearchParams\(\{ passage: passageId \}\)/);
for (const source of [server, component, piece, read("lib/voice-mixer/model.ts")]) {
  assert.doesNotMatch(source, /\b(?:Soprano|Alto|Tenor|Bass)\b/u);
}

const componentBundlePath = ".voice-mixer-test-bundle.mjs";
try {
  await build({
    bundle: true,
    entryPoints: ["components/VoiceMixerPlayer.tsx"],
    format: "esm",
    outfile: componentBundlePath,
    packages: "external",
    platform: "node",
  });
  const { VoiceMixerPlayer } = await import(
    `${pathToFileURL(componentBundlePath).href}?test=${Date.now()}`
  );
  const renderMixer = (setTracks, memberVoiceGroupId = "children-1") =>
    renderToStaticMarkup(
      createElement(
        NextIntlClientProvider,
        {
          locale: "en",
          messages,
          now: new Date(0),
          onError: () => undefined,
          timeZone: "UTC",
        },
        createElement(VoiceMixerPlayer, {
          memberVoiceGroupId,
          playbackSets: [{
            id: "set-1",
            mapEntries: [],
            measureMapId: null,
            name: "Custom choir set",
            tracks: setTracks,
          }],
        }),
      ),
    );
  const mixerMarkup = renderMixer(tracks);
  assert.match(mixerMarkup, /Kinderstimme 1/);
  assert.match(mixerMarkup, /Bariton/);
  assert.match(mixerMarkup, /Accompaniment/);
  assert.match(mixerMarkup, /Piano/);
  assert.match(mixerMarkup, /aria-valuetext="100 percent"/);
  assert.equal((mixerMarkup.match(/aria-orientation="vertical"/g) ?? []).length, 4);
  assert.match(mixerMarkup, /data-control="loop"/);
  assert.match(mixerMarkup, /data-control="play"/);
  assert.doesNotMatch(mixerMarkup, /<audio/);
  const acappellaMarkup = renderMixer(
    tracks.filter((track) => track.role === "voice"),
  );
  assert.doesNotMatch(acappellaMarkup, /<h4[^>]*>Accompaniment<\/h4>/);
  const sharedGroupMarkup = renderMixer(sharedGroupTracks, "baritone");
  assert.match(sharedGroupMarkup, /Soprano 1/);
  assert.match(sharedGroupMarkup, /Soprano 2/);
  assert.match(sharedGroupMarkup, /Baritone/);
  assert.equal(
    (sharedGroupMarkup.match(/<option value="children-1"/g) ?? []).length,
    1,
  );
  assert.equal(
    (sharedGroupMarkup.match(/aria-orientation="vertical"/g) ?? []).length,
    3,
  );
  assert.match(sharedGroupMarkup, /data-mixer-voice-group="children-1"/);
  assert.match(sharedGroupMarkup, /data-mixer-track-count="2"/);
  assert.match(sharedGroupMarkup, /aria-label="Tracks for Soprano"/);
  assert.match(sharedGroupMarkup, /bg-sky-50\/70/);
  assert.match(sharedGroupMarkup, /aria-label="Tracks for Baritone" class="[^"]*min-w-max[^"]*shrink-0/);
  assert.doesNotMatch(sharedGroupMarkup, /<h5[^>]*>Baritone<\/h5>/);
  assert.match(sharedGroupMarkup, /data-mixer-area="selected-voice" style="flex:1 1 0%"/);
  assert.match(sharedGroupMarkup, /data-mixer-area="other-voices" style="flex:2 1 0%"/);
  const proportionalGroupMarkup = renderMixer(sharedGroupTracks, "missing-voice-group");
  assert.match(proportionalGroupMarkup, /aria-label="Tracks for Soprano"[^>]*style="flex:2 1 0%"/);
  assert.match(proportionalGroupMarkup, /aria-label="Tracks for Baritone"[^>]*style="flex:1 1 0%"/);
  const fullMixerMarkup = renderMixer(tracks);
  assert.match(fullMixerMarkup, /data-mixer-area="selected-voice" style="flex:1 1 0%"/);
  assert.match(fullMixerMarkup, /data-mixer-area="other-voices" style="flex:2 1 0%"/);
  assert.match(fullMixerMarkup, /data-mixer-area="accompaniment" style="flex:1 1 0%"/);
} finally {
  await unlink(componentBundlePath).catch(() => undefined);
}

console.log("voice mixer checks passed");
}

function read(path) {
  return readFileSync(path, "utf8");
}

async function importOutput(outputFiles, filename) {
  const output = outputFiles.find((file) =>
    file.path.replaceAll("\\", "/").endsWith(`/${filename}`),
  );
  assert.ok(output, `Missing bundled output: ${filename}`);
  return import(
    `data:text/javascript;base64,${Buffer.from(output.text).toString("base64")}`
  );
}

function voiceTrack(id, label, voiceGroupId = id, voiceGroupLabel = label) {
  return {
    durationSeconds: 120,
    id,
    label,
    role: "voice",
    signedUrl: `https://private.example/${id}`,
    voiceGroupId,
    voiceGroupLabel,
  };
}

function accompanimentTrack(id, label) {
  return {
    durationSeconds: 120,
    id,
    label,
    role: "accompaniment",
    signedUrl: `https://private.example/${id}`,
    voiceGroupId: null,
    voiceGroupLabel: null,
  };
}

class FakeAudioParam {
  value = 0;
  setValueAtTime(value) {
    this.value = value;
  }
}

class FakeNode extends EventTarget {
  connections = [];
  connect(node) {
    this.connections.push(node);
    return node;
  }
  disconnect() {
    this.connections = [];
  }
}

class FakeGainNode extends FakeNode {
  gain = new FakeAudioParam();
  trackId = null;
}

class FakeCompressorNode extends FakeNode {
  threshold = new FakeAudioParam();
  knee = new FakeAudioParam();
  ratio = new FakeAudioParam();
  attack = new FakeAudioParam();
  release = new FakeAudioParam();
}

class FakePitchPreservingNode extends FakeNode {
  pitch = new FakeAudioParam();
  playbackRate = new FakeAudioParam();
}

class FakeBufferSource extends FakeNode {
  buffer = null;
  loop = false;
  loopStart = 0;
  loopEnd = 0;
  onended = null;
  playbackRate = new FakeAudioParam();
  startOffset = null;
  startWhen = null;
  stopWhen = null;
  start(when, offset) {
    this.startWhen = when;
    this.startOffset = offset;
  }
  stop(when) {
    this.stopWhen = when ?? 0;
  }
}

class FakeAudioContext {
  constructor({ length = 5_760_000, channels = 1 } = {}) {
    this.bufferLength = length;
    this.bufferChannels = channels;
  }
  bufferChannels;
  bufferLength;
  closeCount = 0;
  currentTime = 0;
  destination = new FakeNode();
  gains = [];
  pitchProcessors = [];
  sources = [];
  state = "suspended";
  createGain() {
    const gain = new FakeGainNode();
    this.gains.push(gain);
    return gain;
  }
  createDynamicsCompressor() {
    this.compressor = new FakeCompressorNode();
    return this.compressor;
  }
  createMediaStreamDestination() {
    const destination = new FakeNode();
    destination.track = { stopped: false, stop() { this.stopped = true; } };
    destination.stream = { getTracks: () => [destination.track] };
    this.mediaDestination = destination;
    return destination;
  }
  createBufferSource() {
    const source = new FakeBufferSource();
    this.sources.push(source);
    return source;
  }
  createPitchPreservingNode() {
    const processor = new FakePitchPreservingNode();
    this.pitchProcessors.push(processor);
    return processor;
  }
  async decodeAudioData() {
    return {
      duration: 120,
      length: this.bufferLength,
      numberOfChannels: this.bufferChannels,
    };
  }
  async resume() {
    this.state = "running";
  }
  async close() {
    this.closeCount += 1;
    this.state = "closed";
  }
}

class FakeMediaElement {
  paused = true;
  srcObject = null;
  attributes = {};
  setAttribute(name, value) { this.attributes[name] = value; }
  removeAttribute(name) { delete this.attributes[name]; }
  load() {}
  play() { this.paused = false; return Promise.resolve(); }
  pause() { this.paused = true; }
}

await run();
