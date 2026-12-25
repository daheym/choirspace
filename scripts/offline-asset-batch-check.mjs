import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { build } from "esbuild";

const require = createRequire(import.meta.url);
const uuid = (n) => `91000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const organizationId = "00000000-0000-0000-0000-000000000001", ensembleId = uuid(2), pieceId = uuid(3);
const params = { organizationId, ensembleId, pieceId };
const choirContext = { organizationId, userId: uuid(4), membershipId: uuid(5), role: "member", status: "active" };
const assets = [6, 7].map((n) => ({ assetId: uuid(n), remoteFingerprint: `sha256:${String(n).repeat(64)}` }));
const batch = { userId: choirContext.userId, membershipId: choirContext.membershipId, assets };
const files = assets.map(({ assetId }) => ({
  id: assetId, piece_id: pieceId,
  storage_path: `${organizationId}/pieces/${pieceId}/files/${assetId}/${uuid(8)}-score.pdf`,
}));
const calls = { packages: 0, checks: [], signs: 0 };
let deniedId, partial = false;
const supabase = {
  async rpc(name, target) {
    assert.equal(name, "authorize_private_storage_read");
    calls.checks.push(target.target_resource_id);
    return { data: target.target_resource_id !== deniedId, error: null };
  },
  storage: {
    from: () => ({
      async createSignedUrls(paths) {
        calls.signs++;
        assert.deepEqual(paths, files.map((file) => file.storage_path));
        return { data: paths.slice(0, partial ? 1 : 2).map((path, i) => ({
          path, signedUrl: `https://storage.invalid/${i}`,
        })), error: null };
      },
    }),
  },
};

// Exercise the real handler, file correlation and signing helper. Substitute
// the request context, already audience-filtered package and Supabase client.
class EnsembleRouteContextError extends Error {}
const mocks = {
  "server-only": {},
  "@/lib/auth": {},
  "@/lib/access/ensemble-route-context": {
    EnsembleRouteContextError,
    async getEnsembleRouteContext(org, ensemble) {
      if (org !== organizationId || ensemble !== ensembleId) throw new EnsembleRouteContextError();
      return { ensembleId, organizationContext: { choirContext, supabase } };
    },
  },
  "@/lib/offline/package-server": {
    async loadAuthorizedOfflinePiecePackage(_, piece) {
      calls.packages++;
      return piece === pieceId ? { availableAssets: assets, filesById: new Map(files.map((file) => [file.id, file])) } : null;
    },
  },
};
const result = await build({
  entryPoints: ["app/api/o/[organizationId]/e/[ensembleId]/pieces/[pieceId]/offline-assets/batch/route.ts"],
  bundle: true, packages: "external", platform: "node", format: "cjs", write: false,
  plugins: [{ name: "fixture", setup(builder) {
    builder.onResolve({ filter: /.*/ }, ({ path }) => Object.hasOwn(mocks, path) ? { path, external: true } : undefined);
  } }],
});
const loaded = { exports: {} };
new Function("require", "module", "exports", result.outputFiles[0].text)(
  (id) => Object.hasOwn(mocks, id) ? mocks[id] : require(id), loaded, loaded.exports,
);
async function post(data, expectedStatus, route = params, origin = "https://app.test") {
  const response = await loaded.exports.POST(new Request("https://app.test/", {
    method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(data),
  }), { params: Promise.resolve(route) });
  assert.equal(response.status, expectedStatus);
  assert.match(response.headers.get("cache-control"), /private, no-store/u);
  const body = await response.json();
  if (expectedStatus !== 200) assert.deepEqual(body, { error: "offline_asset_unavailable" });
  return body;
}

await post(batch, 403, params, "https://other.test");
for (const invalid of [[], [assets[0], assets[0]], [null], Array(17).fill(assets[0])]) {
  await post({ ...batch, assets: invalid }, 400);
}
await post({ ...batch, padding: "x".repeat(4096) }, 400);
await post({ ...batch, membershipId: uuid(9) }, 404);
await post({ ...batch, userId: uuid(9) }, 404);
choirContext.role = "guest";
await post(batch, 404);
choirContext.role = "member";
await post(batch, 404, { ...params, organizationId: uuid(9) });
await post(batch, 404, { ...params, ensembleId: uuid(9) });
assert.equal(calls.packages, 0);
await post(batch, 404, { ...params, pieceId: uuid(9) });
await post({ ...batch, assets: [assets[0], { ...assets[1], assetId: uuid(9) }] }, 404);
await post({ ...batch, assets: [assets[0], { ...assets[1], remoteFingerprint: assets[0].remoteFingerprint }] }, 404);
assert.deepEqual(calls.checks, []);
deniedId = assets[1].assetId;
await post(batch, 404);
assert.equal(calls.signs, 0);
deniedId = undefined;
partial = true;
await post(batch, 404);
partial = false;
calls.packages = calls.signs = calls.checks.length = 0;
const body = await post(batch, 200);
assert.deepEqual(body.assets, assets.map((item, i) => ({ ...item, signedUrl: `https://storage.invalid/${i}` })));
assert.deepEqual(calls, { packages: 1, checks: assets.map(({ assetId }) => assetId), signs: 1 });
console.log("PASS offline asset batch scope, revisions, per-file checks, all-or-nothing signing and no-store");
