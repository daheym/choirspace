import assert from "node:assert/strict";
import { build } from "esbuild";

async function load(entry) {
  const result = await build({ entryPoints: [entry], bundle: true, platform: "node", format: "esm", write: false });
  return import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}`);
}
const { parseMeasureMapCsv, MAX_MEASURE_MAP_BYTES } = await load("lib/measure-maps.ts");
const { readBoundedText } = await load("lib/bounded-text.ts");
const header = "export_type,playback_event_map\nplay_index,internal_measure,external_measure,occurrence,start_seconds,end_seconds,duration_seconds,needs_review\n";
for (const index of ["10001", "4294967295", "9007199254740992", "1e309", "-1", "1.5"]) {
  const parsed = parseMeasureMapCsv(`${header}${index},1,1,1,0,1,1,false`);
  assert.ok(parsed.errors.length, index);
  assert.equal(parsed.entries.length, 0);
}
assert.equal(parseMeasureMapCsv(`${header}1,1,1,1,0,1,1,false`).errors.length, 0);
assert.match(parseMeasureMapCsv(`${header}10000,1,1,1,0,1,1,false`).warnings.join(" "), /gaps: 1, 2/);
assert.ok(parseMeasureMapCsv("x".repeat(MAX_MEASURE_MAP_BYTES + 1)).errors.length);
assert.ok(parseMeasureMapCsv("bar,time\n" + "1,0\n".repeat(10002)).errors.length);
assert.ok(parseMeasureMapCsv("bar,time\n" + "1,0\n".repeat(30000)).errors.length);
assert.equal(await readBoundedText(new Response("abc"), 3), "abc");
await assert.rejects(readBoundedText(new Response("abc", { headers: { "content-length": "4" } }), 3), /input_too_large/);
let cancelled = false;
await assert.rejects(readBoundedText(new Response(new ReadableStream({
  pull(controller) { controller.enqueue(new Uint8Array(4)); },
  cancel() { cancelled = true; },
})), 3), /input_too_large/);
assert.ok(cancelled);
console.log("Measure Map resource bounds passed: hostile integers, bytes, rows, gaps and streamed bodies.");
