import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { build } from "esbuild";

const requiredAuthHeaders = {
  "Cache-Control": "private, no-cache, no-store, must-revalidate, max-age=0",
  Expires: "0",
  Pragma: "no-cache",
};

let checks = 0;
let importIndex = 0;

await check("captured Supabase cookies and cache headers reach the returned response", async () => {
  const { createSupabaseAuthResponseState } = await importBundled(
    "lib/supabase/auth-response-state.ts",
  );
  const state = createSupabaseAuthResponseState();
  const writtenCookies = [];
  const response = {
    cookies: {
      set(name, value, options) {
        writtenCookies.push({ name, value, options });
      },
    },
    headers: new Headers({ "X-Application-Header": "preserved" }),
  };

  state.capture(
    [
      {
        name: "sb-access-token",
        value: "refreshed",
        options: { httpOnly: false, path: "/", sameSite: "lax" },
      },
      {
        name: "sb-refresh-token",
        value: "rotated",
        options: { path: "/", sameSite: "lax" },
      },
    ],
    requiredAuthHeaders,
  );
  assert.equal(state.apply(response), response);
  assert.deepEqual(
    writtenCookies.map(({ name, value }) => ({ name, value })),
    [
      { name: "sb-access-token", value: "refreshed" },
      { name: "sb-refresh-token", value: "rotated" },
    ],
  );
  for (const [name, value] of Object.entries(requiredAuthHeaders)) {
    assert.equal(response.headers.get(name), value);
  }
  assert.equal(response.headers.get("X-Application-Header"), "preserved");
});

await check("later cookie mutations replace older values without dropping other chunks", async () => {
  const { createSupabaseAuthResponseState } = await importBundled(
    "lib/supabase/auth-response-state.ts",
  );
  const state = createSupabaseAuthResponseState();
  state.capture(
    [
      { name: "sb-session.0", value: "old", options: { path: "/" } },
      { name: "sb-session.1", value: "tail", options: { path: "/" } },
    ],
    requiredAuthHeaders,
  );
  state.capture(
    [{ name: "sb-session.0", value: "new", options: { path: "/" } }],
    requiredAuthHeaders,
  );

  const writtenCookies = [];
  state.apply({
    cookies: { set: (...args) => writtenCookies.push(args) },
    headers: new Headers(),
  });
  assert.deepEqual(
    writtenCookies.map(([name, value]) => [name, value]),
    [
      ["sb-session.0", "new"],
      ["sb-session.1", "tail"],
    ],
  );
});

await check("proxy applies auth response state to every post-auth return branch", async () => {
  const proxy = source("proxy.ts");
  assert.match(
    proxy,
    /setAll\(cookiesToSet, headers\)[\s\S]*authResponseState\.capture\(cookiesToSet, headers\)/u,
  );
  const postAuth = proxy.slice(proxy.indexOf("await supabase.auth.getClaims()"));
  assert.notEqual(postAuth.length, proxy.length, "proxy auth boundary not found");
  assert.doesNotMatch(
    postAuth,
    /return\s+(?!authResponseState\.apply\()/u,
    "a proxy response after getClaims bypasses refreshed cookies/cache headers",
  );
  assert.equal(
    [...postAuth.matchAll(/return authResponseState\.apply\(/gu)].length,
    5,
    "the expected API, Server Action, redirect, signed-in redirect and continuation branches must be finalized",
  );
});

await check("Route Handlers have a response-aware Supabase client contract", async () => {
  const server = source("lib/supabase/server.ts");
  assert.match(server, /export async function createRouteHandlerClient\(\)/u);
  assert.match(
    server,
    /setAll\(cookiesToSet, headers\)[\s\S]*responseState\.capture\(cookiesToSet, headers\)/u,
  );
  assert.match(server, /finalizeResponse: responseState\.apply/u);

  for (const route of [
    "app/auth/callback/route.ts",
    "app/auth/invitation/accept/route.ts",
    "app/auth/recovery-session/route.ts",
    "app/logout/route.ts",
  ]) {
    const routeSource = source(route);
    assert.match(
      routeSource,
      /createRouteHandlerClient/u,
      `${route} still uses the response-unaware Server Component client`,
    );
    const postClient = routeSource.slice(
      routeSource.indexOf("await createRouteHandlerClient()"),
    );
    assert.doesNotMatch(
      postClient,
      /return\s+(?!finalizeResponse\(|finalizedResponse\b)/u,
      `${route} has a post-auth response that is not finalized`,
    );
    if (/return\s+finalizedResponse\b/u.test(postClient)) {
      assert.match(
        postClient,
        /const finalizedResponse = finalizeResponse\(response\)/u,
        `${route} returns a response that was not created by its finalizer`,
      );
    }
  }
});

await check("a code exchange is visible to same-request destination resolvers", async () => {
  const cookieValues = new Map([["sb-session", "before"]]);
  globalThis.__authResponseRouteCookieStore = {
    getAll() {
      return [...cookieValues].map(([name, value]) => ({ name, value }));
    },
    set(name, value) {
      cookieValues.set(name, value);
    },
  };
  globalThis.__authResponseSetAll = null;

  const server = await importBundled("lib/supabase/server.ts", {
    "server-only": "export {};",
    "next/headers": `
      export async function cookies() {
        return globalThis.__authResponseRouteCookieStore;
      }
    `,
    "@supabase/ssr": `
      export function createServerClient(_url, _key, options) {
        globalThis.__authResponseSetAll = options.cookies.setAll;
        return { fixture: true };
      }
    `,
    "./config": `
      export function getSupabaseConfig() {
        return { key: "publishable", url: "http://127.0.0.1:54321" };
      }
    `,
  });
  const routeClient = await server.createRouteHandlerClient();
  await globalThis.__authResponseSetAll(
    [{ name: "sb-session", value: "after", options: { path: "/" } }],
    requiredAuthHeaders,
  );

  assert.equal(
    globalThis.__authResponseRouteCookieStore.getAll()[0].value,
    "after",
    "a separately-created server client must read the exchanged session",
  );
  const writtenCookies = [];
  const response = {
    cookies: { set: (...args) => writtenCookies.push(args) },
    headers: new Headers(),
  };
  routeClient.finalizeResponse(response);
  assert.deepEqual(writtenCookies[0].slice(0, 2), ["sb-session", "after"]);

  delete globalThis.__authResponseRouteCookieStore;
  delete globalThis.__authResponseSetAll;
});

await check("the only response-unaware Route Handler is read-only and no-store", async () => {
  const offlineRoute = "app/api/o/[organizationId]/pwa/offline-data/route.ts";
  const responseUnawareRoutes = findFiles("app", "route.ts")
    .filter((file) => /\bcreateClient\(\)/u.test(source(file)))
    .sort();
  assert.deepEqual(responseUnawareRoutes, [offlineRoute]);

  const route = source(offlineRoute);
  assert.match(route, /export const dynamic = "force-dynamic"/u);
  assert.match(
    route,
    /"Cache-Control": "private, no-store, max-age=0, must-revalidate"/u,
  );
  assert.match(route, /const supabase = await createClient\(\)/u);
  assert.doesNotMatch(
    route.slice(route.indexOf("const supabase = await createClient()")),
    /supabase\.auth\./u,
    "a Route Handler using the response-unaware client must never mutate or refresh Auth",
  );
});

await check("the server fallback requests one-day, client-readable private cleanup", async () => {
  const cookieWrites = [];
  globalThis.__authResponseCookieStore = {
    set(name, value, options) {
      cookieWrites.push({ name, value, options });
    },
  };
  const cleanupRequest = await importBundled(
    "lib/pwa-cleanup-request.ts",
    {
      "server-only": "export {};",
      "next/headers": `
        export async function cookies() {
          return globalThis.__authResponseCookieStore;
        }
      `,
      "@/lib/pwa": `
        export const pwaPrivateCleanupRequiredCookieName =
          "choirspace-private-cleanup-required";
      `,
    },
  );
  await cleanupRequest.requestPrivatePwaCleanup();
  assert.deepEqual(cookieWrites, [
    {
      name: "choirspace-private-cleanup-required",
      value: "1",
      options: {
        httpOnly: false,
        maxAge: 24 * 60 * 60,
        path: "/",
        sameSite: "lax",
        secure: false,
      },
    },
  ]);
  delete globalThis.__authResponseCookieStore;
});

await check("both password completion paths request cleanup before redirecting", async () => {
  for (const action of [
    "lib/actions/password-recovery.ts",
    "lib/actions/account-setup.ts",
  ]) {
    const actionSource = source(action);
    const signOutIndex = actionSource.lastIndexOf(
      'await supabase.auth.signOut({ scope: "local" });',
    );
    const cleanupIndex = actionSource.lastIndexOf(
      "await requestPrivatePwaCleanup();",
    );
    const redirectIndex = actionSource.lastIndexOf("redirect(");
    assert.ok(signOutIndex > -1, `${action} no longer signs out locally`);
    assert.ok(
      cleanupIndex > signOutIndex && cleanupIndex < redirectIndex,
      `${action} must request private cleanup after sign-out and before redirect`,
    );
  }
});

await check("forced recovery sign-outs also request cleanup", async () => {
  const callback = source("app/auth/callback/route.ts");
  const resetPage = source("app/reset-password/page.tsx");
  const logout = source("app/logout/route.ts");

  assert.match(callback, /signedOutErrorResponse/u);
  assert.match(callback, /markPrivatePwaCleanupRequested\(response\.cookies\)/u);
  for (const cookie of [
    "PASSWORD_RECOVERY_COOKIE",
    "PASSWORD_RECOVERY_PROOF_COOKIE",
    "PASSWORD_RECOVERY_DESTINATION_COOKIE",
  ]) {
    assert.match(
      callback,
      new RegExp(`response\\.cookies\\.delete\\(${cookie}\\)`, "u"),
    );
  }
  assert.match(resetPage, /redirect\("\/logout\?recoveryInvalid=true"\)/u);
  assert.doesNotMatch(
    resetPage,
    /cookieStore\.delete/u,
    "a Server Component must not try to mutate recovery cookies",
  );
  assert.match(logout, /recoveryInvalid/u);
  for (const cookie of [
    "PASSWORD_RECOVERY_COOKIE",
    "PASSWORD_RECOVERY_PROOF_COOKIE",
    "PASSWORD_RECOVERY_DESTINATION_COOKIE",
  ]) {
    assert.match(
      logout,
      new RegExp(`response\\.cookies\\.delete\\(${cookie}\\)`, "u"),
    );
  }
  assert.match(logout, /markPrivatePwaCleanupRequested\(response\.cookies\)/u);
});

await check("recovery-invalid logout survives Auth failures and the write freeze", async () => {
  const cookieOperations = [];
  const events = [];
  globalThis.__recoveryLogoutFixture = {
    freeze: true,
    signOut: async () => {
      throw new Error("Auth unavailable");
    },
    cookieOperations,
    events,
  };
  const route = await importBundled("app/logout/route.ts", {
    "next/server": `
      export const NextResponse = {
        redirect(url, options = {}) {
          return {
            headers: new Headers(),
            status: options.status ?? 307,
            url: String(url),
            cookies: {
              delete(name) {
                globalThis.__recoveryLogoutFixture.cookieOperations.push(["delete", name]);
              },
              getAll() {
                return globalThis.__recoveryLogoutFixture.cookieOperations
                  .filter(([operation]) => operation === "set")
                  .map(([, name, value]) => ({ name, value }));
              },
              set(name, value) {
                globalThis.__recoveryLogoutFixture.cookieOperations.push(["set", name, value]);
              },
            },
          };
        },
      };
    `,
    "@/lib/auth-recovery": `
      export const PASSWORD_RECOVERY_COOKIE = "password-recovery-user";
      export const PASSWORD_RECOVERY_DESTINATION_COOKIE = "password-recovery-destination";
      export const PASSWORD_RECOVERY_PROOF_COOKIE = "password-recovery-proof";
    `,
    "@/lib/pwa-cleanup-request": `
      export function markPrivatePwaCleanupRequested(cookies) {
        globalThis.__recoveryLogoutFixture.events.push("pwa-cleanup");
        cookies.set("choirspace-private-cleanup-required", "1");
      }
    `,
    "@/lib/supabase/server": `
      export async function createRouteHandlerClient() {
        globalThis.__recoveryLogoutFixture.events.push("create-client");
        return {
          supabase: {
            auth: {
              signOut(options) {
                globalThis.__recoveryLogoutFixture.events.push(["sign-out", options]);
                return globalThis.__recoveryLogoutFixture.signOut(options);
              },
            },
          },
          finalizeResponse(response) {
            globalThis.__recoveryLogoutFixture.events.push("finalize");
            response.cookies.set("sb-project-auth-token.2", "possibly-refreshed");
            return response;
          },
        };
      }
    `,
    "@/lib/write-freeze": `
      export function isWriteFreezeActive() {
        return globalThis.__recoveryLogoutFixture.freeze;
      }
      export function writeFreezeResponse() {
        globalThis.__recoveryLogoutFixture.events.push("freeze-response");
        return { frozen: true, status: 503 };
      }
    `,
  });
  const request = (url, method = "GET", origin = "https://app.example") => ({
    method,
    headers: new Headers(origin === null ? {} : { origin }),
    nextUrl: new URL(url),
    url,
    cookies: {
      getAll() {
        return [
          { name: "sb-project-auth-token.0", value: "session-head" },
          { name: "sb-project-auth-token.1", value: "session-tail" },
          { name: "sb-project-auth-token-code-verifier", value: "verifier" },
          { name: "sb-retired-auth-token.0", value: "old-session" },
          { name: "sb-retired-auth-token-code-verifier.1", value: "old-verifier" },
          { name: "unrelated-preference", value: "keep" },
        ];
      },
    },
  });

  const ordinary = await route.GET(request("https://app.example/logout"));
  assert.equal(ordinary.status, 405);
  assert.deepEqual(events, []);
  const recoveryGet = await route.GET(request("https://app.example/logout?recoveryInvalid=true"));
  assert.equal(recoveryGet.url, "https://app.example/logout/confirm");
  assert.deepEqual(events, []);
  for (const origin of [null, "null", "https://attacker.example", "https://app.example.attacker.example"]) {
    assert.equal((await route.POST(request("https://app.example/logout?recoveryInvalid=true", "POST", origin))).status, 403);
    assert.deepEqual(events, []);
    assert.deepEqual(cookieOperations, []);
  }
  assert.equal((await route.POST(request("https://app.example/logout", "POST"))).status, 503);
  assert.deepEqual(events, ["freeze-response"]);

  events.length = 0;
  cookieOperations.length = 0;
  const thrownFailure = await route.POST(
    request("https://app.example/logout?recoveryInvalid=true", "POST"),
  );
  assert.equal(thrownFailure.status, 303);
  assert.equal(
    thrownFailure.url,
    "https://app.example/login?authError=recoverySessionInvalid",
  );
  assert.deepEqual(events[1], ["sign-out", { scope: "local" }]);
  assert.ok(events.includes("pwa-cleanup"));
  assert.ok(events.includes("finalize"));
  for (const cookieName of [
    "password-recovery-user",
    "password-recovery-proof",
    "password-recovery-destination",
    "sb-project-auth-token.0",
    "sb-project-auth-token.1",
    "sb-project-auth-token.2",
    "sb-project-auth-token-code-verifier",
  ]) {
    assert.ok(
      cookieOperations.some(
        ([operation, name]) => operation === "delete" && name === cookieName,
      ),
      `${cookieName} was not expired after a thrown Auth failure`,
    );
  }
  assert.equal(
    cookieOperations.some(([, name]) => name === "unrelated-preference"),
    false,
  );
  assert.ok(
    cookieOperations.findLastIndex(
      ([operation, name]) =>
        operation === "delete" && name === "sb-project-auth-token.2",
    ) > cookieOperations.findLastIndex(
      ([operation, name]) =>
        operation === "set" && name === "sb-project-auth-token.2",
    ),
    "fallback Auth-cookie expiry must run after response finalization",
  );

  globalThis.__recoveryLogoutFixture.signOut = async () => ({
    error: new Error("Auth refused logout"),
  });
  events.length = 0;
  cookieOperations.length = 0;
  const returnedFailure = await route.POST(
    request("https://app.example/logout?recoveryInvalid=true", "POST"),
  );
  assert.equal(returnedFailure.status, 303);
  assert.ok(
    cookieOperations.some(
      ([operation, name]) =>
        operation === "delete" && name === "sb-project-auth-token.0",
    ),
    "a returned Auth error must still expire the local Auth cookie",
  );

  globalThis.__recoveryLogoutFixture.freeze = false;
  globalThis.__recoveryLogoutFixture.signOut = async () => ({ error: null });
  cookieOperations.length = 0;
  events.length = 0;
  await route.POST(request("https://app.example/logout", "POST"));
  assert.deepEqual(events[1], ["sign-out", { scope: "local" }]);
  for (const key of ["sb-retired-auth-token.0", "sb-retired-auth-token-code-verifier.1", "sb-project-auth-token.2"]) {
    assert.ok(cookieOperations.some(([op, name]) => op === "delete" && name === key));
  }
  assert.ok(!cookieOperations.some(([, name]) => name === "unrelated-preference"));
  const boundHostRequest = request("https://localhost/logout", "POST");
  boundHostRequest.headers.set("host", "app.example");
  boundHostRequest.headers.set("x-forwarded-host", "attacker.example");
  assert.equal((await route.POST(boundHostRequest)).url, "https://app.example/login");
  delete globalThis.__recoveryLogoutFixture;
});

console.log(`Supabase SSR auth-response safety checks passed (${checks} checks).`);

async function check(label, run) {
  await run();
  checks += 1;
  console.log(`PASS ${label}`);
}

function source(relativePath) {
  return readFileSync(path.resolve(relativePath), "utf8");
}

function findFiles(directory, basename) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return findFiles(entryPath, basename);
    return entry.name === basename ? [entryPath.replaceAll("\\", "/")] : [];
  });
}

async function importBundled(relativePath, mocks = {}) {
  const result = await build({
    absWorkingDir: process.cwd(),
    bundle: true,
    define: { "process.env.NODE_ENV": '"development"' },
    entryPoints: [relativePath],
    format: "esm",
    platform: "node",
    target: "node20",
    write: false,
    plugins: [
      {
        name: "auth-response-fixtures",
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
  importIndex += 1;
  return import(
    `data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}#${importIndex}`
  );
}
