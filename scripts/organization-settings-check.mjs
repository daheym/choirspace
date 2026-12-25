import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { build } from "esbuild";

async function importTypeScriptModule(relativePath) {
  const result = await build({
    absWorkingDir: process.cwd(),
    bundle: true,
    entryPoints: [relativePath],
    format: "esm",
    platform: "node",
    target: "node20",
    write: false,
  });

  return import(
    `data:text/javascript;base64,${Buffer.from(
      result.outputFiles[0].text,
    ).toString("base64")}`
  );
}

const persistence = await importTypeScriptModule(
  "lib/organization/organization-settings-save.ts",
);
const action = read("lib/actions/organization-settings.ts");
const brandingLoader = read("lib/organization/get-current-organization.ts");

const choirId = "00000000-0000-0000-0000-000000000001";
const otherOrganizationId = "f1000000-0000-4000-8000-000000000033";

assert.equal(
  persistence.didPersistOrganizationSettingsUpdate(
    { id: choirId },
    null,
    choirId,
  ),
  true,
);
assert.equal(
  persistence.didPersistOrganizationSettingsUpdate(null, null, choirId),
  false,
);
assert.equal(
  persistence.didPersistOrganizationSettingsUpdate(
    { id: otherOrganizationId },
    null,
    choirId,
  ),
  false,
);
assert.equal(
  persistence.didPersistOrganizationSettingsUpdate(
    { id: choirId },
    new Error("RLS rejected the update"),
    choirId,
  ),
  false,
);

assert.match(action, /\.eq\("id", organizationId\)\s*\.select\("id"\)\s*\.maybeSingle\(\)/);
assert.match(action, /didPersistOrganizationSettingsUpdate\(/);
assert.match(action, /\.rpc\("update_organization_metadata"/);
assert.match(action, /target_organization_name: names\.data\.name/);
assert.match(action, /target_organization_short_name: names\.data\.shortName/);
assert.match(action, /logo_path: nextLogoPath/);
assert.match(action, /upsert: false/);
assert.match(action, /if \(uploadedLogoPath\)[\s\S]*?removeOrganizationBrandingObject/);
assert.match(action, /logo_cleanup_failed/);
assert.match(action, /const organizationId = choirContext!\.organizationId/);

assert.match(brandingLoader, /choirContext = await resolveChoirContext\(\)/u);
assert.doesNotMatch(brandingLoader, /\.from\("profiles"\)|is_current|\.from\("organizations"\)/u);
assert.match(brandingLoader, /\.from\("organization_settings"\)/u);
assert.match(brandingLoader, /\.eq\("id", choirContext\.organizationId\)/u);
assert.match(brandingLoader, /\.eq\("id", ORGANIZATION_SETTINGS_ID\)/u);
assert.equal(brandingLoader.match(/\.eq\("is_active", true\)/gu)?.length, 2);

console.log("organization settings checks passed");

function read(relativePath) {
  return readFileSync(path.resolve(relativePath), "utf8");
}
