import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync } from "node:fs";
import { posix as path } from "node:path";

// Check what Git would ship. Run from a clone or stage new files first.
// This is a packaging guard. Run a separate secret scan and human review.
const git = (args, input) => execFileSync("git", args, { input, encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
const read = (file) => readFileSync(file, "utf8").replaceAll("\r\n", "\n");
const pkg = JSON.parse(read("package.json"));
const index = git(["ls-files", "--stage", "-z"]).split("\0").filter(Boolean);
const files = new Set();
const folded = new Set();
const dirs = new Set();
const forbidden = /(?:^|\/)(?:\.env[^/]*|\.git(?:modules)?|\.next|\.vercel|\.idea|\.vscode|node_modules|\.temp|\.branches|\.cache|coverage|build|backups?|test-results|playwright-report|AGENTS\.md|next-env\.d\.ts)(?:\/|$)|\.(?:key|pem|crt|p12|pfx|dump|backup|har|trace|log|sqlite\d*|db|sf2|tsbuildinfo|tgz|zip|tar\.gz|sql\.gz)$/iu;
for (const record of index) {
  const match = /^(100644|100755) [a-f\d]+ 0\t([^\r\n\t]+)$/u.exec(record);
  assert.ok(match, "Review non-file, linked, unmerged or non-portable Git entry");
  const file = match[2];
  assert.ok(!folded.has(file.toLowerCase()), "Case collision in " + file);
  folded.add(file.toLowerCase());
  assert.ok(file === ".env.example" || file === "public/downloads/musescore-plugins/ChoirspaceExportMeasurePlaybackMap.zip" || !forbidden.test(file), "Review excluded file " + file);
  assert.ok(!/^public\/(?:sw.*\.js|alphatab\/musicxml-compiler-worker\.js)$/u.test(file), "Generated output " + file);
  assert.ok(lstatSync(file).isFile(), "Missing or non-regular file " + file);
  assert.ok(!readFileSync(file).subarray(0, 60).toString().startsWith("version https://git-lfs.github.com/spec/"), "Unresolved LFS entry " + file);
  files.add(file);
  for (let dir = path.dirname(file); dir !== "."; dir = path.dirname(dir)) dirs.add(dir);
}
const requireFile = (file) => assert.ok(files.has(file), "Missing packaged file " + file);
const paired = [
  "README", "docs/configuration/ENVIRONMENT", "docs/development/LOCAL_DEVELOPMENT",
  ...["SELF_HOSTING", "EMAIL", "FIRST_OWNER", "SUPABASE", "VERCEL"].map((p) => "docs/installation/" + p),
  ...["UPDATING", "MAINTENANCE", "BACKUP_RESTORE", "TROUBLESHOOTING"].map((p) => "docs/operations/" + p),
];
for (const name of paired) {
  requireFile(name + ".md");
  requireFile(name + ".de.md");
}
for (const file of [
  ".env.example", ".gitattributes", ".gitignore", "LICENSE", "ASSET_LICENSES.md",
  "THIRD_PARTY_NOTICES.md", "TRADEMARKS.md", "SECURITY.md", "CONTRIBUTING.md", "CHANGELOG.md",
  "docs/development/ARCHITECTURE.md", "docs/development/TESTING.md", "package.json",
  "pnpm-lock.yaml", "pnpm-workspace.yaml", "supabase/config.toml", "supabase/tests/released-migrations.json",
  "public/downloads/musescore-plugins/ChoirspaceExportMeasurePlaybackMap.zip", "public/licenses/GPL-3.0.txt",
  "lib/practice/upright-kw/manifest.json", "public/licenses/CC0-1.0.txt", "public/licenses/Upright-KW.txt",
  "licenses/sbom.cdx.json", "public/licenses/SOURCES.txt", "public/licenses/DEPENDENCIES.txt",
  "public/licenses/SOUNDTOUCH-SOURCE.txt", "public/alphatab/MusicXmlImporter.ts.txt",
]) requireFile(file);
for (const { filename } of JSON.parse(read("supabase/tests/released-migrations.json"))) {
  requireFile("supabase/migrations/" + filename);
}
const privatePaths = [".env", ".env.local", ".env.setup", ".env.production", "supabase/.env.local",
  "supabase/.temp/project-ref", ".vercel/project.json", "backups/media.bin", "private.dump", "db.sql.gz",
  "roles.sql", "storage/objects.ndjson", "trace.har", "archive.partial/manifest.json", "evidence.log", "local.pem"];
const ignored = git(["check-ignore", "--no-index", "--stdin"], privatePaths.join("\n") + "\n").trim().split("\n");
assert.deepEqual(ignored, privatePaths, "Check private file exclusions");

assert.equal(pkg.private, true);
assert.equal(pkg.license, "PolyForm-Noncommercial-1.0.0");
assert.match(pkg.packageManager, /^pnpm@\d+\.\d+\.\d+$/u);
assert.equal(pkg.engines.node, "24.x");
assert.ok(read("CHANGELOG.md").includes("## " + pkg.version + " "));
for (const [name, command] of Object.entries(pkg.scripts)) {
  for (const [, file] of command.matchAll(/(?:^|\s)((?:scripts|tests|supabase)\/[\w./-]+)/gu)) {
    assert.ok(files.has(file), "Broken package script " + name + " references " + file);
  }
}
for (const [, key] of read(".env.example").matchAll(/^(?:# )?([A-Z][A-Z_0-9]+)=/gmu)) {
  for (const guide of ["docs/configuration/ENVIRONMENT.md", "docs/configuration/ENVIRONMENT.de.md"]) {
    assert.ok(read(guide).includes(key), "Undocumented " + key + " in " + guide);
  }
}
for (const lang of ["en", "de"]) {
  const messages = JSON.parse(read("messages/" + lang + ".json"));
  assert.ok(messages.admin.plugins.terms);
}
const downloads = read("components/admin/ChoirspacePluginDownloads.tsx");
for (const [, download] of downloads.matchAll(/path: "([^"]+)"/gu)) requireFile("public/downloads/" + download);

// The guides use inline Markdown links and simple ATX headings.
function anchors(file) {
  const ids = new Set();
  for (const [, title] of read(file).matchAll(/^#{1,6}\s+(.+)$/gmu)) {
    const slug = title.trim().toLowerCase().replace(/[^\p{L}\p{N}_ -]/gu, "").replaceAll(" ", "-");
    let id = slug;
    for (let i = 1; ids.has(id); i++) id = slug + "-" + i;
    ids.add(id);
  }
  return ids;
}
let links = 0;
let anchorsChecked = 0;
let commands = 0;
const docs = [...files].filter((file) => file.endsWith(".md"));
for (const file of docs) {
  const text = read(file);
  for (const [, target] of text.matchAll(/\]\(([^)\s]+)\)/gu)) {
    if (/^https:\/\//u.test(target) || /^http:\/\/(?:localhost|127\.0\.0\.1):/u.test(target)) {
      new URL(target);
      continue;
    }
    const [relative, id] = decodeURIComponent(target).split("#");
    const link = relative ? path.join(path.dirname(file), relative) : file;
    assert.ok(!path.isAbsolute(relative) && (files.has(link) || dirs.has(link)), file + " has a broken link to " + target);
    if (id) {
      assert.ok(files.has(link) && anchors(link).has(id), file + " has a broken anchor " + target);
      anchorsChecked++;
    }
    links++;
  }
  for (const [, command] of text.matchAll(/(?:^ *|`)pnpm (?:run )?([a-z][\w:_-]*)/gmu)) {
    if (["install", "exec", "audit", "add", "update"].includes(command)) continue;
    assert.ok(Object.hasOwn(pkg.scripts, command), "Unknown pnpm command in " + file + " (" + command + ")");
    commands++;
  }
}
// Track structural and numerical parity. Human review still covers meaning.
const guideFiles = locale => docs.filter(file => file.startsWith("docs/guide/" + locale + "/"))
  .map(file => file.slice("docs/guide/en/".length)).sort();
const english = guideFiles("en");
assert.ok(english.length, "Missing user guides");
assert.deepEqual(guideFiles("de"), english, "Guide articles differ by language");
function guideStructure(file) {
  const text = read(file);
  return {
    headings: Array.from(text.matchAll(/^(#+) /gmu), match => match[1]),
    tables: Array.from(text.matchAll(/^\|.*\|$/gmu), match => match[0].split("|").length),
    links: Array.from(text.matchAll(/\]\(([^)#]+)/gu), match => match[1]
      .replace(/^\.\.\/(?:de|en)\//u, "../peer/")
      .replace(/-(?:en|de)\.png$/u, ".png").replace(/\.de\.md$/u, ".md")).sort(),
    numbers: (text.replace(/\]\([^)]+\)/gu, "]").match(/\b\d+\b/gu) ?? []).sort(),
  };
}
for (const article of english) {
  assert.deepEqual(guideStructure("docs/guide/de/" + article), guideStructure("docs/guide/en/" + article),
    "Check headings, tables, links and numbers in " + article);
}
console.log("Guide parity verified for " + english.length + " English/German pairs.");

const workflow = ".github/workflows/database-rls-regression.yml";
assert.deepEqual([...files].filter((p) => p.startsWith(".github/workflows/")), [workflow]);
const yaml = read(workflow);
assert.match(yaml, /^on:\n  pull_request:\n  workflow_dispatch:\n\npermissions:\n  contents: read\n/mu);
assert.doesNotMatch(yaml, /pull_request_target|secrets[.[]|schedule:|\b(?:push|environment|write):|id-token:|self-hosted|--linked|supabase link|vercel deploy/iu);
assert.ok(yaml.match(/^\s+uses:/gmu)?.length > 0);
for (const line of yaml.split("\n").filter((line) => line.includes("uses:"))) {
  assert.match(line, /^\s+uses: (?:actions\/(?:checkout|setup-node)|pnpm\/action-setup)@[a-f\d]{40}(?: #.*)?$/u);
}
for (const step of ["persist-credentials: false", 'node-version: "24"', "pnpm install --frozen-lockfile",
  "pnpm run test:release", "pnpm lint", "pnpm typecheck", "pnpm run test:core", "pnpm run test:browser",
  "pnpm db:bootstrap", "pnpm build", "pnpm run test:client-artifacts", "pnpm run test:setup-installation",
  "node scripts/product-upgrade-check.mjs", "node scripts/product-offline-api-check.mjs", "node scripts/offline-restart-check.mjs",
  "pnpm run test:db-replay -- --full --with-auth --with-browser"]) assert.ok(yaml.includes(step), "CI step missing " + step);
console.log(`RELEASE|PASS|${files.size} files, ${docs.length} documents, ${links} local links, ${anchorsChecked} anchors, ${commands} script examples`);
