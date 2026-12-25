import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { build } from "esbuild";
import { chromium, webkit } from "@playwright/test";

// Synthetic local audio only; no application routes, credentials or SW changes.
const mp3Fixtures = [440, 660].map(frequency =>
  readFileSync(new URL(`./fixtures/voice-mixer-${frequency}hz.mp3`, import.meta.url)).toString("base64"),
);
const { outputFiles } = await build({
  stdin: {
    resolveDir: process.cwd(), loader: "js",
    contents: `
      import { MultiTrackTransport } from './lib/voice-mixer/multi-track-transport';
      import { pitchWorkletUrl } from './lib/voice-mixer/pitch-worklet';
      window.pitchWorkletUrl = pitchWorkletUrl;
      window.checkUnityFidelity = async (sampleRate, channels) => {
        const length = sampleRate * 2;
        const render = async (useTransport) => {
          const ctx = new OfflineAudioContext(channels, length, sampleRate);
          const buffer = ctx.createBuffer(channels, length, sampleRate);
          // Deterministic broadband material exposes changes hidden by a steady sine.
          let seed = 123;
          for (let channel = 0; channel < channels; channel++) {
            const data = buffer.getChannelData(channel);
            for (let i = 0; i < length; i++) {
              seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
              data[i] = 0.1 * (seed / 2147483648 - 1)
                + 0.2 * Math.sin(2 * Math.PI * (220 + channel * 110) * i / sampleRate);
            }
          }
          if (useTransport) {
            // Adapt only lifecycle/decoding; all audio nodes and DSP are real.
            Object.defineProperty(ctx, 'state', { get: () => 'running' });
            ctx.resume = async () => {};
            ctx.decodeAudioData = async () => buffer;
            const mixer = new MultiTrackTransport({
              createAudioContext: () => ctx, createDecodingContext: () => ctx, isAppleMobileDevice: () => false,
              scheduleLeadSeconds: 0,
            });
            await mixer.load([{ id: 'quality', encodedAudio: new ArrayBuffer(1) }]);
            await mixer.play();
            if (mixer.getSnapshot().status !== 'playing') throw new Error('quality fixture did not start');
          } else {
            const source = ctx.createBufferSource();
            source.buffer = buffer;
            const gain = ctx.createGain(); gain.gain.value = 0.7;
            const master = ctx.createGain(); master.gain.value = 0.62;
            const limiter = ctx.createDynamicsCompressor();
            limiter.threshold.value = -3; limiter.knee.value = 0;
            limiter.ratio.value = 12; limiter.attack.value = 0.003; limiter.release.value = 0.25;
            source.connect(gain).connect(master).connect(limiter).connect(ctx.destination);
            source.start(0);
          }
          return ctx.startRendering();
        };
        const expected = await render(false);
        const actual = await render(true);
        let maxError = 0, squaredError = 0;
        for (let channel = 0; channel < channels; channel++) {
          const a = actual.getChannelData(channel), e = expected.getChannelData(channel);
          for (let i = 0; i < length; i++) {
            const error = a[i] - e[i];
            maxError = Math.max(maxError, Math.abs(error)); squaredError += error * error;
          }
        }
        let bestLag = 0, alignedRmsError = 0;
        if (maxError > 0.000001) {
          const a = actual.getChannelData(0), e = expected.getChannelData(0);
          let bestError = Infinity;
          // Discount fixed processor latency when diagnosing a fidelity failure.
          for (let lag = 0; lag < sampleRate / 4; lag++) {
            let sum = 0, count = 0;
            for (let i = sampleRate / 2 | 0; i < length - sampleRate / 4; i += 113) {
              sum += (a[i + lag] - e[i]) ** 2; count++;
            }
            if (sum / count < bestError) { bestError = sum / count; bestLag = lag; }
          }
          alignedRmsError = Math.sqrt(bestError);
        }
        return { sampleRate, channels, maxError, rmsError: Math.sqrt(squaredError / (length * channels)), bestLag, alignedRmsError };
      };
      let audio, destination, analyser;
      const contexts = [], outputs = [], streams = [];
      let decodedTracks = 0, playTappedAt = 0;
      window.timings = [];
      window.processorRegistrations = 0;
      const transport = new MultiTrackTransport({
        createDecodingContext: () => {
          const decoder = new OfflineAudioContext(1, 1, 44100);
          const decode = decoder.decodeAudioData.bind(decoder);
          decoder.decodeAudioData = bytes => { decodedTracks++; return decode(bytes); };
          return decoder;
        },
        createAudioContext: () => {
          if (!navigator.userActivation.isActive) throw new Error('context created outside user gesture');
          const context = new AudioContext();
          contexts.push(context);
          const addModule = context.audioWorklet.addModule.bind(context.audioWorklet);
          context.audioWorklet.addModule = (...args) => { window.processorRegistrations++; return addModule(...args); };
          const createDestination = context.createMediaStreamDestination.bind(context);
          context.createMediaStreamDestination = () => {
            destination = createDestination();
            streams.push(destination.stream);
            analyser = context.createAnalyser();
            context.createMediaStreamSource(destination.stream).connect(analyser);
            return destination;
          };
          return context;
        },
        createMediaElement: () => { audio = document.createElement('audio'); outputs.push(audio); return audio; },
        fetcher: () => { throw new Error('Offline audio must not fetch'); },
      });
      transport.subscribe(() => {
        if (transport.getSnapshot().status === 'playing' && playTappedAt) {
          window.timings.push(performance.now() - playTappedAt);
          playTappedAt = 0;
        }
      });
      // Local bytes enter the same decoder path as decrypted saved MP3 stems.
      await transport.load(${JSON.stringify(mp3Fixtures)}.map((base64, i) => ({
        id: i === 0 ? 'a' : 'b',
        encodedAudio: Uint8Array.from(atob(base64), char => char.charCodeAt(0)).buffer,
      })));
      document.querySelector('#play').onclick = () => { playTappedAt = performance.now(); void transport.play(); };
      document.querySelector('#pause').onclick = () => transport.pause();
      window.transport = transport;
      window.interrupt = () => audio.pause();
      window.hidePlayback = () => transport.handleLifecycleInterruption();
      window.resources = () => ({
        contexts: contexts.length, decodedTracks,
        closedContexts: contexts.filter(context => context.state === 'closed').length,
        releasedStreams: streams.filter(stream => stream.getTracks().every(track => track.readyState === 'ended')).length,
      });
      window.inspect = () => {
        const samples = new Float32Array(analyser.fftSize);
        analyser.getFloatTimeDomainData(samples);
        return { ...transport.getSnapshot(),
          rms: Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length),
          actualStream: audio?.srcObject === destination?.stream, paused: audio?.paused ?? true };
      };
      window.dispose = async () => {
        await transport.dispose();
        return { detached: outputs.every(output => output.srcObject === null),
          ended: streams.every(stream => stream.getTracks().every(track => track.readyState === 'ended')) };
      };
    `,
  },
  bundle: true, format: "esm", platform: "browser", write: false,
});
const processor = readFileSync(new URL(import.meta.resolve("@soundtouchjs/audio-worklet/processor")));
const html = `<!doctype html><meta charset="utf-8"><title>Mixer output regression</title>
  <button id="play">Play</button><button id="pause">Pause</button>
  <script type="module" src="/fixture.js"></script>`;
const server = createServer((request, response) => {
  if (request.url === "/fixture-sw.js") {
    response.setHeader("Content-Type", "text/javascript");
    response.end(`self.addEventListener('install', event => event.waitUntil(caches.open('mixer-fixture-code').then(cache => cache.add('/@soundtouchjs/audio-worklet/processor')).then(() => self.skipWaiting())));
      self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
      self.addEventListener('fetch', event => { if (new URL(event.request.url).pathname === '/@soundtouchjs/audio-worklet/processor') event.respondWith(caches.match(event.request)); });`);
    return;
  }
  // esbuild preserves the default loader's import.meta.url-relative URL.
  const isProcessor = request.url === "/@soundtouchjs/audio-worklet/processor";
  response.setHeader("Content-Type", request.url.endsWith(".js") || isProcessor ? "text/javascript" : "text/html");
  response.end(request.url === "/fixture.js" ? outputFiles[0].text : isProcessor ? processor : html);
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
try {
  const engine = process.argv.includes("--webkit") ? webkit : chromium;
  const browser = await engine.launch();
  try {
    // Exercise production Apple detection; Chromium still does not emulate iOS routing.
    const page = await browser.newPage({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1" });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    assert.equal(await page.evaluate(() => typeof AudioContext), "function",
      `${engine.name()} on ${process.platform} lacks AudioContext; use a supported WebKit host`);
    await page.waitForFunction(() => window.transport?.getSnapshot().status === "ready");
    for (const sampleRate of [44100, 48000]) {
      for (const channels of [1, 2]) {
        const fidelity = await page.evaluate(([rate, count]) => window.checkUnityFidelity(rate, count), [sampleRate, channels]);
        assert.ok(fidelity.maxError < 0.000001, `1x playback must preserve decoded PCM: ${JSON.stringify(fidelity)}`);
      }
    }
    assert.deepEqual(await page.evaluate(() => window.resources()), { contexts: 0, decodedTracks: 2, closedContexts: 0, releasedStreams: 0 });
    // Production precaches public processor code. This local-only fixture does too.
    await page.evaluate(async () => {
      await navigator.serviceWorker.register('/fixture-sw.js');
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) await new Promise(resolve => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
    });
    assert.equal(await page.evaluate(async () => {
      const url = new URL("/@soundtouchjs/audio-worklet/processor", location.href);
      // A network-isolated CI host may begin offline. Simulate only the
      // online lookup, then restore the browser before all playback tests.
      const current = Object.getOwnPropertyDescriptor(navigator, "onLine");
      Object.defineProperty(navigator, "onLine", { value: true, configurable: true });
      try {
        return (await window.pitchWorkletUrl(url)) === url;
      } finally {
        if (current) Object.defineProperty(navigator, "onLine", current);
        else delete navigator.onLine;
      }
    }), true, "online playback keeps the bundled URL");
    await page.context().setOffline(true);
    assert.deepEqual(await page.evaluate(async () => {
      const url = new URL("/@soundtouchjs/audio-worklet/processor", location.href);
      const cache = await caches.open("mixer-fixture-code");
      const original = await cache.match(url);
      const foreign = new URL("https://example.invalid/processor.js");
      const miss = new URL("/missing.js", location.href);
      const valid = await window.pitchWorkletUrl(url);
      let rejected = false;
      try {
        await cache.put(url, new Response("wrong bytes", { headers: { "content-type": "text/javascript" } }));
        await window.pitchWorkletUrl(url);
      } catch (error) {
        rejected = error.message === "unexpected_audio_processor";
      } finally {
        await cache.put(url, original);
      }
      return {
        offline: !navigator.onLine, verified: String(valid).startsWith("data:text/javascript"), rejected,
        foreign: await window.pitchWorkletUrl(foreign) === foreign, miss: await window.pitchWorkletUrl(miss) === miss,
      };
    }), { offline: true, verified: true, rejected: true, foreign: true, miss: true });
    await page.click("#play");
    await page.waitForFunction(() => window.inspect().rms > 0.01 && window.inspect().status === "playing");
    assert.equal(await page.evaluate(() => window.inspect().actualStream), true);
    assert.equal(await page.evaluate(() => window.processorRegistrations), 0, "iOS 1x Play must not load or register pitch DSP");
    await page.evaluate(() => { window.transport.setTrackMuted('a', true); window.transport.setTrackMuted('b', true); });
    await page.waitForFunction(() => window.inspect().rms < 0.0001);
    await page.evaluate(() => {
      window.transport.setTrackMuted('a', false);
      window.transport.seek(5);
      window.transport.setPlaybackRate(0.8);
      window.transport.setLoop({ enabled: true, startSeconds: 5, endSeconds: 7 });
    });
    await page.waitForFunction(() => window.inspect().rms > 0.01 && !window.inspect().paused);
    await page.click("#pause");
    assert.equal(await page.evaluate(() => window.inspect().paused), true);
    await page.click("#play");
    await page.waitForFunction(() => window.inspect().rms > 0.01 && window.inspect().status === "playing");
    await page.evaluate(() => window.interrupt());
    await page.waitForFunction(() => window.inspect().status === "paused");
    assert.equal(await page.evaluate(() => window.inspect().error), "audio_context");
    await page.click("#play");
    await page.waitForFunction(() => window.inspect().rms > 0.01 && window.inspect().status === "playing");
    assert.equal(await page.evaluate(() => window.inspect().error), null);
    assert.deepEqual(await page.evaluate(() => window.resources()), { contexts: 2, decodedTracks: 2, closedContexts: 1, releasedStreams: 1 });
    await page.evaluate(() => window.hidePlayback());
    await page.click("#play");
    await page.waitForFunction(() => window.inspect().rms > 0.01 && window.inspect().status === "playing");
    assert.deepEqual(await page.evaluate(() => window.resources()), { contexts: 3, decodedTracks: 2, closedContexts: 2, releasedStreams: 2 });
    assert.equal(await page.evaluate(() => window.processorRegistrations), 3, "one registration per changed-tempo context, none on ordinary pause/resume");
    console.log('Play-to-scheduled milliseconds:', await page.evaluate(() => window.timings));
    assert.deepEqual(await page.evaluate(() => window.dispose()), { detached: true, ended: true });
    assert.deepEqual(errors, []);
    console.log(`PASS ${engine.name()}: native 1x PCM fidelity (mono/stereo, 44.1/48 kHz), saved MP3 decoding + default SoundTouch loader + Apple detection -> media stream, offline mute, seek/rate/loop, pause/resume, interruption and cleanup`);
  } finally {
    await browser.close();
  }
} finally {
  server.close();
}
