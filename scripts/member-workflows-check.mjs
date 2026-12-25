import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { build } from "esbuild";

const require = createRequire(import.meta.url);
async function load(entry, mocks = {}) {
  const result = await build({
    entryPoints: [entry], bundle: true, format: "cjs", platform: "node",
    packages: "external", write: false,
    plugins: [{ name: "test-boundaries", setup(builder) {
      builder.onResolve({ filter: /.*/ }, ({ path }) =>
        Object.hasOwn(mocks, path) ? { path, external: true } : undefined);
    } }],
  });
  const loaded = { exports: {} };
  new Function("require", "module", "exports", result.outputFiles[0].text)(
    (id) => Object.hasOwn(mocks, id) ? mocks[id] : require(id), loaded, loaded.exports,
  );
  return loaded.exports;
}

const organizationId = "00000000-0000-0000-0000-000000000001";
const ensembleId = "91000000-0000-4000-8000-000000000003";
const orgRoot = `/o/${organizationId}`;
const ensembleRoot = `${orgRoot}/e/${ensembleId}`;
const { buildOrganizationMemberNavigation, memberLinkPrefetch } = await load("lib/member-navigation.ts");
const ownerLinks = buildOrganizationMemberNavigation({
  organizationId, homeHref: orgRoot, adminHref: `${orgRoot}/admin`, ownerHref: `${orgRoot}/owner`,
  isGuest: false, isAdmin: true, isOwner: true,
});
assert.deepEqual(ownerLinks.filter(({ labelKey }) => memberLinkPrefetch(labelKey, false) !== false)
  .map(({ labelKey }) => labelKey), ["home", "practice", "pieces"]);
for (const { labelKey } of ownerLinks) {
  assert.equal(memberLinkPrefetch(labelKey, true), false);
}
const { resolveNavigationItemHref } = await load("lib/navigation-active.ts");
const rehearsalLink = buildOrganizationMemberNavigation({
  organizationId, homeHref: orgRoot, adminHref: `${orgRoot}/admin`, isAdmin: false, isGuest: false,
}).find((item) => item.labelKey === "rehearsals");
for (const section of ["profile", "calendar", "concerts", "learning", "pieces"]) {
  assert.equal(resolveNavigationItemHref(`${orgRoot}/${section}`, rehearsalLink), `${orgRoot}/rehearsals`);
}
assert.equal(resolveNavigationItemHref(`${ensembleRoot}/pieces/song`, rehearsalLink), `${ensembleRoot}/rehearsals`);

let ensembles = [{ id: ensembleId }];
let role = "member";
const route = await load("app/o/[organizationId]/rehearsals/page.tsx", {
  "next/navigation": {
    redirect: (href) => { throw new Error(`redirect:${href}`); },
    notFound: () => { throw new Error("not_found"); },
  },
  "../_route-context": { getOrganizationRouteContextOrNotFound: async () => ({ organizationId, choirContext: { role } }) },
  "@/lib/ensemble/accessible-ensembles": { listAccessibleActiveEnsembles: async () => ensembles },
  "@/components/ensemble/EnsembleSelectionPage": { EnsembleSelectionPage: () => null },
});
const openRehearsals = () => route.default({ params: Promise.resolve({ organizationId }) });
await assert.rejects(openRehearsals, { message: `redirect:${ensembleRoot}/rehearsals` });
ensembles = [...ensembles, { id: "91000000-0000-4000-8000-000000000099" }];
assert.deepEqual((await openRehearsals()).props.destinationSegments, ["rehearsals"]);
ensembles = [];
assert.deepEqual((await openRehearsals()).props.ensembles, []);
role = "guest";
await assert.rejects(openRehearsals, { message: "not_found" });
console.log("MEMBER_WORKFLOWS|PASS|first-click Rehearsals and zero/one/multiple/guest ensemble cases");

let completedCalls = 0;
let completionResult = { ok: true };
const completion = await load("app/api/o/[organizationId]/e/[ensembleId]/practice/assignments/[assignmentId]/complete/route.ts", {
  "@/lib/actions/scoped-practice": { completeScopedPracticeAssignmentAction: async (...ids) => {
    assert.deepEqual(ids, [organizationId, ensembleId, "assignment"]);
    completedCalls++;
    return completionResult;
  } },
});
const url = "http://localhost:3197/api/complete";
const params = Promise.resolve({ organizationId, ensembleId, assignmentId: "assignment" });
assert.equal((await completion.POST(new Request(url, { method: "POST", headers: { origin: "https://elsewhere.invalid" } }), { params })).status, 403);
assert.equal(completedCalls, 0);
const request = () => new Request(url, { method: "POST", headers: { origin: "http://localhost:3197" } });
const success = await completion.POST(request(), { params });
assert.deepEqual(await success.json(), { ok: true });
assert.match(success.headers.get("cache-control"), /no-store/u);
const forwarded = await completion.POST(new Request("http://localhost:3197/api/complete", {
  method: "POST", headers: { host: "choir.example", "x-forwarded-proto": "https", origin: "https://choir.example" },
}), { params });
assert.equal(forwarded.status, 200);
completionResult = { ok: false, error: "practice_mutation_failed" };
assert.equal((await completion.POST(request(), { params })).status, 403);
console.log("MEMBER_WORKFLOWS|PASS|completion uses existing authority, rejects cross-origin, and never caches responses");

const files = [
  { id: "alto-file", sort_order: 10, title: "Alto" },
  { id: "soprano-file", sort_order: 20, title: "Soprano" },
];
const rows = {
  playback_sets: [{ id: "set", synchronization_status: "duration_validated", name: "Set", measure_map_id: null }],
  playback_tracks: [
    { id: "soprano", piece_file_id: "soprano-file", playback_set_id: "set", voice_group_id: "soprano", role: "voice", duration_seconds: 60, position: 1 },
    { id: "alto", piece_file_id: "alto-file", playback_set_id: "set", voice_group_id: "alto", role: "voice", duration_seconds: 60, position: 2 },
  ],
  piece_files: files,
  voice_groups: [{ id: "soprano", name: "Soprano" }, { id: "alto", name: "Alto" }],
};
const queryOrders = [];
const supabase = { from(table) {
  const orders = [];
  const query = {
    select() { return query; }, eq() { return query; }, in() { return query; },
    order(key) { orders.push(key); queryOrders.push([table, key]); return query; },
    then(resolve) {
      return Promise.resolve({ data: [...rows[table]].sort((a, b) => {
        for (const key of orders) {
          const delta = typeof a[key] === "number" ? a[key] - b[key] : String(a[key]).localeCompare(String(b[key]));
          if (delta) return delta;
        }
        return 0;
      }), error: null }).then(resolve);
    },
  };
  return query;
} };
const mixer = await load("lib/voice-mixer/server.ts", {
  "server-only": {},
  "@/lib/files": { withSignedUrls: async (_client, source) => source.map((file) => ({ ...file, signedUrl: `https://example.invalid/${file.id}` })) },
  "@/lib/measure-maps-server": { databaseEntryToMeasureMapEntry: (entry) => entry },
});
const context = { supabase, ensembleId, choirContext: { role: "member", organizationId } };
const piece = { id: "piece", organization_id: organizationId };
assert.deepEqual((await mixer.loadVoiceMixerAvailability(context, piece)).sets[0].tracks.map((track) => track.id), ["alto", "soprano"]);
files[0].sort_order = 30;
assert.deepEqual((await mixer.loadVoiceMixerAvailability(context, piece, { includeSignedUrls: false })).sets[0].tracks.map((track) => track.id), ["soprano", "alto"]);
assert.ok(queryOrders.some(([table, key]) => table === "piece_files" && key === "sort_order"));
assert.deepEqual((await mixer.loadVoiceMixerAvailability({ ...context, choirContext: { ...context.choirContext, role: "guest" } }, piece)).sets, []);
console.log("MEMBER_WORKFLOWS|PASS|mixer follows edited file order online and in offline package source");
