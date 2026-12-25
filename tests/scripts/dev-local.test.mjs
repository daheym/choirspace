import assert from "node:assert/strict";
import test from "node:test";
import { localDevEnvironment } from "../../scripts/dev-local.mjs";
import { parseLocalSupabaseStatus } from "../../scripts/lib/local-supabase.mjs";

const output = [
  'API_URL="http://127.0.0.1:54321"',
  'DB_URL="postgresql://postgres:test@localhost:54322/postgres"',
  'PUBLISHABLE_KEY="local-public"',
  'SERVICE_ROLE_KEY="local-server"',
].join("\r\n");

test("development overrides hosted settings together and leaves the parent alone", () => {
  const parent = {
    NEXT_PUBLIC_SUPABASE_URL: "https://example.invalid",
    SUPABASE_URL: "https://example.invalid",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "hosted-anon",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "hosted-public",
    SUPABASE_SERVICE_ROLE_KEY: "hosted-server",
    NEXT_PUBLIC_SITE_URL: "https://example.invalid",
    PORT: "3010",
  };
  const original = { ...parent };
  const env = localDevEnvironment(parseLocalSupabaseStatus(output), [], parent);
  assert.deepEqual(parent, original);
  assert.deepEqual(env, {
    NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
    SUPABASE_URL: "http://127.0.0.1:54321",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "local-public",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "local-public",
    SUPABASE_SERVICE_ROLE_KEY: "local-server",
    NEXT_PUBLIC_SITE_URL: "http://localhost:3010",
    EXPECTED_SUPABASE_PROJECT_REF: "local",
    PORT: "3010",
  });
});

test("local site follows dev arguments and no CLI-only secrets reach Next", () => {
  const status = parseLocalSupabaseStatus(output + "\nANON_KEY=local-anon\nJWT_SECRET=test");
  const env = localDevEnvironment(status, ["-H", "127.0.0.1", "-p", "3020"], { PORT: "3001" });
  assert.equal(env.NEXT_PUBLIC_SITE_URL, "http://127.0.0.1:3020");
  assert.equal(env.NEXT_PUBLIC_SUPABASE_ANON_KEY, "local-anon");
  assert.equal(env.DB_URL, undefined);
  assert.equal(env.JWT_SECRET, undefined);
  assert.equal(localDevEnvironment(status, ["--port=3222"], {}).NEXT_PUBLIC_SITE_URL, "http://localhost:3222");
});

test("missing keys and nonlocal or malformed targets stop startup without exposing values", () => {
  for (const invalid of [
    "",
    output.replace("local-public", ""),
    output.replace("local-server", ""),
    output.replace("127.0.0.1", "example.invalid"),
    output.replace("localhost", "example.invalid"),
    output.replace("127.0.0.1", "private@localhost"),
    output.replace("postgresql://", "invalid-private"),
  ]) {
    assert.throws(() => parseLocalSupabaseStatus(invalid), /^Error: local_supabase_[a-z_]+$/u);
  }
});
