import { randomBytes } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { readLocalSupabaseStatus } from "./offline-protected-media-fixture.mjs";
import { prepareGuidedPracticeFixture } from "./guided-practice-fixture.mjs";
import { assertLocalMigrationHistory, localDatabaseContainer } from "./local-database-check.mjs";

const status = readLocalSupabaseStatus();
assertLocalMigrationHistory(localDatabaseContainer([]));
await prepareGuidedPracticeFixture();
const port = 3199;
const env = { ...process.env,
  NEXT_PUBLIC_SITE_URL: "http://127.0.0.1:" + port,
  EXPECTED_SUPABASE_PROJECT_REF: "local",
  CALENDAR_SUBSCRIPTION_ENCRYPTION_KEY: randomBytes(32).toString("base64"), NEXT_PUBLIC_SUPABASE_URL: status.API_URL,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: status.PUBLISHABLE_KEY,
  SUPABASE_URL: status.API_URL, SUPABASE_SERVICE_ROLE_KEY: status.SERVICE_ROLE_KEY,
  OFFLINE_MEDIA_E2E_BASE_URL: `http://127.0.0.1:${port}` };
function run(args) {
  const result = spawnSync(process.execPath, args, { env, stdio: "inherit", windowsHide: true });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Guided Practice check failed: ${args.join(" ")}`);
}
if (!process.argv.includes("--skip-build")) {
  run(["scripts/build-musicxml-workers.mjs"]);
  run(["node_modules/next/dist/bin/next", "build"]);
  run(["node_modules/@serwist/cli/cli.js", "build"]);
}
const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "-p", String(port)], { env, stdio: "inherit", windowsHide: true });
try {
  let ready = false;
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error("Guided Practice test server exited");
    try { ready = (await fetch(`${env.OFFLINE_MEDIA_E2E_BASE_URL}/login`)).status === 200; } catch { /* Starting. */ }
    if (ready) break;
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  if (!ready) throw new Error("Guided Practice test server did not become ready");
  const grep = process.argv.indexOf("--grep");
  run(["node_modules/@playwright/test/cli.js", "test", "tests/guided-practice.spec.ts", "--workers=1", ...(grep >= 0 ? ["--grep", process.argv[grep + 1]] : [])]);
} finally {
  server.kill("SIGTERM");
}
