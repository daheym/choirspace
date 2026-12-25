import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { build } from "esbuild";
import "./build-musicxml-workers.mjs";

async function load(entry) {
  const result = await build({ entryPoints: [entry], bundle: true, platform: "node", format: "esm", conditions: ["react-server"], write: false });
  return import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}`);
}
const limits = await load("lib/musicxml-playback/resource-limits.ts");
const compiler = await load("lib/musicxml-playback/server-compile.ts");
for (const payload of [
  " ".repeat(limits.MUSICXML_MAX_BYTES + 1),
  '<!DOCTYPE score-partwise [<!ENTITY x "boom">]><score-partwise/>',
  '<part></part>'.repeat(33), '<measure/>'.repeat(513), '<note/>'.repeat(20001),
  '<x>'.repeat(65), '<repeat times="999999"/>', '<repeat/>'.repeat(65),
]) assert.throws(() => limits.assertMusicXmlResourceBounds(payload), /resource_limit/);
const sourceXml = readFileSync("tests/fixtures/musicxml-exporters/musescore-ties.musicxml", "utf8");
const options = { sourceFileId: "fixture", sourceRevision: "fixture-v1" };
const result = await compiler.compileMusicXmlIsolated(sourceXml, options);
assert.ok(result.score.parts.length);
assert.ok(result.metrics.artifactBytes < limits.MUSICXML_MAX_ARTIFACT_BYTES);
assert.equal(result.score.compatibility.playable, true);
let release;
const gate = new Promise(resolve => { release = resolve; });
const first = compiler.withMusicXmlAnalysisBudget(() => gate);
const second = compiler.withMusicXmlAnalysisBudget(() => gate);
await assert.rejects(compiler.withMusicXmlAnalysisBudget(() => gate), /busy/);
release(true);
await Promise.all([first, second]);
await assert.rejects(compiler.withMusicXmlAnalysisBudget(async () => { throw new Error("parser failure"); }), /parser failure/);
for (let index = 0; index < 8; index += 1) {
  assert.equal(await compiler.withMusicXmlAnalysisBudget(async () => true), true);
}
// Real runaway worker proves timeout termination, without a hostile parser payload.
const timeoutBuild = await build({ entryPoints: ["lib/musicxml-playback/server-compile.ts"], bundle: true,
  platform: "node", format: "esm", conditions: ["react-server"], write: false,
  plugins: [{ name: "timeout-fixture", setup(ctx) {
    ctx.onLoad({ filter: /resource-limits\.ts$/ }, () => ({ contents: "export const MUSICXML_COMPILE_TIMEOUT_MS = 30; export function assertMusicXmlResourceBounds() {}" }));
    ctx.onResolve({ filter: /^node:worker_threads$/ }, args => args.namespace === "test"
      ? { path: args.path, external: true } : { path: "test-worker", namespace: "test" });
    ctx.onLoad({ filter: /.*/, namespace: "test" }, () => ({ contents: `
      import { Worker as NativeWorker } from "node:worker_threads";
      export class Worker extends NativeWorker {
        constructor(_path, options) { super("while (true) {}", { eval: true, resourceLimits: options.resourceLimits }); }
        async terminate() { const code = await super.terminate(); globalThis.musicXmlTestTerminated = true; return code; }
      }` }));
  }}],
});
const timeoutCompiler = await import(`data:text/javascript;base64,${Buffer.from(timeoutBuild.outputFiles[0].text).toString("base64")}`);
await assert.rejects(timeoutCompiler.compileMusicXmlIsolated(sourceXml, options), /timeout/);
assert.equal(globalThis.musicXmlTestTerminated, true);
assert.throws(() => limits.assertMusicXmlResourceBounds('<part>' + '<measure/>' .repeat(257) + '</part>', true), /resource_limit/);
const browserCompiler = await load("lib/musicxml-playback/browser-compile.ts");
let terminated = 0;
globalThis.Worker = class {
  postMessage() {}
  terminate() { terminated += 1; }
};
const abortA = new AbortController();
const abortB = new AbortController();
const pendingA = browserCompiler.compileMusicXmlInBrowser(sourceXml, options, abortA.signal);
const pendingB = browserCompiler.compileMusicXmlInBrowser(sourceXml, options, abortB.signal);
await assert.rejects(browserCompiler.compileMusicXmlInBrowser(sourceXml, options, new AbortController().signal), /busy/);
const rejectedA = assert.rejects(pendingA, /aborted/);
const rejectedB = assert.rejects(pendingB, /aborted/);
abortA.abort(); abortB.abort();
await Promise.all([rejectedA, rejectedB]);
assert.equal(terminated, 2);
await assert.rejects(browserCompiler.compileMusicXmlInBrowser(sourceXml, options, abortA.signal), /abort/iu);
delete globalThis.Worker;
console.log("MusicXML resource limits and isolated compilation passed.");
