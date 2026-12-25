import assert from "node:assert/strict";
import { build } from "esbuild";
import * as alphaTab from "../public/alphatab/alphaTab.core.mjs";

const { outputFiles } = await build({
  entryPoints: ["lib/practice/tone-playback.ts"], bundle: true,
  platform: "node", format: "esm", write: false,
});
const { buildPlaybackTimeline, getPlaybackSpeed } = await import(
  `data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString("base64")}`,
);
const compiledModule = await build({
  entryPoints: ["lib/musicxml-playback/compiler.ts"], bundle: true,
  platform: "node", format: "esm", write: false,
});
const { compileMusicXmlWithAlphaTab } = await import(
  `data:text/javascript;base64,${Buffer.from(compiledModule.outputFiles[0].text).toString("base64")}`,
);
const marking = (unit, bpm, dots = 0, sound) => `<direction><direction-type><metronome>
  <beat-unit>${unit}</beat-unit>${"<beat-unit-dot/>".repeat(dots)}<per-minute>${bpm}</per-minute>
  </metronome></direction-type>${sound === undefined ? "" : `<sound tempo="${sound}"/>`}</direction>`;
const notes = ["C", "D", "E", "F"].map(step => `<note><pitch><step>${step}</step><octave>4</octave></pitch>
  <duration>1</duration><type>quarter</type></note>`).join("");
function load(directions, writtenNotes = notes, divisions = 1) {
  const xml = `<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Voice</part-name>
  </score-part></part-list><part id="P1">${directions.map((direction, i) => `<measure number="${i + 1}">
  ${i === 0 ? `<attributes><divisions>${divisions}</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>` : ""}
  ${direction}${writtenNotes}</measure>`).join("")}</part></score-partwise>`;
  const settings = new alphaTab.Settings();
  const score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(new TextEncoder().encode(xml), settings);
  const midi = new alphaTab.midi.MidiFile();
  new alphaTab.midi.MidiFileGenerator(score, settings, new alphaTab.midi.AlphaSynthMidiFileHandler(midi)).generate();
  const timeline = buildPlaybackTimeline(midi, 90, alphaTab.midi.MidiEventType);
  const compiled = compileMusicXmlWithAlphaTab(xml, alphaTab, { sourceFileId: "tempo", sourceRevision: "1" }).score;
  assert.equal(compiled.compatibility.playable, true);
  near(compiled.tempoMap[0].bpm, timeline.initialTempoBpm, "part-aware player imports the same starting tempo");
  for (const [index, note] of compiled.parts[0].events.entries()) {
    near(note.startScoreTime * 1000, timeline.tones[index].startMs, "part-aware player preserves imported tempo changes");
  }
  return { score, timeline, compiled };
}
function near(actual, expected, message) {
  assert.ok(Math.abs(actual - expected) < 0.01, `${message}: ${actual} != ${expected}`);
}
for (const [unit, bpm, dots, quarterBpm] of [
  ["quarter", 120, 0, 120], ["eighth", 120, 0, 60],
  ["half", 60, 0, 120], ["quarter", 80, 1, 120],
  ["quarter", 80, 2, 140], ["breve", 15, 0, 120],
]) {
  for (const explicit of [undefined, quarterBpm]) {
    const { score, timeline } = load([marking(unit, bpm, dots, explicit)]);
    near(timeline.initialTempoBpm, quarterBpm, `${unit} dots=${dots}: imported quarter BPM`);
    assert.equal(score.masterBars[0].tempoAutomations.length, 1, "display and sound must not create competing tempos");
    const speed = getPlaybackSpeed(timeline, 90);
    near((timeline.tones[1].startMs - timeline.tones[0].startMs) / speed, 60_000 / 90,
      "90 on the control means 90 quarter notes/min regardless of the score or configured default");
  }
}
const { timeline: changing } = load([marking("quarter", 120), marking("quarter", 60)]);
const speed = getPlaybackSpeed(changing, 90);
near((changing.tones[1].startMs - changing.tones[0].startMs) / speed, 60_000 / 90, "opening tempo");
near((changing.tones[5].startMs - changing.tones[4].startMs) / speed, 60_000 / 45, "later written half-speed tempo is preserved");
near(load([marking("quarter", 120, 0, 100)]).timeline.initialTempoBpm, 100, "explicit MusicXML playback tempo wins");
near(load([""]).compiled.tempoMap[0].bpm, 120, "unmarked MusicXML uses the importer default, not a guessed text tempo");
const rhythm = [[2, "quarter", ""], [1, "eighth", ""], [3, "quarter", "<dot/>"], [2, "quarter", ""]]
  .map(([duration, type, dot]) => `<note><pitch><step>C</step><octave>4</octave></pitch><duration>${duration}</duration><type>${type}</type>${dot}</note>`).join("");
const { timeline: rhythmic } = load([marking("quarter", 120)], rhythm, 2);
for (const [index, quarters] of [1, 0.5, 1.5].entries()) {
  near((rhythmic.tones[index + 1].startMs - rhythmic.tones[index].startMs) / getPlaybackSpeed(rhythmic, 90),
    quarters * 60_000 / 90, "quarter/eighth/dotted-quarter rhythm preserves written note values");
}
const fallback = buildPlaybackTimeline({ division: 480, tracks: [{ events: [
  { tick: 0, type: alphaTab.midi.MidiEventType.NoteOn, channel: 0, noteKey: 60, noteVelocity: 100 },
  { tick: 480, type: alphaTab.midi.MidiEventType.NoteOff, channel: 0, noteKey: 60 },
] }] }, 90, alphaTab.midi.MidiEventType);
near(fallback.initialTempoBpm, 90, "no tempo event uses fallback");
near(fallback.tones[0].endMs / getPlaybackSpeed(fallback, 120), 500, "fallback still allows absolute BPM selection");
console.log("PASS actual alphaTab MusicXML→MIDI→timeline: absolute quarter BPM, non-quarter/dotted markings, explicit tempo precedence, proportional changes and fallback");
