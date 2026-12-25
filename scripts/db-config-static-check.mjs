import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const config = read("supabase/config.toml");
const configValues = parseTomlScalars(config);

assert.equal(configValues.get("auth.site_url"), "http://localhost:3000",
  "Fresh local Supabase Auth must use the application/test origin");
const localRedirects = configValues.get("auth.additional_redirect_urls");
assert.ok(Array.isArray(localRedirects), "Local Supabase Auth redirect allowlist is missing");
for (const redirect of [
  "http://localhost:3000/auth/setup**",
  "http://localhost:3000/auth/invitation**",
  "http://localhost:3000/auth/recovery-redirect**",
  "http://localhost:3000/auth/callback**",
  "http://127.0.0.1:3199/auth/recovery-redirect**",
]) {
  assert.ok(localRedirects.includes(redirect), `Local Supabase Auth must allow ${redirect}`);
}
console.log("SECURITY_STATIC|PASS|supabase_local_auth_redirects");

assert.equal(configValues.get("auth.enable_signup"), false,
  "Choirspace Auth must reject public account creation");
assert.equal(configValues.get("auth.jwt_expiry"), 3600, "Supabase JWT expiry drifted");
assert.equal(
  configValues.get("auth.enable_refresh_token_rotation"),
  true,
  "Supabase refresh-token rotation is disabled",
);
assert.equal(
  configValues.get("auth.refresh_token_reuse_interval"),
  10,
  "Supabase refresh-token reuse interval drifted",
);
assert.equal(
  configValues.get("auth.minimum_password_length"),
  12,
  "Supabase minimum password length drifted",
);
assert.equal(
  configValues.get("auth.email.enable_confirmations"),
  true,
  "Supabase email confirmation is disabled",
);
console.log("SECURITY_STATIC|PASS|supabase_auth_config");

const passwordPolicy = read("lib/password-policy.ts");
assert.match(
  passwordPolicy,
  /export const MINIMUM_PASSWORD_LENGTH = 12;/u,
  "The shared application password minimum must match Supabase Auth",
);

for (const file of [
  "components/AccountSetupForm.tsx",
  "components/ResetPasswordForm.tsx",
  "lib/actions/account-setup.ts",
  "lib/actions/password-recovery.ts",
]) {
  const source = read(file);
  assert.match(
    source,
    /import \{ MINIMUM_PASSWORD_LENGTH \} from "@\/lib\/password-policy";/u,
    `${file} does not consume the shared password policy`,
  );
}

const checkedFiles = [
  ...sourceFiles("app"),
  ...sourceFiles("components"),
  ...sourceFiles("lib"),
  "messages/de.json",
  "messages/en.json",
];
const stalePasswordMinimumPatterns = [
  /minLength\s*=\s*\{?\s*8\s*\}?/gu,
  /password(?:Confirmation)?\.length\s*(?:<\s*8\b|<=\s*7\b)/giu,
  /\b8\s+(?:characters?|chars?|Zeichen)\b/giu,
];

for (const file of checkedFiles) {
  const source = read(file);
  for (const pattern of stalePasswordMinimumPatterns) {
    assert.doesNotMatch(source, pattern, `${file} contains a stale eight-character password check`);
  }
}

assert.match(read("messages/en.json"), /at least 12 characters/u);
assert.match(read("messages/de.json"), /mindestens 12 Zeichen/u);
console.log("SECURITY_STATIC|PASS|application_password_policy_alignment");

const databaseWorkflow = read(".github/workflows/database-rls-regression.yml");
const actionReferences = [
  ...databaseWorkflow.matchAll(/^\s*uses:\s*([^\s#]+)(?:\s+#.*)?$/gmu),
].map((match) => match[1]);
assert.ok(actionReferences.length > 0, "Database workflow contains no actions");
for (const actionReference of actionReferences) {
  assert.match(
    actionReference,
    /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+@[0-9a-f]{40}$/u,
    `Database workflow action is not pinned to an immutable SHA: ${actionReference}`,
  );
}
console.log("SECURITY_STATIC|PASS|database_workflow_action_pins");

function read(relativePath) {
  return readFileSync(path.join(root, relativePath), "utf8");
}

function sourceFiles(relativeDirectory) {
  const directory = path.join(root, relativeDirectory);
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.(?:ts|tsx)$/u.test(entry.name))
    .map((entry) => path.relative(root, path.join(entry.parentPath, entry.name)));
}

function parseTomlScalars(source) {
  const values = new Map();
  let section = "";
  for (const rawLine of source.split(/\r?\n/u)) {
    const line = rawLine.replace(/\s+#.*$/u, "").trim();
    if (!line) continue;
    const sectionMatch = line.match(/^\[([^\]]+)\]$/u);
    if (sectionMatch) {
      section = sectionMatch[1];
      continue;
    }
    const assignment = line.match(/^([A-Za-z0-9_]+)\s*=\s*(.+)$/u);
    if (!assignment) continue;
    values.set(`${section}.${assignment[1]}`.replace(/^\./u, ""), scalar(assignment[2]));
  }
  return values;
}

function scalar(value) {
  if (value.startsWith("[")) return JSON.parse(value);
  if (value === "true") return true;
  if (value === "false") return false;
  if (/^-?\d+$/u.test(value)) return Number(value);
  const quoted = value.match(/^"(.*)"$/u);
  return quoted ? quoted[1] : value;
}
