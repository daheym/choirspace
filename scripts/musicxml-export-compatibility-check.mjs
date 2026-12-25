import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { build } from "esbuild";
import * as alphaTab from "../public/alphatab/alphaTab.core.mjs";

const fixtures = [
  {
    application: "Sibelius",
    file: "sibelius-grand-staff.xml",
    software: /^Sibelius 7\.1\.3$/u,
  },
  {
    application: "Dorico",
    file: "dorico-beams.xml",
    software: /^Dorico 4\.0\.0\.5342$/u,
  },
  {
    application: "MuseScore",
    file: "musescore-ties.musicxml",
    software: /^MuseScore 4\.5\.2$/u,
  },
  {
    application: "Finale",
    file: "finale-four-voices.xml",
    software: /^Finale for Macintosh$/u,
  },
];

const output = await build({
  bundle: true,
  entryPoints: [
    "lib/musicxml-playback/compatibility.ts",
    "lib/musicxml-playback/compiler.ts",
  ],
  format: "esm",
  outdir: "out",
  platform: "node",
  write: false,
});
const compatibility = await importOutput(output.outputFiles, "compatibility.js");
const compiler = await importOutput(output.outputFiles, "compiler.js");
const rows = [];

for (const fixture of fixtures) {
  const source = await readFile(
    path.join("tests", "fixtures", "musicxml-exporters", fixture.file),
    "utf8",
  );
  const metadata = compatibility.inspectMusicXmlSource(source, fixture.file);
  assert.match(metadata.sourceApplication ?? "", fixture.software);
  assert.equal(metadata.compressed, false);
  assert.ok(metadata.detectedPartIds.length > 0);
  assert.ok(metadata.detectedStaves > 0);

  const result = compiler.compileMusicXmlWithAlphaTab(source, alphaTab, {
    sourceFileId: `export-${fixture.application.toLowerCase()}`,
    sourceFileName: fixture.file,
    sourceRevision: "fixture-v1",
  });
  const classification = compatibility.classifyMusicXmlCompatibility(
    result.score.compatibility,
  );
  assert.notEqual(classification, "BLOCKED", `${fixture.application}: ${result.score.compatibility.reasons.join(",")}`);
  assert.equal(result.score.parts.length, metadata.detectedPartIds.length);
  assert.ok(compatibility.playbackEventCount(result.score) > 0);
  assert.ok(result.score.measureOccurrences.length > 0);
  assert.ok(result.score.duration > 0);
  assert.ok(result.score.parts.every((part) => part.events.every((event) =>
    event.startScoreTime >= 0 &&
    event.durationScoreTime > 0 &&
    event.startScoreTime + event.durationScoreTime <= result.score.duration + 0.001
  )));

  rows.push({
    alphaTabCompile: "PASS",
    application: fixture.application,
    classification,
    compressed: metadata.compressed,
    eventCount: compatibility.playbackEventCount(result.score),
    extension: metadata.fileExtension,
    fatalReasons: result.score.compatibility.reasons.join(", ") || "none",
    measures: result.score.measureOccurrences.length,
    musicXmlVersion: metadata.musicXmlVersion ?? "unspecified (1.0 DTD)",
    osmdRender: "browser suite",
    parts: result.score.parts.length,
    playback: "STRUCTURE PASS",
    software: metadata.sourceApplication,
    staves: metadata.detectedStaves,
    warnings: result.score.compatibility.warnings.join(", ") || "none",
  });
}

// These synthetic scores carry per-note instrument references (unlike the small
// exporter fixtures). Assert written/sounding pitches, not merely nonempty MIDI.
for (const [file, openingPitch, startingTempo] of [
  ["short-arcs.musicxml", 64, 120],
  ["five-lines.musicxml", 67, 180],
  ["turning-steps.musicxml", 65, 112],
]) {
  const source = await readFile(path.join("tests/fixtures/musicxml-exporters", file), "utf8");
  const result = compiler.compileMusicXmlWithAlphaTab(source, alphaTab, {
    sourceFileId: file, sourceFileName: file, sourceRevision: "pitch-regression",
  });
  assert.equal(result.score.compatibility.playable, true, file);
  assert.ok(Math.abs(result.score.tempoMap[0].bpm - startingTempo) < 0.01, `${file}: starting quarter-note tempo`);
  assert.equal(result.score.parts[0].events[0].pitch, openingPitch, `${file}: opening soprano pitch`);
  if (file === "short-arcs.musicxml") {
    assert.deepEqual(result.score.parts[0].events.slice(0, 8).map((event) => event.pitch),
      [64, 69, 67, 71, 65, 69, 67, 64], "Short Arcs: opening soprano melody");
  }
  const sourceParts = [...source.matchAll(/<part(?=\s|>)[^>]*>([\s\S]*?)<\/part>/gu)];
  for (const [index, part] of result.score.parts.entries()) {
    const sourcePitches = new Set();
    const visiblePitches = new Set();
    let transpose = 0;
    for (const block of sourceParts[index][1].matchAll(/<(attributes|note)\b(?![^>]*\/>)([^>]*)>([\s\S]*?)<\/\1>/gu)) {
      const body = block[3];
      if (block[1] === "attributes") {
        const transposition = body.match(/<transpose\b[^>]*>([\s\S]*?)<\/transpose>/u)?.[1];
        if (transposition) transpose = Number(xmlText(transposition, "chromatic") || 0)
          + 12 * Number(xmlText(transposition, "octave-change") || 0);
        continue;
      }
      if (/<cue\b/u.test(body)) continue;
      const pitch = body.match(/<pitch>([\s\S]*?)<\/pitch>/u)?.[1];
      if (!pitch) continue;
      const step = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[xmlText(pitch, "step")];
      const midiPitch = 12 * (Number(xmlText(pitch, "octave")) + 1) + step
        + Number(xmlText(pitch, "alter") || 0) + transpose;
      sourcePitches.add(midiPitch);
      if (!/print-object="no"/u.test(block[2])) visiblePitches.add(midiPitch);
    }
    const actual = new Set(part.events.map((event) => event.pitch));
    // Hidden notes in visible chords may still play, while wholly hidden beats
    // are omitted by alphaTab. Every emitted pitch must come from the source,
    // and every visible source pitch must survive compilation.
    assert.ok([...actual].every((pitch) => sourcePitches.has(pitch)),
      `${file}: ${part.displayName} emits only source pitches + explicit transposition`);
    assert.ok([...visiblePitches].every((pitch) => actual.has(pitch)),
      `${file}: ${part.displayName} retains every visible source pitch`);
  }
  console.log(`PASS source pitches: ${file}, soprano starts on MIDI ${openingPitch}`);
}

const pitched = '<note><pitch><step>E</step><octave>4</octave></pitch><duration>1</duration><instrument id="voice" /></note>';
const drum = '<note><unpitched><display-step>C</display-step><display-octave>4</display-octave></unpitched><duration>1</duration><instrument id="drum" /></note>';
const mixed = `<score-partwise><part-list><score-part id="p"><part-name>Mixed</part-name><score-instrument id="voice"><instrument-name>Voice</instrument-name></score-instrument><score-instrument id="drum"><instrument-name>Drum</instrument-name></score-instrument><midi-instrument id="drum"><midi-unpitched>39</midi-unpitched></midi-instrument></score-part></part-list><part id="p"><measure number="1"><attributes><divisions>1</divisions><time><beats>2</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>${pitched}${drum}</measure></part></score-partwise>`;
const mixedScore = compiler.compileMusicXmlWithAlphaTab(mixed, alphaTab, {
  sourceFileId: "mixed", sourceRevision: "1",
});
assert.deepEqual(mixedScore.score.parts[0].events.map((event) => event.pitch), [64, 38],
  "pitched instrument references are corrected without changing unpitched MIDI mappings");
const percussionClef = mixed.replace('<sign>G</sign>', '<sign>percussion</sign>');
assert.equal(compiler.normalizePitchedInstrumentReferences(percussionClef), percussionClef);
const explicitDrum = mixed.replace('id="voice" />', 'id="drum" />');
assert.equal(compiler.normalizePitchedInstrumentReferences(explicitDrum), explicitDrum);

function xmlText(source, name) {
  return source.match(new RegExp(`<${name}>([^<]*)</${name}>`, "u"))?.[1]?.trim() ?? "";
}

const mxl = compiler.compileMusicXmlWithAlphaTab("PK\u0003\u0004", alphaTab, {
  sourceFileId: "compressed-container",
  sourceFileName: "compressed.mxl",
  sourceRevision: "fixture-v1",
});
assert.deepEqual(mxl.score.compatibility.reasons, ["unsupported_container"]);
assert.equal(
  compatibility.classifyMusicXmlCompatibility(mxl.score.compatibility),
  "BLOCKED",
);

console.table(rows);
console.log("PASS MusicXML exporter corpus: Sibelius, Dorico, MuseScore and Finale compile with non-empty coherent playback; MXL remains fail-closed");

async function importOutput(outputFiles, filename) {
  const file = outputFiles.find((candidate) =>
    candidate.path.replaceAll("\\", "/").endsWith(`/${filename}`),
  );
  assert.ok(file, `Missing bundled output: ${filename}`);
  return import(
    `data:text/javascript;base64,${Buffer.from(file.text).toString("base64")}`
  );
}
