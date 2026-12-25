import { execFileSync } from "node:child_process";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const loopback = new Set(["127.0.0.1", "localhost"]);

export function parseLocalSupabaseStatus(output) {
  const values = {};
  for (const line of output.split(/\r?\n/u)) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/u);
    if (match) values[match[1]] = match[2].trim().replace(/^"(.*)"$/u, "$1");
  }
  for (const name of ["API_URL", "DB_URL", "PUBLISHABLE_KEY", "SERVICE_ROLE_KEY"]) {
    if (!values[name]) throw new Error(`local_supabase_${name.toLowerCase()}_missing`);
  }
  const api = URL.parse(values.API_URL);
  if (!api || !loopback.has(api.hostname) || !["http:", "https:"].includes(api.protocol)
    || api.username || api.password || api.pathname !== "/" || api.search || api.hash) {
    throw new Error("local_supabase_invalid_api");
  }
  const db = URL.parse(values.DB_URL);
  if (!db || !loopback.has(db.hostname) || !["postgres:", "postgresql:"].includes(db.protocol)) {
    throw new Error("local_supabase_invalid_database");
  }
  return values;
}

export function readLocalSupabaseStatus(workdir) {
  const cli = path.join(root, "node_modules/supabase/dist/supabase.js");
  const args = [cli, "status", "-o", "env"];
  if (workdir) args.push("--workdir", workdir);
  let output;
  try {
    output = execFileSync(process.execPath, args, {
      cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], windowsHide: true,
    });
  } catch {
    // The CLI's output may contain credentials, even when it fails.
    throw new Error("local_supabase_status_unavailable");
  }
  return parseLocalSupabaseStatus(output);
}
