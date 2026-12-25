import assert from "node:assert/strict";
import { checkRelationships, assertMigration, validateTarget, representativeRead } from "./musicxml-release-preflight.mjs";
import { applicationProjectUrl, exampleProjectRef, placeholderProjectRef } from "../lib/supabase/project-target.mjs";
validateTarget("https://abcdefghijklmnopqrst.supabase.co", "abcdefghijklmnopqrst");
for (const project of [exampleProjectRef, placeholderProjectRef]) {
  const url = "https://" + project + ".supabase.co";
  assert.throws(() => validateTarget(url, project));
  assert.throws(() => applicationProjectUrl(url, project));
}
assert.equal(applicationProjectUrl("http://127.0.0.1:56000/rest/v1/"), "http://127.0.0.1:56000");
assert.equal(applicationProjectUrl("https://abcdefghijklmnopqrst.supabase.co", "abcdefghijklmnopqrst"), "https://abcdefghijklmnopqrst.supabase.co");
assert.throws(() => applicationProjectUrl("https://abcdefghijklmnopqrst.supabase.co", "zzzzzzzzzzzzzzzzzzzz"));
for (const url of ["http://abcdefghijklmnopqrst.supabase.co", "https://wrong.supabase.co", "https://abcdefghijklmnopqrst.supabase.co.evil.invalid"]) {
  assert.throws(() => validateTarget(url, "abcdefghijklmnopqrst"));
}
assert.throws(() => assertMigration([{ version: "20260927172238" }]));
assert.throws(() => assertMigration([{ version: "20260930162007" }]));
assert.throws(() => assertMigration([{ version: "20261006153507" }]));
assertMigration([{ version: "20261223084618" }]);
for (const [status, code, pass] of [[400, "PGRST200", false], [400, "42703", false], [401, "PGRST301", false], [503, "PGRST000", false], [403, "42501", true]]) {
  let calls = 0;
  const probe = () => checkRelationships({ url: "https://example.invalid", key: "test", allowDenied: true,
    fetcher: async (_url, options) => { calls++; assert.equal(options.redirect, "error");
      return new Response(JSON.stringify({ code }), { status }); } });
  if (pass) { await probe(); assert.equal(calls, 3); }
  else { await assert.rejects(probe); assert.equal(calls, 1, "deterministic failures are not retried"); }
}
await assert.rejects(() => checkRelationships({ url: "https://example.invalid", key: "test",
  fetcher: async () => new Response(JSON.stringify({ code: "42501" }), { status: 403 }) }));
const userId = "12345678-1234-1234-1234-123456789012";
const token = (role) => `header.${Buffer.from(JSON.stringify({ role })).toString("base64url")}.signature`;
for (const role of ["MEMBER", "ADMIN"]) {
  let rows = [{ id: "file" }], memberships = [{ id: "membership" }];
  const seen = [];
  const options = { url: "https://example.invalid", key: "test", accessToken: token("authenticated"), role, selection: "id,musicxml_playback_analyses(*)",
    fetcher: async (url) => {
      seen.push(url);
      let body;
      if (url.pathname === "/auth/v1/user") body = { id: userId };
      else if (url.pathname === "/rest/v1/organization_memberships") {
        assert.equal(url.searchParams.get("user_id"), `eq.${userId}`);
        assert.equal(url.searchParams.get("role"), role === "MEMBER" ? "eq.member" : "in.(owner,admin)");
        body = memberships;
      } else if (url.pathname === "/rest/v1/ensemble_memberships") body = [{ ensemble_id: "ensemble" }];
      else {
        assert.equal(url.searchParams.get("organization_id"), null);
        if (role === "MEMBER") assert.equal(url.searchParams.get("ensemble_piece_file_audiences.ensemble_id"), "eq.ensemble");
        body = rows;
      }
      return new Response(JSON.stringify(body), { status: 200 });
    } };
  await representativeRead(options);
  assert.ok(seen.some((url) => url.pathname === "/rest/v1/piece_files"));
  rows = [];
  await assert.rejects(() => representativeRead(options), /representative visible Piece/u);
  memberships = [];
  await assert.rejects(() => representativeRead(options), /required active membership/u);
  await assert.rejects(() => representativeRead({ ...options, accessToken: token("service_role") }), /user session/u);
}
console.log("MUSICXML_PREFLIGHT|PASS|target_migration_no_retry_role_scope_populated_reads");
