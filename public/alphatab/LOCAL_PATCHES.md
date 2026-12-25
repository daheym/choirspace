# Local alphaTab 1.8.3 tempo correction

`alphaTab.core.mjs` carries a focused MusicXML importer correction (2026-09-22).
Original license and attribution remain in the file and `LICENSE`.

- `_parseMetronome` converts note duration to quarter-note units with
  `MidiUtils.toTicks(unit) / MidiUtils.QuarterTime`, rather than `unit / 4`.
- Count `beat-unit-dot` children and multiply by `2 - 2 ** -dots`.
- `_parseDirection` uses the metronome marking only if the same direction has
  no positive explicit `<sound tempo>`. Explicit playback tempo is authoritative;
  mismatched display markings must not create conflicting MIDI tempo events.

See [upstream issue 2798](https://github.com/CoderLine/alphaTab/issues/2798).
The `@coderline/alphatab` package in node_modules is not modified; the app imports
this self-hosted browser runtime. Do not replace it with an unpatched package
copy during an asset refresh. On upgrade, review whether upstream fixes cover
all three cases, then remove the local patch only when
`pnpm run test:score-tempo` passes against the replacement asset. The regression
loads this exact runtime and checks its generated MIDI, including dotted and
non-quarter markings, explicit tempo precedence and later score tempo changes.

## Source for this build

The files retain their MPL-2.0 terms. The [unminified module](alphaTab.core.mjs)
is edited directly. The [exact patch](tempo.patch) applies to the npm package
dist file. [MusicXmlImporter.ts.txt](MusicXmlImporter.ts.txt) also contains the
equivalent modified TypeScript for the [original upstream importer](https://github.com/CoderLine/alphaTab/blob/9d0142eee2b1175dfd36e839ddbd867aed9e454e/packages/alphatab/src/importer/MusicXmlImporter.ts).
The [full upstream source](https://github.com/CoderLine/alphaTab/tree/9d0142eee2b1175dfd36e839ddbd867aed9e454e)
matches tag v1.8.3. See [the license](LICENSE) and [integrated libraries](LICENSE.header).
The [local source map of paths to TypeScript text](../licenses/ALPHATAB-SOURCE.json)
contains every file from the pinned `packages/alphatab/src/` tree with
the importer replaced by the modified copy above. Read it with any JSON
parser. The source remains under MPL-2.0. Keep these materials on the site whenever you serve the browser worker.
