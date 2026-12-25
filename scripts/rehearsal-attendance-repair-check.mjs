import assert from "node:assert/strict";
import { build } from "esbuild";

const result = await build({
  absWorkingDir: process.cwd(),
  bundle: true,
  entryPoints: ["lib/rehearsal-attendance-server.ts"],
  format: "esm",
  platform: "node",
  plugins: [
    {
      name: "ignore-server-only-guard",
      setup(esbuild) {
        esbuild.onResolve({ filter: /^server-only$/ }, () => ({
          namespace: "server-only-stub",
          path: "server-only",
        }));
        esbuild.onLoad({ filter: /.*/, namespace: "server-only-stub" }, () => ({
          contents: "",
          loader: "js",
        }));
      },
    },
  ],
  write: false,
});

const source = result.outputFiles[0].text;
const attendanceModule = await import(
  `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`
);
const {
  buildRehearsalAttendanceModel,
  prepareRehearsalAttendanceRows,
} = attendanceModule;

const ensembleA = "55600000-0000-4000-8000-00000000000a";
const ensembleB = "55600000-0000-4000-8000-00000000000b";
const rehearsalA = "55700000-0000-4000-8000-00000000000a";
const rehearsalA2 = "55700000-0000-4000-8000-00000000001a";
const rehearsalB = "55700000-0000-4000-8000-00000000000b";
const users = {
  staleProfile: "55100000-0000-4000-8000-000000000001",
  owner: "55100000-0000-4000-8000-000000000002",
  admin: "55100000-0000-4000-8000-000000000003",
  inactive: "55100000-0000-4000-8000-000000000004",
  blocked: "55100000-0000-4000-8000-000000000005",
  guest: "55100000-0000-4000-8000-000000000006",
  rejected: "55100000-0000-4000-8000-000000000007",
  pending: "55100000-0000-4000-8000-000000000008",
  missing: "55100000-0000-4000-8000-000000000009",
  foreign: "55100000-0000-4000-8000-000000000010",
  pendingNew: "55100000-0000-4000-8000-000000000011",
};

function membership(userId, role, status, displayName) {
  return {
    id: userId,
    user_id: userId,
    display_name: displayName,
    voice_group_id: null,
    role,
    status,
  };
}

function attendance(
  id,
  userId,
  note,
  rehearsalId = rehearsalA,
) {
  return {
    id,
    rehearsal_id: rehearsalId,
    user_id: userId,
    attended: true,
    note,
    created_at: null,
    updated_at: null,
  };
}

const memberships = [
  {
    ...membership(users.staleProfile, "member", "active", "Canonical A member"),
  },
  membership(users.owner, "owner", "active", "Owner A"),
  membership(users.admin, "admin", "active", "Admin A"),
  membership(users.inactive, "member", "inactive", "Inactive A"),
  membership(users.blocked, "member", "blocked", "Blocked A"),
  membership(users.guest, "guest", "active", "Guest A"),
  membership(users.rejected, "member", "rejected", "Rejected A"),
  membership(users.pending, "member", "pending", "Pending A"),
  membership(users.pendingNew, "member", "pending", "Pending without history"),
  membership(users.foreign, "member", "active", "Foreign B"),
];

const attendanceRows = [
  attendance("55800000-0000-4000-8000-000000000001", users.staleProfile, "keep me"),
  attendance("55800000-0000-4000-8000-000000000004", users.inactive, "inactive history"),
  attendance("55800000-0000-4000-8000-000000000005", users.blocked, "blocked history"),
  attendance("55800000-0000-4000-8000-000000000006", users.guest, "guest history"),
  attendance("55800000-0000-4000-8000-000000000007", users.rejected, "rejected history"),
  attendance("55800000-0000-4000-8000-000000000008", users.pending, "pending history"),
  attendance("55800000-0000-4000-8000-000000000009", users.missing, "missing membership"),
  attendance("55800000-0000-4000-8000-000000000012", null, "deleted auth user"),
  attendance(
    "55800000-0000-4000-8000-000000000013",
    users.foreign,
    "foreign row",
    rehearsalB,
  ),
  attendance(
    "55800000-0000-4000-8000-000000000014",
    users.owner,
    "other rehearsal",
    rehearsalA2,
  ),
];

const ensembleMemberships = [
  users.staleProfile,
  users.inactive,
  users.blocked,
  users.guest,
  users.rejected,
  users.pending,
].map((userId) => ({
  ensemble_id: ensembleA,
  organization_membership_id: userId,
  voice_group_id: null,
}));
ensembleMemberships.push({
  ensemble_id: ensembleB,
  organization_membership_id: users.foreign,
  voice_group_id: null,
});

const model = buildRehearsalAttendanceModel(
  ensembleA,
  rehearsalA,
  memberships,
  ensembleMemberships,
  attendanceRows,
);
const byUserId = new Map(model.candidates.map((candidate) => [candidate.userId, candidate]));

assert.equal(byUserId.get(users.staleProfile)?.displayName, "Canonical A member");
assert.equal(byUserId.get(users.staleProfile)?.attendance?.attended, true);
assert.equal(byUserId.get(users.staleProfile)?.attendance?.note, "keep me");
assert.deepEqual([...byUserId.keys()], [users.staleProfile]);
assert(!byUserId.has(users.foreign));
assert(!byUserId.has(users.pendingNew));
assert.equal(model.unlinkedAttendance.length, 7);
assert.equal(model.formerParticipants.length, 7);
assert.ok(
  model.formerParticipants.every(
    (participant) => !("displayName" in participant),
  ),
);

function submission(entries) {
  const formData = new FormData();
  for (const [key, value] of entries) formData.append(key, value);
  return formData;
}

const persisted = new Map(
  model.candidates
    .filter((candidate) => candidate.attendance)
    .map((candidate) => [candidate.userId, { ...candidate.attendance }]),
);
const omittedSnapshot = { ...persisted.get(users.staleProfile) };
const omittedRows = prepareRehearsalAttendanceRows(
  new FormData(),
  model,
  rehearsalA,
  "invalid",
);
for (const row of omittedRows) persisted.set(row.user_id, row);
assert.deepEqual(persisted.get(users.staleProfile), omittedSnapshot);

const explicitRows = prepareRehearsalAttendanceRows(
  submission([
    ["attendance_candidate_ids", users.staleProfile],
    ["attended_user_ids", users.staleProfile],
    [`note_${users.staleProfile}`, " corrected "],
  ]),
  model,
  rehearsalA,
  "invalid",
);
assert.deepEqual(explicitRows, [
  {
    rehearsal_id: rehearsalA,
    user_id: users.staleProfile,
    attended: true,
    note: "corrected",
  },
]);

let writeCount = 0;
assert.throws(() => {
  const rows = prepareRehearsalAttendanceRows(
    submission([
      ["attendance_candidate_ids", users.staleProfile],
      [`note_${users.staleProfile}`, "valid"],
      ["attendance_candidate_ids", users.foreign],
      [`note_${users.foreign}`, "forged"],
    ]),
    model,
    rehearsalA,
    "invalid",
  );
  writeCount += rows.length;
});
assert.equal(writeCount, 0, "Mixed valid/invalid submission reached a write");

for (const formData of [
  submission([
    ["attendance_candidate_ids", users.staleProfile],
    ["attendance_candidate_ids", users.staleProfile],
    [`note_${users.staleProfile}`, "duplicate candidate"],
  ]),
  submission([
    ["attendance_candidate_ids", "not-a-uuid"],
    ["note_not-a-uuid", "malformed"],
  ]),
  submission([
    ["attendance_candidate_ids", users.staleProfile],
    [`note_${users.staleProfile}`, "duplicate note one"],
    [`note_${users.staleProfile}`, "duplicate note two"],
  ]),
  submission([
    ["attendance_candidate_ids", users.foreign],
    [`note_${users.foreign}`, "foreign"],
  ]),
  submission([
    ["attended_user_ids", users.staleProfile],
  ]),
]) {
  assert.throws(() =>
    prepareRehearsalAttendanceRows(formData, model, rehearsalA, "invalid"),
  );
}

assert.deepEqual(
  prepareRehearsalAttendanceRows(new FormData(), model, rehearsalA, "invalid"),
  [],
);

console.log("Rehearsal attendance candidate and save regression passed");
