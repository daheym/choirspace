# Assets and downloads

Keep [third-party notices](THIRD_PARTY_NOTICES.md) with the matching assets.
The [application terms](LICENSE) cover the app, four tools listed below and project
documentation. Preserve the [brand guidance](TRADEMARKS.md) and separate
component terms. Daniel Hey permits his presentation scores to appear in
Choirspace screenshots and documentation. This permission covers those
illustrations. It grants no standalone rights to compositions, arrangements,
engraved scores or recordings. User uploads remain subject to their own rights.

## Application assets

| Files | Origin and handling |
| --- | --- |
| [Choirspace wordmark and symbol](public/brand/choirspace-logo.svg), [app icons](public/icons) | Project artwork. The five PNGs provide Apple, regular and maskable home-screen icons. Respect the separate brand guidance. The operator's own public choir logo is stored in the operator's project. |
| [Documentation images](docs/images) | The four English and German images of initial setup and participation were captured locally with synthetic details. They depict the application and its fonts. Refresh them using an isolated test choir. |
| [MusicXML tests](tests/fixtures/musicxml-exporters/PROVENANCE.md) | Seven original exercises generated from [test code](scripts/generate-test-scores.mjs). Exporter labels are test metadata. |
| [Offline score](scripts/fixtures/offline-protected-media-fixture.pdf) | An original one-page vector singing exercise titled *Open windows*. It references standard PDF fonts and embeds no commercial score or font program. |
| [Mixer tests](scripts/fixtures/voice-mixer-audio.md) | Two synthetic mono sine waves at 440 Hz and 660 Hz. No performance is sampled. The linked recipe uses a separately installed encoder. |
| [SQL repertoire](supabase/tests/synthetic_repertoire.sql) and in-memory test media | Synthetic data for disposable tests only. A new choir starts without a demonstration library. |

## Fonts, audio and rendering

| Asset | License and provenance |
| --- | --- |
| [Bravura](public/alphatab/font) | Unmodified EOT, OTF, SVG, WOFF and WOFF2 assets from alphaTab 1.8.3. Copyright © 2015 Steinberg Media Technologies GmbH. Preserve the [SIL OFL 1.1](public/alphatab/font/Bravura-OFL.txt), [font log](public/alphatab/font/Bravura-FONTLOG.txt) and Reserved Font Name “Bravura”. |
| Geist Sans and Mono | Local webfonts from [geist](https://github.com/vercel/geist-font) 1.10.0. SIL OFL 1.1. Retain the copyright and license in the [notice collection](public/licenses/DEPENDENCIES.txt). |
| Music glyphs | OpenSheetMusicDisplay uses VexFlow and its integrated glyphs. See [additional credits](licenses/ADDITIONAL.txt) for VexFlow and [Gonville](https://www.chiark.greenend.org.uk/~sgtatham/gonville/). |
| [Piano bank](lib/practice/upright-kw/README.md) | FreePats Upright Piano KW, recorded by Gonzalo and Roberto, edited by Roberto. [CC0 1.0 Universal](public/licenses/CC0-1.0.txt). See [source and changes](public/licenses/Upright-KW.txt). |
| Notation, PDF and playback code | The [component table](THIRD_PARTY_NOTICES.md#notation-audio-and-documents) covers the browser modules, workers, worklets and source obligations. The browser builds playback events from the operator's music. No separate MIDI repertoire, full sound bank or demo recording is required. |

Keep OFL fonts under their own license. Include the copyright and license
with copies, respect Reserved Font Names on modified versions and do not
sell the fonts on their own. Retain notices for additional fonts or decoders
if you enable optional PDF.js resources.

## Optional notation downloads

These are source files. Review any script before installing it and work
with a copy of the score. The application does not include the notation
products or a license to run them.

- The [MuseScore Python voice exporter](public/downloads/musescore-plugins/choirspace_export_voices.py)
  uses [PolyForm Noncommercial 1.0.0](LICENSE). Keep the terms or URL.
- The [QML measure-map plug-in](public/downloads/musescore-plugins/ChoirspaceExportMeasurePlaybackMap.qml)
  by Daniel Hey is separate editable source under [GPL-3.0-only](public/licenses/GPL-3.0.txt).
  Distribute the [source kit](public/downloads/musescore-plugins/ChoirspaceExportMeasurePlaybackMap.zip)
  with COPYING. Run `python scripts/package-musescore.py` to verify it.
  Studio 4 is recommended. MuseScore 3 API support does not authorize
  combined redistribution with GPLv2-only hosts.
  Check the relevant [plugin API](https://musescore.github.io/MuseScore_PluginAPI_Docs/plugins/html/)
  and terms of the installed software before combining or redistributing it.
- The [Sibelius tools](public/downloads/sibelius-plugins) include the
  instrument, voice-with-piano and measure-map exporters. They are
  Choirspace ManuScript source files under the application terms. Keep
  their UTF-16 encoding. The [ManuScript guide](https://resources.avid.com/SupportFiles/Sibelius/2024.6/ManuScript_Language_Guide.pdf)
  describes the host interface.

The browser-based measure recorder also works without either host. Check
the rights to each original score and any recording, adaptation or export
before sharing it with members or enabling offline copies. Linking to a
video does not confer redistribution rights.
