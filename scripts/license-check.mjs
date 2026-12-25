import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const read = (file) => readFileSync(file, "utf8").replaceAll("\r\n", "\n");
const json = (file) => JSON.parse(read(file));
const digest = (data) => createHash("sha256").update(data).digest("hex");
const pkg = json("package.json");
const bom = json("licenses/sbom.cdx.json");
const properties = new Map(bom.metadata.properties.map(({ name, value }) => [name, value]));
const notices = read("public/licenses/DEPENDENCIES.txt");
const lock = read("pnpm-lock.yaml");
assert.equal(pkg.private, true);
assert.equal(pkg.author, "Daniel Hey");
const sources = read("public/licenses/SOURCES.txt");
for (const file of ["ALPHATAB-SOURCE.json", "SOUNDTOUCH-SOURCE.txt"]) {
  assert.ok(sources.includes("/licenses/" + file));
}
const tree = json("public/licenses/ALPHATAB-SOURCE.json");
assert.equal(Object.keys(tree).length, 505);
assert.equal(tree["packages/alphatab/src/importer/MusicXmlImporter.ts"], read("public/alphatab/MusicXmlImporter.ts.txt"));
assert.equal(digest(read("public/licenses/ALPHATAB-SOURCE.json")), "8d8996ba7b5de29b81db76ddbf1f8d3d2714c2c116991adccbd20c7e1d6c49fa");
assert.equal(digest(read("public/licenses/SOUNDTOUCH-SOURCE.txt")), "39639e8758a4cefb789c3bd2a0d5b8edbafee01609efb885e2e652a1aac627bb");
const downloads = read("components/admin/ChoirspacePluginDownloads.tsx");
const paths = [...downloads.matchAll(/path: "([^"]+)"/gu)].map(match => match[1]);
assert.equal(new Set(paths).size, 5);
assert.ok(downloads.includes("/downloads/musescore-plugins/ChoirspaceExportMeasurePlaybackMap.zip"));
assert.ok(downloads.includes("/licenses/GPL-3.0.txt"));
for (const path of paths) {
  const bytes = readFileSync("public/downloads/" + path);
  const manuscript = path.endsWith(".plg");
  if (manuscript) assert.equal(bytes.readUInt16LE(), 0xfeff);
  const text = bytes.toString(manuscript ? "utf16le" : "utf8");
  if (path === "musescore-plugins/ChoirspaceExportMeasurePlaybackMap.qml") {
    const gpl = read("public/licenses/GPL-3.0.txt");
    assert.equal(digest(gpl), "8ceb4b9ee5adedde47b31e975c1d90c73ad27b6b165a1dcd80c7c545eb65b903");
    assert.ok(text.includes("Copyright (c) 2026 Daniel Hey") && text.includes("SPDX-License-Identifier: GPL-3.0-only"));
    assert.ok(!text.includes("PolyForm") && sources.includes("GPL-3.0-only"));
    assert.equal(text.split("// COPYING\n")[1]?.replace(/^\/\//gmu, ""), gpl);
    assert.equal(digest(readFileSync("public/downloads/" + path.replace(".qml", ".zip"))),
      "32a09aeb3a86dc1682ac4cac79ac112b61f68c179f387a0083b67a5a0cd33d2b", "Review the QML source kit with scripts/package-musescore.py");
    continue;
  }
  for (const line of ["Copyright (c) 2026 Daniel Hey", "Licensed under the PolyForm Noncommercial License 1.0.0.",
    "https://polyformproject.org/licenses/noncommercial/1.0.0"]) {
    assert.ok(text.includes(line) && sources.includes(line), path);
  }
}
assert.equal(pkg.license, "PolyForm-Noncommercial-1.0.0");
assert.equal(digest(readFileSync("LICENSE")), "ffcca38841adb694b6f380647e15f17c446a4d1656fed51a1e2041d064c94cc8");
assert.equal(bom.metadata.component.version, pkg.version);
assert.equal(bom.metadata.component.name, pkg.name);
assert.equal(bom.metadata.component.licenses[0].license.id, pkg.license);
assert.equal(digest(lock), properties.get("choirspace:lock-sha256"), "Review the lockfile and regenerate the SBOM");
assert.equal(digest(notices), properties.get("choirspace:notices-sha256"), "Review browser notices");
const packages = lock.split("\npackages:\n")[1]?.split("\nsnapshots:\n")[0];
assert.ok(packages);
const records = [...packages.matchAll(/^  '?([^'\s]+)'?:\n    resolution: \{integrity: sha512-([^}]+)\}/gmu)];
assert.equal(records.length, [...packages.matchAll(/^  \S.*:$/gmu)].length, "Unreviewed lockfile format");
const inventory = new Map(records.map(([, id, hash]) => [id, Buffer.from(hash, "base64").toString("hex")]));
assert.ok(inventory.size > 0 && inventory.size === bom.components.length);
const graph = new Map(bom.dependencies.map(({ ref, dependsOn }) => [ref, dependsOn]));
const root = bom.metadata.component["bom-ref"];
assert.equal(graph.size, inventory.size + 1);
const direct = { ...pkg.dependencies, ...pkg.devDependencies };
assert.equal(graph.get(root).length, Object.keys(direct).length);
const visited = new Set();
const stack = [root];
while (stack.length) {
  const ref = stack.pop();
  if (visited.has(ref)) continue;
  assert.ok(graph.has(ref), "Unresolved dependency " + ref);
  visited.add(ref);
  stack.push(...graph.get(ref));
}
assert.equal(visited.size, graph.size);
for (const component of bom.components) {
  const name = [component.group, component.name].filter(Boolean).join("/");
  const key = name + "@" + component.version;
  assert.ok(visited.has(component.purl) && component.purl === component["bom-ref"]);
  assert.ok(component.licenses[0]?.expression && !/UNKNOWN|UNLICENSED/u.test(component.licenses[0].expression));
  assert.equal(component.hashes[0].alg, "SHA-512");
  assert.equal(inventory.get(key), component.hashes[0].content, key);
  assert.ok(inventory.delete(key));
  if (graph.get(root).includes(component.purl)) {
    assert.equal(direct[name], component.version);
    assert.equal(json("node_modules/" + name + "/package.json").version, direct[name]);
  }
}
assert.equal(inventory.size, 0);
for (const name of ["pdfjs-dist", "react-pdf", "vexflow", "jszip", "pako", "opensheetmusicdisplay", "geist",
  "@coderline/alphatab", "@supabase/supabase-js", "@supabase/ssr", "@soundtouchjs/audio-worklet", "serwist", "react"]) {
  assert.ok(notices.includes(name + "@"), "Missing notice for " + name);
}
const alpha = "node_modules/@coderline/alphatab/";
for (const file of ["alphaTab.mjs", "alphaTab.worker.mjs", "alphaTab.worklet.mjs", "font/Bravura-OFL.txt",
  "font/Bravura-FONTLOG.txt", "font/Bravura-OFL-FAQ.txt", "font/Bravura.svg", "font/Bravura.otf", "font/Bravura.eot",
  "font/Bravura.woff", "font/Bravura.woff2",
  "LICENSE", "LICENSE.header"]) {
  const original = alpha + (file.startsWith("LICENSE") ? "" : "dist/") + file;
  const local = "public/alphatab/" + file;
  const binary = /\.(?:sf2|woff2?|otf|eot)$/iu.test(file);
  assert.equal(digest(binary ? readFileSync(local) : read(local)), digest(binary ? readFileSync(original) : read(original)), file);
}
execFileSync(process.execPath, ["scripts/piano-bank-check.mjs"], { stdio: "inherit" });
assert.ok(notices.includes(read("public/licenses/CC0-1.0.txt").trim()));
const original = read(alpha + "dist/alphaTab.core.mjs");
const moduleText = read("public/alphatab/alphaTab.core.mjs");
const modified = original
  .replace("\t\t\t\tthis._parseMetronome(direction, masterBar, getRatioPosition());",
    "\t\t\t\t// Choirspace tempo patch: explicit playback tempo wins over display markings.\n" +
    "\t\t\t\tif (!(tempo > 0)) this._parseMetronome(direction, masterBar, getRatioPosition());")
  .replace("\t\tlet perMinute = -1;", "\t\tlet perMinute = -1;\n\t\tlet dots = 0;")
  .replace("\t\t}\n\t\tif (unit !== null && perMinute > 0)", '\t\t\tcase "beat-unit-dot":\n\t\t\t\tdots++;\n\t\t\t\tbreak;\n\t\t}\n\t\tif (unit !== null && perMinute > 0)')
  .replace("\t\t\ttempoAutomation.value = perMinute * (unit / 4);",
    "\t\t\t// Choirspace tempo patch: convert the written beat (including dots) to quarters.\n" +
    "\t\t\ttempoAutomation.value = perMinute * (MidiUtils.toTicks(unit) / MidiUtils.QuarterTime) * (2 - 2 ** -dots);");
assert.equal(digest(moduleText), digest(modified), "Review alphaTab changes against local source and patch");
for (const file of ["MusicXmlImporter.ts.txt", "tempo.patch"]) {
  const content = read("public/alphatab/" + file);
  assert.ok(content.includes("2 - 2 ** -dots") && content.includes("if (!(tempo > 0))"));
}
const processorHash = digest(readFileSync(new URL(import.meta.resolve("@soundtouchjs/audio-worklet/processor"))));
assert.ok(read("lib/voice-mixer/pitch-worklet.ts").includes(processorHash), "Verify SoundTouch license, source and processor hash after updating");
assert.ok(read("public/licenses/SOUNDTOUCH-SOURCE.txt").includes("SoundTouchProcessorBase.ts"));
assert.ok(read("public/licenses/SOURCES.txt").includes("MusicXmlImporter.ts.txt"));
console.log("LICENSES|PASS|" + bom.components.length + " npm packages, reachable graph, license and bundled asset checks");
