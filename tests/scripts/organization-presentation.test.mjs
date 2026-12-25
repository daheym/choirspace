import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { build } from "esbuild";

const require = createRequire(import.meta.url);

async function load(entry, mocks) {
  const result = await build({
    entryPoints: [entry], bundle: true, format: "cjs", platform: "node",
    packages: "external", write: false, jsx: "automatic",
    plugins: [{ name: "presentation-boundaries", setup(builder) {
      builder.onResolve({ filter: /.*/ }, ({ path }) =>
        Object.hasOwn(mocks, path) ? { path, external: true } : undefined,
      );
    } }],
  });
  const loaded = { exports: {} };
  new Function("require", "module", "exports", result.outputFiles[0].text)(
    (id) => Object.hasOwn(mocks, id) ? mocks[id] : require(id), loaded, loaded.exports,
  );
  return loaded.exports;
}

test("the setup notice preserves all statuses and uses no additional auth/database reads", async () => {
  let translations = 0;
  const { AccountSetupNotice } = await load("components/AccountSetupNotice.tsx", {
    "next/link": { __esModule: true, default: "a" },
    "next-intl/server": { async getTranslations(namespace) {
      assert.equal(namespace, "auth"); translations++;
      return (key) => ({ unfinishedAccountSetup: "Finish your account setup", finishAccountSetup: "Finish setup" })[key];
    } },
    "@/lib/supabase/server": { createClient() { assert.fail("notice must reuse validated status"); } },
    "@/lib/supabase/request-auth": { getRequestAuth() { assert.fail("notice must not reauthenticate"); } },
  });
  for (const accountSetupStatus of ["ready", "invited", "setup_required", "delivery_failed"]) {
    const element = await AccountSetupNotice({ accountSetupStatus });
    const visible = ["setup_required", "delivery_failed"].includes(accountSetupStatus);
    if (!visible) { assert.equal(element, null); continue; }
    const html = renderToStaticMarkup(element);
    assert.match(html, /Finish your account setup/u);
    assert.match(html, /href="\/account-setup"/u);
    assert.match(html, />Finish setup<\/a>/u);
  }
  assert.equal(translations, 2);
  const layout = readFileSync("app/o/[organizationId]/layout.tsx", "utf8");
  assert.match(layout, /accountSetupStatus=\{routeContext\.choirContext\.accountSetupStatus\}/u);
});
