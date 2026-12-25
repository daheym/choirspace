import assert from "node:assert/strict";
import { createServer } from "node:http";
import { build } from "esbuild";
import { chromium, webkit } from "@playwright/test";

// Local-only fixture: no app route, credentials, private score or SW changes.
const { outputFiles } = await build({
  stdin: {
    resolveDir: process.cwd(), loader: "js",
    contents: `
      import { TonePlayback } from './lib/practice/tone-playback';
      const timeline = { durationMs: 4000, tones: [
        { startMs: 0, endMs: 4000, midiNote: 69, velocity: 100 }
      ] };
      const outputs = [];
      let analyser;
      let input;
      let audio;
      window.result = { states: [], errors: [], ended: 0, startup: [], sampleVoices: 0 };
      const player = new TonePlayback({
        isAppleMobileDevice: () => true,
        createContext: () => {
          const context = new AudioContext();
          const createBufferSource = context.createBufferSource.bind(context);
          context.createBufferSource = () => { window.result.sampleVoices++; return createBufferSource(); };
          const resume = context.resume.bind(context);
          context.resume = () => resume().then(() => {
            window.result.startup.push('context:' + context.state);
          }, error => { window.result.startup.push(String(error)); throw error; });
          const createDestination = context.createMediaStreamDestination.bind(context);
          context.createMediaStreamDestination = () => {
            const destination = createDestination();
            outputs.push(destination.stream);
            // Measure the stream that is assigned to the audio element, not
            // the oscillator or compressor upstream of the routing change.
            analyser = context.createAnalyser();
            analyser.smoothingTimeConstant = 0;
            input = context.createMediaStreamSource(destination.stream);
            input.connect(analyser);
            return destination;
          };
          return context;
        },
        createMediaElement: () => {
          audio = document.createElement('audio');
          const play = audio.play.bind(audio);
          audio.play = () => play().then(() => {
            window.result.startup.push('media:playing');
          }, error => { window.result.startup.push(String(error)); throw error; });
          return audio;
        },
        onStateChange: state => {
          window.result.states.push(state);
          document.querySelector('output').textContent = state;
        },
        onError: error => window.result.errors.push(error),
        onEnded: () => {
          window.result.ended++;
          if (document.querySelector('#loop').checked) void player.play(timeline, 2, 12);
        },
      });
      document.querySelector('#play').onclick = () => void player.play(timeline, 1, 0);
      document.querySelector('#pause').onclick = () => player.pause();
      document.querySelector('#stop').onclick = () => player.stop();
      document.querySelector('#hide').onclick = () => player.handleLifecycleInterruption();
      document.querySelector('#volume').oninput = e => player.setVolume(Number(e.target.value));
      document.querySelector('#sound').onchange = e => player.setSound(e.target.value);
      window.inspectPlayback = () => {
        const samples = new Float32Array(analyser.fftSize);
        analyser.getFloatTimeDomainData(samples);
        const spectrum = new Float32Array(analyser.frequencyBinCount);
        analyser.getFloatFrequencyData(spectrum);
        const peak = frequency => {
          const bin = Math.round(frequency * analyser.fftSize / analyser.context.sampleRate);
          return Math.max(...spectrum.slice(bin - 1, bin + 2));
        };
        return {
          secondHarmonicDb: peak(880) - peak(440),
          thirdHarmonicDb: peak(1320) - peak(440),
          rms: Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length),
          position: player.positionMs, paused: audio.paused,
          actualStream: audio.srcObject === outputs.at(-1),
          streamCount: outputs.length,
          oldTracksEnded: outputs.slice(0, -1).every(stream => stream.getTracks().every(track => track.readyState === 'ended')),
        };
      };
      window.disposePlayback = () => {
        player.dispose();
        input?.disconnect();
        analyser?.disconnect();
        return { detached: audio.srcObject === null,
          ended: outputs.every(stream => stream.getTracks().every(track => track.readyState === 'ended')) };
      };
    `,
  },
  bundle: true, format: "esm", platform: "browser", write: false,
});
const html = `<!doctype html><meta charset="utf-8"><title>Tone output regression</title>
  <button id="play">Play</button><button id="pause">Pause</button>
  <button id="stop">Stop</button><button id="hide">Interrupt</button>
  <input id="volume" aria-label="Volume" type="range" min="0" max="1" step="0.1" value="0.5">
  <input id="loop" aria-label="Loop" type="checkbox"><output>stopped</output>
  <select id="sound" aria-label="Sound"><option value="warm">Warm</option><option value="organ">Organ</option><option value="piano">Piano</option></select>
  <script type="module" src="/fixture.js"></script>`;
const server = createServer((request, response) => {
  response.setHeader("Content-Type", request.url === "/fixture.js" ? "text/javascript" : "text/html");
  response.end(request.url === "/fixture.js" ? outputFiles[0].text : html);
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
try {
  // Explicit WebKit run: its Windows build currently lacks AudioContext.
  // Never report an unsupported engine as a passed audio test.
  for (const engine of process.argv.includes("--webkit") ? [webkit] : [chromium]) {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage();
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      await page.goto(`http://127.0.0.1:${server.address().port}`);
      assert.equal(await page.evaluate(() => typeof AudioContext), "function",
        `${engine.name()} on ${process.platform} has no AudioContext; run --webkit on a supported host (prefer macOS)`);
      await page.click("#play");
      await page.waitForFunction(() => window.result.states.at(-1) === "playing")
        .catch(async error => {
          console.error(engine.name(), await page.evaluate(() => window.result), errors);
          throw error;
        });
      await page.waitForFunction(() => window.inspectPlayback().rms > 0.005);
      assert.equal(await page.evaluate(() => window.inspectPlayback().actualStream), true);
      await page.waitForFunction(() => window.inspectPlayback().thirdHarmonicDb > -30);
      await page.selectOption("#sound", "organ");
      await page.waitForFunction(() => window.inspectPlayback().secondHarmonicDb > -15);
      await page.waitForFunction(() => window.inspectPlayback().thirdHarmonicDb < -40);
      await page.selectOption("#sound", "piano");
      await page.waitForFunction(() => window.result.sampleVoices > 0 && window.inspectPlayback().rms > 0.005);
      assert.equal(await page.evaluate(() => window.inspectPlayback().streamCount), 1,
        "oscillator and sampled sounds reuse the same media output");
      await page.locator("#volume").fill("0");
      await page.waitForFunction(() => window.inspectPlayback().rms < 0.0001);
      await page.locator("#volume").fill("1");
      await page.waitForFunction(() => window.inspectPlayback().rms > 0.01);
      await page.click("#pause");
      const paused = await page.evaluate(() => window.inspectPlayback());
      assert.equal(paused.paused, true);
      assert.ok(paused.position > 0);
      await page.click("#play");
      await page.waitForFunction(() => window.result.states.at(-1) === "playing");
      assert.equal(await page.evaluate(() => window.inspectPlayback().streamCount), 1);
      await page.click("#hide");
      assert.deepEqual(await page.evaluate(() => window.result.errors), ["interrupted"]);
      await page.click("#play");
      await page.waitForFunction(() => window.inspectPlayback().rms > 0.01);
      assert.equal(await page.evaluate(() => window.inspectPlayback().streamCount), 2);
      assert.equal(await page.evaluate(() => window.inspectPlayback().oldTracksEnded), true);
      assert.ok(await page.evaluate(() => window.result.sampleVoices >= 3));
      await page.check("#loop");
      await page.waitForFunction(() => window.result.ended >= 2);
      await page.waitForFunction(() => window.inspectPlayback().rms > 0.01);
      await page.click("#stop");
      assert.equal(await page.evaluate(() => window.inspectPlayback().position), 0);
      assert.equal(await page.evaluate(() => window.inspectPlayback().paused), true);
      assert.deepEqual(await page.evaluate(() => window.disposePlayback()), { detached: true, ended: true });
      assert.deepEqual(await page.evaluate(() => window.result.errors), ["interrupted"]);
      assert.deepEqual(errors, []);
      console.log(`PASS ${engine.name()}: warm/organ spectra and sampled piano, actual stream signal, mute/volume, pause/resume, lifecycle recovery, automatic repeat with changed pitch/tempo, cleanup`);
    } finally {
      await browser.close();
    }
  }
} finally {
  await new Promise(resolve => server.close(resolve));
}
