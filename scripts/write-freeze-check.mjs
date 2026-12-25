import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { build } from "esbuild";

const writeFreeze = await importWriteFreezeModule();

assert.equal(writeFreeze.isWriteFreezeActive(undefined), false);
assert.equal(writeFreeze.isWriteFreezeActive("0"), false);
for (const activeValue of ["", "1", "true", "false", "unexpected"]) {
  assert.equal(writeFreeze.isWriteFreezeActive(activeValue), true);
}

const response = writeFreeze.writeFreezeResponse(
  new Request("https://choirspace.example/api/member-activity", {
    method: "POST",
  }),
);
assert.equal(response.status, 503);
assert.equal(response.headers.get("cache-control"), "no-store, max-age=0");
assert.equal(response.headers.get("x-choirspace-write-freeze"), "active");
assert.equal((await response.json()).error, "maintenance_write_freeze");

const proxy = read("proxy.ts");
assert.ok(
  proxy.indexOf("if (isWriteFreezeActive())") <
    proxy.indexOf("const { url, key } = getSupabaseConfig()"),
  "the freeze must run before Supabase Auth/session handling",
);
for (const route of ["/maintenance", "/impressum", "/datenschutz", "/offline"]) {
  assert.match(proxy, new RegExp(`"${route}"`));
}
assert.match(proxy, /request\.method === "GET"/);
assert.match(proxy, /writeFreezeResponse\(request\)/);
assert.match(
  proxy,
  /pathname === "\/logout" &&[\s\S]*request\.nextUrl\.searchParams\.get\("recoveryInvalid"\) === "true"/u,
  "only the exact recovery-invalid logout may bypass the proxy freeze",
);
assert.ok(
  proxy.indexOf("if (isRecoveryInvalidLogout)") <
    proxy.indexOf("const isReadOnlyRoute"),
  "recovery-invalid cleanup must pass the proxy before ordinary freeze responses",
);
assert.ok(
  proxy.indexOf("isRetiredAdminApiPath(pathname)") <
    proxy.indexOf("if (isWriteFreezeActive())"),
  "retired Admin APIs return 410 before the freeze and Auth gates",
);

for (const actionFile of [
  "lib/actions/organization-settings.ts",
  "lib/actions/admin.ts",
  "lib/actions/calendar-batch.ts",
  "lib/actions/calendar-retention.ts",
  "lib/actions/events.ts",
  "lib/actions/member-onboarding.ts",
]) {
  assert.match(
    read(actionFile),
    /(?:requireWritableAdmin|requireAdminMutationContext) as requireAdmin/,
  );
}

assert.match(
  read("lib/actions/admin-mutation-context.ts"),
  /runCanonicalAdminMutation[\s\S]*assertWritesEnabled\(\)/,
);

for (const actionFile of [
  "lib/actions/account-setup.ts",
  "lib/actions/auth.ts",
  "lib/actions/password-recovery.ts",
]) {
  assert.match(read(actionFile), /assertWritesEnabled\(\)/);
}

for (const routeFile of [
  "app/api/o/[organizationId]/admin/pieces/[pieceId]/measure-map/[mapId]/route.ts",
  "app/api/o/[organizationId]/admin/pieces/[pieceId]/measure-map/import/route.ts",
  "app/auth/callback/route.ts",
  "app/auth/invitation/accept/route.ts",
  "app/auth/recovery-session/route.ts",
  "app/logout/route.ts",
]) {
  assert.match(read(routeFile), /isWriteFreezeActive\(\)/);
  assert.match(read(routeFile), /writeFreezeResponse\(request\)/);
}

const logoutRoute = read("app/logout/route.ts");
assert.match(
  logoutRoute,
  /isWriteFreezeActive\(\) && !recoveryInvalid/u,
  "ordinary logout remains frozen while recovery-invalid cleanup proceeds",
);

const frozenProxy = await importFrozenProxyModule();
const frozenRequest = (url, method = "GET") => ({
  headers: new Headers({ accept: "text/html" }),
  method,
  nextUrl: new URL(url),
  url,
});
for (const method of ["GET", "POST"]) {
  const cleanup = await frozenProxy.proxy(
    frozenRequest(
      "https://choirspace.example/logout?recoveryInvalid=true",
      method,
    ),
  );
  assert.equal(cleanup.kind, "next");
}
for (const url of [
  "https://choirspace.example/logout",
  "https://choirspace.example/logout?recoveryInvalid=1",
  "https://choirspace.example/logout/extra?recoveryInvalid=true",
]) {
  const ordinary = await frozenProxy.proxy(frozenRequest(url));
  assert.equal(ordinary.kind, "rewrite");
  assert.equal(ordinary.status, 503);
}

for (const retiredRouteFile of [
  "app/api/admin/pieces/[pieceId]/measure-map/[mapId]/route.ts",
  "app/api/admin/pieces/[pieceId]/measure-map/import/route.ts",
]) {
  assert.match(read(retiredRouteFile), /retiredAdminApiResponse/u);
  assert.doesNotMatch(read(retiredRouteFile), /isWriteFreezeActive|createClient|\.rpc\(/u);
}

for (const browserMutationFile of [
  "components/AssignmentCompletionButton.tsx",
  "components/ForgotPasswordForm.tsx",
  "components/InvitationSessionHandler.tsx",
  "components/RecordingForm.tsx",
  "components/RecoveryHashHandler.tsx",
  "lib/supabase/resumable-upload.ts",
]) {
  assert.match(read(browserMutationFile), /assertClientMutationAllowedAction\(\)/);
}

const layout = read("app/layout.tsx");
assert.match(layout, /writeFreezeActive \? null : <RecoveryHashHandler \/>/);
assert.match(layout, /PRODUCT_FALLBACK_LOGO_PATH/);

const runbook = read("docs/operations/MAINTENANCE.md");
for (const [label, pattern] of [
  ["cleanup-member-resource-activity", /cleanup-member-resource-activity/],
  ["private cleanup function", /private\.cleanup_user_resource_activity\(\)/],
  ["already-running upload", /already-running upload/],
  ["direct Supabase API/Auth", /direct Supabase API\/Auth/],
  ["operator SQL", /operator\s+SQL/],
  ["service-role scripts", /service-role scripts/],
  ["five continuous quiet minutes", /five continuous quiet minutes/],
]) {
  assert.match(runbook, pattern, `freeze runbook must document ${label}`);
}
assert.match(runbook, /CHOIRSPACE_WRITE_FREEZE=1[\s\S]*redeploy[\s\S]*CHOIRSPACE_WRITE_FREEZE=0/iu);

console.log("production write-freeze checks passed");

async function importWriteFreezeModule() {
  const result = await build({
    absWorkingDir: process.cwd(),
    bundle: true,
    entryPoints: ["lib/write-freeze.ts"],
    format: "esm",
    platform: "node",
    plugins: [
      {
        name: "server-only-mock",
        setup(buildContext) {
          buildContext.onResolve({ filter: /^server-only$/ }, () => ({
            path: "server-only",
            namespace: "write-freeze-mock",
          }));
          buildContext.onLoad(
            { filter: /.*/, namespace: "write-freeze-mock" },
            () => ({ contents: "", loader: "js" }),
          );
        },
      },
    ],
    target: "node20",
    write: false,
  });

  return import(
    `data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}`
  );
}

async function importFrozenProxyModule() {
  const mocks = {
    "next/server": `
      export const NextResponse = {
        json(body, options = {}) {
          return { body, headers: new Headers(), kind: "json", status: options.status ?? 200 };
        },
        next(options = {}) {
          return { headers: new Headers(), kind: "next", options, status: 200 };
        },
        redirect(url) {
          return { headers: new Headers(), kind: "redirect", status: 307, url: String(url) };
        },
        rewrite(url, options = {}) {
          return {
            headers: new Headers(),
            kind: "rewrite",
            status: options.status ?? 200,
            url: String(url),
          };
        },
      };
    `,
    "@supabase/ssr": `
      export function createServerClient() {
        throw new Error("frozen proxy must not initialize Supabase");
      }
    `,
    "@/lib/auth-recovery": `
      export const PASSWORD_RECOVERY_INTENT_PARAMETER = "recovery_intent";
    `,
    "@/lib/internal-destination": `
      export function getSafeAuthenticationDestination() {
        return { accepted: false };
      }
    `,
    "@/lib/request-pathname": `
      export const REQUEST_PATHNAME_HEADER = "x-request-pathname";
      export function isPublicOrganizationRegistrationPathname() {
        return false;
      }
    `,
    "@/lib/supabase/auth-response-state": `
      export function createSupabaseAuthResponseState() {
        return { apply: (response) => response, capture() {} };
      }
    `,
    "@/lib/supabase/config": `
      export function getSupabaseConfig() {
        throw new Error("frozen proxy must not read Supabase config");
      }
    `,
    "@/lib/access/organization-route": `
      export function buildOrganizationRootPath(id) { return "/o/" + id; }
      export function parseOrganizationRouteId() {
        return { ok: true };
      }
    `,
    "@/lib/access/retired-admin-api": `
      export function isRetiredAdminApiPath() { return false; }
      export function retiredAdminApiResponse() { return { kind: "retired-admin" }; }
    `,
    "@/lib/access/retired-member-api": `
      export function isRetiredMemberApiPath() { return false; }
      export function retiredMemberApiResponse() { return { kind: "retired-member" }; }
    `,
    "@/lib/write-freeze": `
      export function isWriteFreezeActive() { return true; }
      export function writeFreezeResponse() {
        return { headers: new Headers(), kind: "freeze", status: 503 };
      }
    `,
  };
  const result = await build({
    absWorkingDir: process.cwd(),
    bundle: true,
    entryPoints: ["proxy.ts"],
    format: "esm",
    platform: "node",
    target: "node20",
    write: false,
    plugins: [
      {
        name: "frozen-proxy-fixtures",
        setup(builder) {
          builder.onResolve({ filter: /.*/ }, ({ path: importPath }) =>
            Object.hasOwn(mocks, importPath)
              ? { path: importPath, namespace: "fixture" }
              : undefined,
          );
          builder.onLoad(
            { filter: /.*/, namespace: "fixture" },
            ({ path: importPath }) => ({
              contents: mocks[importPath],
              loader: "js",
              resolveDir: process.cwd(),
            }),
          );
        },
      },
    ],
  });
  return import(
    `data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}#frozen-proxy`
  );
}

function read(relativePath) {
  return readFileSync(path.resolve(relativePath), "utf8");
}
