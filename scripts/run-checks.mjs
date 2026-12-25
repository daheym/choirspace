import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

const core = [
  "test:product-behaviour", "test:setup", "test:member-workflows", "test:admin-workflow-improvements",
  "test:dev-local", "test:local-ui-bugfix", "test:score-sources",
  "test:calendar-batch", "test:calendar-period", "test:calendar-subscriptions",
  "test:member-home", "test:practice-audio-player", "test:piano-bank", "test:tone-playback",
  "test:score-tempo", "test:musicxml-playback", "test:musicxml-export-compatibility",
  "test:music-exercise-viewer", "test:bulk-playback-import", "test:voice-mixer",
  "test:pdf-annotations", "test:concert-mode", "test:ordering",
  "test:organization-branding", "test:organization-settings", "test:voice-groups",
  "test:admin-invite-continuation", "test:admin-member-controls", "test:write-freeze",
  "test:db-config", "test:db-history", "test:measure-map-resources",
  "test:musicxml-resources", "test:musicxml-release-preflight", "test:offline-mode",
  "test:offline-auth", "test:offline-asset-batch", "test:member-onboarding",
  "test:member-rsc-auth", "test:auth-email-flow", "test:auth-response-safety",
  "test:member-invitation-lock-order:static", "test:expired-guest-access:static", "test:organization-presentation",
  "audit:i18n", "test:storage-janitor-production",
];
const browser = [
  "test:bulk-member-invitations:ui", "test:offline-piece-control", "test:offline-banner",
  "test:rehearsal-wrap-up:ui", "test:mobile-piece-ui", "test:musicxml-playback:browser",
  "test:tone-playback:browser", "test:voice-mixer:browser", "test:osmd-cursor-audit",
];
const scripts = JSON.parse(readFileSync("package.json", "utf8")).scripts;
const group = process.argv[2] === "browser" ? browser : core;
const failures = [];
for (const name of group) {
  const [runner, ...args] = scripts[name].split(" ");
  if (runner !== "node") throw new Error("Unrecognized test runner for " + name);
  console.log("CHECK|START|" + name);
  const result = spawnSync(process.execPath, args, { stdio: "inherit", windowsHide: true });
  if (result.status !== 0 || result.error) failures.push(name);
  console.log("CHECK|" + (failures.includes(name) ? "FAIL" : "PASS") + "|" + name);
}
console.log((group.length - failures.length) + "/" + group.length + " commands passed.");
if (failures.length) {
  console.error("Failed checks", failures.join(", "));
  process.exitCode = 1;
}
