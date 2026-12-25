import { build } from "esbuild";

await build({
  entryPoints: ["lib/musicxml-playback/server-worker.ts"],
  outfile: ".generated/musicxml-server-worker.cjs",
  bundle: true, platform: "node", format: "cjs", target: "node20",
});

await build({
  entryPoints: ["lib/musicxml-playback/browser-worker.ts"],
  outfile: "public/alphatab/musicxml-compiler-worker.js",
  banner: { js: "/*! alphaTab 1.8.3, MPL-2.0. Modified importer and sources at /licenses/SOURCES.txt */" },
  bundle: true, platform: "browser", format: "esm", target: "es2022", minify: true,
});
