import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { build } from "esbuild";

const digest = data => createHash("sha256").update(data).digest("hex");
const bytes = readFileSync("lib/practice/upright-kw/manifest.json");
const bank = JSON.parse(bytes);
assert.equal(digest(bytes), "3ae1ddba1161c578552d0bf42794827f6cc1070a986b58644668edc8df2a2eda");
assert.equal(bank.license, "CC0-1.0");
assert.equal(digest(readFileSync("public/licenses/CC0-1.0.txt")),
  "a2010f343487d3f7618affe54f789f5487602331c0a8d03f49e9a7c547cf0499");
const credits = readFileSync("public/licenses/Upright-KW.txt", "utf8");
assert.ok(credits.includes(bank.source) && credits.includes(bank.sourceSha256));
const { outputFiles } = await build({
  entryPoints: ["lib/practice/playback-sounds.ts"], bundle: true, format: "esm", write: false,
});
const { PlaybackSoundBank } = await import("data:text/javascript;base64," +
  Buffer.from(outputFiles[0].contents).toString("base64"));
let count = 0;
const context = {
  createBufferSource: () => ({ playbackRate: {} }),
  createBuffer(channels, size, rate) {
    assert.equal(channels, 1);
    assert.equal(rate, 22050);
    count++;
    const data = new Float32Array(size);
    return { getChannelData: () => data };
  },
};
const player = new PlaybackSoundBank(context);
let next = 0;
for (const zone of bank.samples) {
  assert.equal(zone.minNote, next);
  assert.ok(next <= zone.rootNote && zone.rootNote <= zone.maxNote);
  assert.ok(Math.abs(zone.pitchCorrection + zone.measuredCents) <= 5);
  const raw = Buffer.from(zone.pcm16, "base64");
  assert.equal(digest(raw), zone.sha256);
  assert.ok(zone.loopStart > 0 && zone.loopEnd > zone.loopStart);
  assert.equal(zone.loopEnd * 2, raw.length);
  const cycles = (zone.loopEnd - zone.loopStart) / bank.sampleRate *
    440 * 2 ** ((zone.rootNote - 69 + zone.measuredCents / 100) / 12);
  assert.ok(Math.abs(1200 * Math.log2(Math.round(cycles) / cycles)) < 2.1, zone.file);
  const source = player.createSource("piano", zone.rootNote);
  const frames = source.buffer.getChannelData(0);
  assert.equal(frames.length, zone.loopEnd);
  assert.ok(frames.some(x => Math.abs(x) > 0.1));
  assert.ok(frames.every((x, i) => x === raw.readInt16LE(i * 2) / 32768 && Math.abs(x) < 1));
  if (zone.rootNote >= 36 && zone.rootNote <= 84) {
    const sustain = frames.subarray(zone.loopStart);
    const rms = Math.sqrt(sustain.reduce((sum, frame) => sum + frame ** 2, 0) / sustain.length);
    assert.ok(rms > 0.09 && rms < 0.22, "Review held note level for " + zone.file);
  }
  assert.ok(source.loop && source.loopStart === zone.loopStart / bank.sampleRate &&
    source.loopEnd === zone.loopEnd / bank.sampleRate);
  for (; next <= zone.maxNote; next++) {
    const voice = player.createSource("piano", next);
    assert.equal(voice.buffer, source.buffer);
    const cents = 1200 * Math.log2(voice.playbackRate.value);
    assert.ok(Math.abs(cents - (next - zone.rootNote) * 100 - zone.pitchCorrection) < 1e-6);
  }
}
assert.equal(next, 128);
assert.equal(count, bank.samples.length);
console.log("Piano bank passed for all MIDI keys and", count, "cached roots.");
