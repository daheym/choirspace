import { randomBytes } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  prepareOfflineMediaFixture,
  readLocalSupabaseStatus,
} from "./offline-protected-media-fixture.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const port = Number(process.env.OFFLINE_MEDIA_E2E_PORT ?? 3199);
const baseUrl = `http://127.0.0.1:${port}`;
const status = readLocalSupabaseStatus();
const appEnvironment = {
  ...process.env,
  NEXT_PUBLIC_SITE_URL: baseUrl,
  EXPECTED_SUPABASE_PROJECT_REF: "local",
  CALENDAR_SUBSCRIPTION_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: status.PUBLISHABLE_KEY,
  NEXT_PUBLIC_SUPABASE_URL: status.API_URL,
  OFFLINE_MEDIA_E2E_BASE_URL: baseUrl,
  PORT: String(port),
  SUPABASE_SERVICE_ROLE_KEY: status.SERVICE_ROLE_KEY,
  SUPABASE_URL: status.API_URL,
};

await prepareOfflineMediaFixture();
// The replay can also be started directly with Node, outside a package script.
const packageManagerCli = process.env.npm_execpath || "pnpm";
if (process.argv.includes("--skip-build")) {
  console.log("Using the existing local QA build.");
} else if (/\.(?:c?js|mjs)$/u.test(packageManagerCli)) {
  runChecked(process.execPath, [packageManagerCli, "run", "build"], appEnvironment);
} else {
  runChecked(packageManagerCli, ["run", "build"], appEnvironment);
}

if (!process.argv.includes("--skip-build")) {
  runChecked(process.execPath, ["scripts/check-client-artifacts.mjs"], appEnvironment);
}

const server = spawn(
  process.execPath,
  [path.join(root, "node_modules", "next", "dist", "bin", "next"), "start", "--hostname", "127.0.0.1", "-p", String(port)],
  { cwd: root, env: appEnvironment, stdio: "inherit" },
);

let result;
try {
  await waitForServer(baseUrl, server);
  result = spawnSync(
    process.execPath,
    [
      path.join(root, "node_modules", "@playwright", "test", "cli.js"),
      "test",
      ...(process.argv.some((arg) => arg.endsWith(".spec.ts"))
        ? process.argv.filter((arg) => arg.endsWith(".spec.ts"))
        : [
          "tests/admin-visual-adjustments.spec.ts",
          "tests/offline-protected-media.spec.ts",
          "tests/pdf-annotations.spec.ts",
          "tests/recovery-active-session.spec.ts",
          "tests/score-loading.spec.ts",
        ]),
      "--workers=1",
    ],
    { cwd: root, env: appEnvironment, stdio: "inherit" },
  );
} finally {
  server.kill("SIGTERM");
  await Promise.race([
    new Promise((resolve) => server.once("exit", resolve)),
    new Promise((resolve) => setTimeout(resolve, 5_000)),
  ]);
  await prepareOfflineMediaFixture();
}

if (result?.error) throw result.error;
process.exitCode = result?.status ?? 1;

function runChecked(command, args, env) {
  const result = spawnSync(command, args, { cwd: root, env, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`offline_media_e2e_command_failed:${command}:${result.status}`);
  }
}

async function waitForServer(url, processHandle) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (processHandle.exitCode !== null) {
      throw new Error(`offline_media_e2e_server_exited:${processHandle.exitCode}`);
    }
    try {
      const response = await fetch(`${url}/login`, { redirect: "manual" });
      if (response.status < 500) return;
    } catch {
      // The production server may still be starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error("offline_media_e2e_server_timeout");
}
