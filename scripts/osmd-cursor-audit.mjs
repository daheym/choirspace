import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
import { build } from "esbuild";
import { chromium } from "@playwright/test";
import * as alphaTab from "../public/alphatab/alphaTab.core.mjs";

const require = createRequire(import.meta.url);
const JSZip = createRequire(require.resolve("opensheetmusicdisplay"))("jszip");

// CLI-only laboratory: no Next route, member imports, remote runtime resources,
// storage/auth requests, service-worker changes, or committed binary output.
const output = path.resolve("out/osmd-audit");
await mkdir(output, { recursive: true });
const installedBundle = path.resolve(
  "node_modules/opensheetmusicdisplay/build/opensheetmusicdisplay.min.js",
);
const candidate = process.argv.find((item) => item.startsWith("--candidate="))?.slice(12)
  ?? installedBundle;
const baseline = process.argv.find((item) => item.startsWith("--baseline="))?.slice(11);
const renderTargets = baseline
  ? [["current", path.resolve(baseline)], ["candidate", path.resolve(candidate)]]
  : [["candidate", path.resolve(candidate)]];
const modules = await build({
  bundle: true, format: "esm", platform: "node", write: false, outdir: "out",
  entryPoints: ["lib/musicxml-playback/compiler.ts", "lib/musicxml-playback-spike/fixtures.ts"],
});
const load = async (name) => import(`data:text/javascript;base64,${Buffer.from(
  modules.outputFiles.find((file) => file.path.endsWith(`/${name}.js`) || file.path.endsWith(`\\${name}.js`)).text,
).toString("base64")}`);
const { compileMusicXmlWithAlphaTab } = await load("compiler");
const { musicXmlSpikeFixtures } = await load("fixtures");
const browserModule = await build({
  stdin: { contents: 'export { OsmdCursorSynchronizer } from "./lib/musicxml-playback/cursor-synchronizer"; export { MusicXmlTransport } from "./lib/musicxml-playback/transport";', resolveDir: process.cwd() },
  bundle: true, format: "iife", globalName: "CursorAudit", platform: "browser", write: false,
});
const fixtures = musicXmlSpikeFixtures.map((fixture) => ({ id: fixture.id, source: fixture.source }));
const simple = fixtures.find((fixture) => fixture.id === "a");
fixtures.push({ id: "simple-repeat", source: fixtures.find((fixture) => fixture.id === "c").source.replace(/<ending\b[^>]*\/>/gu, "") });
fixtures.push({ id: "long-lyrics", source: simple.source.replace(/<part(?=\s|>)([^>]*)>([\s\S]*?)<\/part>/gu, (_, attrs, body) => {
  const measures = [...body.matchAll(/<measure\b[^>]*>([\s\S]*?)<\/measure>/gu)].map((match) => match[1]);
  return `<part${attrs}>${Array.from({ length: 120 }, (_, index) => `<measure number="${index + 1}">${measures[index % measures.length].replace(/<\/note>/gu, '<lyric><syllabic>single</syllabic><text>Sing</text></lyric></note>')}</measure>`).join("")}</part>`;
}) });
for (const file of ["sibelius-grand-staff.xml", "dorico-beams.xml", "musescore-ties.musicxml", "finale-four-voices.xml"]) {
  fixtures.push({ id: file.split("-")[0], source: await readFile(path.join("tests/fixtures/musicxml-exporters", file), "utf8") });
}
for (const fixture of fixtures) {
  fixture.score = compileMusicXmlWithAlphaTab(fixture.source, alphaTab, {
    sourceFileId: fixture.id, sourceRevision: "cursor-audit", sourceFileName: `${fixture.id}.musicxml`,
  }).score;
  await writeFile(path.join(output, `${fixture.id}.musicxml`), fixture.source);
}
const zip = new JSZip();
zip.file("META-INF/container.xml", '<container><rootfiles><rootfile full-path="score.xml" media-type="application/vnd.recordare.musicxml+xml"/></rootfiles></container>');
zip.file("score.xml", simple.source);
const mxl = await zip.generateAsync({ type: "base64" });
const results = { versions: [], rendering: [], cursor: [], scrolling: [], pagination: [], viewerOptions: [], offline: null, lazy: null };
const browser = await chromium.launch();
try {
  for (const [label, bundle] of renderTargets) {
    const context = await browser.newContext({ viewport: { width: 1000, height: 800 }, reducedMotion: "reduce" });
    const requests = [];
    context.on("request", (request) => requests.push(request.url()));
    await context.setOffline(true);
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.setContent('<html><head><style>body{margin:0}img{max-width:100%;height:auto}#score{width:960px;background:#e0e1dd;color:#0d1b2a;overflow-x:auto;position:relative}</style></head><body><div id="score"></div></body></html>');
    await page.addScriptTag({ path: bundle });
    await page.addScriptTag({ content: browserModule.outputFiles[0].text });
    const version = await page.evaluate(() => new window.opensheetmusicdisplay.OpenSheetMusicDisplay(document.createElement("div")).Version);
    results.versions.push({ label, version, bundleBytes: (await readFile(bundle)).length });
    for (const fixture of fixtures) {
      for (const width of [960, 360]) {
        await page.setViewportSize({ width: width + 40, height: 800 });
        const metrics = await page.evaluate(async ({ source, width }) => {
          const target = document.getElementById("score");
          target.innerHTML = "";
          target.style.width = `${width}px`;
          const osmd = new window.opensheetmusicdisplay.OpenSheetMusicDisplay(target, {
            backend: "svg", autoResize: false, drawTitle: true, drawMeasureNumbersOnlyAtSystemStart: true,
            defaultFontFamily: 'Georgia, "Times New Roman", Times, serif', followCursor: false,
            cursorsOptions: [{ type: 1, color: "#0f766e", alpha: 0.35, follow: true }],
          });
          const started = performance.now();
          await osmd.load(new Blob([source], { type: "application/vnd.recordare.musicxml+xml" }));
          const loaded = performance.now();
          osmd.Zoom = 0.75;
          osmd.render();
          const rendered = performance.now();
          window.auditOsmd = osmd;
          const svg = [...target.querySelectorAll("svg")].map((node) => node.outerHTML).join("");
          const systems = osmd.GraphicSheet.MusicPages.flatMap((item) => item.MusicSystems);
          return {
            loadMs: loaded - started, renderMs: rendered - loaded, totalMs: rendered - started,
            nodes: target.querySelectorAll("svg *").length, svgBytes: new TextEncoder().encode(svg).length,
            pages: osmd.GraphicSheet.MusicPages.length, systems: systems.length, height: target.offsetHeight,
            systemMeasures: systems.map((system) => system.StaffLines[0].Measures.map((measure) => (measure.ParentSourceMeasure ?? measure.parentSourceMeasure)?.MeasureNumberXML ?? null)),
            systemY: systems.map((system) => system.PositionAndShape.AbsolutePosition.y),
            staffY: systems.map((system) => system.StaffLines.map((staff) => staff.PositionAndShape.RelativePosition.y)),
            measureWidths: systems.map((system) => system.StaffLines[0].Measures.filter((measure) => measure.parentSourceMeasure).map((measure) => measure.PositionAndShape.Size.width)),
            invalidPaths: [...target.querySelectorAll("path")].filter((node) => /NaN|Infinity/u.test(node.getAttribute("d") ?? "")).length,
            svg,
          };
        }, { source: fixture.source, width });
        assert.ok(metrics.nodes > 0, `${label}/${fixture.id}/${width} SVG rendered`);
        assert.equal(metrics.invalidPaths, 0, `${label}/${fixture.id}/${width} finite paths`);
        const svg = metrics.svg;
        delete metrics.svg;
        metrics.svgHash = createHash("sha256").update(svg.replace(/id="[^"]*"/gu, 'id=""')).digest("hex");
        results.rendering.push({ label, fixture: fixture.id, width, ...metrics });
        await writeFile(path.join(output, `${label}-${fixture.id}-${width}.svg`), svg);
        await page.screenshot({ path: path.join(output, `${label}-${fixture.id}-${width}.png`), fullPage: false });
        const rerender = await page.evaluate(async () => {
          const osmd = window.auditOsmd;
          const target = document.getElementById("score");
          const stableSvg = () => [...target.querySelectorAll("svg")].map((node) => node.outerHTML).join("").replace(/id="[^"]*"/gu, 'id=""');
          const first = stableSvg();
          const timings = [];
          for (let count = 0; count < 3; count++) {
            const start = performance.now();
            osmd.render();
            timings.push(performance.now() - start);
          }
          const start = performance.now();
          osmd.cursor.show();
          const firstShowMs = performance.now() - start;
          await osmd.cursor.cursorElement.decode();
          const decodedCursorHeight = osmd.cursor.cursorElement.getBoundingClientRect().height;
          osmd.cursor.hide();
          return { repeatedRenderMs: timings, repeatedSvgStable: stableSvg() === first, firstShowMs, decodedCursorHeight };
        });
        Object.assign(results.rendering.at(-1), rerender);
        if (label === "candidate") assert.ok(rerender.decodedCursorHeight > 10, "native cursor height after image decode with Tailwind CSS");
        await page.screenshot({ path: path.join(output, `rerender-${label}-${fixture.id}-${width}.png`) });
        if (width === 960) {
          const semantics = await page.evaluate(() => {
            const osmd = window.auditOsmd;
            osmd.cursor.reset();
            const trace = [];
            let steps = 0;
            while (!osmd.cursor.Iterator.EndReached && steps++ < 5000) {
              const iterator = osmd.cursor.Iterator;
              const prior = trace.at(-1);
              if (!prior || prior.index !== iterator.CurrentMeasureIndex) trace.push({
                index: iterator.CurrentMeasureIndex, source: iterator.CurrentSourceTimestamp.RealValue,
                enrolled: iterator.CurrentEnrolledTimestamp.RealValue,
              });
              iterator.moveToNextVisibleVoiceEntry(false);
            }
            osmd.cursor.reset();
            const clone = osmd.cursor.Iterator.clone();
            const entries = clone.CurrentVoiceEntries.map((entry) => entry.Timestamp.RealValue);
            osmd.cursor.Iterator.moveToNextVisibleVoiceEntry(false);
            return { trace, cloneIndependent: JSON.stringify(entries) === JSON.stringify(clone.CurrentVoiceEntries.map((entry) => entry.Timestamp.RealValue)) };
          });
          results.cursor.push({ label, fixture: fixture.id, native: semantics });
          if (["c", "simple-repeat"].includes(fixture.id)) {
            assert.deepEqual(semantics.trace.map((item) => item.index), fixture.score.measureOccurrences.map((item) => item.sourceMeasureIndex), `${label}/${fixture.id}: native repeat/ending order`);
          }
          assert.equal(semantics.cloneIndependent, label === "candidate", `${label}: observed clone independence regression/fix`);
          if (label === "candidate") {
            const indexed = await page.evaluate(({ score }) => {
              const osmd = window.auditOsmd;
              const start = performance.now();
              const sync = new window.CursorAudit.OsmdCursorSynchronizer(osmd, score);
              const indexMs = performance.now() - start;
              window.auditSync = sync;
              const positions = [];
              for (const occurrence of score.measureOccurrences) {
                sync.update(occurrence.startScoreTime);
                positions.push({ expected: occurrence.sourceMeasureIndex, actual: osmd.cursor.Iterator.CurrentMeasureIndex });
              }
              const timings = [];
              for (let cycle = 0; cycle < 3; cycle++) for (const occurrence of score.measureOccurrences) {
                const start = performance.now();
                sync.update(occurrence.startScoreTime);
                timings.push(performance.now() - start);
              }
              const nodes = document.getElementById("score").querySelectorAll("*").length;
              for (let count = 0; count < 1000; count++) sync.update(0);
              return { entryCount: sync.entryCount, indexMs, positions, maxUpdateMs: Math.max(...timings), meanUpdateMs: timings.reduce((sum, item) => sum + item, 0) / timings.length, boundedDom: nodes === document.getElementById("score").querySelectorAll("*").length,
                cursorHeight: osmd.cursor.cursorElement.getBoundingClientRect().height, notesUnderCursor: osmd.cursor.NotesUnderCursor().length };
            }, { score: fixture.score });
            assert.ok(indexed.positions.every((item) => item.expected === item.actual), `${fixture.id}: every playback occurrence maps to its written measure`);
            assert.ok(indexed.boundedDom);
            assert.ok(indexed.cursorHeight > 10, "native cursor survives Tailwind img height rule");
            results.cursor.at(-1).bridge = indexed;
          }
        }
      }
    }
    await page.evaluate(async (encoded) => {
      const bytes = Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0));
      const osmd = window.auditOsmd;
      await osmd.load(new Blob([bytes], { type: "application/vnd.recordare.musicxml" }));
      osmd.render();
    }, mxl);
    results.versions.at(-1).mxl = "PASS";
    const viewerOptions = await page.evaluate(() => {
      const osmd = window.auditOsmd;
      const snapshots = [];
      osmd.TransposeCalculator = new window.opensheetmusicdisplay.TransposeCalculator();
      for (const scale of [0.75, 0.5625, 0.375]) for (const transpose of [0, 2, -2]) {
        osmd.Zoom = scale;
        osmd.Sheet.Transpose = transpose;
        osmd.updateGraphic();
        osmd.render();
        snapshots.push({ scale, transpose, nodes: document.querySelectorAll("svg *").length });
      }
      return snapshots;
    });
    assert.ok(viewerOptions.every((item) => item.nodes > 0));
    results.viewerOptions.push({ label, snapshots: viewerOptions });
    assert.deepEqual(errors, [], `${label}: browser errors`);
    assert.deepEqual(requests, [], `${label}: zero requests while forced offline`);
    await context.close();
  }

  // Test the existing real Web Audio transport, including musical ticks through
  // imported tempo regions. No fake wall-clock or OSMD playback is used.
  const context = await browser.newContext({ viewport: { width: 1000, height: 800 }, reducedMotion: "reduce" });
  const requests = [];
  context.on("request", (request) => requests.push(request.url()));
  await context.setOffline(true);
  const page = await context.newPage();
  await page.setContent('<style>body{margin:0}img{height:auto}#score{width:960px;background:#e0e1dd;position:relative}</style><div id="score"></div>');
  await page.addScriptTag({ path: candidate });
  await page.addScriptTag({ content: browserModule.outputFiles[0].text });
  const prepare = async (fixture, options = {}) => page.evaluate(async ({ fixture, options }) => {
    if (window.auditTransport) await window.auditTransport.dispose();
    const target = document.getElementById("score");
    target.innerHTML = "";
    const osmd = new window.opensheetmusicdisplay.OpenSheetMusicDisplay(target, {
      backend: "svg", autoResize: false, followCursor: false,
      defaultFontFamily: 'Georgia, "Times New Roman", Times, serif',
      cursorsOptions: [{ type: 1, color: "#0f766e", alpha: 0.35, follow: true }], ...options,
    });
    await osmd.load(fixture.source);
    osmd.Zoom = 0.75;
    osmd.render();
    window.auditOsmd = osmd;
    window.auditSync = new window.CursorAudit.OsmdCursorSynchronizer(osmd, fixture.score);
    window.auditTransport = new window.CursorAudit.MusicXmlTransport(fixture.score);
    window.auditDisconnect?.();
    window.auditDisconnect = window.auditSync.connect(window.auditTransport);
  }, { fixture, options });

  for (const fixture of fixtures.filter((item) => ["a", "c", "d", "e", "simple-repeat"].includes(item.id))) {
    await prepare(fixture);
    const tested = await page.evaluate(async ({ score }) => {
      const transport = window.auditTransport;
      const osmd = window.auditOsmd;
      const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      const checks = [];
      for (const scale of [0.5, 0.75, 1, 1.5, 2]) {
        transport.stop();
        transport.setTempoScale(scale);
        await transport.play();
        await sleep(850);
        const snapshot = transport.getSnapshot();
        const tempo = [...score.tempoMap].reverse().find((item) => item.scoreTime <= snapshot.position);
        const occurrence = [...score.measureOccurrences].reverse().find((item) => item.startScoreTime <= snapshot.position);
        const tick = tempo.tick + (snapshot.position - tempo.scoreTime) * tempo.bpm * score.midiDivision / 60;
        checks.push({ scale, playing: snapshot.isPlaying, expectedMeasure: occurrence.sourceMeasureIndex,
          actualMeasure: osmd.cursor.Iterator.CurrentMeasureIndex,
          offsetError: (tick - occurrence.startTick) / (4 * score.midiDivision) - osmd.cursor.Iterator.CurrentRelativeInMeasureTimestamp.RealValue });
        transport.pause();
        const paused = transport.currentPosition();
        const source = osmd.cursor.Iterator.CurrentSourceTimestamp.RealValue;
        await sleep(120);
        checks.at(-1).pauseFrozen = paused === transport.currentPosition() && source === osmd.cursor.Iterator.CurrentSourceTimestamp.RealValue && !osmd.cursor.Hidden;
        await transport.play();
        await sleep(150);
        checks.at(-1).resumeAdvanced = transport.currentPosition() > paused;
        transport.pause();
      }
      const seeks = score.measureOccurrences.map((occurrence) => {
        transport.seek(occurrence.startScoreTime);
        return osmd.cursor.Iterator.CurrentMeasureIndex === occurrence.sourceMeasureIndex;
      });
      // Imported tempo changes: test a quarter-note inside every tempo region.
      const tempoSeeks = score.tempoMap.map((tempo) => {
        const position = Math.min(score.duration - 0.01, tempo.scoreTime + 60 / tempo.bpm);
        transport.seek(position);
        const occurrence = [...score.measureOccurrences].reverse().find((item) => item.startScoreTime <= position);
        return { expected: (tempo.tick + (position - tempo.scoreTime) * tempo.bpm * score.midiDivision / 60 - occurrence.startTick) / (4 * score.midiDivision), actual: osmd.cursor.Iterator.CurrentRelativeInMeasureTimestamp.RealValue };
      });
      transport.stop();
      await transport.play();
      await sleep(180);
      const beforeTempo = transport.currentPosition();
      const beforeCursor = osmd.cursor.Iterator.CurrentSourceTimestamp.RealValue;
      transport.setTempoScale(0.5);
      const liveTempoPreserved = Math.abs(transport.currentPosition() - beforeTempo) < 0.03
        && osmd.cursor.Iterator.CurrentSourceTimestamp.RealValue === beforeCursor;
      transport.pause();
      // Loop a short submeasure range for at least ten cycles and observe each wrap.
      const occurrence = score.measureOccurrences.find((item) => item.occurrence === 2) ?? score.measureOccurrences[0];
      transport.setLoop({ startScoreTime: occurrence.startScoreTime, endScoreTime: occurrence.startScoreTime + 0.15 });
      transport.setTempoScale(1.5);
      await transport.play();
      let wraps = 0;
      let last = transport.currentPosition();
      let wrongMeasure = false;
      for (let count = 0; count < 60; count++) {
        await sleep(35);
        const current = transport.currentPosition();
        if (current < last) wraps++;
        last = current;
        if (osmd.cursor.Iterator.CurrentMeasureIndex !== occurrence.sourceMeasureIndex) wrongMeasure = true;
      }
      transport.pause();
      return {
        checks,
        cursorMetrics: window.auditSync.getMetrics(),
        liveTempoPreserved,
        seeks,
        status: transport.getSnapshot().status,
        tempoSeeks,
        wraps,
        wrongMeasure,
      };
    }, { score: fixture.score });
    assert.ok(tested.checks.every((item) => item.playing && item.pauseFrozen && item.resumeAdvanced && item.expectedMeasure === item.actualMeasure && item.offsetError >= -0.001 && item.offsetError < 0.3), `${fixture.id}: audio-clock cursor alignment/play/pause/resume at all speeds`);
    assert.ok(tested.seeks.every(Boolean), `${fixture.id}: immediate seek including second occurrence`);
    assert.ok(tested.tempoSeeks.every((item) => Math.abs(item.expected - item.actual) < 0.26));
    assert.ok(tested.liveTempoPreserved, `${fixture.id}: live tempo change keeps musical position`);
    assert.ok(tested.wraps >= 10 && !tested.wrongMeasure, `${fixture.id}: 10+ repeated loop cycles`);
    assert.ok(tested.cursorMetrics.skippedSameCheckpointUpdates > tested.cursorMetrics.checkpointUpdates,
      `${fixture.id}: polling skips unchanged musical checkpoints`);
    results.cursor.push({ fixture: fixture.id, realTransport: tested });
  }
  const long = fixtures.find((fixture) => fixture.id === "long-lyrics");
  const paged = await page.evaluate(async ({ score, source }) => {
    const target = document.createElement("div");
    target.style.width = "960px";
    target.style.position = "relative";
    document.body.append(target);
    const osmd = new window.opensheetmusicdisplay.OpenSheetMusicDisplay(target, {
      backend: "svg",
      autoResize: false,
      followCursor: false,
      pageFormat: "A4_P",
      newPageFromXML: true,
      cursorsOptions: [{ type: 1, color: "#0f766e", alpha: 0.35, follow: true }],
    });
    await osmd.load(source);
    osmd.Zoom = 0.75;
    osmd.render();
    const synchronizer = new window.CursorAudit.OsmdCursorSynchronizer(osmd, score);
    const pages = osmd.GraphicSheet.MusicPages;
    const pageCountBeforeResize = pages.length;
    synchronizer.update(score.measureOccurrences[80].startScoreTime);
    const forwardPage = osmd.cursor.currentPageNumber;
    const forwardParent = osmd.cursor.cursorElement.parentElement?.id ?? null;
    synchronizer.update(0);
    const backwardPage = osmd.cursor.currentPageNumber;
    const backwardParent = osmd.cursor.cursorElement.parentElement?.id ?? null;
    target.style.width = "360px";
    osmd.renderAndScrollBack();
    const result = {
      allPagesRendered: target.querySelectorAll("svg").length === osmd.GraphicSheet.MusicPages.length,
      backwardPage,
      backwardParent,
      forwardPage,
      forwardParent,
      pageCountAfterResize: osmd.GraphicSheet.MusicPages.length,
      pageCountBeforeResize,
      sourceMeasures: osmd.Sheet.SourceMeasures.length,
      systems: osmd.GraphicSheet.MusicPages.reduce((count, item) => count + item.MusicSystems.length, 0),
    };
    synchronizer.dispose();
    osmd.clear();
    target.remove();
    return result;
  }, { score: long.score, source: long.source });
  assert.ok(paged.pageCountBeforeResize > 1 && paged.allPagesRendered,
    "fixed PageFormat renders multiple complete OSMD pages into one DOM");
  assert.ok(paged.forwardPage > paged.backwardPage && paged.forwardParent !== paged.backwardParent,
    "native cursor reattaches across OSMD page canvases");
  results.pagination.push({ fixture: long.id, pageFormat: "A4_P", ...paged });
  for (const width of [960, 360]) {
    const contained = await page.evaluate(async ({ score, source, width }) => {
      const shell = document.createElement("div");
      shell.style.cssText = "height:400px;overflow:auto;margin-top:1200px";
      const target = document.createElement("div");
      target.style.cssText = `width:${width}px;height:300px;overflow:auto;position:relative;border:2px solid;margin:600px 0`;
      shell.append(target);
      document.body.append(shell);
      const osmd = new window.opensheetmusicdisplay.OpenSheetMusicDisplay(target, {
        backend: "svg", autoResize: false, followCursor: false,
        pageFormat: "A4_P",
        cursorsOptions: [{ type: 1, color: "#0f766e", alpha: 0.35, follow: true }],
      });
      await osmd.load(source);
      osmd.Zoom = 0.75;
      osmd.render();
      const sync = new window.CursorAudit.OsmdCursorSynchronizer(osmd, score, { scrollContainer: target });
      window.scrollTo(0, 50);
      shell.scrollTop = 200;
      const before = { page: window.scrollY, shell: shell.scrollTop };
      sync.update(score.measureOccurrences[80].startScoreTime);
      const forward = target.scrollTop;
      const forwardPage = osmd.cursor.currentPageNumber;
      const note = osmd.cursor.cursorElement.getBoundingClientRect();
      const bounds = target.getBoundingClientRect();
      const noteInside = note.top >= bounds.top && note.top < bounds.bottom;
      const afterForward = { page: window.scrollY, shell: shell.scrollTop };
      sync.update(0);
      const result = {
        before, afterForward,
        afterBackward: { page: window.scrollY, shell: shell.scrollTop },
        forward, backward: target.scrollTop, forwardPage,
        backwardPage: osmd.cursor.currentPageNumber, noteInside,
      };
      sync.dispose();
      osmd.clear();
      shell.remove();
      return result;
    }, { score: long.score, source: long.source, width });
    assert.deepEqual(contained.afterForward, contained.before, `${width}px: following leaves page and outer shell untouched`);
    assert.deepEqual(contained.afterBackward, contained.before, `${width}px: repeat return leaves page and outer shell untouched`);
    assert.ok(contained.forward > contained.backward && contained.noteInside,
      `${width}px: off-screen score viewport keeps following the current system`);
    assert.ok(contained.forwardPage > contained.backwardPage,
      `${width}px: page turning continues inside the score viewport`);
    results.scrolling.push({ width, contained: true, ...contained });
  }
  await prepare(long);
  const passageLoop = await page.evaluate(async ({ score }) => {
    const transport = window.auditTransport;
    const start = score.measureOccurrences[35].startScoreTime;
    const end = score.measureOccurrences[43].endScoreTime;
    transport.setLoop({ startScoreTime: start, endScoreTime: end });
    const returns = [];
    for (let cycle = 0; cycle < 10; cycle++) {
      transport.seek(end - 0.05);
      await transport.play();
      await new Promise((resolve) => setTimeout(resolve, 200));
      transport.pause();
      returns.push(window.auditOsmd.cursor.Iterator.CurrentMeasureIndex);
    }
    return { startMeasure: 36, endMeasure: 44, returns, acceleratedBoundaryCycles: true };
  }, { score: long.score });
  assert.deepEqual(passageLoop.returns, Array(10).fill(35), "multi-measure loop returns without drift across 10 cycles");
  results.cursor.push({ fixture: "long-lyrics", passageLoop });
  for (const width of [960, 360]) {
    await page.setViewportSize({ width: width + 40, height: 800 });
    await page.evaluate((width) => { document.getElementById("score").style.width = `${width}px`; }, width);
    await prepare(long);
    await page.evaluate(() => { window.auditOsmd.FollowCursor = true; window.scrollTo(0, 0); });
    await page.evaluate((position) => window.auditSync.update(position), long.score.measureOccurrences[80].startScoreTime);
    await page.waitForFunction(() => {
      const bounds = window.auditOsmd.cursor.cursorElement.getBoundingClientRect();
      return bounds.top >= 0 && bounds.bottom <= window.innerHeight;
    });
    await page.waitForTimeout(200);
    const forward = await page.evaluate(() => ({ scroll: window.scrollY, top: window.auditOsmd.cursor.cursorElement.getBoundingClientRect().top, height: window.auditOsmd.cursor.cursorElement.getBoundingClientRect().height }));
    await page.screenshot({ path: path.join(output, `follow-${width}.png`) });
    await page.evaluate(() => window.auditSync.update(0));
    await page.waitForFunction(() => {
      const bounds = window.auditOsmd.cursor.cursorElement.getBoundingClientRect();
      return bounds.top >= 0 && bounds.bottom <= window.innerHeight;
    });
    await page.waitForTimeout(200);
    const backward = await page.evaluate(() => ({ scroll: window.scrollY, top: window.auditOsmd.cursor.cursorElement.getBoundingClientRect().top }));
    assert.ok(forward.scroll > 0 && forward.top < 800 && forward.top + forward.height > 0, `native follow ${width}: long-score system visible`);
    assert.ok(backward.scroll < forward.scroll && backward.top >= 0 && backward.top < 800, `native follow ${width}: repeat/loop return scroll`);
    results.scrolling.push({ width, forward, backward });
  }
  await prepare(long, { renderSingleHorizontalStaffline: true });
  await page.evaluate(() => { window.auditOsmd.FollowCursor = true; });
  await page.evaluate((position) => window.auditSync.update(position), long.score.measureOccurrences[80].startScoreTime);
  await page.waitForFunction(() => {
    const bounds = window.auditOsmd.cursor.cursorElement.getBoundingClientRect();
    return bounds.left >= 0 && bounds.right <= window.innerWidth;
  });
  results.scrolling.push(await page.evaluate(() => ({ horizontal: true, windowX: window.scrollX, scrollLeft: document.getElementById("score").scrollLeft, left: window.auditOsmd.cursor.cursorElement.getBoundingClientRect().left, top: window.auditOsmd.cursor.cursorElement.getBoundingClientRect().top })));
  for (const width of [960, 360]) {
    await page.setViewportSize({ width: width + 40, height: 800 });
    await prepare(long);
    await page.evaluate(({ scoreModel, width }) => {
      const score = document.getElementById("score");
      score.style.width = `${width}px`;
      document.body.innerHTML = '<div style="position:fixed;inset:0;display:flex;flex-direction:column;overflow:hidden"><header style="height:104px;flex-shrink:0;background:#0f172a"></header><main id="scroll-shell" style="min-height:0;flex:1;overflow:auto"></main></div>';
      document.getElementById("scroll-shell").append(score);
      window.auditOsmd.render();
      window.auditDisconnect?.();
      window.auditSync.dispose();
      window.auditSync = new window.CursorAudit.OsmdCursorSynchronizer(window.auditOsmd, scoreModel);
      window.auditDisconnect = window.auditSync.connect(window.auditTransport);
      window.auditOsmd.FollowCursor = true;
    }, { scoreModel: long.score, width });
    await page.evaluate((position) => window.auditSync.update(position), long.score.measureOccurrences[80].startScoreTime);
    await page.waitForFunction(() => {
      const bounds = window.auditOsmd.cursor.cursorElement.getBoundingClientRect();
      return bounds.top >= 104 && bounds.bottom <= window.innerHeight;
    });
    const forward = await page.evaluate(() => ({ scroll: document.getElementById("scroll-shell").scrollTop, top: window.auditOsmd.cursor.cursorElement.getBoundingClientRect().top }));
    await page.screenshot({ path: path.join(output, `follow-concert-shell-${width}.png`) });
    await page.evaluate(() => window.auditSync.update(0));
    await page.waitForFunction(() => {
      const bounds = window.auditOsmd.cursor.cursorElement.getBoundingClientRect();
      return bounds.top >= 104 && bounds.bottom <= window.innerHeight;
    });
    const backward = await page.evaluate(() => ({ scroll: document.getElementById("scroll-shell").scrollTop, top: window.auditOsmd.cursor.cursorElement.getBoundingClientRect().top }));
    assert.ok(forward.scroll > backward.scroll);
    results.scrolling.push({ width, concertShellGeometry: true, forward, backward });
    await page.evaluate(() => {
      const score = document.getElementById("score");
      document.body.replaceChildren(score);
      window.scrollTo(0, 0);
    });
  }
  // New public incremental API: cursor beyond frontier must recover after drawing.
  await prepare(long);
  const lazy = await page.evaluate(({ score }) => {
    const osmd = window.auditOsmd;
    const first = osmd.renderNext({ systems: 1 });
    const sync = new window.CursorAudit.OsmdCursorSynchronizer(osmd, score);
    sync.update(score.measureOccurrences[80].startScoreTime);
    const before = osmd.cursor.cursorElement.style.display;
    const beforeTop = osmd.cursor.cursorElement.style.top;
    let batches = 1;
    const timings = [];
    let progress = first;
    while (!progress.done && batches++ < 200) {
      const start = performance.now();
      progress = osmd.renderNext({ systems: 2 });
      timings.push(performance.now() - start);
    }
    sync.update(score.measureOccurrences[80].startScoreTime, true);
    return { initialMeasures: first.renderedMeasures, totalMeasures: progress.totalMeasures, done: progress.done, batches, before, beforeTop, after: osmd.cursor.cursorElement.style.display, afterTop: osmd.cursor.cursorElement.style.top, cursorHeight: osmd.cursor.cursorElement.getBoundingClientRect().height, maxBatchMs: Math.max(...timings), indexEntries: sync.entryCount };
  }, { score: long.score });
  assert.ok(lazy.done && lazy.initialMeasures < lazy.totalMeasures && lazy.after !== "none" && lazy.cursorHeight > 10);
  results.lazy = lazy;
  results.offline = { forcedOffline: true, protectedOriginRequests: requests.length, realWebAudio: "PASS", localXmlAndMxl: "PASS" };
  assert.deepEqual(requests, [], "offline render/transport/cursor/follow: zero network requests");
  await context.close();

  // Historical comparisons are opt-in. The normal regression command audits
  // the installed production bundle without requiring a saved old package.
  if (baseline) {
    for (const id of ["a", "b", "c", "e", "long-lyrics", "dorico", "musescore", "finale", "sibelius"]) {
      const [a, b] = await Promise.all([readFile(path.join(output, `current-${id}-960.svg`), "utf8"), readFile(path.join(output, `candidate-${id}-960.svg`), "utf8")]);
      const html = `<html><style>body{margin:0;display:flex;gap:16px;background:white}.score{width:960px;background:#e0e1dd;flex-shrink:0}</style><div class="score">${a}</div><div class="score">${b}</div></html>`;
      await writeFile(path.join(output, `comparison-${id}.html`), html);
      const page = await browser.newPage({ viewport: { width: 1936, height: 1100 } });
      await page.setContent(html);
      await page.screenshot({ path: path.join(output, `comparison-${id}.png`) });
      await page.close();
    }
  }
} finally {
  await writeFile(path.join(output, "results.json"), JSON.stringify(results, null, 2));
  await browser.close();
}
console.log(`PASS OSMD audit: ${results.rendering.length} renders, ${results.cursor.length} cursor cases; artifacts: ${output}`);
