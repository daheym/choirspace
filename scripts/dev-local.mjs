import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readLocalSupabaseStatus } from "./lib/local-supabase.mjs";

const root = path.resolve(import.meta.dirname, "..");

export function localDevEnvironment(status, args, env) {
  let port = env.PORT || "3000";
  let host = "localhost";
  for (const [index, arg] of args.entries()) {
    if (arg === "-p" || arg === "--port") port = args[index + 1];
    if (arg.startsWith("--port=")) port = arg.slice("--port=".length);
    if (arg === "-H" || arg === "--hostname") host = args[index + 1];
    if (arg.startsWith("--hostname=")) host = arg.slice("--hostname=".length);
  }
  if (!/^\d+$/u.test(port)) throw new Error("invalid_dev_port");
  const hostname = host === "127.0.0.1" ? host : "localhost";
  return {
    ...env,
    EXPECTED_SUPABASE_PROJECT_REF: "local",
    NEXT_PUBLIC_SITE_URL: `http://${hostname}:${port}`,
    NEXT_PUBLIC_SUPABASE_URL: status.API_URL,
    SUPABASE_URL: status.API_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: status.PUBLISHABLE_KEY,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: status.ANON_KEY || status.PUBLISHABLE_KEY,
    SUPABASE_SERVICE_ROLE_KEY: status.SERVICE_ROLE_KEY,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args[0] === "--") args.shift();
  let status;
  try {
    const option = args.indexOf("--workdir");
    const workdir = option < 0 ? process.env.OFFLINE_MEDIA_SUPABASE_WORKDIR : args.splice(option, 2)[1];
    status = readLocalSupabaseStatus(workdir);
  } catch {
    console.error("Run pnpm db:start and pnpm setup:local first. Use pnpm dev:configured only for a separately configured project.");
    process.exit(1);
  }
  const env = localDevEnvironment(status, args, process.env);
  console.log(`Using local Supabase at ${status.API_URL}`);
  if (!args.some((arg) => arg === "-H" || arg === "--hostname" || arg.startsWith("--hostname="))) {
    args.push("--hostname", "localhost");
  }
  const next = path.join(root, "node_modules/next/dist/bin/next");
  const result = spawnSync(process.execPath, [next, "dev", ...args], {
    cwd: root, env, stdio: "inherit", windowsHide: true,
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}
