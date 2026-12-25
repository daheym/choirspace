import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

async function importTypeScriptModule(relativePath) {
  const result = await build({
    absWorkingDir: process.cwd(),
    bundle: true,
    entryPoints: [fileURLToPath(new URL(relativePath, import.meta.url))],
    format: "esm",
    platform: "node",
    target: "node20",
    write: false,
  });
  const source = result.outputFiles[0].text;

  return import(
    `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`
  );
}

const {
  buildMemberHomeViewModel,
  memberHomeLastRehearsalSections,
  memberHomeEnabledFeatures,
  MEMBER_HOME_LIMITS,
} = await importTypeScriptModule("../lib/member-home-view-model-core.ts");

const pieces = Array.from({ length: 7 }, (_, index) => ({
  id: `piece-${index + 1}`,
  title: `Piece ${index + 1}`,
  slug: `piece-${index + 1}`,
  composer: `Composer ${index + 1}`,
  category: index === 5 ? "Canons" : "Popular Songs",
  project: null,
  status: index === 6 ? "ready" : "in_progress",
  practice_note: index === 0 ? "Watch the final phrase." : null,
  piece_files:
    index === 0
      ? [
          { file_type: "pdf", is_sheet_music: true, is_musicxml_playback: false },
          { file_type: "audio", is_sheet_music: false, is_musicxml_playback: false },
        ]
      : [],
  project_pieces: [{ projects: { title: "Winter Concert" } }],
}));
const assignments = Array.from({ length: 4 }, (_, index) => ({
  id: `assignment-${index + 1}`,
  piece_id: index === 3 ? null : `piece-${index + 1}`,
  rehearsal_id: null,
  title: `Assignment ${index + 1}`,
  description: `Description ${index + 1}`,
  audience_scope: "selected",
  practice_assignment_voice_groups: [
    {
      voice_group_id: "bass-group",
      voice_groups: {
        id: "bass-group",
        name: "Bass 1",
        short_name: "B1",
        sort_order: 10,
        is_active: true,
      },
    },
  ],
  due_at: null,
  sort_order: index,
  is_active: true,
  created_at: null,
  updated_at: null,
  pieces:
    index === 3
      ? null
      : { title: `Piece ${index + 1}`, slug: `piece-${index + 1}`, status: "in_progress" },
  rehearsals: null,
}));
const rehearsalPieces = [
  {
    worked_on_note: null,
    actually_rehearsed: true,
    sort_order: 0,
    pieces: { title: "Warm-up canon", slug: "warm-up-canon", category: "Canons" },
  },
  ...Array.from({ length: 5 }, (_, index) => ({
    worked_on_note: index === 0 ? "Tune the opening chord." : null,
    actually_rehearsed: true,
    sort_order: index + 1,
    pieces: {
      title: `Worked piece ${index + 1}`,
      slug: `worked-${index + 1}`,
      category: index % 2 === 0 ? "Popular Songs" : "Traditionals",
    },
  })),
  {
    worked_on_note: null,
    actually_rehearsed: true,
    sort_order: 6,
    pieces: { title: "Closing canon", slug: "closing-canon", category: "Canons" },
  },
];
const practiceSections = Array.from({ length: 5 }, (_, index) => ({
  sort_order: index,
  practice_sections: {
    id: `section-${index + 1}`,
    title: `Section ${index + 1}`,
    start_measure: 10 + index,
    end_measure: 20 + index,
    pieces: { title: `Piece ${index + 1}`, slug: `piece-${index + 1}` },
  },
}));
const voiceGroupMembers = Array.from({ length: 5 }, (_, index) => ({
  id: index === 0 ? "current-user" : `member-${index + 1}`,
  display_name: `Singer ${index + 1}`,
  voice_group_id: "bass-group",
  voice_group_name: "Bass 1",
}));

const source = {
  buildHref: (segments, searchParams, hash = "") => {
    const query = searchParams?.toString();
    return `/${segments.join("/")}${query ? `?${query}` : ""}${hash}`;
  },
  buildRehearsalHref: (ensembleId, rehearsalId) =>
    `/o/tenant/e/${ensembleId}/rehearsals/${rehearsalId}`,
  userId: "current-user",
  profile: {
    display_name: "Example Singer",
  },
  role: "admin",
  voiceGroupId: "bass-group",
  voiceGroupName: "Bass 1",
  nextRehearsal: {
    id: "next-rehearsal",
    ensemble_id: "ensemble-a",
    starts_at: "2026-07-27T17:30:00.000Z",
    ends_at: "2026-07-27T19:00:00.000Z",
    type: "regular",
    location: "Choir room",
    description: null,
    planned_notes: "Bring the new score.",
    is_cancelled: false,
    audience_scope: "selected",
    rehearsal_voice_groups: [
      {
        voice_group_id: "bass-group",
        voice_groups: {
          id: "bass-group",
          name: "Bass 1",
          short_name: "B1",
          sort_order: 10,
          is_active: true,
        },
      },
    ],
  },
  nextConcert: {
    id: "concert-1",
    title: "Winter Concert",
    starts_at: "2026-12-12T18:00:00.000Z",
    location: "Main Hall",
    description: null,
  },
  lastRehearsal: {
    id: "last-rehearsal",
    ensemble_id: "ensemble-a",
    starts_at: "2026-07-20T17:30:00.000Z",
    ends_at: "2026-07-20T19:00:00.000Z",
    type: "regular",
    location: "Choir room",
    archive_summary: "We worked on balance and text.",
    worked_on_notes: null,
    correction_notes: "Review the second entrance.",
    homework_notes: "Sing the ending twice.",
    rehearsal_pieces: rehearsalPieces,
    rehearsal_practice_sections: practiceSections,
  },
  pieces,
  assignments,
  pieceActivity: [
    {
      user_id: "current-user",
      piece_id: "piece-6",
      first_opened_at: "2026-07-20T09:00:00.000Z",
      last_opened_at: "2026-07-21T09:00:00.000Z",
      opened_count: 2,
      created_at: null,
      updated_at: null,
    },
  ],
  resourceActivity: [{ resource_id: "assignment-1", completed_at: "2026-07-21T10:00:00.000Z" }],
  voiceGroupMembers,
  voiceGroupLoadFailed: false,
};

const model = buildMemberHomeViewModel(source);

assert.equal(model.currentPieces.length, 6);
assert.deepEqual(
  model.currentPieces.map((piece) => piece.title),
  ["Piece 1", "Piece 2", "Piece 3", "Piece 4", "Piece 5", "Piece 6"],
);
assert.equal(
  model.currentPieces.some((piece) => piece.category === "Canons"),
  true,
);
assert.equal(
  model.currentPieces.some((piece) => piece.title === "Piece 7"),
  false,
);
assert.equal(model.practiceItems.length, MEMBER_HOME_LIMITS.practiceItems);
assert.equal(model.openPracticeItemCount, 3);
assert.equal(model.lastRehearsal.workedPieces.length, 7);
assert.deepEqual(
  model.lastRehearsal.workedPieces.map((piece) => ({
    title: piece.title,
    href: piece.href,
  })),
  [
    { title: "Warm-up canon", href: "/pieces/warm-up-canon" },
    { title: "Worked piece 1", href: "/pieces/worked-1" },
    { title: "Worked piece 2", href: "/pieces/worked-2" },
    { title: "Worked piece 3", href: "/pieces/worked-3" },
    { title: "Worked piece 4", href: "/pieces/worked-4" },
    { title: "Worked piece 5", href: "/pieces/worked-5" },
    { title: "Closing canon", href: "/pieces/closing-canon" },
  ],
);
assert.equal(
  model.lastRehearsal.workedPieces.some((piece) => piece.title.includes("canon")),
  true,
);
assert.equal(model.lastRehearsal.practiceSections.length, MEMBER_HOME_LIMITS.practiceItems);
assert.equal(model.lastRehearsal.practiceSectionOverflow, 2);
assert.equal(
  model.lastRehearsal.practiceSections.some((section) => section.title === "Section 5"),
  false,
);
assert.equal(model.voiceGroup.members.length, MEMBER_HOME_LIMITS.voiceGroupMembers);
assert.equal(model.voiceGroup.memberOverflow, 2);
assert.equal(model.user.voiceGroupName, "Bass 1");
assert.deepEqual(model.nextRehearsal.audienceNames, ["Bass 1"]);
assert.equal(
  model.nextRehearsal.href,
  "/o/tenant/e/ensemble-a/rehearsals/next-rehearsal",
);
assert.equal(
  model.lastRehearsal.href,
  "/o/tenant/e/ensemble-a/rehearsals/last-rehearsal",
);
assert.deepEqual(model.practiceItems[0].audienceNames, ["Bass 1"]);
assert.equal(model.recentItem.title, "Piece 6");
assert.equal(model.primaryPractice.title, "Assignment 2");
assert.equal(
  model.practiceItems.find((item) => item.id === "assignment-2").href,
  "/pieces/piece-2?assignment=assignment-2#assignment-assignment-2",
);
assert.deepEqual(model.currentPieces[0].availability, [
  "sheetMusic",
  "playback",
  "practiceTask",
  "notes",
]);
assert.deepEqual(memberHomeLastRehearsalSections(model.lastRehearsal), {
  summary: true,
  workedOn: true,
  practiceForNextTime: true,
  homework: true,
});
assert.deepEqual(
  memberHomeLastRehearsalSections({
    ...model.lastRehearsal,
    archiveSummary: null,
    workedOnNotes: null,
    workedPieces: [],
    correctionNotes: null,
    practiceSections: [],
    homeworkNotes: null,
  }),
  {
    summary: false,
    workedOn: false,
    practiceForNextTime: false,
    homework: false,
  },
);
assert.deepEqual(memberHomeEnabledFeatures("guest"), {
  practice: false,
  pieces: false,
  learning: false,
  calendar: false,
  rehearsals: false,
  concerts: true,
});

const emptyModel = buildMemberHomeViewModel({
  ...source,
  profile: null,
  nextRehearsal: null,
  nextConcert: null,
  lastRehearsal: null,
  pieces: [],
  assignments: [],
  pieceActivity: [],
  resourceActivity: [],
  voiceGroupMembers: [],
});

assert.equal(emptyModel.nextRehearsal, null);
assert.equal(emptyModel.nextConcert, null);
assert.equal(emptyModel.lastRehearsal, null);
assert.equal(emptyModel.primaryPractice, null);
assert.deepEqual(emptyModel.currentPieces, []);
assert.deepEqual(emptyModel.practiceItems, []);

const canonOnlyModel = buildMemberHomeViewModel({
  ...source,
  lastRehearsal: {
    ...source.lastRehearsal,
    rehearsal_pieces: rehearsalPieces.filter(
      (item) => item.pieces.category === "Canons",
    ),
  },
});
assert.equal(canonOnlyModel.lastRehearsal.workedPieces.length, 2);
assert.equal(canonOnlyModel.currentPieces.length, 6);

const [
  enMessages,
  deMessages,
  homePageSource,
  appHomeSource,
  memberHomeLoaderSource,
] = await Promise.all([
  readFile(new URL("../messages/en.json", import.meta.url), "utf8").then(JSON.parse),
  readFile(new URL("../messages/de.json", import.meta.url), "utf8").then(JSON.parse),
  readFile(new URL("../components/home/MemberHomePage.tsx", import.meta.url), "utf8"),
  readFile(new URL("../app/o/[organizationId]/e/[ensembleId]/page.tsx", import.meta.url), "utf8"),
  readFile(new URL("../lib/member-home-view-model.ts", import.meta.url), "utf8"),
]);

assert.equal(enMessages.memberHome.workspace.upToDate, "You're up to date");
assert.equal(enMessages.memberHome.workspace.noAssignedTasks, "No assigned tasks");
assert.equal(enMessages.memberHome.summary, "Summary");
assert.equal(
  deMessages.memberHome.workspace.upToDate,
  "Du bist auf dem aktuellen Stand",
);
assert.equal(deMessages.memberHome.summary, "Zusammenfassung");
assert.match(
  appHomeSource,
  /<MemberHomePage[\s\S]*model=\{model\}/u,
);
assert.match(
  appHomeSource,
  /getEnsembleRouteContextOrNotFound[\s\S]*organizationId,[\s\S]*ensembleId/u,
);
assert.match(memberHomeLoaderSource, /buildEnsembleRehearsalsPath/u);
assert.match(memberHomeLoaderSource, /get_visible_ensemble_voice_group_members/u);
assert.doesNotMatch(memberHomeLoaderSource, /choirContext\.voiceGroupId/u);
assert.doesNotMatch(
  homePageSource,
  /workspaceQuickLinks|WorkspacePracticeNotes|workedPieceOverflow/,
);
assert.doesNotMatch(homePageSource, /\{piece\.note \?/);
assert.match(homePageSource, /\{t\("summary"\)\}/);
assert.doesNotMatch(homePageSource, /\{t\("generalNotes"\)\}/);
assert.doesNotMatch(
  homePageSource,
  /archiveSummary\s*\?\?\s*rehearsal\.workedOnNotes/,
);
assert.match(homePageSource, /title=\{t\("myVoiceGroup"\)\}/);
assert.doesNotMatch(
  homePageSource,
  /actionLabel=\{t\("editProfile"\)\}/,
);
assert.match(
  homePageSource,
  /<p className="break-words text-sm font-bold leading-5 sm:mt-1">\{value\}<\/p>/,
);
assert.doesNotMatch(
  homePageSource,
  /<p className="mt-1 truncate text-sm font-bold">\{value\}<\/p>/,
);
assert.match(
  memberHomeLoaderSource,
  /\.eq\("is_cancelled", false\)\s*\.or\(pastCalendarPeriodOrFilter\(now\)\)\s*\.order\("starts_at", \{ ascending: false \}\)/,
);
assert.doesNotMatch(
  memberHomeLoaderSource,
  /\.not\("archived_at", "is", null\)/,
);
assert.match(
  memberHomeLoaderSource,
  /const voiceGroupId = memberVoiceGroupId/,
);
assert.match(
  memberHomeLoaderSource,
  /rpc\("get_visible_ensemble_voice_group_members", \{\s*target_ensemble_id: ensembleId,\s*target_voice_group_id: voiceGroupId,/,
);
assert.doesNotMatch(
  memberHomeLoaderSource,
  /profile\?\.voice_group_id|choirContext\.voiceGroupId|rpc\("get_visible_voice_group_members"\)/,
);
assert.ok(
  homePageSource.indexOf("<WorkspaceLastRehearsal") <
    homePageSource.indexOf('id="workspace-pieces"'),
);
assert.match(memberHomeLoaderSource, /buildOrganizationScopedPath/u);
assert.match(appHomeSource, /buildEnsembleScopedPath/u);

console.log("member home view-model checks passed");
