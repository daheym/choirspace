import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { installation } from "./lib/configuration.mjs";

// Run in the same process environment as the build. Do not log matched text.
installation();
const sensitive = [
  "SUPABASE_SERVICE_ROLE_KEY", "CALENDAR_SUBSCRIPTION_ENCRYPTION_KEY",
  "CHOIRSPACE_SETUP_DATABASE_URL", "SUPABASE_ACCESS_TOKEN", "SUPABASE_DB_PASSWORD",
  "SUPABASE_PREFLIGHT_ADMIN_ACCESS_TOKEN", "SUPABASE_PREFLIGHT_MEMBER_ACCESS_TOKEN",
  "CHOIRSPACE_E2E_MEMBER", "CHOIRSPACE_E2E_OWNER", "CHOIRSPACE_E2E_PRIVACY",
].map((name) => process.env[name]).filter((value) => value && value.length >= 12);
const needles = new Set(sensitive.flatMap((value) => [
  value, encodeURIComponent(value), Buffer.from(value).toString("base64"), Buffer.from(value).toString("base64url"),
]));
assert.ok(sensitive.length >= 2);
const hits = [];
let count = 0;
function scan(directory, server = false) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isSymbolicLink()) throw new Error("Review unexpected link in " + directory);
    if (entry.isDirectory()) {
      scan(file, server);
      continue;
    }
    if (!entry.isFile() || (server && !/\.(?:html?|rsc|body|meta|txt|xml|json)$/iu.test(file))) continue;
    if (server && file.endsWith(".nft.json")) continue;
    count++;
    const data = readFileSync(file);
    if ([...needles].some((value) => data.includes(value)) ||
      /sb_secret_[a-zA-Z0-9_-]{16,}|-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/u.test(data.toString("latin1"))) {
      hits.push(file);
    }
  }
}

for (const required of [".next/BUILD_ID", "public/sw.js", "public/alphatab/musicxml-compiler-worker.js"]) {
  assert.ok(readFileSync(required).length > 0, "Build before checking artifacts");
}
const processor = readFileSync(new URL(import.meta.resolve("@soundtouchjs/audio-worklet/processor")));
const assets = readdirSync(".next/static/media").filter((file) => /^soundtouch-processor\..+\.js$/u.test(file));
assert.equal(assets.length, 1, "Expected one bundled SoundTouch processor");
assert.ok(processor.equals(readFileSync(path.join(".next/static/media", assets[0]))),
  "Review changes to the bundled SoundTouch processor");
assert.ok(readFileSync("public/sw.js", "utf8").includes("/_next/static/media/" + assets[0]),
  "Pitch processor missing from the offline build");
const piano = JSON.parse(readFileSync("lib/practice/upright-kw/manifest.json", "utf8"));
const chunks = ".next/static/chunks";
const banks = readdirSync(chunks).filter(name => name.endsWith(".js") &&
  readFileSync(path.join(chunks, name)).includes(piano.sourceSha256));
assert.equal(banks.length, 1, "Expected one bundled piano bank");
const bank = readFileSync(path.join(chunks, banks[0]));
for (const zone of piano.samples) assert.ok(bank.includes(zone.pcm16), zone.file);
assert.ok(readFileSync("public/sw.js", "utf8").includes("/_next/static/chunks/" + banks[0]),
  "Piano missing from the offline build");
assert.ok(readFileSync("public/sw.js", "utf8").includes("sha256-" + createHash("sha256").update(bank).digest("base64")),
  "Missing integrity metadata for offline piano recovery");
scan("public");
scan(".next/static");
scan(".next/server/app", true);
scan(".next/server/pages", true);
if (hits.length) {
  console.error("Possible private material in browser artifacts. Block distribution and review these paths.", hits);
  process.exitCode = 1;
} else {
  console.log("Checked " + count + " browser assets, public workers and static route files for configured secrets.");
}
