import assert from "node:assert/strict";
import { validateTarget } from "./lib/project-guard.mjs";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const requiredMigration = "20261223084618";
export const relations = ["musicxml_playback_analyses", "musicxml_part_mappings"];

export { validateTarget };

export async function checkRelationships({ url, key, accessToken, fetcher = fetch, allowDenied = false }) {
  assert.ok(key, "A publishable key is required");
  for (const relation of ["choir", ...relations]) {
    const singleton = relation === "choir";
    const endpoint = new URL(singleton ? "/rest/v1/choir" : "/rest/v1/piece_files", url);
    endpoint.searchParams.set("select", singleton ? "id,slug" : `id,is_musicxml_score_following,${relation}(*)`);
    endpoint.searchParams.set("limit", "0");
    const response = await fetcher(endpoint, {
      method: "GET", redirect: "error", signal: AbortSignal.timeout(15_000),
      headers: { apikey: key, ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        "X-Client-Info": "choirspace-musicxml-preflight/1" },
    });
    const body = await response.json().catch(() => null);
    // Anonymous permission denial is expected AFTER PostgREST resolves embeds.
    // Only the exact SQL permission error qualifies, never a gateway/JWT error.
    const denied = allowDenied && [401, 403].includes(response.status) && body?.code === "42501";
    assert.ok((response.status === 200 && Array.isArray(body)) || denied,
      `MusicXML relationship unavailable: ${relation}; HTTP ${response.status}; ${/^(PGRST\d{3}|[A-Z0-9]{5})$/u.test(body?.code ?? "") ? body.code : "unknown"}`);
  }
}

export function assertMigration(rows) {
  assert.ok(rows.some((row) => row.version === requiredMigration), `Required migration ${requiredMigration} is not applied`);
}

export async function representativeRead({ url, key, accessToken, role, selection, fetcher = fetch }) {
  const claims = JSON.parse(Buffer.from(accessToken.split(".")[1], "base64url").toString("utf8"));
  assert.equal(claims.role, "authenticated", "Preflight requires a user session, never a service-role token");
  const headers = { apikey: key, Authorization: `Bearer ${accessToken}`, "X-Client-Info": "choirspace-musicxml-preflight/1" };
  async function read(route, parameters = {}) {
    const endpoint = new URL(route, url);
    endpoint.search = new URLSearchParams(parameters).toString();
    const response = await fetcher(endpoint, { headers, redirect: "error", signal: AbortSignal.timeout(15000) });
    assert.equal(response.status, 200, `${role} representative read failed: HTTP ${response.status}`);
    return response.json();
  }
  const user = await read("/auth/v1/user");
  assert.match(user.id ?? "", /^[0-9a-f-]{36}$/u);
  const memberships = await read("/rest/v1/organization_memberships", {
    select: "id", user_id: `eq.${user.id}`, status: "eq.active",
    role: role === "MEMBER" ? "eq.member" : "in.(owner,admin)",
  });
  assert.equal(memberships.length, 1, `${role} session lacks the required active membership`);
  const params = { select: selection, limit: "1" };
  let observed = false;
  if (role === "MEMBER") {
    const ensembles = await read("/rest/v1/ensemble_memberships", {
      select: "ensemble_id", organization_membership_id: `eq.${memberships[0].id}`,
    });
    for (const ensemble of ensembles) {
      const rows = await read("/rest/v1/piece_files", { ...params,
        "ensemble_piece_file_audiences.ensemble_id": `eq.${ensemble.ensemble_id}`,
        "playback_tracks.ensemble_id": `eq.${ensemble.ensemble_id}` });
      if (rows.length) { observed = true; break; }
    }
  } else observed = (await read("/rest/v1/piece_files", params)).length > 0;
  assert.ok(observed, `${role} session needs a representative visible Piece file for release verification`);
}

async function main() {
  const build = process.argv.includes("--build");
  if (build && !process.env.VERCEL) {
    console.log("MUSICXML_PREFLIGHT|SKIP|local build; release preflight remains required");
    return;
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  validateTarget(url, process.env.EXPECTED_SUPABASE_PROJECT_REF);
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!build) {
    const linked = readFileSync("supabase/.temp/project-ref", "utf8").trim();
    assert.equal(new URL(url).hostname, `${linked}.supabase.co`, "CLI link differs from API target");
    const cli = spawnSync(process.execPath, ["node_modules/supabase/dist/supabase.js", "db", "query", "--linked",
      "begin read only; select version from supabase_migrations.schema_migrations order by version; commit;", "-o", "json"],
    { encoding: "utf8", windowsHide: true, maxBuffer: 4 * 1024 * 1024 });
    assert.equal(cli.status, 0, "Read-only migration check failed; verify CLI authentication");
    assertMigration(JSON.parse(cli.stdout).rows);
  }
  await checkRelationships({ url, key, allowDenied: true });
  if (!build) {
    const { build: compile } = await import("esbuild");
    const result = await compile({ entryPoints: ["lib/pieces/file-selects.ts"], bundle: true, format: "esm", write: false });
    const selectors = await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}`);
    // Caller supplies short-lived sessions; no password login or token storage.
    for (const role of ["MEMBER", "ADMIN"]) {
      const accessToken = process.env[`SUPABASE_PREFLIGHT_${role}_ACCESS_TOKEN`];
      assert.ok(accessToken, `${role} read session is required for full release preflight`);
      await checkRelationships({ url, key, accessToken });
      await representativeRead({ url, key, accessToken, role, selection: selectors[`${role}_PIECE_FILES_SELECT`] });
    }
  }
  console.log(`MUSICXML_PREFLIGHT|PASS|${build ? "build_schema_contract" : "migration_and_authenticated_reads"}|${requiredMigration}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
