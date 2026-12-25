export type MusicXmlSpikeFixture = Readonly<{
  description?: string;
  descriptionKey?: "simpleSatb" | "satbPiano" | "repeats" | "tempo" | "complexVoices";
  id: string;
  source: string;
  sourceFileName?: string;
  title?: string;
}>;

type PartDefinition = Readonly<{
  id: string;
  instrumentName: string;
  measures: readonly string[];
  midiChannel: number;
  midiProgram?: number;
  name: string;
}>;

const quarterSteps = ["C", "D", "E", "F"] as const;

function note({
  alter,
  articulation,
  duration = 1,
  fermata = false,
  octave,
  staff,
  step,
  tie,
  type = "quarter",
  voice = 1,
}: {
  alter?: number;
  articulation?: "staccato";
  duration?: number;
  fermata?: boolean;
  octave: number;
  staff?: number;
  step: string;
  tie?: "start" | "stop";
  type?: "eighth" | "half" | "quarter" | "whole";
  voice?: number;
}) {
  const tieElement = tie ? `<tie type="${tie}"/>` : "";
  const notations = [
    tie ? `<tied type="${tie}"/>` : "",
    articulation ? `<articulations><${articulation}/></articulations>` : "",
    fermata ? "<fermata type=\"upright\"/>" : "",
  ].join("");
  const notation = notations ? `<notations>${notations}</notations>` : "";
  return `<note><pitch><step>${step}</step>${alter === undefined ? "" : `<alter>${alter}</alter>`}<octave>${octave}</octave></pitch>${tieElement}<duration>${duration}</duration><voice>${voice}</voice><type>${type}</type>${staff ? `<staff>${staff}</staff>` : ""}${notation}</note>`;
}

function attributes({
  clef = "G",
  divisions = 1,
  staves = 1,
}: {
  clef?: "F" | "G";
  divisions?: number;
  staves?: number;
} = {}) {
  if (staves === 2) {
    return `<attributes><divisions>${divisions}</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>`;
  }
  return `<attributes><divisions>${divisions}</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>${clef}</sign><line>${clef === "F" ? 4 : 2}</line></clef></attributes>`;
}

function tempo(bpm: number) {
  return `<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${bpm}</per-minute></metronome></direction-type><sound tempo="${bpm}"/></direction>`;
}

function dynamics(mark: "f" | "p", value: number) {
  return `<direction placement="below"><direction-type><dynamics><${mark}/></dynamics></direction-type><sound dynamics="${value}"/></direction>`;
}

function measure(
  number: string | number,
  contents: string,
  options: { implicit?: boolean } = {},
) {
  return `<measure number="${number}"${options.implicit ? ' implicit="yes"' : ""}>${contents}</measure>`;
}

function fourQuarters(
  steps: readonly string[],
  octave: number,
  options: { staff?: number; voice?: number } = {},
) {
  return steps
    .map((step) => note({ octave, staff: options.staff, step, voice: options.voice }))
    .join("");
}

function makeScore(title: string, parts: readonly PartDefinition[]) {
  const partList = parts
    .map(
      (part) => `<score-part id="${part.id}"><part-name>${part.name}</part-name><score-instrument id="${part.id}-I1"><instrument-name>${part.instrumentName}</instrument-name></score-instrument><midi-instrument id="${part.id}-I1"><midi-channel>${part.midiChannel}</midi-channel><midi-program>${part.midiProgram ?? 54}</midi-program><volume>80</volume><pan>0</pan></midi-instrument></score-part>`,
    )
    .join("");
  const scoreParts = parts
    .map((part) => `<part id="${part.id}">${part.measures.join("")}</part>`)
    .join("");

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="4.0"><work><work-title>${title}</work-title></work><identification><creator type="composer">Choirspace generated test fixture</creator><rights>CC0-1.0 generated fixture</rights><encoding><software>Choirspace architecture spike</software><encoding-date>2026-09-27</encoding-date></encoding></identification><part-list>${partList}</part-list>${scoreParts}</score-partwise>`;
}

function simpleVoiceMeasures(
  steps: readonly string[],
  octave: number,
  count: number,
  clef: "F" | "G",
) {
  return Array.from({ length: count }, (_, index) =>
    measure(
      index + 1,
      `${index === 0 ? attributes({ clef }) + tempo(96) : ""}${fourQuarters(
        steps.map((_, noteIndex) => steps[(noteIndex + index) % steps.length]),
        octave,
      )}`,
    ),
  );
}

const fixtureA = makeScore("Fixture A - generated SATB", [
  { id: "S-voice", instrumentName: "Choir Aahs", measures: simpleVoiceMeasures(["G", "A", "B", "C"], 5, 6, "G"), midiChannel: 1, name: "Soprano" },
  { id: "A-voice", instrumentName: "Choir Aahs", measures: simpleVoiceMeasures(["E", "F", "G", "A"], 4, 6, "G"), midiChannel: 2, name: "Alto" },
  { id: "T-voice", instrumentName: "Choir Aahs", measures: simpleVoiceMeasures(["C", "D", "E", "F"], 4, 6, "G"), midiChannel: 3, name: "Tenor" },
  { id: "B-voice", instrumentName: "Choir Aahs", measures: simpleVoiceMeasures(["C", "G", "A", "F"], 3, 6, "F"), midiChannel: 4, name: "Bass" },
]);

const satbPianoVoiceParts = [
  ["sop", "Soprano", 5, 1],
  ["alto", "Alto", 4, 2],
  ["tenor", "Tenor", 4, 3],
  ["bass", "Bass", 3, 4],
] as const;
const fixtureBParts: PartDefinition[] = satbPianoVoiceParts.map(
  ([id, name, octave, channel], partIndex) => ({
    id,
    instrumentName: "Choir Aahs",
    measures: Array.from({ length: 12 }, (_, measureIndex) =>
      measure(
        measureIndex + 1,
        `${measureIndex === 0 ? attributes({ clef: partIndex === 3 ? "F" : "G" }) + tempo(88) : ""}${fourQuarters(
          quarterSteps.map(
            (_, noteIndex) => quarterSteps[(noteIndex + measureIndex + partIndex) % 4],
          ),
          octave,
        )}`,
      ),
    ),
    midiChannel: channel,
    name,
  }),
);
fixtureBParts.push({
  id: "piano-grand",
  instrumentName: "Acoustic Grand Piano",
  measures: Array.from({ length: 12 }, (_, measureIndex) =>
    measure(
      measureIndex + 1,
      `${measureIndex === 0 ? attributes({ staves: 2 }) + tempo(88) : ""}${fourQuarters(
        ["C", "E", "G", "E"],
        5,
        { staff: 1 },
      )}<backup><duration>4</duration></backup>${fourQuarters(
        ["C", "G", "C", "G"],
        3,
        { staff: 2 },
      )}`,
    ),
  ),
  midiChannel: 5,
  midiProgram: 1,
  name: "Piano / accompaniment",
});
const fixtureB = makeScore("Fixture B - generated SATB and piano", fixtureBParts);

function repeatMeasures(octave: number, includeDirections: boolean) {
  return [
    measure(
      1,
      `${attributes()}${tempo(120)}${includeDirections ? '<barline location="left"><repeat direction="forward"/></barline>' : ""}${fourQuarters(["C", "D", "E", "F"], octave)}`,
    ),
    measure(2, fourQuarters(["G", "A", "G", "F"], octave)),
    measure(
      3,
      `${includeDirections ? '<barline location="left"><ending number="1" type="start"/></barline>' : ""}${fourQuarters(["E", "D", "C", "D"], octave)}${includeDirections ? '<barline location="right"><ending number="1" type="stop"/><repeat direction="backward"/></barline>' : ""}`,
    ),
    measure(
      4,
      `${includeDirections ? '<barline location="left"><ending number="2" type="start"/></barline>' : ""}${fourQuarters(["E", "F", "G", "C"], octave)}${includeDirections ? '<barline location="right"><ending number="2" type="stop"/></barline>' : ""}`,
    ),
  ];
}
const fixtureC = makeScore("Fixture C - generated repeat endings", [
  { id: "cantus", instrumentName: "Choir Aahs", measures: repeatMeasures(5, true), midiChannel: 1, name: "Cantus" },
  { id: "altus", instrumentName: "Choir Aahs", measures: repeatMeasures(4, true), midiChannel: 2, name: "Altus" },
]);

function tempoMeasures(octave: number) {
  return [
    measure(
      1,
      `${attributes()}${tempo(120)}${dynamics("p", 42)}${note({ articulation: "staccato", octave, step: "C" })}${fourQuarters(["D", "E", "F"], octave)}`,
    ),
    measure(2, fourQuarters(["G", "F", "E", "D"], octave)),
    measure(
      3,
      `${tempo(60)}${dynamics("f", 96)}${fourQuarters(["C", "E", "G", "E"], octave)}`,
    ),
    measure(
      4,
      `${fourQuarters(["D", "F", "A"], octave)}${note({ fermata: true, octave, step: "D" })}`,
    ),
  ];
}
const fixtureD = makeScore("Fixture D - generated tempo regions", [
  { id: "descant", instrumentName: "Choir Aahs", measures: tempoMeasures(5), midiChannel: 1, name: "Descant" },
  { id: "lower-choir", instrumentName: "Choir Aahs", measures: tempoMeasures(3), midiChannel: 2, name: "Lower choir" },
]);

const upperPickup = `${attributes()}${tempo(72)}${note({ duration: 1, octave: 5, step: "G", voice: 1 })}<backup><duration>1</duration></backup>${note({ duration: 1, octave: 4, step: "E", voice: 2 })}`;
const upperFullMeasure = (upperStep: string, lowerStep: string) =>
  `${note({ duration: 4, octave: 5, step: upperStep, type: "whole", voice: 1 })}<backup><duration>4</duration></backup>${note({ duration: 4, octave: 4, step: lowerStep, type: "whole", voice: 2 })}`;
const fixtureE = makeScore("Fixture E - generated voices pickup and ties", [
  {
    id: "upper-divisi",
    instrumentName: "Mixed Choir",
    measures: [
      measure(0, upperPickup, { implicit: true }),
      measure(1, upperFullMeasure("A", "F")),
      measure(2, upperFullMeasure("B", "G")),
      measure(3, upperFullMeasure("C", "A")),
    ],
    midiChannel: 1,
    name: "Upper Voices divisi",
  },
  {
    id: "low-voices",
    instrumentName: "Mixed Choir",
    measures: [
      measure(0, `${attributes({ clef: "F" })}${tempo(72)}${note({ octave: 3, step: "C" })}`, { implicit: true }),
      measure(1, note({ duration: 4, octave: 3, step: "G", tie: "start", type: "whole" })),
      measure(2, note({ duration: 4, octave: 3, step: "G", tie: "stop", type: "whole" })),
      measure(3, note({ duration: 4, octave: 3, step: "C", type: "whole" })),
    ],
    midiChannel: 2,
    name: "Low Voices",
  },
  {
    id: "continuo",
    instrumentName: "Acoustic Grand Piano",
    measures: [
      measure(0, `${attributes({ staves: 2 })}${tempo(72)}${note({ octave: 5, staff: 1, step: "C" })}<backup><duration>1</duration></backup>${note({ octave: 3, staff: 2, step: "C" })}`, { implicit: true }),
      ...[1, 2, 3].map((number) =>
        measure(
          number,
          `${fourQuarters(["C", "E", "G", "E"], 5, { staff: 1 })}<backup><duration>4</duration></backup>${fourQuarters(["C", "G", "C", "G"], 3, { staff: 2 })}`,
        ),
      ),
    ],
    midiChannel: 3,
    midiProgram: 1,
    name: "Continuo",
  },
]);

export const musicXmlSpikeFixtures: readonly MusicXmlSpikeFixture[] = [
  { descriptionKey: "simpleSatb", id: "a", source: fixtureA },
  { descriptionKey: "satbPiano", id: "b", source: fixtureB },
  { descriptionKey: "repeats", id: "c", source: fixtureC },
  { descriptionKey: "tempo", id: "d", source: fixtureD },
  { descriptionKey: "complexVoices", id: "e", source: fixtureE },
];
