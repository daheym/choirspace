# Third-party notices

Choirspace includes and uses software, fonts and sounds under separate
licenses. The [application license](LICENSE) covers the app and four scripts.
The separate [MuseScore QML exporter](public/downloads/musescore-plugins/ChoirspaceExportMeasurePlaybackMap.qml)
is [GPL-3.0-only](public/licenses/GPL-3.0.txt). It does not impose a non-commercial restriction on third-party files.
Keep the licenses, credits, change records and source links with your copy.

The installed alphaTab npm package includes optional SoundFonts under
its own terms. They are unused. Keep them out of public assets and
review their separate licences before conveying installed dependencies.

## What to keep on a deployed site

- The [source and notice index](public/licenses/SOURCES.txt) is served at
  `/licenses/SOURCES.txt`. It includes the application license URL. The
  site's legal page and document head link to license information.
- [License texts and credits](public/licenses/DEPENDENCIES.txt) group
  identical notices. They cover the application dependencies, including
  optional packages, nested libraries and selected build inputs. Individual
  components retain their own notices. Keep the materials under
  `public/alphatab/` and `public/licenses/` accessible to users.
- The [asset register](ASSET_LICENSES.md) covers samples, fonts, downloads,
  images, scores and generated files. The [dependency inventory](licenses/sbom.cdx.json)
  records package versions, npm distribution URLs, SHA-512 digests, license
  evidence and dependency edges. It uses CycloneDX 1.6.
- If you build new bundles, check their actual contents and refresh the
  notices. Include the terms for any extra software you install. Publishing
  containers, native binaries or development environments needs a separate
  check of the actual platform packages.

## Notation, audio and documents

| Component | Origin and license | What is distributed |
| --- | --- | --- |
| `@coderline/alphatab` 1.8.3 | [Source](https://github.com/CoderLine/alphaTab/tree/9d0142eee2b1175dfd36e839ddbd867aed9e454e), [MPL 2.0](public/alphatab/LICENSE) | Browser modules, worker, worklet and a locally built compiler worker. The [local TypeScript sources](public/licenses/ALPHATAB-SOURCE.json) map each upstream path to its file contents, including the modified importer. The [change record](public/alphatab/LOCAL_PATCHES.md), [readable module](public/alphatab/alphaTab.core.mjs), [patch](public/alphatab/tempo.patch) and [modified importer](public/alphatab/MusicXmlImporter.ts.txt) document the tempo fix. |
| SoundTouchJS 2.1.1 | [Source](https://github.com/cutterbl/SoundTouchJS/tree/d9e39a7ddcf74c7a145bbba45856f30068c82b79), MPL 2.0 | The browser uses the processor from `@soundtouchjs/audio-worklet`. [Source files](public/licenses/SOUNDTOUCH-SOURCE.txt) include core, worklet base and Lanczos interpolation. The offline loader belongs to Choirspace and uses the same processor bytes. |
| OpenSheetMusicDisplay 2.2.0 | [Source](https://github.com/opensheetmusicdisplay/opensheetmusicdisplay/tree/34059f116765ed9a8dba01c6a96c7a9677a045f0), BSD-3-Clause | Browser notation. Preserve PhonicScore's notices, disclaimer and non-endorsement terms. Credits include VexFlow 1.2.93 with upstream patches, JSZip 3.10.1 (MIT option), embedded pako 1.0.5 (MIT and Zlib), loglevel and typescript-collections. |
| react-pdf 10.4.1 and pdfjs-dist 5.4.296 | [React-PDF](https://github.com/wojtekmaj/react-pdf), MIT, [PDF.js](https://github.com/mozilla/pdf.js), Apache 2.0 | Local browser code and PDF.js worker. The notice collection includes licenses for the package's CMaps, fonts and optional OpenJPEG and QCMS resources. A default build does not copy the full resource directories. |
| FreePats Upright Piano KW | [CC0 1.0 Universal](public/licenses/CC0-1.0.txt) | [Recordings by Gonzalo and Roberto, credits and transformations](public/licenses/Upright-KW.txt). |

For files covered by the [Mozilla Public License 2.0](https://www.mozilla.org/MPL/2.0/),
leave the notices in place, keep their source under that license and tell
recipients of executable copies where to get the corresponding source.
If you change covered files, make the changed source available too. Do not
restrict recipients' rights in the covered source. The upstream revisions
and local files above are also listed in the web index. Keep a working copy
of each matching revision when updating or mirroring the site.

alphaTab's [embedded library credits](public/alphatab/LICENSE.header) include
TinySoundFont, SFZero, Haxe, SharpZipLib, NVorbis and libvorbis. See also
[the Xiph notice](public/licenses/Xiph-COPYING.txt) and
[additional credits](licenses/ADDITIONAL.txt). The OSMD npm bundle references
a companion notice file absent from the package. The [release map](https://github.com/opensheetmusicdisplay/opensheetmusicdisplay/releases/tag/2.2.0)
identifies patched VexFlow, JSZip, loglevel and typescript-collections.
The [JSZip build lock](https://github.com/Stuk/jszip/blob/v3.10.1/package-lock.json)
pins pako 1.0.5 inside the browser distribution, alongside lie 3.3.0,
immediate 3.0.6 and setimmediate 1.0.5. The separate pnpm dependency is
pako 1.0.11. The two versions share the MIT licence and zlib notices. Its license and identified
embedded library credits are included in the collected notices here.

## Application and build dependencies

- Next.js 16.5.3, React and React DOM 19.2.9, next-intl 4.13.0,
  `@supabase/ssr` 0.10.3, `@supabase/supabase-js` 2.106.2 and
  Serwist 9.5.11 use MIT licenses. Keep the copyright and permission
  notices, including for the generated service worker. Next.js includes
  compiled dependencies with additional licenses.
- The [package manifest](package.json) pins direct packages. The inventory
  covers 797 locked npm packages. Of these, 444 are reachable from regular
  dependencies, including 156 optional nodes. Another 353 are reachable
  only from development dependencies. The inventory describes dependency
  relationships. An individual build includes only some of these packages.
  Development tools can also contribute code to generated files.
- Sharp 0.35.6 (Apache 2.0) uses platform-specific native packages, including
  libvips 1.3.5 packages in the `@img/sharp-libvips-*` series under
  LGPL-3.0-or-later with further component licenses. This repository carries
  the package references. pnpm installs binaries separately. Before shipping
  a server image or native executable, review the actual platform notices,
  corresponding source, relinking and replacement requirements, including
  [LGPL 3](https://www.gnu.org/licenses/lgpl-3.0.html). Check the complete
  `THIRD-PARTY-NOTICES.txt` in any Next.js native image package you distribute.
- Development tools include Playwright, Supabase CLI, Tailwind CSS, ESLint
  and TypeScript. The inventory also identifies MPL-covered development
  packages such as Lightning CSS and ical.js. Browser binaries, development
  containers, database software and the host operating system are installed
  separately and have their own terms.
- In general, retain notices and disclaimers for permissive licenses.
  For Apache 2.0 include the license, applicable notices and prominent
  indications of changes. Respect BSD non-endorsement terms, the Zlib
  origin and change requirements, and font naming terms. Browser compatibility
  data in caniuse-lite 1.0.30001810 is compressed from [Can I use](https://caniuse.com/)
  by Alexis Deveria and contributors under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
  Keep credit, license and change information when sharing the data.
  Follow the actual texts for each work.

## Verify and update the catalog

Run `pnpm install --frozen-lockfile` and `pnpm run test:licenses`. The latter
is offline. It checks package identity, lockfile integrity against the
inventory, graph reachability, notices, the application license and selected
vendored assets. Review the [asset register](ASSET_LICENSES.md) separately.

To reproduce the full catalog, use Python 3.11+, PyYAML and curl in a clean
environment after the frozen install. On Windows substitute `python` for
`python3` if necessary. This step contacts the public npm registry for
locked packages absent on your platform. It checks those archives against
the lockfile and reads notice files without running package scripts.

```sh
python3 scripts/license-catalog.py --fetch-missing
```

For an intentional update, inspect changed packages and licensing first.
Use `--fetch-missing --write` to regenerate the inventory and collected
notices, review both diffs, and run the offline checks again. Review license
files, bundled source, embedded data, worker outputs, native dependencies,
source links and [additional credits](licenses/ADDITIONAL.txt) by hand.
A metadata declaration alone cannot establish redistribution rights.
