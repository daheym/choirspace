import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { build } from "esbuild";
import { createClient } from "@supabase/supabase-js";
import { command, createDisposableDatabase, localPorts } from "./lib/disposable-database.mjs";
import { readLocalSupabaseStatus } from "./lib/local-supabase.mjs";
import { disposableAuthStack } from "./lib/disposable-target.mjs";
import { checkRelationships, assertMigration, validateTarget } from "./musicxml-release-preflight.mjs";

const compiled = await build({ entryPoints: ["lib/pieces/file-selects.ts"], bundle: true, format: "esm", write: false });
const { MEMBER_PIECE_FILES_SELECT, ADMIN_PIECE_FILES_SELECT } = await import(
  `data:text/javascript;base64,${Buffer.from(compiled.outputFiles[0].text).toString("base64")}`);
assert.throws(() => validateTarget("https://wrong.supabase.co"));
assert.throws(() => assertMigration([{ version: "20260927172238" }]));
assertMigration([{ version: "20261223084618" }]);
for (const [status, code] of [[400, "PGRST200"], [401, "PGRST301"], [503, "PGRST000"]]) {
  await assert.rejects(() => checkRelationships({ url: "http://localhost", key: "test", allowDenied: true,
    fetcher: async () => new Response(JSON.stringify({ code }), { status }) }));
}

// This runner always owns its randomly named database; it never targets choirspace-local.
const db = createDisposableDatabase("musicxml-contract", localPorts.musicXml);
try {
  db.start();
  // Model the missing links explicitly without installing any historical data.
  db.sql("create table public.piece_files(id uuid primary key); alter table public.piece_files enable row level security; grant select on public.piece_files to anon;");
  db.startAuth();
  Object.assign(process.env, db.env);
  // The missing-relationship probe intentionally runs against a minimal
  // schema in this fresh stack. Check the write guard after migration.
  const status = readLocalSupabaseStatus(db.workdir);
  for (const relation of ["musicxml_playback_analyses", "musicxml_part_mappings"]) {
    const response = await fetch(`${status.API_URL}/rest/v1/piece_files?select=id,${relation}(*)&limit=0`,
      { headers: { apikey: status.PUBLISHABLE_KEY } });
    assert.equal(response.status, 400);
    assert.equal((await response.json()).code, "PGRST200");
  }
  console.log("MUSICXML_CONTRACT|PASS|both_missing_relationships_reproduced");
  db.sql("drop table public.piece_files;");
  db.migrate();
  db.sql("notify pgrst, 'reload schema';");
  assert.equal(disposableAuthStack().container, db.container);
  command(process.execPath, ["scripts/local-database-check.mjs"], { env: db.env, print: true });
  command(process.execPath, ["scripts/db-advisor-check.mjs"], { env: db.env, print: true });
  db.seedRepertoire();
  const harness = readFileSync("supabase/tests/musicxml_piece_integration_harness.sql", "utf8");
  db.sql(harness);
  // Commit only the existing harness's fixture + manager mapping setup in this
  // disposable database, so real HTTP sessions can observe those same rows.
  const setupEnd = harness.indexOf("reset role;") + "reset role;".length;
  assert.ok(setupEnd > 100);
  const output = db.sql(`${harness.slice(0, setupEnd)}\nselect row_to_json(f) from musicxml_fixture f;\ncommit;`);
  const actor = JSON.parse(output.split(/\r?\n/u).find((line) => line.startsWith('{"member_user_id"')));
  const env = JSON.parse(command("docker", ["inspect", "--format", "{{json .Config.Env}}", `supabase_auth_${db.id}`]));
  const secret = env.find((entry) => entry.startsWith("GOTRUE_JWT_SECRET="))?.slice("GOTRUE_JWT_SECRET=".length);
  assert.ok(secret, "Local signing secret is required");
  function token(userId) {
    const payload = [ { alg: "HS256", typ: "JWT" }, { role: "authenticated", sub: userId, aud: "authenticated", exp: Math.floor(Date.now() / 1000) + 600 } ]
      .map((part) => Buffer.from(JSON.stringify(part)).toString("base64url")).join(".");
    return `${payload}.${createHmac("sha256", secret).update(payload).digest("base64url")}`;
  }
  function client(userId) {
    return createClient(status.API_URL, status.PUBLISHABLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: userId ? { Authorization: `Bearer ${token(userId)}` } : {} },
    });
  }
  const member = client(actor.member_user_id);
  // PostgREST reload is asynchronous after migration. Poll only local schema
  // readiness here; application requests never retry this deterministic error.
  for (let attempt = 0; ; attempt++) {
    const probe = await member.from("piece_files").select("id,musicxml_playback_analyses(*)").limit(0);
    if (!probe.error) break;
    assert.ok(attempt < 15 && probe.error.code === "PGRST200", "Local schema cache failed to become ready");
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  await checkRelationships({ url: status.API_URL, key: status.PUBLISHABLE_KEY, accessToken: token(actor.member_user_id) });
  await checkRelationships({ url: status.API_URL, key: status.PUBLISHABLE_KEY, allowDenied: true });
  function read(userId, admin = false, ensemble = actor.ensemble_id, piece = actor.piece_id) {
    let query = client(userId).from("piece_files").select(admin ? ADMIN_PIECE_FILES_SELECT : MEMBER_PIECE_FILES_SELECT)
      .eq("piece_id", piece);
    if (!admin) query = query.eq("ensemble_piece_file_audiences.ensemble_id", ensemble)
      .eq("playback_tracks.ensemble_id", ensemble);
    return query.order("sort_order").order("title").order("id");
  }
  for (const [user, admin] of [[actor.member_user_id, false], [actor.manager_user_id, true]]) {
    const response = await read(user, admin);
    assert.equal(response.error, null);
    const file = response.data.find((row) => row.id === "9f800000-0000-4000-8000-000000000001");
    assert.ok(file?.musicxml_playback_analyses);
    assert.deepEqual(Object.keys(file.musicxml_playback_analyses[0]).sort(), [
      "source_revision", "schema_version", "compiler_version", "status", "playable",
      "reasons", "warnings", "detected_parts", "analyzed_at",
    ].sort(), "member/admin reads include only the consumed analysis fields");
    assert.equal(file.musicxml_part_mappings.length, 3);
  }
  for (const [user, ensemble, piece] of [
    [actor.other_user_id, actor.ensemble_id, actor.piece_id],
    [randomUUID(), actor.ensemble_id, actor.piece_id],
    [actor.member_user_id, randomUUID(), actor.piece_id],
    [actor.member_user_id, actor.ensemble_id, randomUUID()],
  ]) {
    const result = await read(user, false, ensemble, piece);
    assert.equal(result.error, null);
    assert.deepEqual(result.data, []);
  }
  const anon = await read(null);
  assert.ok([401, 403].includes(anon.status));
  console.log("MUSICXML_CONTRACT|PASS|member_admin_populated_empty_anonymous_unlinked_nonmember_cross_ensemble");
} finally { db.stop(); }
