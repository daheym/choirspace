import assert from "node:assert/strict";
import { build } from "esbuild";

async function load(entry) {
  const result = await build({ entryPoints: [entry], bundle: true, platform: "node", format: "esm", write: false });
  return import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}`);
}
const { sessionItem: item, generatePracticeSession: generate, selectionWeight, advanceSession, readSessionPosition, sessionQuery } = await load("lib/practice/session.ts");
const { aggregateSessionCandidates } = await load("lib/practice/session-eligibility.ts");
const { offlineSessionCandidates } = await load("lib/practice/session-offline.ts");
const { memberPracticeManifest } = await load("lib/practice/session-offline.ts");
const { filterPieceMemberAudience } = await load("lib/pieces/member-audience.ts");
const { configureSessionCandidates: configure, defaultGuidedPracticeSettings: defaults, parseGuidedPracticeSettings: parseSettings } = await load("lib/practice/session-settings.ts");
let checks = 0;
function check(name, fn) { fn(); checks++; console.log(`PASS ${name}`); }
const pool = [item("warmup", "w", "Warmup"), item("warmup", "w2", "Warmup 2"),
  item("assignment", "a", "Assignment", { practiceSectionId: "s" }),
  item("passage", "s", "Duplicate passage", { practiceSectionId: "s" }),
  item("passage", "s2", "Passage", { practiceSectionId: "s2" }),
  item("exercise", "e", "Exercise"), item("piece", "p", "Piece"), item("theory", "t", "Theory"), item("theory", "t2", "Theory 2")];
const options = { random: () => 0.5, now: 1000000 };
for (const minutes of [10, 15, 20]) check(`${minutes} minute bounded diverse session`, () => {
  for (const random of [0, 0.2, 0.5, 0.8, 0.999]) {
    const result = generate(pool, minutes, { ...options, random: () => random });
    const seconds = result.reduce((sum, value) => sum + value.suggestedDurationSeconds, 0);
    assert(seconds >= minutes * 60 - 120 && seconds <= minutes * 60 + 120);
    assert.equal(result[0].sourceType, "warmup");
    assert.equal(result[1].sourceType, "assignment");
    assert.equal(new Set(result.map(value => value.sourceId)).size, result.length);
    assert(result.filter(value => value.sourceType === "warmup").length <= 1);
    assert(result.filter(value => value.sourceType === "theory").length <= 1);
    assert(!result.some(value => value.id === "passage:s"));
  }
});
check("sequence deterministic with injected randomness", () => assert.deepEqual(generate(pool, 15, options), generate(pool, 15, options)));
check("recent items remain eligible with reduced weight", () => {
  const history = [{ id: "piece:p", at: 999999, skipped: false }];
  assert(selectionWeight(pool[6], history, 1000000) < selectionWeight(pool[6], [], 1000000));
  assert.equal(generate([pool[6]], 10, { ...options, history })[0].id, "piece:p");
});
for (const sourceType of ["assignment", "warmup"]) check(`works without ${sourceType}`, () => assert(generate(pool.filter(value => value.sourceType !== sourceType), 10, options).length >= 2));
check("only pieces uses at most two whole works", () => {
  const result = generate([1,2,3].map(id => item("piece", String(id), "Piece")), 15, options);
  assert.equal(result.length, 2);
});
check("empty and sparse input", () => { assert.deepEqual(generate([], 10), []); assert.equal(generate([pool[5]], 15).length, 1); });
check("sparse warmup and one piece remains useful", () => {
  assert.deepEqual(generate([pool[0], pool[6]], 10, options).map(value => value.sourceType), ["warmup", "piece"]);
});
check("theory cannot crowd out concrete work", () => {
  assert(selectionWeight(pool[7], [], 0) < selectionWeight(pool[2], [], 0));
  assert(generate(pool, 10, options).every(value => value.sourceType !== "theory"));
  assert.equal(generate(pool.filter(value => value.sourceType === "theory"), 15).length, 1);
});
check("duplicate references removed", () => assert.equal(generate([pool[6], pool[6]], 15).length, 1));
const configuredPool = [
  item("warmup", "warm", "Warmup", { learningCategory: "Warmups" }),
  item("exercise", "breath", "Breathing", { learningCategory: "Breathing" }),
  item("exercise", "interval", "Intervals", { learningCategory: "Intervals" }),
  item("piece", "p1", "Learning", { pieceId: "p1", pieceStatus: "in_progress" }),
  item("piece", "p2", "Ready", { pieceId: "p2", pieceStatus: "ready" }),
  item("assignment", "open", "Open", { assignmentCompleted: false, assignmentDueAt: "2026-09-25T00:00:00Z", pieceId: "p1", pieceStatus: "in_progress" }),
  item("assignment", "completed", "Completed", { assignmentCompleted: true, assignmentDueAt: "2026-09-23T00:00:00Z" }),
  item("assignment", "undated", "Undated", { assignmentCompleted: false }),
  item("assignment", "overdue", "Overdue", { assignmentCompleted: false, assignmentDueAt: "2026-09-23T00:00:00Z" }),
  item("assignment", "later", "Later", { assignmentCompleted: false, assignmentDueAt: "2026-10-25T00:00:00Z" }),
];
check("settings preserve original candidates by default", () => assert.deepEqual(configure(configuredPool, defaults()).map(x => x.id), configuredPool.map(x => x.id)));
check("content and category filters compose without replacing content titles", () => {
  const result = configure(configuredPool, { ...defaults(), sourceTypes: ["exercise"], categories: ["Breathing"] });
  assert.deepEqual(result.map(x => x.title), ["Breathing"]);
  assert.equal(configure(configuredPool, { ...defaults(), sourceTypes: [] }).length, 0);
});
check("piece status and individual selection also restrict linked assignments", () => {
  const result = configure(configuredPool, { ...defaults(), pieceStatuses: ["ready"] });
  assert(!result.some(x => x.pieceId === "p1"));
  assert(result.some(x => x.pieceId === "p2"));
  assert(!configure(configuredPool, { ...defaults(), pieceIds: [] }).some(x => x.pieceId));
  assert(configure(configuredPool, { ...defaults(), pieceIds: ["p1"] }).some(x => x.sourceId === "open"));
});
check("open assignments exclude completed; due window includes overdue and boundary but no undated", () => {
  const now = Date.parse("2026-09-24T00:00:00Z");
  const settings = { ...defaults(), sourceTypes: ["assignment"], assignments: "open" };
  assert.deepEqual(configure(configuredPool, settings, now).map(x => x.sourceId), ["open", "undated", "overdue", "later"]);
  assert.deepEqual(configure(configuredPool, { ...settings, assignments: "due", dueWithinDays: 1 }, now).map(x => x.sourceId), ["open", "overdue"]);
  assert.deepEqual(configure(configuredPool, { ...settings, assignments: "due", dueWithinDays: 0 }, now).map(x => x.sourceId), ["overdue"]);
});
check("two fixed pieces reserve budget before assignment and remain bounded", () => {
  for (const minutes of [10, 15, 20]) {
    const result = generate(configure(configuredPool, { ...defaults(), fixedPieceIds: ["p1", "p2"] }), minutes, options);
    assert(result.some(x => x.sourceId === "p1") && result.some(x => x.sourceId === "p2"));
    assert(result.reduce((sum, x) => sum + x.suggestedDurationSeconds, 0) <= minutes * 60 + 120);
  }
});
check("fixed pieces never override type, status, selected-pool or authorization filters", () => {
  for (const change of [{ pieceIds: [] }, { pieceStatuses: [] }, { sourceTypes: ["exercise"] }]) {
    assert(!configure(configuredPool, { ...defaults(), fixedPieceIds: ["p1", "not-authorized"], ...change }).some(x => x.fixed));
  }
});
check("settings parser rejects malformed and unbounded payloads", () => {
  assert.deepEqual(parseSettings(defaults()), defaults());
  assert.equal(parseSettings({ ...defaults(), defaultMinutes: 20 }).defaultMinutes, 20);
  for (const invalid of [null, [], { ...defaults(), sourceTypes: ["unknown"] }, { ...defaults(), pieceIds: ["forged"] },
    { ...defaults(), categories: ["Warmups", "Warmups"] }, { ...defaults(), defaultMinutes: 50 }, { ...defaults(), dueWithinDays: -1 },
    { ...defaults(), dueWithinDays: 31 }, { ...defaults(), preferVariety: "false" }]) assert.equal(parseSettings(invalid), null);
});
const initial = { index: 0, ended: false, outcomes: "" };
check("Next completes only the explicit item", () => assert.deepEqual(advanceSession(initial, "next", 3), { index: 1, ended: false, outcomes: "c--" }));
check("Skip is distinct from completion", () => assert.deepEqual(advanceSession(initial, "skip", 3), { index: 1, ended: false, outcomes: "s--" }));
check("Previous keeps outcomes and sequence", () => assert.deepEqual(advanceSession(advanceSession(initial, "next", 3), "previous", 3), { index: 0, ended: false, outcomes: "c--" }));
check("End never completes current item", () => assert.deepEqual(advanceSession(initial, "end", 3), { ...initial, ended: true }));
check("last Next ends and Continue restores", () => {
  const ended = advanceSession({ index: 2, ended: false, outcomes: "cs-" }, "next", 3);
  assert.deepEqual(ended, { index: 2, ended: true, outcomes: "csc" });
  assert.equal(advanceSession(ended, "continue", 3).ended, false);
});
check("URL reload roundtrip preserves sequence and position", () => {
  const position = { index: 1, ended: false, outcomes: "cs-" };
  const ids = pool.slice(0,3).map(value => value.id);
  const params = new URLSearchParams(sessionQuery(ids, position));
  assert.deepEqual(params.get("items").split(","), ids);
  assert.deepEqual(readSessionPosition(params, 3), position);
  assert.equal(readSessionPosition(new URLSearchParams("index=NaN"), 3).index, 0);
});
const piece = { id: "p", title: "Current", slug: "current", status: "in_progress", is_visible: true, piece_files: [{ ensemble_piece_file_audiences: [{ ensemble_id: "ensemble", audience_scope: "all" }] }], ensemble_pieces: [{ status: "active" }] };
const assignment = { id: "a", title: "Task", piece_id: "p", is_active: true, audience_scope: "selected",
  practice_assignment_voice_groups: [{ voice_group_id: "custom", voice_groups: { id: "custom", name: "Low voices", sort_order: 1 } }] };
const data = { pieces: [piece, { ...piece, id: "archived", status: "archived" }], assignments: [assignment],
  difficultPassages: [{ id: "s", title: "Passage", piece_id: "p", ensemble_practice_section_audiences: [{ ensemble_id: "ensemble", audience_scope: "all", is_active: true }] }], rehearsal: null };
const resources = ["Warmups", "Choir Practice", "Reading Notes"].map((category, index) => ({ id: `r${index}`, title: category, category, slug: `r${index}`, file_path: "file.pdf", is_visible: true }));
check("authorized sources include piece, passage, warmup, choir practice and theory", () => {
  const result = aggregateSessionCandidates(data, resources, { ensembleId: "ensemble", memberVoiceGroupId: "custom" });
  for (const type of ["piece", "passage", "assignment", "warmup", "exercise", "theory"]) assert(result.some(value => value.sourceType === type));
  assert(!result.some(value => value.sourceId === "archived"));
});
check("custom voice relevance excludes other voice assignment", () => {
  assert(!aggregateSessionCandidates(data, resources, { ensembleId: "ensemble", memberVoiceGroupId: "different" }).some(value => value.sourceType === "assignment"));
});
const audienceFor = (groupId, ensembleId = "ensemble") => ({
  ensemble_id: ensembleId, audience_scope: groupId ? "selected" : "all", is_active: true,
  voice_group_audience_links: groupId ? [{ voice_group_id: groupId }] : [],
});
const sectionFor = (id, groupId, ensembleId) => ({ id, title: id, piece_id: "p",
  ensemble_practice_section_audiences: [audienceFor(groupId, ensembleId)] });
const fileFor = (id, groupId, file_type = "pdf") => ({ id, title: id, file_type,
  audience_scope: groupId ? "selected" : "all",
  voice_group_audience_links: groupId ? [{ voice_group_id: groupId, voice_groups: { id: groupId, name: groupId, sort_order: 0 } }] : [],
});
const groupedSections = [sectionFor("shared", null), sectionFor("own", "custom"), sectionFor("other", "other"), sectionFor("foreign", null, "another-ensemble")];
check("member, admin and owner sessions use the exact ensemble voice audience for passages", () => {
  for (const role of ["member", "admin", "owner"]) {
    for (const memberVoiceGroupId of ["custom", null]) {
      const context = { ensembleId: "ensemble", memberVoiceGroupId, choirContext: { role } };
      const result = aggregateSessionCandidates({ ...data, difficultPassages: groupedSections }, [], context);
      assert.deepEqual(result.filter(item => item.sourceType === "passage").map(item => item.sourceId), memberVoiceGroupId ? ["shared", "own"] : ["shared"]);
    }
  }
  const catalog = aggregateSessionCandidates({ ...data, difficultPassages: groupedSections.slice(0, 3) }, [], { ensembleId: "ensemble", memberVoiceGroupId: null }, ["in_progress"], false);
  assert(catalog.some(item => item.sourceId === "other"), "admin configuration keeps other voice groups available");
});
check("other-group files cannot make a whole piece eligible, but shared notes can", () => {
  const otherFile = { ensemble_piece_file_audiences: [{ ensemble_id: "ensemble", audience_scope: "selected", ensemble_piece_file_voice_groups: fileFor("file", "other").voice_group_audience_links }] };
  const input = { ...data, assignments: [], difficultPassages: [], pieces: [{ ...piece, piece_files: [otherFile] }] };
  const context = { ensembleId: "ensemble", memberVoiceGroupId: "custom" };
  assert.deepEqual(aggregateSessionCandidates(input, [], context), []);
  assert.equal(aggregateSessionCandidates(input, [], context, ["in_progress"], false).length, 1);
  assert.equal(aggregateSessionCandidates({ ...input, pieces: [{ ...input.pieces[0], practice_note: "Sing gently" }] }, [], context).length, 1);
});
check("focused piece content filters every file type and linked passages without mutating admin data", () => {
  const full = { signedFiles: ["pdf", "audio", "musicxml"].flatMap(type => [fileFor(`${type}-own`, "custom", type), fileFor(`${type}-other`, "other", type), fileFor(`${type}-shared`, null, type)]),
    assignments: [assignment], sections: groupedSections };
  const filtered = filterPieceMemberAudience(full, { ensembleId: "ensemble", memberVoiceGroupId: "custom" });
  assert.equal(filtered.signedFiles.length, 6);
  assert(filtered.signedFiles.every(file => !file.id.endsWith("other")));
  assert.deepEqual(filtered.sections.map(section => section.id), ["shared", "own"]);
  assert.equal(full.signedFiles.length, 9);
  const noVoice = filterPieceMemberAudience(full, { ensembleId: "ensemble", memberVoiceGroupId: null });
  assert.equal(noVoice.signedFiles.length, 3);
  assert.deepEqual(noVoice.assignments, []);
  assert.deepEqual(noVoice.sections.map(section => section.id), ["shared"]);
});
check("archived repertoire is opt-in and retains exact-Ensemble availability", () => {
  const archived = { ...piece, id: "archived", status: "archived", ensemble_pieces: [{ status: "active" }] };
  const input = { ...data, pieces: [archived, { ...archived, id: "withdrawn", ensemble_pieces: [{ status: "archived" }] }, { ...piece, id: "removed", ensemble_pieces: [{ status: "archived" }] }] };
  assert(!aggregateSessionCandidates(input, [], { ensembleId: "ensemble", memberVoiceGroupId: "custom" }).some(item => item.pieceId));
  const settings = { ...defaults(), pieceStatuses: ["in_progress", "ready", "archived"], fixedPieceIds: ["archived"] };
  const candidates = aggregateSessionCandidates(input, [], { ensembleId: "ensemble", memberVoiceGroupId: "custom" }, settings.pieceStatuses);
  assert.deepEqual(candidates.map(item => item.sourceId), ["archived"]);
  assert.equal(configure(candidates, defaults()).length, 0);
  assert.equal(configure(candidates, settings)[0].fixed, true);
  assert(parseSettings({ ...defaults(), pieceStatuses: settings.pieceStatuses }));
});
check("inactive assignment and invisible learning excluded", () => {
  assert.equal(aggregateSessionCandidates({ ...data, assignments: [{ ...assignment, is_active: false }] }, [], { ensembleId: "ensemble", memberVoiceGroupId: "custom" }).filter(value => value.sourceType === "assignment").length, 0);
  assert.equal(aggregateSessionCandidates({ ...data, pieces: [], assignments: [], difficultPassages: [] }, resources.map(value => ({ ...value, is_visible: false })), { ensembleId: "ensemble", memberVoiceGroupId: null }).length, 0);
});
const offline = { practiceAssignments: [{ id: "a", title: "Instructions", ensembleId: "ensemble", description: "Sing gently", workedOn: false } ] };
const manifest = { guidedPractice: { assetIds: ["audio"], sectionIds: ["s", "remote"] }, ensembleId: "ensemble", piece: { id: "p", title: "Saved", status: "ready" }, assets: [{ assetId: "audio", assetType: "audio" }], practiceSections: [{ id: "s", title: "Loop", audioAssetId: "audio" }, { id: "remote", title: "Unavailable", audioAssetId: "missing" }] };
check("offline source filtering uses local assets and exact ensemble", () => {
  const result = offlineSessionCandidates(offline, [manifest], "ensemble");
  assert.deepEqual(result.map(value => value.sourceType), ["assignment", "piece", "passage"]);
  assert(!result.some(value => value.sourceId === "remote"));
  assert.equal(offlineSessionCandidates(offline, [manifest], "other").length, 0);
});
check("offline missing assets and archived piece excluded", () => {
  assert.equal(offlineSessionCandidates({ practiceAssignments: [] }, [{ ...manifest, assets: [] }], "ensemble").length, 0);
  assert.equal(offlineSessionCandidates({ practiceAssignments: [] }, [{ ...manifest, piece: { ...manifest.piece, status: "archived" } }], "ensemble").length, 0);
});
check("offline guided content excludes admin extras and packages without audience evidence", () => {
  const saved = { ...manifest, assets: [...manifest.assets, { assetId: "other-audio", assetType: "audio" }],
    practiceSections: [...manifest.practiceSections, { id: "other-passage", title: "Other", audioAssetId: "other-audio" }] };
  const filtered = memberPracticeManifest(saved);
  assert.deepEqual(filtered.assets.map(asset => asset.assetId), ["audio"]);
  assert(!filtered.practiceSections.some(section => section.id === "other-passage"));
  assert.equal(saved.assets.length, 2);
  assert.deepEqual(offlineSessionCandidates({ practiceAssignments: [] }, [{ ...saved, guidedPractice: undefined }], "ensemble"), []);
  assert.deepEqual(offlineSessionCandidates({ practiceAssignments: [] }, [{ ...saved, guidedPractice: { assetIds: [], sectionIds: [] } }], "ensemble"), []);
});
const { editableGuidedPracticeSettings: editable } = await load("lib/practice/session-settings.ts");
const { generatePracticeFlow: flow, scaleFlowSeconds: scale, flowFingerprint: fingerprint, flowSessionQuery: flowQuery, restorePracticeFlow: restore } = await load("lib/practice/session-flow.ts");
const slot = (id, sourceType, sourceId = null, suggestedSeconds = 120) => ({ id, sourceType, sourceId, suggestedSeconds });
const setup = slots => ({ ...editable(), slots });
check("flow keeps order and permits repeated types", () => {
  const result = flow(pool, setup([slot("one", "theory"), slot("two", "warmup"), slot("three", "theory")]), 10, options);
  assert.deepEqual(result.map(x => x.sourceType), ["theory", "warmup", "theory"]);
  assert.equal(new Set(result.map(x => x.id)).size, 3);
  assert.deepEqual(result.map(x => x.suggestedDurationSeconds), [195, 195, 195]);
});
check("pins reserve content before automatic selection and allow deliberate repetitions", () => {
  const result = flow(pool, setup([slot("auto", "warmup"), slot("pin", "warmup", "w"), slot("repeat", "warmup", "w")]), 15, options);
  assert.deepEqual(result.map(x => x.sourceId), ["w2", "w", "w"]);
  assert.equal(new Set(result.map(x => x.occurrenceId)).size, 3);
});
check("unavailable pins substitute, empty types skip, automatic reuse is forbidden", () => {
  const settings = setup([slot("pin", "piece", "missing"), slot("auto", "piece"), slot("empty", "assignment")]);
  const result = flow([pool[6]], settings, 20, options);
  assert.deepEqual(result.map(x => x.sourceId), ["p"]);
  assert.equal(result[0].suggestedDurationSeconds, 1200);
  assert.deepEqual(flow([], settings, 20), []);
});
check("pinned assignments reserve overlapping passages", () => {
  const result = flow(pool, setup([slot("passage", "passage"), slot("assignment", "assignment", "a")]), 10, options);
  assert.deepEqual(result.map(x => x.sourceId), ["s2", "a"]);
});
check("scaling rounds each part to 15 seconds for all lengths without forcing the total", () => {
  const weights = [30, 90, 120, 300, 240, 180, 30];
  for (let minutes = 5; minutes <= 60; minutes++) {
    const times = scale(weights, minutes);
    assert(times.every(value => Number.isInteger(value) && value >= 15 && value % 15 === 0));
    times.forEach((value, index) => assert(Math.abs(value - weights[index] * minutes * 60 / 990) <= 7.5));
    assert.deepEqual(times, scale(weights, minutes));
  }
  assert.deepEqual(scale([], 5), []);
  assert.deepEqual(scale([120, 240], 10), [195, 405]);
  assert.deepEqual(scale([120, 120, 120], 10), [195, 195, 195]); // 9:45 total
  assert.deepEqual(scale(Array(7).fill(120), 10), Array(7).fill(90)); // 10:30 total
  assert.deepEqual(scale([30, 90, 120], 5), [45, 120, 150]); // halfway rounds up
  assert.deepEqual(scale([30, 3600], 5), [15, 300]); // no zero-second parts
});
check("custom duration and slot validation rejects malformed settings", () => {
  const settings = { ...editable(), allowedMinutes: [5, 17, 60], defaultMinutes: 17 };
  assert(parseSettings(settings));
  for (const change of [{ allowedMinutes: [] }, { allowedMinutes: [17, 17] }, { allowedMinutes: [4, 17] }, { allowedMinutes: [61, 17] },
    { defaultMinutes: 10 }, { slots: [slot(123, "piece")] }, { slots: [slot("x", "invalid")] },
    { slots: [slot("x", "piece", "forged")] }, { slots: [slot("x", "piece", null, 31)] },
    { slots: [slot("x", "piece"), slot("x", "piece")] }, { slots: Array.from({ length: 25 }, (_, i) => slot(String(i), "piece")) }]) {
    assert.equal(parseSettings({ ...settings, ...change }), null, JSON.stringify(change));
  }
  assert.deepEqual(flow(pool, settings, 10), []);
});
check("legacy conversion preserves fixed pieces, restrictions and duration without mutation", () => {
  const original = { ...defaults(), fixedPieceIds: ["p1", "p2"], sourceTypes: ["warmup", "piece", "assignment"], defaultMinutes: 20 };
  const converted = editable(original);
  assert.deepEqual(converted.slots.map(x => x.sourceType), ["warmup", "piece", "piece", "assignment"]);
  assert.deepEqual(converted.slots.filter(x => x.sourceId).map(x => x.sourceId), ["p1", "p2"]);
  assert.equal(converted.defaultMinutes, 20);
  assert.equal(original.version, undefined);
  assert.equal(parseSettings(defaults()).version, undefined);
});
check("explicit repertoire overrides status but not content and assignment restrictions", () => {
  const settings = { ...editable(), pieceStatuses: [], pieceIds: ["p1"], assignments: "open" };
  assert(configure(configuredPool, settings).some(x => x.sourceId === "p1"));
  assert(!configure(configuredPool, settings).some(x => x.sourceId === "p2"));
  assert(!configure(configuredPool, { ...settings, sourceTypes: [] }).length);
  assert(!configure(configuredPool, settings).some(x => x.sourceId === "completed"));
  assert(!configure(configuredPool, { ...settings, pieceIds: [], slots: [slot("pin", "piece", "p2")] }).some(x => x.sourceId === "p2"));
  assert(configure(configuredPool, { ...settings, pieceIds: ["p2"], slots: [slot("pin", "piece", "p2")] }).some(x => x.sourceId === "p2"));
  assert(!configure([], settings).length);
});
check("restoration preserves repeated occurrences, timing and outcomes", () => {
  const settings = setup([slot("a", "warmup", "w"), slot("b", "warmup", "w"), slot("c", "piece")]);
  const result = flow(pool, settings, 15, options);
  const query = new URLSearchParams(flowQuery(result, { index: 1, outcomes: "c--", ended: false }, { minutes: 15, fingerprint: fingerprint(settings) }));
  assert.deepEqual(restore(query, pool, settings), result);
  assert.equal(readSessionPosition(query, 3).index, 1);
  assert.equal(restore(query, pool.filter(x => x.sourceId !== "w"), settings), null);
  assert.equal(restore(query, pool, { ...settings, preferVariety: false }), null);
  for (const steps of [[["a", "warmup:w"], ["a", "warmup:w"]], [["c", "piece:p"], ["a", "warmup:w"]], [["forged", "piece:p"]]]) {
    const bad = new URLSearchParams(query); bad.set("steps", JSON.stringify(steps)); assert.equal(restore(bad, pool, settings), null);
  }
  query.set("minutes", "11"); assert.equal(restore(query, pool, settings), null);
});
check("automatic duplicates cannot be forged in session URLs", () => {
  const settings = setup([slot("a", "warmup"), slot("b", "warmup")]);
  const result = flow(pool, settings, 10, options);
  const query = new URLSearchParams(flowQuery(result, initial, { minutes: 10, fingerprint: fingerprint(settings) }));
  query.set("steps", JSON.stringify([["a", "warmup:w"], ["b", "warmup:w"]]));
  assert.equal(restore(query, pool, settings), null);
});
check("different or absent voice groups substitute only authorized assignments", () => {
  for (const memberVoiceGroupId of [null, "different"]) {
    const input = { ...data, assignments: [assignment, { ...assignment, id: "all", audience_scope: "all", practice_assignment_voice_groups: [] }] };
    const authorized = aggregateSessionCandidates(input, [], { memberVoiceGroupId });
    assert.deepEqual(flow(authorized, setup([slot("a", "assignment", "a")]), 10).map(x => x.sourceId), ["all"]);
  }
});
check("disabled types never resolve pinned slots", () => {
  assert.deepEqual(flow(pool, { ...setup([slot("a", "warmup", "w")]), sourceTypes: ["piece"] }, 10), []);
});
check("twenty-four pinned occurrences work without legacy item or fixed-piece limits", () => {
  const sourceId = "96000000-0000-4000-8000-000000000011";
  const settings = setup(Array.from({ length: 24 }, (_, index) => slot(`pin-${index}`, "piece", sourceId)));
  assert(parseSettings(settings));
  const result = flow([item("piece", sourceId, "Repeated work")], settings, 10);
  assert.equal(result.length, 24);
  assert(result.every(value => value.suggestedDurationSeconds === 30));
  const query = new URLSearchParams(flowQuery(result, initial, { minutes: 10, fingerprint: fingerprint(settings) }));
  assert.deepEqual(restore(query, [item("piece", sourceId, "Repeated work")], settings), result);
});
const { newPracticeCard: card, editablePracticeCards: cards, cardCandidates, validCardReferences, enabledFlowSlots } = await load("lib/practice/session-card-settings.ts");
const cardSetup = slots => ({ ...cards(), slots });
const cardPool = configuredPool.map(x => ({ ...x, pieceCategory: x.pieceId === "p1" ? "Canons" : "Popular Songs" }));
check("time-version selections validate and round-trip without changing older settings", () => {
  const shared = cardSetup([card("shared", "warmup")]);
  assert.deepEqual(parseSettings(shared), shared);
  assert.equal(parseSettings(shared).slots[0].includedMinutes, undefined);
  for (const includedMinutes of [[], [10], [10, 20]]) {
    const settings = cardSetup([{ ...card("part", "warmup"), includedMinutes }]);
    assert.deepEqual(parseSettings(settings).slots[0].includedMinutes, includedMinutes);
  }
  for (const includedMinutes of [null, "10", ["10"], [10, 10], [11], [4], [61], [10.5], {}]) {
    assert.equal(parseSettings(cardSetup([{ ...card("part", "warmup"), includedMinutes }])), null);
  }
});
check("time versions filter shared parts before pin reservation and timing", () => {
  const settings = cardSetup([
    { ...card("auto", "piece"), suggestedSeconds: 120 },
    { ...card("pin", "piece"), mode: "selected", sourceIds: ["p1"], includedMinutes: [20], suggestedSeconds: 120 },
    { ...card("off", "warmup"), enabled: false, includedMinutes: [10] },
    { ...card("none", "exercise"), includedMinutes: [] },
  ]);
  assert.deepEqual(enabledFlowSlots(settings, 10).map(slot => slot.id), ["auto"]);
  const short = flow(cardPool, settings, 10, { ...options, random: () => 0 });
  assert.deepEqual(short.map(x => [x.occurrenceId, x.sourceId, x.suggestedDurationSeconds]), [["auto", "p1", 600]]);
  const long = flow(cardPool, settings, 20, options);
  assert.deepEqual(long.map(x => [x.occurrenceId, x.sourceId, x.suggestedDurationSeconds]), [["auto", "p2", 600], ["pin", "p1", 600]]);
  assert.deepEqual(flow([], settings, 20), []);
  assert.deepEqual(flow(cardPool, cardSetup([{ ...card("empty", "piece"), includedMinutes: [] }]), 10), []);
  // New durations include unrestricted cards but never silently widen explicit choices.
  assert.deepEqual(enabledFlowSlots({ ...settings, allowedMinutes: [10, 15, 20, 25] }, 25).map(slot => slot.id), ["auto"]);
});
check("restored time versions reject excluded parts, changed selections and duration tampering", () => {
  const settings = cardSetup([{ ...card("warm", "warmup"), includedMinutes: [20] },
    { ...card("songs", "piece"), itemCount: 2 }]);
  const long = flow(cardPool, settings, 20, options);
  const query = new URLSearchParams(flowQuery(long, initial, { minutes: 20, fingerprint: fingerprint(settings) }));
  assert.deepEqual(restore(query, cardPool, settings), long);
  const shortQuery = new URLSearchParams(query); shortQuery.set("minutes", "10");
  assert.equal(restore(shortQuery, cardPool, settings), null);
  const changed = { ...settings, slots: [{ ...settings.slots[0], includedMinutes: [10] }, settings.slots[1]] };
  assert.equal(restore(query, cardPool, changed), null);
  const short = flow(cardPool, settings, 10, options);
  const validShortQuery = new URLSearchParams(flowQuery(short, initial, { minutes: 10, fingerprint: fingerprint(settings) }));
  assert.deepEqual(restore(validShortQuery, cardPool, settings), short);
  assert.equal(restore(validShortQuery, cardPool.filter(x => x.sourceId !== short[0].sourceId), settings), null);
});
check("new, converted and existing version 3 cards default to one item", () => {
  assert.equal(card("new", "warmup").itemCount, 1);
  assert(cards().slots.every(value => value.itemCount === 1));
  const oldCard = card("old", "warmup");
  delete oldCard.itemCount;
  assert.equal(parseSettings(cardSetup([oldCard])).slots[0].itemCount, 1);
  for (const count of [0, -1, 1.5, 11, null, "2", NaN]) {
    assert.equal(parseSettings(cardSetup([{ ...oldCard, itemCount: count }])), null);
  }
  assert.equal(parseSettings(cardSetup([{ ...oldCard, itemCount: 10 }])).slots[0].itemCount, 10);
});
check("multiple selected items divide the card time without changing other cards", () => {
  const settings = cardSetup([{ ...card("songs", "piece"), mode: "selected", sourceIds: ["p1", "p2"], itemCount: 2, suggestedSeconds: 240 },
    { ...card("warmup", "warmup"), suggestedSeconds: 120 }]);
  const result = flow(cardPool, settings, 15, options);
  assert.equal(result.length, 3);
  assert.deepEqual(new Set(result.slice(0, 2).map(x => x.sourceId)), new Set(["p1", "p2"]));
  assert.deepEqual(result.map(x => x.occurrenceId), ["songs", "songs:2", "warmup"]);
  assert.deepEqual(result.map(x => x.suggestedDurationSeconds), [300, 300, 300]);
});
check("automatic and category cards select distinct items up to the count", () => {
  const second = item("piece", "new", "New", { pieceId: "new", pieceStatus: "ready", pieceCategory: "Canons" });
  for (const mode of ["automatic", "category"]) {
    const settings = cardSetup([{ ...card("songs", "piece"), itemCount: 3, mode, category: mode === "category" ? "Canons" : null }]);
    const result = flow([...cardPool, second], settings, 10, options);
    assert.equal(result.length, mode === "automatic" ? 3 : 2);
    assert.equal(new Set(result.map(x => x.sourceId)).size, result.length);
    assert(result.every(x => x.suggestedDurationSeconds === (mode === "automatic" ? 195 : 300)));
  }
});
check("a single valid item keeps the full card time and never repeats to fill the count", () => {
  for (const mode of ["automatic", "selected", "category"]) {
    const settings = cardSetup([{ ...card("songs", "piece"), itemCount: 5, mode,
      sourceIds: mode === "selected" ? ["p1", "missing"] : [], category: mode === "category" ? "Canons" : null }]);
    const result = flow(cardPool.filter(x => x.sourceId === "p1"), settings, 10, options);
    assert.equal(result.length, 1); assert.equal(result[0].sourceId, "p1");
    assert.equal(result[0].suggestedDurationSeconds, 600);
    assert.deepEqual(flow([], settings, 10), []);
  }
});
check("multi-item cards retain pin reservations and avoid linked passage overlap", () => {
  const result = flow(pool, cardSetup([{ ...card("passages", "passage"), itemCount: 3 },
    { ...card("task", "assignment"), mode: "selected", sourceIds: ["a"], itemCount: 3 }]), 10, options);
  assert.deepEqual(result.map(x => x.sourceId), ["s2", "a"]);
  const fixed = { ...card("fixed", "piece"), mode: "selected", sourceIds: ["p1"], itemCount: 3 };
  assert.deepEqual(flow(cardPool, cardSetup([{ ...card("auto", "piece"), itemCount: 3 }, fixed]), 10, options).map(x => x.sourceId), ["p2", "p1"]);
});
check("multi-item restoration preserves outcomes and rejects duplicate, extra and unavailable items", () => {
  const settings = cardSetup([{ ...card("songs", "piece"), itemCount: 2 }]);
  const result = flow(cardPool, settings, 10, options);
  const query = new URLSearchParams(flowQuery(result, { index: 1, ended: false, outcomes: "s-" }, { minutes: 10, fingerprint: fingerprint(settings) }));
  assert.deepEqual(restore(query, cardPool, settings), result);
  assert.deepEqual(readSessionPosition(query, 2), { index: 1, ended: false, outcomes: "s-" });
  assert.equal(restore(query, cardPool.filter(x => x.id !== result[1].id), settings), null);
  assert.equal(restore(query, cardPool, cardSetup([{ ...settings.slots[0], itemCount: 1 }])), null);
  for (const steps of [[["songs", result[0].id], ["songs:2", result[0].id]],
    [["songs", result[0].id], ["songs:3", result[1].id]], [["songs", "piece:another-tenant"]],
    [...result.map(x => [x.occurrenceId, x.id]), ["songs:3", "piece:forged"]]]) {
    const bad = new URLSearchParams(query); bad.set("steps", JSON.stringify(steps));
    assert.equal(restore(bad, cardPool, settings), null);
  }
});
check("expanded flows restore more than twenty-four items with unambiguous occurrence IDs", () => {
  const candidates = Array.from({ length: 30 }, (_, index) => item("warmup", `w-${index}`, `Warmup ${index}`));
  const settings = cardSetup(["a", "a-2", "b"].map(id => ({ ...card(id, "warmup"), itemCount: 10 })));
  const result = flow(candidates, settings, 15, options);
  assert.equal(result.length, 30);
  assert.equal(new Set(result.map(x => x.occurrenceId)).size, 30);
  const query = new URLSearchParams(flowQuery(result, initial, { minutes: 15, fingerprint: fingerprint(settings) }));
  assert.deepEqual(restore(query, candidates, settings), result);
});
check("card pools are independent and choose one selected song", () => {
  const settings = cardSetup([
    { ...card("one", "piece"), mode: "selected", sourceIds: ["p1", "p2"] },
    { ...card("two", "piece"), mode: "category", category: "Canons" },
  ]);
  const result = flow(configure(cardPool, settings), settings, 10, { random: () => .99 });
  assert.deepEqual(result.map(x => x.sourceId), ["p2", "p1"]);
  assert.equal(result.reduce((n, x) => n + x.suggestedDurationSeconds, 0), 600);
});
check("song category pools dynamically include new matching songs", () => {
  const selected = { ...card("category", "piece"), mode: "category", category: "Canons" };
  const extra = item("piece", "new", "New", { pieceId: "new", pieceStatus: "ready", pieceCategory: "Canons" });
  assert.deepEqual(cardCandidates([...cardPool, extra], selected).map(x => x.sourceId), ["p1", "new"]);
  assert.deepEqual(cardCandidates(cardPool, { ...selected, category: "Traditionals" }), []);
});
check("selected pools and unavailable fixed cards never widen", () => {
  for (const sourceIds of [[], ["missing"]]) {
    assert.deepEqual(flow(cardPool, cardSetup([{ ...card("empty", "piece"), mode: "selected", sourceIds }]), 10), []);
  }
  const settings = cardSetup([{ ...card("empty", "piece"), mode: "category", category: "Traditionals" }, card("available", "warmup")]);
  const result = flow(cardPool, settings, 15);
  assert.equal(result.length, 1); assert.equal(result[0].suggestedDurationSeconds, 900);
});
check("cards reserve fixed items and permit intentional fixed repetitions", () => {
  const fixed = { ...card("fixed", "piece"), mode: "selected", sourceIds: ["p1"] };
  const result = flow(cardPool, cardSetup([card("auto", "piece"), fixed, { ...fixed, id: "repeat" }]), 10);
  assert.deepEqual(result.map(x => x.sourceId), ["p2", "p1", "p1"]);
});
check("cards avoid automatic duplicates and linked assignment passage overlap", () => {
  const result = flow(pool, cardSetup([card("passage", "passage"), { ...card("task", "assignment"), mode: "selected", sourceIds: ["a"] }, card("more", "passage")]), 10);
  assert.deepEqual(result.map(x => x.sourceId), ["s2", "a"]);
});
check("disabled cards cannot reserve content", () => {
  const settings = cardSetup([{ ...card("disabled", "piece"), mode: "selected", sourceIds: ["p1"], enabled: false }, card("auto", "piece")]);
  assert.deepEqual(flow(cardPool, settings, 10, { random: () => 0 }).map(x => x.sourceId), ["p1"]);
});
check("each assignment card applies its own completion and due filters", () => {
  const now = Date.parse("2026-09-24T00:00:00Z");
  const due = { ...card("due", "assignment"), assignments: "due", dueWithinDays: 0 };
  assert.deepEqual(cardCandidates(cardPool, due, now).map(x => x.sourceId), ["overdue"]);
  assert(cardCandidates(cardPool, card("all", "assignment"), now).some(x => x.sourceId === "completed"));
  assert(!cardCandidates(cardPool, { ...due, mode: "selected", sourceIds: ["completed"] }, now).length);
});
check("archived content is opt-in per card and explicit selection cannot grant access", () => {
  const archived = item("piece", "old", "Archived", { pieceId: "old", pieceStatus: "archived" });
  assert(!cardCandidates([archived], card("auto", "piece")).length);
  const explicit = { ...card("selected", "piece"), mode: "selected", sourceIds: ["old"], pieceStatuses: ["in_progress", "ready", "archived"] };
  assert.equal(cardCandidates([archived], explicit).length, 1);
  assert.equal(cardCandidates([], explicit).length, 0);
});
check("version 2 conversion retains disabled slots and eligibility including global explicit exceptions", () => {
  const old = { ...setup([slot("pin", "piece", "p2"), slot("passage", "passage"), slot("disabled", "exercise")]),
    sourceTypes: ["piece", "passage"], pieceIds: ["p1", "p2"], pieceStatuses: [] };
  const before = JSON.stringify(old); const converted = cards(old, cardPool);
  assert.equal(JSON.stringify(old), before);
  assert.equal(converted.slots[2].enabled, false);
  assert.deepEqual(configure(cardPool, converted).map(x => x.id), configure(cardPool, old).filter(x => x.sourceType !== "piece" || x.sourceId === "p2").map(x => x.id));
  assert.equal(converted.version, 3);
});
check("legacy conversion retains category, repertoire and assignment restrictions", () => {
  const old = { ...defaults(), categories: ["Breathing"], pieceIds: ["p1"], assignments: "open", defaultMinutes: 20 };
  const converted = cards(old, cardPool);
  assert.equal(converted.defaultMinutes, 20);
  assert.deepEqual(configure(cardPool, converted).map(x => x.id), configure(cardPool, old).map(x => x.id));
});
check("card restoration preserves sequence timing outcomes and rejects changed rules", () => {
  const settings = cardSetup([card("p", "piece"), card("a", "assignment")]);
  const now = Date.parse("2026-09-24T00:00:00Z");
  const result = flow(cardPool, settings, 15, { random: () => .9, now });
  const query = new URLSearchParams(flowQuery(result, { index: 1, ended: false, outcomes: "s-" }, { minutes: 15, fingerprint: fingerprint(settings) }));
  assert.deepEqual(restore(query, cardPool, settings), result);
  assert.deepEqual(readSessionPosition(query, 2), { index: 1, ended: false, outcomes: "s-" });
  assert.equal(restore(query, cardPool.filter(x => x.id !== result[0].id), settings), null);
  assert.equal(restore(query, cardPool, { ...settings, preferVariety: false }), null);
  query.set("steps", JSON.stringify([["p", "piece:forged"], ["a", result[1].id]]));
  assert.equal(restore(query, cardPool, settings), null);
});
check("card selection validates source type and authorized reference catalog", () => {
  const selected = { ...card("piece", "piece"), mode: "selected", sourceIds: ["p1"] };
  assert(validCardReferences(cardSetup([selected]), cardPool));
  assert(!validCardReferences(cardSetup([{ ...selected, sourceIds: ["breath"] }]), cardPool));
  assert(!validCardReferences(cardSetup([{ ...selected, pieceIds: ["another-tenant"] }]), cardPool));
});
check("version 3 parser bounds shapes, references, modes, timing and total payload", () => {
  const id = "96000000-0000-4000-8000-000000000011";
  const selected = { ...card("piece", "piece"), mode: "selected", sourceIds: [id], pieceStatuses: ["archived"] };
  const valid = cardSetup([selected]);
  assert.deepEqual(parseSettings(valid), valid);
  for (const change of [{ sourceIds: [id, id] }, { sourceIds: ["invalid"] }, { mode: "wrong" }, { suggestedSeconds: 1 },
    { pieceStatuses: ["invisible"] }, { enabled: "true" }, { mode: "automatic", sourceIds: [id] },
    { mode: "category", sourceIds: [], category: "Warmups" }, { dueWithinDays: 31 }]) {
    assert.equal(parseSettings(cardSetup([{ ...selected, ...change }])), null);
  }
  assert.equal(parseSettings({ ...valid, slots: Array.from({ length: 25 }, (_, i) => ({ ...selected, id: String(i) })) }), null);
  const manyIds = Array.from({ length: 500 }, (_, i) => `96000000-0000-4000-8000-${String(i).padStart(12, "0")}`);
  assert.equal(parseSettings(cardSetup(Array.from({ length: 24 }, (_, i) => ({ ...selected, id: String(i), sourceIds: manyIds })))), null);
});
check("learning categories only match their practice types", () => {
  const exercise = { ...card("e", "exercise"), mode: "category", category: "Breathing" };
  assert.deepEqual(cardCandidates(cardPool, exercise).map(x => x.sourceId), ["breath"]);
  assert(parseSettings(cardSetup([exercise])));
  assert.equal(parseSettings(cardSetup([{ ...exercise, category: "Warmups" }])), null);
});
check("multiple category choices combine pools, survive parsing and keep legacy choices", () => {
  const candidates = [item("exercise", "breathing", "Breathing", { learningCategory: "Breathing" }),
    item("exercise", "intervals", "Intervals", { learningCategory: "Intervals" }),
    item("exercise", "intonation", "Intonation", { learningCategory: "Intonation" })];
  const selected = { ...card("e", "exercise"), mode: "category", selectedCategories: ["Breathing", "Intervals"], itemCount: 3 };
  const settings = parseSettings(JSON.parse(JSON.stringify(cardSetup([selected]))));
  assert(settings);
  assert.deepEqual(cardCandidates(candidates, settings.slots[0]).map(value => value.sourceId), ["breathing", "intervals"]);
  assert.deepEqual(new Set(flow(candidates, settings, 10, options).map(value => value.sourceId)), new Set(["breathing", "intervals"]));
  assert.deepEqual(cardCandidates(candidates, { ...card("old", "exercise"), mode: "category", category: "Breathing" }).map(value => value.sourceId), ["breathing"]);
  const songs = { ...card("songs", "piece"), mode: "category", selectedCategories: ["Canons", "Popular Songs"] };
  assert(parseSettings(cardSetup([songs])));
  assert.equal(cardCandidates(cardPool, songs).length, cardPool.filter(value => value.sourceType === "piece").length);
  assert.deepEqual(cardCandidates(candidates, { ...selected, selectedCategories: [] }), []);
  for (const values of [[], ["Breathing", "Breathing"], ["Breathing", "Warmups"], "Breathing", [42], Array.from({ length: 101 }, (_, i) => `category-${i}`)]) {
    assert.equal(parseSettings(cardSetup([{ ...selected, selectedCategories: values }])), null);
  }
  assert.equal(parseSettings(cardSetup([{ ...selected, mode: "automatic" }])), null);
  const restored = restore(new URLSearchParams(flowQuery(flow(candidates, settings, 10, options), initial, { minutes: 10, fingerprint: fingerprint(settings) })), candidates, settings);
  assert.equal(restored.length, 2);
});
check("written learning instructions are eligible while hidden and empty resources stay excluded", () => {
  const textResources = ["Warmups", "Breathing", "Reading Notes"].map((category, index) => ({
    id: `text-${index}`, slug: `text-${index}`, title: `Instructions ${index}`, category,
    resource_type: index === 2 ? "article" : "exercise", description: "Follow these written instructions.",
    file_path: null, musicxml_file_path: null, external_url: null, youtube_video_id: null, is_visible: true,
  }));
  const result = aggregateSessionCandidates(data, [
    ...textResources,
    { ...textResources[1], id: "hidden-text", is_visible: false },
    ...[null, "", " \n\t "].map((description, index) => ({ ...textResources[1], id: `empty-${index}`, description })),
  ], { ensembleId: "ensemble", memberVoiceGroupId: "custom" });
  const learning = result.filter(value => value.learningSlug);
  assert.deepEqual(learning.map(value => value.sourceType), ["warmup", "exercise", "theory"]);
  assert.deepEqual(learning.map(value => value.title), textResources.map(value => value.title));
});
check("instruction-only breathing exercises reach category previews and member flows", () => {
  const source = { id: "breathing-text", slug: "breathing-text", title: "Gentle breathing", category: "Breathing",
    resource_type: "exercise", description: "Breathe in slowly, then exhale gently.", is_visible: true };
  const candidates = aggregateSessionCandidates(data, [source], { ensembleId: "ensemble", memberVoiceGroupId: "custom" });
  for (const selection of [{ mode: "category", category: "Breathing" }, { mode: "selected", sourceIds: [source.id] }]) {
    const exercise = { ...card("breathing", "exercise"), ...selection };
    assert.deepEqual(cardCandidates(candidates, exercise, 0, true).map(value => value.sourceId), [source.id]);
    const settings = cardSetup([exercise]);
    const result = flow(configure(candidates, settings), settings, 10, options);
    assert.deepEqual(result.map(value => value.sourceId), [source.id]);
    assert.equal(result[0].learningSlug, source.slug);
    assert.equal(result[0].title, source.title);
  }
});
check("version 3 member voice restrictions skip selected assignments without substitution", () => {
  for (const memberVoiceGroupId of [null, "different"]) {
    const input = { ...data, assignments: [assignment, { ...assignment, id: "all", audience_scope: "all", practice_assignment_voice_groups: [] }] };
    const authorized = aggregateSessionCandidates(input, [], { memberVoiceGroupId });
    const settings = cardSetup([{ ...card("task", "assignment"), mode: "selected", sourceIds: ["a"] }]);
    assert.deepEqual(flow(configure(authorized, settings), settings, 10), []);
  }
});
check("candidate song metadata supports categories and parent-song search", () => {
  const candidates = aggregateSessionCandidates({ ...data, pieces: [{ ...piece, category: "Canons" }] }, [], { ensembleId: "ensemble", memberVoiceGroupId: "custom" });
  for (const candidate of candidates) {
    assert.equal(candidate.pieceTitle, "Current");
    assert.equal(candidate.pieceCategory, "Canons");
  }
});
console.log(`${checks} Guided Practice checks passed.`);
