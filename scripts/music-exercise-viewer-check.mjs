import assert from "node:assert/strict";
import { build } from "esbuild";
import { readFileSync } from "node:fs";

const { outputFiles } = await build({
  entryPoints: ["lib/practice/automatic-warmup.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
});
const warmup = await import(
  `data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString("base64")}`
);

assert.equal(warmup.warmupDirectionValue("up"), 1);
assert.equal(warmup.warmupDirectionValue("down"), -1);
assert.equal(warmup.isWarmupPassCountValid(""), false);
assert.equal(warmup.isWarmupPassCountValid("12"), true);
assert.equal(warmup.isWarmupPassCountValid("24"), true);
assert.equal(warmup.isWarmupPassCountValid("25"), false);
assert.equal(warmup.normalizeWarmupPassCount(""), warmup.defaultWarmupPassCount);
assert.equal(warmup.normalizeWarmupPassCount("12"), 12);
assert.equal(warmup.normalizeWarmupPassCount("999"), warmup.maxWarmupPassCount);

const readPage = readFileSync(
  "components/learning/LearningResourceReadPage.tsx",
  "utf8",
);
assert.match(readPage, /minLearningResourceMusicXmlTempoBpm = 40/u);
assert.match(readPage, /maxLearningResourceMusicXmlTempoBpm = 200/u);

console.log(
  "PASS MusicXML warmup: direction defaults and editable pass counts enforce the 2–24 range",
);
