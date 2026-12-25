import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { readLocalSupabaseStatus } from "./lib/local-supabase.mjs";
import { validateInstallation } from "../lib/installation-config.mjs";

const project = "choirspace-local";
const root = path.resolve(import.meta.dirname, "..");
const cli = path.join(root, "node_modules/supabase/dist/supabase.js");

function run(...args) {
  // CLI start and status print local credentials, even when some steps fail.
  const result = spawnSync(process.execPath, [cli, ...args, "--workdir", root], {
    cwd: root, encoding: "utf8", windowsHide: true, maxBuffer: 8 * 1024 * 1024,
  });
  if (result.status !== 0) {
    const diagnostic = (result.stdout || "") + (result.stderr || "");
    const detail = /SQLSTATE ([A-Z0-9]{5})/u.exec(diagnostic)?.[1];
    throw new Error("Local Supabase failed during " + args[0] +
      (detail ? " (SQLSTATE " + detail + ")" : "") +
      ". Check Docker, ports 29510–29517, image downloads and docs/operations/TROUBLESHOOTING.md.");
  }
}

function status() {
  const values = readLocalSupabaseStatus(root);
  if (new URL(values.API_URL).port !== "29511" || new URL(values.DB_URL).port !== "29512") {
    throw new Error("Unexpected local project. Check supabase/config.toml and Docker port ownership.");
  }
  return values;
}

function configure() {
  const local = status();
  const env = {
    NEXT_PUBLIC_SITE_URL: "http://localhost:3000",
    NEXT_PUBLIC_SUPABASE_URL: local.API_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: local.PUBLISHABLE_KEY,
    EXPECTED_SUPABASE_PROJECT_REF: "local",
    SUPABASE_SERVICE_ROLE_KEY: local.SERVICE_ROLE_KEY,
    CALENDAR_SUBSCRIPTION_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
  };
  validateInstallation(env);
  try {
    writeFileSync(path.join(root, ".env.local"),
      Object.entries(env).map(([key, value]) => key + "=" + value + "\n").join(""),
      { flag: "wx", mode: 0o600 });
  } catch (error) {
    if (error.code !== "EEXIST") throw new Error("Could not write .env.local.");
    throw new Error("Keeping existing .env.local. Verify its target with pnpm setup:check. Never overwrite a calendar key.");
  }
  console.log("Created private .env.local for the local Docker project. Mail capture is at http://127.0.0.1:29514.");
}

try {
  const config = readFileSync(path.join(root, "supabase/config.toml"), "utf8");
  if (config.match(/^project_id\s*=\s*"([^"]+)"/mu)?.[1] !== project) {
    throw new Error("Unexpected local project ID. Check supabase/config.toml.");
  }
  switch (process.argv[2]) {
    case "start":
      console.log("Starting choirspace-local. The first run downloads Supabase images.");
      run("start", "--exclude", "realtime,imgproxy,postgres-meta,studio,edge-runtime,logflare,vector,supavisor", "--yes");
      status();
      console.log("Local Supabase is ready. Existing volumes are retained. Apply pending changes with pnpm db:migrate.");
      break;
    case "stop":
      run("stop", "--project-id", project);
      console.log("Stopped choirspace-local and kept its data.");
      break;
    case "migrate":
      status();
      run("migration", "up", "--local", "--yes");
      console.log("Applied pending local migrations to choirspace-local.");
      break;
    case "configure":
      configure();
      break;
    default:
      throw new Error("Expected start, stop, migrate or configure.");
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
