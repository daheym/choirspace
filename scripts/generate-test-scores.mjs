import { readFileSync, writeFileSync } from "node:fs";
import { strict as assert } from "node:assert";

// Original exercises. The encoding labels test exporter detection and do
// not identify the tool used here. No imported scores or third-party files.
const examples = [
  ["sibelius-grand-staff.xml", "Sibelius 7.1.3", "3.0", "grand", 96, 1],
  ["dorico-beams.xml", "Dorico 4.0.0.5342", "3.1", "beams", 108, 2],
  ["musescore-ties.musicxml", "MuseScore 4.5.2", "4.0", "tie", 100, 2],
  ["finale-four-voices.xml", "Finale for Macintosh", "2.0", "voices", 92, 4],
  ["short-arcs.musicxml", "Choirspace fixture", "4.0", "instruments", 120, 3],
  ["five-lines.musicxml", "Choirspace fixture", "4.0", "repeat", 180, 5],
  ["turning-steps.musicxml", "Choirspace fixture", "4.0", "transpose", 112, 3],
];

const upper = [64,69,67,71,65,69,67,64,67,72,69,74,69,71,67,69];
const lower = [52,55,60,55,53,57,55,52,55,57,53,59,53,55,52,57];
const pitchNames = "CCDDEFFGGAAB";

function note(midi, { beam, tie, staff, ref, hidden }) {
  const alter = [1,3,6,8,10].includes(midi % 12);
  return `<note${hidden ? ' print-object="no"' : ""}>`
    + `<pitch><step>${pitchNames[midi % 12]}</step>${alter ? "<alter>1</alter>" : ""}<octave>${Math.floor(midi / 12) - 1}</octave></pitch>`
    + `<duration>${beam ? 1 : 2}</duration>`
    + (tie ? `<tie type="${tie}"/>` : "")
    + (ref ? `<instrument id="${ref}"/>` : "")
    + `<voice>${staff || 1}</voice><type>${beam ? "eighth" : "quarter"}</type>`
    + (alter ? "<accidental>sharp</accidental>" : "")
    + (staff ? `<staff>${staff}</staff>` : "")
    + (beam ? `<beam number="1">${beam}</beam>` : "")
    + (tie ? `<notations><tied type="${tie}"/></notations>` : "")
    + "</note>";
}

function generate([file, producer, version, mode, tempo, count]) {
  const grand = mode === "grand";
  const parts = Array.from({ length: count }, (_, n) => ({
    id: "P" + (n + 1), number: n,
    name: grand ? "Piano" : ["Soprano", "Alto", "Tenor", "Bass", "Piano"][n],
  }));
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    "<!-- Generated exercise. The software tag is a simulated exporter signature. -->",
    `<score-partwise version="${version}">`,
    `<work><work-title>Test exercise - ${file.split(".")[0]}</work-title></work>`,
    `<identification><encoding><software>${producer}</software></encoding></identification>`,
    "<part-list>",
  ];
  for (const { id, number, name } of parts) {
    lines.push(`<score-part id="${id}"><part-name>${name}</part-name>`,
      `<score-instrument id="${id}-I1"><instrument-name>${name}</instrument-name></score-instrument>`,
      `<midi-instrument id="${id}-I1"><midi-channel>${number + 1}</midi-channel><midi-program>${name === "Piano" ? 1 : 53}</midi-program></midi-instrument></score-part>`);
  }
  lines.push("</part-list>");
  for (const { id, number } of parts) {
    const transpose = mode === "transpose" && number === 2;
    lines.push(`<part id="${id}">`);
    for (let measure = 1; measure <= 8; measure++) {
      lines.push(`<measure number="${measure}">`);
      if (measure === 1) {
        lines.push("<attributes><divisions>2</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time>",
          grand ? '<staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef>'
            : number >= 2 && !transpose ? "<clef><sign>F</sign><line>4</line></clef>" : "<clef><sign>G</sign><line>2</line></clef>",
          transpose ? "<transpose><diatonic>0</diatonic><chromatic>0</chromatic><octave-change>-1</octave-change></transpose>" : "",
          "</attributes>");
        if (mode === "repeat") lines.push('<barline location="left"><repeat direction="forward"/></barline>');
        if (!number) lines.push(`<direction><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${tempo}</per-minute></metronome></direction-type><sound tempo="${tempo}"/></direction>`);
      }
      const beam = mode === "beams";
      for (let j = 0; j < (beam ? 8 : 4); j++) {
        const pos = ((measure - 1) * (beam ? 8 : 4) + j) % 16;
        const tied = mode === "tie" && ((measure === 1 && j === 3) || (measure === 2 && j === 0));
        let midi = number >= 2 ? lower[pos] - (number === 3 ? 5 : 0) : upper[pos] - number * 4;
        if (tied) midi = number === 0 ? 66 : 61;
        if (mode === "repeat" && !number) midi += 3;
        if (mode === "transpose") midi += transpose ? 12 : 1;
        lines.push(note(midi, {
          beam: beam ? ["begin","continue","continue","end"][j % 4] : "",
          tie: tied ? (measure === 1 ? "start" : "stop") : "",
          ref: count >= 3 && mode !== "voices" ? id + "-I1" : "",
          hidden: mode === "instruments" && number === 2 && measure === 6 && j === 2,
          staff: grand ? 1 : 0,
        }));
      }
      if (grand) {
        lines.push("<backup><duration>8</duration></backup>");
        for (let j = 0; j < 4; j++) lines.push(note(lower[(measure * 4 + j) % 16], { staff: 2 }));
      }
      if (mode === "repeat" && measure === 4) lines.push('<barline location="right"><repeat direction="backward"/></barline>');
      lines.push("</measure>");
    }
    lines.push("</part>");
  }
  return [...lines, "</score-partwise>", ""].filter(line => line).join("\n") + "\n";
}

for (const item of examples) {
  const target = new URL("../tests/fixtures/musicxml-exporters/" + item[0], import.meta.url);
  const score = generate(item);
  if (process.argv.includes("--check")) {
    assert.equal(readFileSync(target, "utf8").replaceAll("\r\n", "\n"), score);
  } else {
    writeFileSync(target, score);
  }
}
console.log("Synthetic MusicXML fixtures verified", examples.length);
