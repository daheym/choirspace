# MusicXML test material

All seven files are original synthetic exercises generated with
`node scripts/generate-test-scores.mjs`. Verify with
`node scripts/generate-test-scores.mjs --check`.

The application and version labels in four XML headers are simulated metadata for testing source detection. No vendor application or external score was used to generate them. Passing these tests cannot establish compatibility with every export from those applications.

| File | Test coverage |
| --- | --- |
| `sibelius-grand-staff.xml` | Two piano staves with a time reset between voices |
| `dorico-beams.xml` | Eighth-note beams and two parts |
| `musescore-ties.musicxml` | Accidentals and ties across a bar line |
| `finale-four-voices.xml` | Four vocal parts and an older format label |
| `short-arcs.musicxml` | Per-note instruments, opening E4 and hidden notes |
| `five-lines.musicxml` | Four voices, accompaniment, repeat and tempo |
| `turning-steps.musicxml` | Sounding pitch with octave transposition |

The files are test inputs covered by the application license.
