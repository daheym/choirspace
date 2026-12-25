import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { build } from "esbuild";

async function importTs(entry) {
  const result = await build({ entryPoints: [entry], bundle: true, write: false, platform: "node", format: "esm" });
  return import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].contents).toString("base64")}`);
}
const [playback, views] = await Promise.all([importTs("lib/playback-import.ts"), importTs("lib/admin/list-views.ts")]);
for (const names of [["Sopran", "Alt", "Tenor", "Bass"], ["Soprano", "Alto", "Tenor", "Bass"]]) {
  const groups = names.map((name, i) => ({ id: String(i), name, shortName: name[0] }));
  for (const [name, id] of [["Sopran", "0"], ["Soprano", "0"], ["Alt", "1"], ["Alto", "1"], ["Tenor", "2"], ["Bass", "3"], ["Basso", "3"]]) {
    assert.equal(playback.suggestVoiceGroup(`01_Motet_${name}.mp3`, groups).voiceGroupId, id, `${names}: ${name}`);
  }
  for (const file of ["Waltz.mp3", "Christmas.mp3", "bassoon.mp3", "fantastic.mp3", "01_Motet.mp3", "Sopran_Alto.mp3"]) {
    assert.equal(playback.suggestVoiceGroup(file, groups).voiceGroupId, null, file);
  }
}
const divided = [
  { id: "s1", name: "Sopran 1", shortName: "S1" },
  { id: "s2", name: "Sopran 2", shortName: "S2" },
  { id: "a1", name: "Alt 1", shortName: "A1" },
  { id: "a2", name: "Alt 2", shortName: "A2" },
];
for (const [file, id] of [["01_Motet_Soprano_I.mp3", "s1"], ["02_Motet_Sopran_II.mp3", "s2"], ["Motet_Sopr2.mp3", "s2"], ["Motet_Alto2.mp3", "a2"], ["Motet_Alt_I.mp3", "a1"], ["Motet_A2_take3.mp3", "a2"], ["Motet_Soprano.mp3", null], ["Motet_Soprano_3.mp3", null], ["S1_S2.mp3", null]]) {
  assert.equal(playback.suggestVoiceGroup(file, divided).voiceGroupId, id, file);
}
assert.equal(playback.suggestVoiceGroup("Song_S2.mp3", divided.map(({id, name}) => ({id, name}))).voiceGroupId, "s2");
for (const name of ["Klavier", "Piano", "Accompaniment", "Begleitung", "Guitar", "Gitarre", "Bass_Guitar", "E-Bass", "Kontrabass", "Organ", "Orgel", "Drums", "Schlagzeug", "Flöte", "Tenor_Saxophone", "Alto_Sax", "Violin", "Bassoon"]) {
  assert.equal(playback.suggestPlaybackTrackRole(`03_Motet_${name}.mp3`), "accompaniment", name);
}
for (const name of ["Sopran", "Alto", "Tenor", "Bass", "Soprano_with_piano", "Alt_mit_Klavier"]) {
  assert.equal(playback.suggestPlaybackTrackRole(`03_Motet_${name}.mp3`), "voice", name);
}

const calendar = views.splitAdminCalendarEvents([
  { id: "past", starts_at: "2026-09-01T10:00:00Z", ends_at: null },
  { id: "ongoing", starts_at: "2026-09-01T10:00:00Z", ends_at: "2026-09-10T10:00:00Z" },
  { id: "future", starts_at: "2026-09-12T10:00:00Z" },
  { id: "explicitArchive", starts_at: "2026-09-11T10:00:00Z", archived_at: "2026-09-02T10:00:00Z" },
], Date.parse("2026-09-06T10:00:00Z"));
assert.deepEqual(calendar.upcoming.map(e => e.id), ["ongoing", "future"]);
assert.deepEqual(calendar.archived.map(e => e.id), ["explicitArchive", "past"]);

const practiceAssignments = views.splitAdminPracticeAssignments([
  { id: "undated", due_at: null },
  { id: "future", due_at: "2026-09-07T10:00:00Z" },
  { id: "due-now", due_at: "2026-09-06T10:00:00Z" },
  { id: "past", due_at: "2026-09-01T10:00:00Z" },
], Date.parse("2026-09-06T10:00:00Z"));
assert.deepEqual(practiceAssignments.active.map(({ id }) => id), ["undated", "future"]);
assert.deepEqual(practiceAssignments.due.map(({ id }) => id), ["due-now", "past"]);

const recordings = [
  { id: "1", title: "Zulu", piece_id: "p1", project_id: "c1", pieces: { title: "Alpha" }, projects: { title: "Winter" }, recording_date: "2026-01-01", created_at: null },
  { id: "2", title: "Alpha", piece_id: "p2", project_id: "c2", pieces: { title: "Zulu" }, projects: { title: "Summer" }, recording_date: null, created_at: "2026-09-01" },
  { id: "3", title: "Beta", piece_id: null, project_id: null, recording_date: null, created_at: null },
];
const ids = (filters) => views.selectAdminRecordings(recordings, { piece: "", concert: "", sort: "recent", ...filters }, "en").map(r => r.id);
assert.deepEqual(ids({}), ["2", "1", "3"]);
assert.deepEqual(ids({ sort: "alphabetical" }), ["2", "3", "1"]);
assert.deepEqual(ids({ sort: "piece" }), ["1", "2", "3"]);
assert.deepEqual(ids({ sort: "concert" }), ["2", "1", "3"]);
assert.deepEqual(ids({ piece: "p1", concert: "c2" }), []);
assert.deepEqual(ids({ piece: "p1", concert: "c1" }), ["1"]);
assert.deepEqual(ids({ piece: "other-tenant-piece" }), []);
assert.deepEqual(recordings.map(r => r.id), ["1", "2", "3"]);

const pluginBytes = readFileSync("public/downloads/sibelius-plugins/BatchExportInstrumentAudio.plg");
assert.equal(pluginBytes.readUInt16LE(0), 0xfeff, "Sibelius plugin preserves UTF-16LE BOM");
assert.ok(pluginBytes.length > 10_000);
const plugin = pluginBytes.toString("utf16le");
assert.match(plugin, /SaveAsCompressedAudio\(filename, True, True, '192kbps', '44\.1kHz'\)/);
assert.match(plugin, /staff\.MuteMode = mutes\[i\]/);
assert.match(plugin, /staff\.Solo = solos\[i\]/);
assert.match(plugin, /NumStavesInSameInstrument/);
assert.doesNotMatch(plugin, /with_piano|pianoStaffCount/);
const downloads = readFileSync("components/admin/ChoirspacePluginDownloads.tsx", "utf8");
for (const [, path] of downloads.matchAll(/path: "([^"]+)"/g)) assert.ok(existsSync(`public/downloads/${path}`), path);
const ownerNavigation = readFileSync("lib/owner-navigation.ts", "utf8");
assert.match(ownerNavigation, /ownerMembers/u);
assert.match(ownerNavigation, /ownerSettings/u);
assert.doesNotMatch(ownerNavigation, /ownerPlan|ownerBilling|ownerLifecycle/);
console.log("Admin workflow checks passed: multilingual matching, ambiguous names, calendar periods, assignment due views, recording filters/order, plugin assets, and owner navigation.");
