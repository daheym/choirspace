import { randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import { chromium, webkit } from "@playwright/test";

// Position the page independently of the score. WebKit can adjust the page
// by one pixel several frames after scrollIntoView, before the score moves.
async function positionScoreViewer(viewer) {
  await viewer.evaluate(async (element) => {
    await document.fonts.ready;
    element.scrollIntoView();
    let previous = window.scrollY;
    let stableFrames = 0;
    for (let frame = 0; frame < 60; frame += 1) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const current = window.scrollY;
      stableFrames = current === previous ? stableFrames + 1 : 0;
      if (stableFrames === 4) return;
      previous = current;
    }
    throw new Error("Page did not settle before testing the score viewport");
  });
}

async function jumpToBar(player, bar) {
  const loopButton = player.locator('[data-control="loop"]');
  const loopPanel = player.locator("[data-persistent-transport] section[id]");
  if (!await loopPanel.isVisible()) {
    await loopButton.click();
  }
  await loopPanel.waitFor({ state: "visible" });
  await loopPanel.locator('[role="group"] button').nth(1).click();
  await loopPanel.locator('input[type="number"]').nth(0).fill(String(bar));
  await loopPanel.locator('input[type="number"]').nth(1).fill(String(bar));
  await loopPanel.locator('[data-loop-action-row="bars"] button').first().click();
  assert.equal(await loopButton.getAttribute("aria-pressed"), "true");
  await loopPanel.locator('[data-clear-loop-variant]').click();
  await loopButton.click();
}

const port = Number(process.env.MUSICXML_BROWSER_PORT ?? 3201);
const baseUrl = process.env.MUSICXML_BROWSER_BASE_URL ?? `http://localhost:${port}`;
if (!["localhost", "127.0.0.1"].includes(new URL(baseUrl).hostname)) {
  throw new Error("Browser fixtures require a loopback application.");
}
const ownServer = !process.env.MUSICXML_BROWSER_BASE_URL;
const localDirectory = process.argv.find((arg) => arg.startsWith("--local-dir="))?.slice(12)
  ?? path.join(process.cwd(), "tests", "fixtures", "musicxml-exporters");
const appleOutput = process.argv.includes("--apple-output");
await import("./build-musicxml-workers.mjs");
const server = ownServer
  ? spawn(
      process.execPath,
      [path.join(process.cwd(), "node_modules", "next", "dist", "bin", "next"), "dev", "--hostname", "127.0.0.1", "-p", String(port)],
      {
        cwd: process.cwd(),
        env: {
          ...process.env,
          NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_" + randomBytes(24).toString("hex"),
          NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:1",
          SUPABASE_URL: "http://127.0.0.1:1",
          EXPECTED_SUPABASE_PROJECT_REF: "local",
          NEXT_PUBLIC_SITE_URL: baseUrl,
          SUPABASE_SERVICE_ROLE_KEY: "sb_secret_" + randomBytes(24).toString("hex"),
          CALENDAR_SUBSCRIPTION_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
        },
        stdio: "inherit",
      },
    )
  : null;

try {
  if (server) await waitForServer(baseUrl, server);
  const engines = process.argv.includes("--chromium-only")
    ? [chromium]
    : process.argv.includes("--webkit-only")
      ? [webkit]
      : [chromium, webkit];

  for (const engine of engines) {
    const browser = await engine.launch(
      engine === chromium && process.argv.includes("--chrome") ? { channel: "chrome" } : {},
    );
    try {
      const context = await browser.newContext(appleOutput ? {
        userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15",
      } : {});
      await context.addInitScript(() => {
        const OriginalWorker = window.Worker;
        window.__musicxmlWorkerCount = 0;
        window.Worker = class extends OriginalWorker {
          constructor(url, options) {
            super(url, options);
            if (String(url).includes("musicxml-compiler-worker")) window.__musicxmlWorkerCount += 1;
          }
        };
      });
      await context.addInitScript(() => {
        if (typeof AudioContext !== "function") return;
        const Original = window.AudioContext;
        window.__xmlAudio = [];
        window.AudioContext = class extends Original {
          constructor(...args) {
            super(...args);
            const entry = { context: this, analyser: null, streams: [], frequencies: [], waves: [], samples: [] };
            window.__xmlAudio.push(entry);
            const createOscillator = this.createOscillator.bind(this);
            this.createOscillator = () => {
              const oscillator = createOscillator();
              const start = oscillator.start.bind(oscillator);
              oscillator.start = (...args) => {
                entry.frequencies.push(oscillator.frequency.value);
                entry.waves.push(oscillator.type);
                return start(...args);
              };
              return oscillator;
            };
            const createBufferSource = this.createBufferSource.bind(this);
            this.createBufferSource = () => {
              const source = createBufferSource();
              const start = source.start.bind(source);
              source.start = (...args) => {
                entry.samples.push(source.playbackRate.value);
                return start(...args);
              };
              return source;
            };
            const resume = this.resume.bind(this);
            this.resume = () => {
              if (window.__xmlFailNextResume) {
                window.__xmlFailNextResume = false;
                return Promise.reject(new Error("Test audio startup rejection"));
              }
              return resume();
            };
            const createCompressor = this.createDynamicsCompressor.bind(this);
            this.createDynamicsCompressor = () => {
              const compressor = createCompressor();
              entry.analyser = this.createAnalyser();
              compressor.connect(entry.analyser);
              return compressor;
            };
            const createStream = this.createMediaStreamDestination.bind(this);
            this.createMediaStreamDestination = () => {
              const destination = createStream();
              entry.streams.push(destination.stream);
              // On Apple output, measure the stream actually assigned to audio.
              entry.analyser = this.createAnalyser();
              this.createMediaStreamSource(destination.stream).connect(entry.analyser);
              return destination;
            };
          }
        };
        window.xmlOutputRms = () => {
          const entry = window.__xmlAudio.at(-1);
          if (!entry?.analyser || entry.context.state !== "running") return 0;
          const data = new Float32Array(entry.analyser.fftSize);
          entry.analyser.getFloatTimeDomainData(data);
          return Math.sqrt(data.reduce((sum, value) => sum + value * value, 0) / data.length);
        };
      });
      const page = await context.newPage();
      const pageErrors = [];
      const consoleErrors = [];
      const protectedRequests = [];
      page.on("pageerror", (error) => pageErrors.push(error.message));
      page.on("console", (message) => {
        if (message.type() === "error") consoleErrors.push(message.text());
      });
      page.on("request", (request) => {
        if (/\/storage\/v1\/|\/offline-assets\//u.test(request.url())) {
          protectedRequests.push(request.url());
        }
      });

      await page.goto(`${baseUrl}/dev/musicxml-playback-spike`, {
        waitUntil: "domcontentloaded",
      });
      const fixtureSelect = page.getByTestId("musicxml-fixture-select");
      await page.getByTestId("musicxml-practice-player").waitFor({ timeout: 30_000 });
      const rows = [];
      for (const fixture of ["sibelius", "dorico", "musescore", "finale"]) {
        await fixtureSelect.selectOption(fixture);
        const player = page.locator(
          `[data-testid="musicxml-practice-player"][data-source-file-id="fixture-${fixture}"]`,
        );
        await player.waitFor({ timeout: 30_000 });
        await player.locator('[data-playback-status="ready"]').waitFor({ timeout: 30_000 });
        const viewer = player.locator('[data-musicxml-render-status="ready"]');
        await viewer.waitFor({ timeout: 30_000 });
        await player.locator("svg").first().waitFor({ timeout: 30_000 });
        await player.locator('[data-control="mixer-toggle"]').click();
        await player.locator("[data-mixer-panel]").waitFor();
        const audioContext = await page.evaluate(() => typeof AudioContext);
        rows.push({
          audioContext,
          fixture,
          firstRenderMs: Number(await viewer.getAttribute("data-osmd-first-render-ms")),
          osmdSvg: await player.locator("svg").count(),
          partCards: await player.locator("[data-part-id]").count(),
        });
      }

      await fixtureSelect.selectOption("sibelius");
      const shortPlayer = page.locator(
        '[data-testid="musicxml-practice-player"][data-source-file-id="fixture-sibelius"]',
      );
      const shortViewer = shortPlayer.locator('[data-musicxml-render-status="ready"]');
      await shortViewer.waitFor();
      await shortViewer.locator('[data-score-viewport] svg').first().waitFor();
      assert.equal(await shortViewer.getAttribute("data-score-layout"), "natural",
        "short rendered scores keep their natural height");
      const shortGeometry = await shortViewer.locator("[data-score-viewport]").evaluate((element) => ({
        clientHeight: element.clientHeight,
        scrollHeight: element.scrollHeight,
      }));
      assert.ok(shortGeometry.clientHeight >= shortGeometry.scrollHeight - 1,
        "short scores do not receive an unnecessary fixed-height viewport");

      await fixtureSelect.selectOption("dorico");
      const longPlayer = page.locator(
        '[data-testid="musicxml-practice-player"][data-source-file-id="fixture-dorico"]',
      );
      const longViewer = longPlayer.locator('[data-musicxml-render-status="ready"]');
      await longViewer.waitFor();
      await longViewer.locator('[data-score-viewport] svg').first().waitFor();
      await positionScoreViewer(longViewer);
      assert.equal(await longViewer.getAttribute("data-score-layout"), "bounded",
        "long rendered scores use the bounded viewport");
      const longViewport = longViewer.locator("[data-score-viewport]");
      const pageScrollBefore = await page.evaluate(() => window.scrollY);
      const transportBefore = await longPlayer.locator("[data-persistent-transport]").boundingBox();
      const longGeometry = await longViewport.evaluate(async (element) => {
        element.scrollTop = element.scrollHeight;
        const pagePositions = [window.scrollY];
        for (let frame = 0; frame < 4; frame += 1) {
          await new Promise((resolve) => requestAnimationFrame(resolve));
          pagePositions.push(window.scrollY);
        }
        return {
          pagePositions,
          clientHeight: element.clientHeight,
          scrollHeight: element.scrollHeight,
          scrollTop: element.scrollTop,
        };
      });
      const transportAfter = await longPlayer.locator("[data-persistent-transport]").boundingBox();
      assert.ok(longGeometry.scrollHeight > longGeometry.clientHeight && longGeometry.scrollTop > 0,
        "long score owns vertical scrolling");
      for (const position of longGeometry.pagePositions) {
        assert.equal(position, pageScrollBefore, "the page stays fixed throughout manual score scrolling");
      }
      assert.equal(await page.evaluate(() => window.scrollY), pageScrollBefore,
        "manual score scrolling does not move the application page");
      assert.ok(transportBefore && transportAfter && Math.abs(transportBefore.y - transportAfter.y) < 1,
        "score scrolling leaves the transport in place");
      assert.equal(
        await longPlayer.locator('[data-persistent-transport] [data-control="sound"]').count(),
        1,
        "sound and transport share one consolidated control surface",
      );
      assert.equal(await longViewer.locator('[data-control="score-follow"]').count(), 0,
        "note following is always on without a scrolling toggle");
      await page.setViewportSize({ width: 360, height: 720 });
      await longViewer.locator('[data-score-viewport] svg').first().waitFor();
      await positionScoreViewer(longViewer);
      assert.equal(await longViewer.getAttribute("data-score-layout"), "bounded",
        "narrow long scores retain the bounded viewport");
      const narrowPageOverflow = await page.evaluate(() =>
        document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      assert.ok(narrowPageOverflow <= 1, "narrow score layout has no page-level horizontal overflow");
      assert.equal(await longPlayer.locator('[data-control="play"]').isVisible(), true,
        "primary transport remains visible beside a narrow bounded score");
      await page.setViewportSize({ width: 1280, height: 720 });
      await longViewer.locator('[data-score-viewport] svg').first().waitFor();

      const player = page.getByTestId("musicxml-practice-player");
      const audioContext = await page.evaluate(() => typeof AudioContext);
      if (audioContext === "function") {
        const playControl = player.locator('[data-control="play"]');
        const cursor = player.locator('img[id^="cursorImg"]').first();
        await expectHidden(cursor, "cursor stays hidden before playback starts");
        await playControl.click();
        await player.locator('[data-control="play"][data-playing="true"]').waitFor();
        await cursor.waitFor({ state: "visible" });
        const playingCursorId = await cursor.getAttribute("id");
        assert.ok(playingCursorId, "OSMD 2.2.0 creates an instance-scoped cursor id");
        const scoreTempo = player.locator('[data-control="score-tempo"]');
        const baseTempo = Number(await scoreTempo.getAttribute("data-base-bpm"));
        await player.locator('[data-control="tempo"]').fill(String(Math.round(baseTempo * 0.75)));
        await player.locator('[data-control="volume"]').fill("35");
        await player.locator('[data-control="mixer-toggle"]').click();
        await player.locator("[data-mixer-panel]").waitFor();
        await player.locator('[data-control="part-mute"]').first().click();
        await player.locator("details summary").click();
        assert.equal(await player.locator("details input[type=range]").count(), 0,
          "Playback help contains guidance without a timeline");
        const measures = Number(await player.locator("[data-score-measures]").getAttribute("data-score-measures"));
        await jumpToBar(player, Math.max(1, Math.floor(measures * 0.8)));
        await page.waitForFunction(
          () => document.querySelector('[data-testid="musicxml-practice-player"] [data-score-viewport]')?.scrollTop > 0,
          undefined,
          { timeout: 3_000 },
        );
        assert.ok(await player.locator("[data-score-viewport]").evaluate((element) => element.scrollTop) > 0,
          "playback scrolls the bounded score viewport");
        assert.equal(await player.locator("[data-persistent-transport]").count(), 1,
          "the generated-playback transport remains mounted while the score follows");
        const forwardCursor = await cursor.evaluate((element) => ({
          left: element.style.left,
          top: element.style.top,
        }));
        // The page can leave the score entirely while the inner viewport
        // continues following playback, including later systems/pages.
        await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
        await page.mouse.move(2, 100);
        await page.mouse.wheel(0, -100_000);
        await page.waitForFunction(() => window.scrollY === 0);
        const viewport = player.locator("[data-score-viewport]");
        await viewport.evaluate((element) => { element.scrollTop = 0; });
        const movingCursor = await cursor.getAttribute("style");
        await page.waitForFunction(() =>
          document.querySelector('[data-score-viewport]')?.scrollTop > 0,
        );
        await page.waitForTimeout(1_800);
        assert.equal(await page.evaluate(() => window.scrollY), 0,
          "playback never pulls the page back to the off-screen notes");
        assert.notEqual(await cursor.getAttribute("style"), movingCursor,
          "the playback marker continues while the page is elsewhere");
        assert.equal(await playControl.getAttribute("data-playing"), "true");
        const followed = await viewport.evaluate((element) => {
          const note = element.querySelector('img[id^="cursorImg"]').getBoundingClientRect();
          const bounds = element.getBoundingClientRect();
          return note.top >= bounds.top && note.bottom <= bounds.bottom;
        });
        assert.ok(followed, "the current system stays inside the score viewport while off-screen");
        await jumpToBar(player, Math.max(1, Math.floor(measures * 0.1)));
        const backwardCursor = await cursor.evaluate((element) => ({
          left: element.style.left,
          top: element.style.top,
        }));
        assert.notDeepEqual(backwardCursor, forwardCursor, "indexed forward/backward seek repositions the native cursor");
        await playControl.click();
        await player.locator('[data-control="play"][data-playing="false"]').waitFor();
        const pausedCursor = await cursor.getAttribute("style");
        await page.waitForTimeout(150);
        assert.equal(await cursor.getAttribute("style"), pausedCursor, "pause freezes the visible cursor");
        assert.equal(await cursor.isVisible(), true, "pause keeps the cursor visible");
        await player.locator('[data-control="loop"]').click();
        await player.locator('[data-persistent-transport] section[id] [role="group"] button').first().click();
        await playControl.click();
        await player.locator('[data-loop-action-row="quick"] button').nth(0).click();
        await page.waitForTimeout(1_200);
        await player.locator('[data-loop-action-row="quick"] button').nth(1).click();
        await playControl.click();
        await context.setOffline(true);
        await playControl.click();
        await player.locator('[data-control="play"][data-playing="true"]').waitFor();
        await cursor.waitFor({ state: "visible" });
        await context.setOffline(false);
        await player.locator('[data-control="stop"]').click();
        await expectHidden(cursor, "stop hides the cursor");

        await fixtureSelect.selectOption("sibelius");
        await page.locator(`[id="${playingCursorId}"]`).waitFor({ state: "detached" });
      }

      const localFixturePath = path.join(
        process.cwd(),
        "tests",
        "fixtures",
        "musicxml-exporters",
        "musescore-ties.musicxml",
      );
      await page.getByTestId("musicxml-local-file-input").setInputFiles(localFixturePath);
      const localPlayer = page.locator(
        '[data-testid="musicxml-practice-player"][data-source-file-id^="local-"]',
      );
      await localPlayer.waitFor({ timeout: 30_000 });
      await localPlayer.locator('[data-playback-status="ready"]').waitFor({ timeout: 30_000 });
      await localPlayer.locator('[data-musicxml-render-status="ready"]').waitFor({ timeout: 30_000 });
      await localPlayer.locator('[data-control="mixer-toggle"]').click();
      await localPlayer.locator("[data-mixer-panel]").waitFor();
      assert.ok(await localPlayer.locator("[data-part-id]").count() > 0);
      if (audioContext === "function") {
        const localCursor = localPlayer.locator('img[id^="cursorImg"]').first();
        await localPlayer.locator('[data-control="play"]').click();
        await localPlayer.locator('[data-control="play"][data-playing="true"]').waitFor();
        await localCursor.waitFor({ state: "visible" });
        const cursorIds = await page.locator('img[id^="cursorImg"]').evaluateAll((nodes) =>
          nodes.map((node) => node.id),
        );
        assert.equal(new Set(cursorIds).size, cursorIds.length, "multiple OSMD instances keep unique cursor elements");
        await localPlayer.locator('[data-control="stop"]').click();
      }

      for (const filename of [
        "five-lines.musicxml",
        "short-arcs.musicxml",
        "turning-steps.musicxml",
      ]) {
        await page.getByTestId("musicxml-local-file-input")
          .setInputFiles(path.join(localDirectory, filename));
        const scorePlayer = page.locator('[data-testid="musicxml-practice-player"]')
          .filter({ has: page.getByRole("heading", { name: filename, exact: true }) });
        await scorePlayer.locator('[data-musicxml-render-status="ready"]').waitFor();
        await scorePlayer.locator('[data-playback-status="ready"]').waitFor();
        assert.ok(await scorePlayer.locator('[role="region"] svg').count() > 0);
        const startingTempo = {
          "five-lines.musicxml": 180,
          "short-arcs.musicxml": 120,
          "turning-steps.musicxml": 112,
        }[filename];
        const tempoDisplay = scorePlayer.locator('[data-control="score-tempo"]');
        assert.ok(Math.abs(Number(await tempoDisplay.getAttribute("data-bpm")) - startingTempo) < 0.01,
          `${filename}: UI starts at imported tempo (quarter notes/minute)`);
        if (audioContext !== "function") continue;
        await scorePlayer.locator("details summary").click();
        const play = scorePlayer.locator('[data-control="play"]');
        await page.evaluate(() => { window.__xmlFailNextResume = true; });
        await play.click();
        await scorePlayer.getByRole("alert").waitFor();
        assert.equal(await play.isEnabled(), true, "startup rejection leaves Play retryable");
        await play.click();
        await page.waitForFunction(() => window.xmlOutputRms() > 0.005);
        const rms = await page.evaluate(() => window.xmlOutputRms());
        const frequencies = await page.evaluate(() => window.__xmlAudio.at(-1).frequencies);
        assert.ok(frequencies.length > 0 && frequencies.every((frequency) => frequency > 50),
          `${filename}: real score pitches, not MIDI-0 sub-bass (${frequencies.join(", ")})`);
        if (filename === "short-arcs.musicxml") {
          assert.ok(frequencies.some((frequency) => Math.abs(frequency - 329.6276) < 0.01),
            "Short Arcs opening E4 reaches the oscillator at 329.63 Hz");
        }
        for (const sound of ["organ", "piano", "warm"]) {
          await scorePlayer.locator('[data-control="sound"]').selectOption(sound);
          await scorePlayer.locator('[data-control="stop"]').click();
          await play.click();
          await page.waitForFunction(() => window.xmlOutputRms() > 0.001);
          const voices = await page.evaluate(() => {
            const entry = window.__xmlAudio.at(-1);
            return { waves: entry.waves, samples: entry.samples };
          });
          if (sound === "piano") assert.ok(voices.samples.length > 0, "piano schedules PCM samples");
          else assert.equal(voices.waves.at(-1), sound === "organ" ? "custom" : "triangle");
          assert.equal(await play.getAttribute("data-playing"), "true", "sound changes keep playback running");
        }
        await play.click();
        await page.waitForFunction(() => window.xmlOutputRms() < 0.0001);
        await play.click();
        await page.waitForFunction(() => window.xmlOutputRms() > 0.005);
        await scorePlayer.locator('[data-control="tempo"]').fill(String(Math.round(startingTempo * 0.75)));
        await page.waitForFunction((bpm) => Math.abs(Number(document.querySelector('[data-control="score-tempo"]').dataset.bpm) - bpm) < 0.01,
          Math.round(startingTempo * 0.75));
        await scorePlayer.locator('[data-control="volume"]').fill("60");
        assert.equal(await scorePlayer.locator('[data-control="volume"]').inputValue(), "60");
        await jumpToBar(scorePlayer, 3);
        await page.waitForFunction(() => window.xmlOutputRms() > 0.005);
        // A suspended device/context must pause, expose a retry and rebuild
        // the audio graph on the next gesture (also applicable to Chrome).
        await page.evaluate(() => window.__xmlAudio.at(-1).context.suspend());
        await scorePlayer.getByRole("alert").waitFor();
        assert.equal(await play.getAttribute("data-playing"), "false");
        await play.click();
        await page.waitForFunction(() => window.xmlOutputRms() > 0.005);
        assert.equal(await scorePlayer.getByRole("alert").count(), 0);
        const streams = await page.evaluate(() => window.__xmlAudio.at(-1).streams.length);
        assert.equal(streams, appleOutput ? 1 : 0);
        rows.push({ fixture: filename, playback: "3 sounds + tempo + volume + recovery", startingTempo, rms, streams });
        await play.click();
      }

      assert.deepEqual(pageErrors, [], `${engine.name()} page errors`);
      assert.deepEqual(consoleErrors, [], `${engine.name()} console errors`);
      assert.deepEqual(protectedRequests, [], `${engine.name()} protected-origin requests`);
      assert.ok(await page.evaluate(() => window.__musicxmlWorkerCount > 0), "playback compiles in a Web Worker");
      assert.ok(rows.filter((row) => row.osmdSvg !== undefined).every((row) => row.osmdSvg > 0 && row.partCards > 0));
      console.table(rows);
      console.log(
        audioContext === "function"
          ? `PASS ${engine.name()}: exporter and local-file scores render and compile; gesture playback, independent page/score scrolling, seek, tempo, volume, mute, loop, offline controls and cleanup navigation exercised`
          : `PARTIAL ${engine.name()}: exporter and local-file scores render and compile; this Playwright build exposes no AudioContext, so audio startup/playback remains real-Safari QA`,
      );
      const workersBeforeHostile = await page.evaluate(() => window.__musicxmlWorkerCount);
      await page.getByTestId("musicxml-local-file-input").setInputFiles({
        name: "oversized.musicxml", mimeType: "application/xml", buffer: Buffer.alloc(2 * 1024 * 1024 + 1, 32),
      });
      await page.locator('[data-playback-status="error"]').waitFor({ timeout: 10_000 });
      assert.equal(await page.evaluate(() => window.__musicxmlWorkerCount), workersBeforeHostile, "oversized source is rejected before creating a worker");
      console.log(`PASS ${engine.name()}: oversized member source rejected before compilation`);
      await page.goto("about:blank");
      await context.close();
    } finally {
      await browser.close();
    }
  }
} finally {
  if (server) {
    server.kill("SIGTERM");
    await Promise.race([
      new Promise((resolve) => server.once("exit", resolve)),
      new Promise((resolve) => setTimeout(resolve, 5_000)),
    ]);
  }
}

async function waitForServer(url, processHandle) {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (processHandle.exitCode !== null) {
      throw new Error(`musicxml_browser_server_exited:${processHandle.exitCode}`);
    }
    try {
      const response = await fetch(`${url}/dev/musicxml-playback-spike`, {
        redirect: "manual",
      });
      if (response.status < 500) return;
    } catch {
      // Development server is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("musicxml_browser_server_timeout");
}

async function expectHidden(locator, message) {
  await locator.waitFor({ state: "attached" });
  assert.equal(await locator.isVisible(), false, message);
}
