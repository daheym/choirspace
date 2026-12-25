import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { readFile } from "node:fs/promises";
import { build } from "esbuild";
import { indexedDB } from "fake-indexeddb";
import {
  AuthApiError,
  AuthRetryableFetchError,
} from "@supabase/supabase-js";

Object.defineProperty(globalThis, "crypto", {
  configurable: true,
  value: webcrypto,
});
Object.defineProperty(globalThis, "indexedDB", {
  configurable: true,
  value: indexedDB,
});

const authorization = await importBundled("lib/offline/authorization.ts");
const cleanup = await importBundled("lib/offline/cleanup.ts");
const database = await importBundled("lib/offline/database.ts");
const keys = await importBundled("lib/offline/keys.ts");
const metadata = await importBundled("lib/offline/metadata-store.ts");
const offlineAccess = await importBundled("lib/offline/access.ts");
const pwa = await importBundled("lib/pwa.ts");
const routes = await importBundled("lib/offline/routes.ts");
const session = await importBundled("lib/offline/session-classification.ts");
const sessionBoundary = await importBundled(
  "lib/offline/session-boundary-state.ts",
);
const offlineTypes = await importBundled("lib/offline/types.ts");
const verification = await importBundled("lib/offline/verification.ts");

const day = 24 * 60 * 60 * 1000;
const base = Date.now() - 1_000;
const userA = "10000000-0000-4000-8000-000000000001";
const userB = "10000000-0000-4000-8000-000000000002";
const organizationA = "00000000-0000-0000-0000-000000000001";
const organizationB = "20000000-0000-4000-8000-000000000002";
const membershipA = "30000000-0000-4000-8000-000000000001";
const membershipB = "30000000-0000-4000-8000-000000000002";
const partitionA = part(userA, organizationA, membershipA);
const partitionB = part(userA, organizationA, membershipB);
const otherUser = part(userB, organizationA, membershipA);
const cases = [];
let importSequence = 0;

await database.clearOfflineDatabaseContents();

await check("1 online authenticated state remains authenticated", async () => {
  const result = session.classifySupabaseSessionResult(
    { user: { id: userA } },
    null,
  );
  assert.equal(result.kind, "authenticated");
  assert.equal(result.session.user.id, userA);
});

await check("2 online unauthenticated state remains unauthenticated and guarded", async () => {
  assert.deepEqual(session.classifySupabaseSessionResult(null, null), {
    kind: "no_session",
  });
  const proxy = await source("proxy.ts");
  assert.match(proxy, /auth\.getClaims\(\)/u);
  assert.match(proxy, /if \(!userId && !isPublicRoute\)/u);
  assert.match(proxy, /NextResponse\.redirect\(redirectUrl\)/u);
});

await check("3 network failure plus valid grant permits offline mode", async () => {
  await seed(partitionA, base);
  const result = await verify(partitionA, async () => {
    throw new TypeError("network unavailable");
  });
  assert.equal(result.kind, "unreachable");
  assert.equal(
    (await authorization.readOfflineAuthorization(partitionA, base + day)).status,
    "valid",
  );
});

await check("4 network failure without a grant does not authorize", async () => {
  await database.clearOfflineDatabaseContents();
  assert.equal(
    (await authorization.readOfflineAuthorization(partitionA, base)).status,
    "missing",
  );
});

await check("5 expired access token refresh network failure preserves offline fallback", async () => {
  await seed(partitionA, base);
  const result = session.classifySupabaseSessionResult(
    null,
    new AuthRetryableFetchError("fetch failed", 0),
  );
  assert.equal(result.kind, "network_unavailable");
  assert.equal(
    (await authorization.readOfflineAuthorization(partitionA, base + 3 * day)).status,
    "valid",
  );
});

await check("5a deferred SIGNED_OUT plus a network failure preserves offline downloads", async () => {
  await database.clearOfflineDatabaseContents();
  await seedOfflineDownloads(partitionA, base);
  const before = await offlineFootprint(partitionA, base);
  let state = sessionBoundary.beginPwaSessionInspection(
    sessionBoundary.createPwaSessionBoundaryState(),
  );
  const signedOut = sessionBoundary.handlePwaAuthStateChange(
    state,
    "SIGNED_OUT",
    null,
  );
  state = signedOut.state;
  assert.deepEqual(signedOut.actions, []);

  const unavailable = sessionBoundary.completePwaSessionInspection(
    state,
    session.classifySupabaseSessionResult(
      null,
      new AuthRetryableFetchError("fetch failed", 0),
    ),
  );
  const unavailableEffects = await runBoundaryActions(
    unavailable.actions,
    userA,
  );
  assert.equal(unavailableEffects.cleanupCalls, 0);
  assert.equal(unavailable.state.deferredSignedOut, true);
  assert.deepEqual(await offlineFootprint(partitionA, base), before);

  state = sessionBoundary.beginPwaSessionInspection(unavailable.state);
  const confirmed = sessionBoundary.completePwaSessionInspection(state, {
    kind: "no_session",
  });
  const confirmedEffects = await runBoundaryActions(confirmed.actions, userA);
  assert.equal(confirmedEffects.cleanupCalls, 1);
  assert.deepEqual(await offlineFootprint(partitionA, base), emptyFootprint());
});

await check("6 refresh_token_not_found requires reauthentication", async () => {
  const result = session.classifySupabaseSessionResult(
    null,
    new AuthApiError("Invalid Refresh Token", 400, "refresh_token_not_found"),
  );
  assert.equal(result.kind, "stale_refresh_token");
});

await check("6a refresh_token_already_used requires reauthentication", async () => {
  const result = session.classifySupabaseSessionResult(
    null,
    new AuthApiError(
      "Invalid Refresh Token",
      400,
      "refresh_token_already_used",
    ),
  );
  assert.equal(result.kind, "stale_refresh_token");
});

await check("6b the compatibility fallback is refresh-token specific", async () => {
  assert.equal(
    session.classifySupabaseSessionResult(
      null,
      new AuthApiError("Refresh Token Already Used", 400),
    ).kind,
    "stale_refresh_token",
  );
  assert.equal(
    session.classifySupabaseSessionResult(
      null,
      new AuthApiError("Bad request", 400),
    ).kind,
    "explicit_rejection",
  );
});

await check("6c an explicit authorization rejection still requests cleanup", async () => {
  await database.clearOfflineDatabaseContents();
  await seedOfflineDownloads(partitionA, base);
  let state = sessionBoundary.beginPwaSessionInspection(
    sessionBoundary.createPwaSessionBoundaryState(),
  );
  const result = session.classifySupabaseSessionResult(
    null,
    new AuthApiError("JWT is not authorized", 403, "bad_jwt"),
  );
  const transition = sessionBoundary.completePwaSessionInspection(state, result);
  state = transition.state;
  const effects = await runBoundaryActions(transition.actions, userA);
  assert.equal(state.staleRefreshToken, false);
  assert.equal(effects.cleanupCalls, 1);
  assert.equal((await offlineFootprint(partitionA, base)).authorization, "missing");
});

await check("6d intentional SIGNED_OUT still clears private offline data", async () => {
  await database.clearOfflineDatabaseContents();
  await seedOfflineDownloads(partitionA, base);
  const transition = sessionBoundary.handlePwaAuthStateChange(
    sessionBoundary.createPwaSessionBoundaryState(),
    "SIGNED_OUT",
    null,
  );
  const effects = await runBoundaryActions(transition.actions, userA);
  assert.equal(effects.cleanupCalls, 1);
  assert.deepEqual(await offlineFootprint(partitionA, base), emptyFootprint());
});

await check("6e authenticated identity mismatch clears the old private partition", async () => {
  await database.clearOfflineDatabaseContents();
  await seedOfflineDownloads(partitionA, base);
  const state = sessionBoundary.beginPwaSessionInspection(
    sessionBoundary.createPwaSessionBoundaryState(),
  );
  const transition = sessionBoundary.completePwaSessionInspection(
    state,
    session.classifySupabaseSessionResult(authSession(userB), null),
  );
  const effects = await runBoundaryActions(transition.actions, userA);
  assert.equal(effects.cleanupCalls, 1);
  assert.deepEqual(effects.reconciledUsers, [userB]);
  assert.deepEqual(await offlineFootprint(partitionA, base), emptyFootprint());
});

await check("6f reconnect stale-token inspection retains every offline store", async () => {
  await database.clearOfflineDatabaseContents();
  await seedOfflineDownloads(partitionA, base);
  const before = await offlineFootprint(partitionA, base);
  let state = sessionBoundary.beginPwaSessionInspection(
    sessionBoundary.createPwaSessionBoundaryState(),
  );
  const signedOut = sessionBoundary.handlePwaAuthStateChange(
    state,
    "SIGNED_OUT",
    null,
  );
  state = signedOut.state;
  assert.deepEqual(signedOut.actions, []);
  const stale = sessionBoundary.completePwaSessionInspection(state, {
    kind: "stale_refresh_token",
  });
  const effects = await runBoundaryActions(stale.actions, userA);
  assert.equal(effects.cleanupCalls, 0);
  assert.equal(effects.reauthenticationCalls, 1);
  assert.equal(stale.state.staleRefreshToken, true);
  assert.deepEqual(await offlineFootprint(partitionA, base), before);
});

await check("6g SIGNED_OUT after a stale failure remains non-destructive", async () => {
  await database.clearOfflineDatabaseContents();
  await seedOfflineDownloads(partitionA, base);
  const before = await offlineFootprint(partitionA, base);
  let state = sessionBoundary.beginPwaSessionInspection(
    sessionBoundary.createPwaSessionBoundaryState(),
  );
  const stale = sessionBoundary.completePwaSessionInspection(state, {
    kind: "stale_refresh_token",
  });
  state = stale.state;
  await runBoundaryActions(stale.actions, userA);
  const signedOut = sessionBoundary.handlePwaAuthStateChange(
    state,
    "SIGNED_OUT",
    null,
  );
  const effects = await runBoundaryActions(signedOut.actions, userA);
  assert.equal(effects.cleanupCalls, 0);
  assert.deepEqual(await offlineFootprint(partitionA, base), before);
});

await check("6h successful reauthentication clears the stale latch without cleanup", async () => {
  await database.clearOfflineDatabaseContents();
  await seedOfflineDownloads(partitionA, base);
  const before = await offlineFootprint(partitionA, base);
  let state = sessionBoundary.beginPwaSessionInspection(
    sessionBoundary.createPwaSessionBoundaryState(),
  );
  state = sessionBoundary.completePwaSessionInspection(state, {
    kind: "stale_refresh_token",
  }).state;
  const signedIn = sessionBoundary.handlePwaAuthStateChange(
    state,
    "SIGNED_IN",
    authSession(userA),
  );
  const effects = await runBoundaryActions(signedIn.actions, userA);
  assert.equal(signedIn.state.staleRefreshToken, false);
  assert.equal(effects.cleanupCalls, 0);
  assert.deepEqual(effects.reconciledUsers, [userA]);
  assert.deepEqual(await offlineFootprint(partitionA, base), before);
});

await check("6i session-expired routing preserves the destination without looping", async () => {
  assert.equal(
    sessionBoundary.sessionExpiredLoginPath("/login", "?next=%2Fpieces"),
    null,
  );
  assert.equal(
    sessionBoundary.sessionExpiredLoginPath(
      `/o/${organizationA}/pieces`,
      "?view=downloaded",
    ),
    `/login?authError=sessionExpired&next=%2Fo%2F${organizationA}%2Fpieces%3Fview%3Ddownloaded`,
  );
  const [loginPage, english, german] = await Promise.all([
    source("app/login/page.tsx"),
    source("messages/en.json"),
    source("messages/de.json"),
  ]);
  assert.match(loginPage, /"sessionExpired"/u);
  assert.match(english, /"sessionExpired"/u);
  assert.match(german, /"sessionExpired"/u);
});

await check("7 expired offline grace blocks local access", async () => {
  await seed(partitionA, base);
  assert.equal(
    (await authorization.readOfflineAuthorization(
      partitionA,
      base + pwa.OFFLINE_AUTH_GRACE_DAYS * day + 1,
    )).status,
    "expired",
  );
  assert.equal(
    await metadata.readOfflineSnapshot(
      partitionA,
      base + pwa.OFFLINE_AUTH_GRACE_DAYS * day + 1,
    ),
    null,
  );
});

await check("8 successful online verification renews offline grace", async () => {
  await database.clearOfflineDatabaseContents();
  await seed(partitionA, base);
  const before = await authorization.readOfflineAuthorization(partitionA, base);
  await seed(partitionA, base + 5 * day);
  const after = await authorization.readOfflineAuthorization(partitionA, base + 5 * day);
  assert.equal(after.status, "valid");
  assert.equal(after.grant.issuedAt, before.grant.issuedAt);
  assert.equal(after.grant.lastOnlineVerifiedAt, iso(base + 5 * day));
  assert.equal(
    after.grant.offlineValidUntil,
    iso(base + (5 + pwa.OFFLINE_AUTH_GRACE_DAYS) * day),
  );
});

await check("9 membership rejection after reconnect invalidates only that membership", async () => {
  await database.clearOfflineDatabaseContents();
  await seed(partitionA, base);
  await seed(partitionB, base);
  const rejected = await verify(partitionA, async () =>
    Response.json({ error: "membership_missing" }, { status: 404 })
  );
  assert.equal(rejected.kind, "rejected");
  await cleanup.clearOfflinePartitionData(partitionA);
  assert.equal(
    (await authorization.readOfflineAuthorization(partitionA, base)).status,
    "missing",
  );
  assert.equal(
    (await authorization.readOfflineAuthorization(partitionB, base)).status,
    "valid",
  );
});

await check("10 the offline grant survives a module/app restart", async () => {
  await database.clearOfflineDatabaseContents();
  await seed(partitionA, base);
  const restartedAuthorization = await importBundled(
    "lib/offline/authorization.ts",
    true,
  );
  assert.equal(
    (await restartedAuthorization.readOfflineAuthorization(partitionA, base + 1_000)).status,
    "valid",
  );
});

await check("11 the encryption key survives restart while authorized", async () => {
  const original = await keys.getOrCreateOfflineKey(partitionA);
  const restartedKeys = await importBundled("lib/offline/keys.ts", true);
  const restored = await restartedKeys.getOrCreateOfflineKey(partitionA);
  assert.equal(restored.mode, original.mode);
  assert.notEqual(await restartedKeys.readOfflineKeyRecord(userA), null);
});

await check("12 offline startup requires no in-memory auth state", async () => {
  const restartedMetadata = await importBundled(
    "lib/offline/metadata-store.ts",
    true,
  );
  assert.deepEqual(
    await restartedMetadata.readOfflineSnapshot(partitionA, base + 2_000),
    envelope(partitionA, base),
  );
});

await check("13 logout-style cleanup removes offline authorization", async () => {
  await database.clearOfflineDatabaseContents();
  assert.equal(
    (await authorization.readOfflineAuthorization(partitionA, base)).status,
    "missing",
  );
});

await check("14 logout-style cleanup removes the encryption key", async () => {
  assert.equal(await keys.readOfflineKeyRecord(userA), null);
});

await check("15 offline relaunch after logout cannot read prior data", async () => {
  assert.equal(await metadata.readOfflineSnapshot(partitionA, base), null);
  await assert.rejects(
    keys.getOrCreateOfflineKey(partitionA),
    /offline_authorization_missing/u,
  );
});

await check("16 User B cannot access User A local authorization or key", async () => {
  await seed(partitionA, base);
  assert.equal(
    (await authorization.readOfflineAuthorization(otherUser, base)).status,
    "missing",
  );
  await assert.rejects(
    keys.getOrCreateOfflineKey(otherUser),
    /offline_authorization_missing/u,
  );
});

await check("17 Organization B cannot use Organization A scope", async () => {
  assert.equal(
    (await authorization.readOfflineAuthorization(partitionB, base)).status,
    "missing",
  );
  assert.equal(await metadata.readOfflineSnapshot(partitionB, base), null);
});

await check("18 offline cold start has a precached navigation fallback", async () => {
  const [worker, serwist] = await Promise.all([
    source("app/sw.ts"),
    source("serwist.config.js"),
  ]);
  assert.match(serwist, /url: "\/offline"/u);
  assert.match(worker, /request\.mode === "navigate"/u);
  assert.match(worker, /handler: new NetworkOnly\(\)/u);
  assert.match(worker, /url: "\/offline"/u);
});

await check("19 middleware leaves the offline shell publicly reachable", async () => {
  const proxy = await source("proxy.ts");
  assert.match(proxy, /publicRoutes[\s\S]*"\/offline"/u);
  assert.equal(routes.classifyOfflinePathname("/offline"), "member");
  assert.equal(routes.classifyOfflinePathname(`/o/${organizationA}/offline`), "member");
  assert.equal(routes.classifyOfflinePathname(`/o/${organizationA}/offline/admin`), "unsupported");
  assert.equal(routes.classifyOfflinePathname("/o/invalid/offline"), "unsupported");
});

await check("19a every role offered offline downloads also warms its partition", async () => {
  assert.equal(offlineAccess.canUseOfflineMode("owner"), true);
  assert.equal(offlineAccess.canUseOfflineMode("admin"), true);
  assert.equal(offlineAccess.canUseOfflineMode("member"), true);
  assert.equal(offlineAccess.canUseOfflineMode("guest"), false);

  const [shell, profile, piece, overview] = await Promise.all([
    source("components/organization/OrganizationScopedShell.tsx"),
    source("components/profile/ProfileReadPage.tsx"),
    source("components/PieceMemberPreview.tsx"),
    source("app/o/[organizationId]/offline/page.tsx"),
  ]);
  assert.match(shell, /const offlineEnabled = canUseOfflineMode\(role\)/u);
  assert.match(
    shell,
    /<OfflineDataWarmup[\s\S]*?enabled=\{offlineEnabled\}/u,
  );
  assert.match(profile, /enabled=\{offlineEnabled\}/u);
  assert.match(piece, /canUseOfflineMode\(choirContext\.role\)/u);
  assert.match(overview, /canUseOfflineMode\(context\.choirContext\.role\)/u);
});

await check("20 normal online protected-route middleware remains secure", async () => {
  const proxy = await source("proxy.ts");
  assert.match(proxy, /if \(!userId && !isPublicRoute\)/u);
  assert.match(proxy, /Authentication required\./u);
  assert.doesNotMatch(proxy, /offline_authorization|authorizations/u);
});

await check("21 offline rendering does not execute protected server components", async () => {
  const [page, snapshot] = await Promise.all([
    source("app/offline/page.tsx"),
    source("components/OfflineSnapshot.tsx"),
  ]);
  assert.match(page, /<OfflineSnapshot/u);
  assert.doesNotMatch(snapshot, /createClient|getSession|getUser|getClaims/u);
  assert.equal(
    routes.classifyOfflinePathname(`/o/${organizationA}/e/40000000-0000-4000-8000-000000000001/pieces/song`),
    "member",
  );
  assert.equal(
    routes.classifyOfflinePathname(`/o/${organizationA}/admin`),
    "unsupported",
  );
});

await check("22 network timeout is unavailable, not credential rejection", async () => {
  const result = await verification.verifyOfflinePartition(partitionA, {
    fetcher: async (_input, init) => new Promise((resolve, reject) => {
      init.signal.addEventListener("abort", () => reject(init.signal.reason), {
        once: true,
      });
    }),
    timeoutMs: 5,
  });
  assert.equal(result.kind, "unreachable");
  assert.equal(result.status, null);
});

await check("23 a Supabase/server outage does not erase offline state", async () => {
  const before = await authorization.readOfflineAuthorization(partitionA, base);
  const result = await verify(partitionA, async () =>
    new Response(null, { status: 503 })
  );
  const after = await authorization.readOfflineAuthorization(partitionA, base);
  assert.equal(result.kind, "unreachable");
  assert.deepEqual(after, before);
});

await check("24 explicit partition rejection remains locally scoped", async () => {
  const result = await verify(partitionA, async () =>
    Response.json({ error: "invalid_session" }, { status: 401 })
  );
  assert.equal(result.kind, "rejected");
  const [snapshot, boundary, boundaryState] = await Promise.all([
    source("components/OfflineSnapshot.tsx"),
    source("components/PwaSessionBoundary.tsx"),
    source("lib/offline/session-boundary-state.ts"),
  ]);
  assert.match(snapshot, /verification\.kind === "rejected"[\s\S]*clearChoirspaceOfflinePartition/u);
  assert.match(boundary, /completePwaSessionInspection/u);
  assert.match(boundaryState, /result\.kind === "explicit_rejection"[\s\S]*cleanup_private_storage/u);
});

await check("overlapping snapshot reads share only the current partition and fetcher", async () => {
  const requests = [];
  const fetcher = (url, init) => new Promise((resolve) => {
    requests.push({ url, signal: init.signal, resolve });
  });
  const read = (scope, options) => verification.verifyOfflinePartition(scope, { fetcher, ...options });
  const controller = new AbortController();
  const cancelled = read(partitionA, { signal: controller.signal });
  const timedOut = read(partitionA, { timeoutMs: 5 });
  const shared = [read(partitionA), read({ ...partitionA })];
  const independent = [
    read(otherUser), read({ ...partitionA, membershipId: membershipB }),
    read({ ...partitionA, organizationId: organizationB }),
    read(partitionA, { fetcher: (...args) => fetcher(...args) }),
  ];
  assert.equal(requests.length, 4, "foreign choir IDs must be rejected before the first request");
  controller.abort();
  assert.equal((await cancelled).kind, "unreachable");
  assert.equal((await timedOut).kind, "unreachable");
  assert.equal(requests[0].signal.aborted, false);
  requests[0].resolve(Response.json(envelope(partitionA, base)));
  for (const request of requests.slice(1)) request.resolve(new Response(null, { status: 403 }));
  for (const result of await Promise.all(shared)) assert.equal(result.kind, "verified");
  for (const result of await Promise.all(independent)) assert.equal(result.kind, "rejected");
  const next = [read(partitionA), read(partitionA)];
  assert.equal(requests.length, 5);
  requests[4].resolve(new Response(null, { status: 401 }));
  for (const result of await Promise.all(next)) assert.deepEqual(result, { kind: "rejected", status: 401 });
});

await check("session and partition invalidation discard late snapshot responses", async () => {
  const requests = [];
  const fetcher = (_, { signal }) => new Promise((resolve) => requests.push({ signal, resolve }));
  const read = (scope, signal) => verification.verifyOfflinePartition(scope, { fetcher, signal });
  const a = read(partitionA);
  const b = read(partitionB);
  verification.invalidateOfflineVerifications(partitionA);
  assert.equal((await a).kind, "unreachable");
  assert.equal(requests[0].signal.aborted, true);
  assert.equal(requests[1].signal.aborted, false);
  const retry = read(partitionA);
  verification.invalidateOfflineVerifications();
  assert.equal((await b).kind, "unreachable");
  assert.equal((await retry).kind, "unreachable");
  const fresh = read(partitionA);
  requests[0].resolve(Response.json(envelope(partitionA, base)));
  requests[3].resolve(new Response(null, { status: 403 }));
  assert.equal((await fresh).kind, "rejected");
  const controller = new AbortController();
  const last = read(partitionA, controller.signal);
  controller.abort();
  assert.equal((await last).kind, "unreachable");
  assert.equal(requests[4].signal.aborted, true);
  assert.equal((await read(partitionA, controller.signal)).kind, "unreachable");
  assert.equal(requests.length, 5);
});

await check("only the Choirspace membership survives a shared-app registry", async () => {
  const registry = await importBundled("lib/pwa-client-partitions.ts");
  const values = new Map();
  const key = pwa.offlinePartitionRegistryStorageKey;
  globalThis.window = { localStorage: {
    getItem: name => values.get(name) ?? null,
    setItem: (name, value) => values.set(name, value),
    removeItem: name => values.delete(name),
  } };
  try {
    const old = {
      userId: userA, schemaVersion: pwa.offlineSnapshotSchemaVersion, activeOrganizationId: organizationB,
      partitions: { [organizationB]: { membershipId: membershipB } },
    };
    values.set(key, JSON.stringify(old));
    assert.equal(registry.resolveStoredOfflinePartitionForPathname("/"), null);
    assert.equal(values.has(key), false);
    old.partitions[organizationA] = { membershipId: membershipA };
    values.set(key, JSON.stringify(old));
    assert.deepEqual(registry.resolveStoredOfflinePartitionForPathname("/"), partitionA);
    assert.deepEqual(registry.getStoredOfflinePartition(userA), partitionA);
    assert.equal(registry.getStoredOfflinePartition(userB), null);
    assert.equal(values.get(key).includes(organizationB), false);
    assert.equal(registry.resolveStoredOfflinePartitionForPathname(`/o/${organizationB}/pieces`), null);
    assert.equal(registry.activateOfflinePartition(otherUser), false);
    registry.removeOfflinePartitionMetadata(otherUser);
    assert.deepEqual(registry.resolveStoredOfflinePartitionForPathname("/offline"), partitionA);
    registry.removeOfflinePartitionMetadata(partitionA);
    assert.equal(values.has(key), false);
  } finally {
    delete globalThis.window;
  }
});

await check("a pre-port foreign choir cannot open a snapshot or make a verification request", async () => {
  const other = part(userA, organizationB, membershipB);
  assert.throws(() => pwa.buildOfflineDataUrl(other), TypeError);
  assert.equal(pwa.parseOfflineDataUrl(pwa.buildOfflineDataUrl(partitionA).replace(organizationA, organizationB)), null);
  assert.equal(pwa.isOfflineSnapshotEnvelope(envelope(other, base)), false);
  assert.equal(routes.classifyOfflinePathname(`/o/${organizationB}/pieces`), "unsupported");
  const { grant } = await authorization.readOfflineAuthorization(partitionA, base);
  if (!grant) await seed(partitionA, base);
  const own = (await authorization.readOfflineAuthorization(partitionA, base)).grant;
  assert.ok(own);
  assert.equal(authorization.isOfflineAuthorizationGrant({ ...own, ...other, scopeKey: offlineTypes.offlineScopeKey(other) }), false);
  assert.deepEqual(await verification.verifyOfflinePartition(other, { fetcher: () => assert.fail("foreign fetch") }),
    { kind: "rejected", status: 404 });
});

assert.equal(cases.length, 39);
console.log(`Offline auth/session resume checks passed (${cases.length} cases).`);

async function check(name, run) {
  await run();
  cases.push(name);
  console.log(`ok - ${name}`);
}

async function seed(partition, validatedAt) {
  await metadata.storeOfflineSnapshot(envelope(partition, validatedAt), partition);
}

async function seedOfflineDownloads(partition, validatedAt) {
  await seed(partition, validatedAt);
  await keys.getOrCreateOfflineKey(partition);
  const stores = offlineTypes.offlineStoreNames;
  await database.withOfflineTransaction(
    [stores.assetManifest, stores.assets, stores.packages],
    "readwrite",
    async (transaction) => {
      const packageStore = transaction.objectStore(stores.packages);
      const manifestStore = transaction.objectStore(stores.assetManifest);
      const assetStore = transaction.objectStore(stores.assets);
      for (const packageType of ["piece", "concert"]) {
        await database.idbRequest(packageStore.put({
          membershipId: partition.membershipId,
          organizationId: partition.organizationId,
          packageKey: `${packageType}:${partition.userId}`,
          userId: partition.userId,
        }));
      }
      for (const assetType of ["score", "audio"]) {
        const localStorageKey = `${assetType}:${partition.userId}`;
        await database.idbRequest(assetStore.put({
          localStorageKey,
          marker: assetType,
        }));
        await database.idbRequest(manifestStore.put({
          assetType,
          localStorageKey,
          manifestKey: `${assetType}:${partition.organizationId}`,
          membershipId: partition.membershipId,
          organizationId: partition.organizationId,
          userId: partition.userId,
        }));
      }
    },
  );
}

async function offlineFootprint(partition, now) {
  const stores = offlineTypes.offlineStoreNames;
  const records = await database.withOfflineTransaction(
    [
      stores.assetManifest,
      stores.assets,
      stores.keys,
      stores.packages,
      stores.snapshots,
    ],
    "readonly",
    async (transaction) => ({
      assets: await database.idbRequest(
        transaction.objectStore(stores.assets).getAll(),
      ),
      manifests: await database.idbRequest(
        transaction.objectStore(stores.assetManifest).getAll(),
      ),
      keys: await database.idbRequest(
        transaction.objectStore(stores.keys).getAll(),
      ),
      packages: await database.idbRequest(
        transaction.objectStore(stores.packages).getAll(),
      ),
      snapshots: await database.idbRequest(
        transaction.objectStore(stores.snapshots).getAll(),
      ),
    }),
  );
  return {
    assets: records.assets.length,
    authorization: (
      await authorization.readOfflineAuthorization(partition, now)
    ).status,
    keys: records.keys.length,
    manifests: records.manifests.length,
    packages: records.packages.length,
    snapshots: records.snapshots.length,
  };
}

function emptyFootprint() {
  return {
    assets: 0,
    authorization: "missing",
    keys: 0,
    manifests: 0,
    packages: 0,
    snapshots: 0,
  };
}

async function runBoundaryActions(actions, storedUserId) {
  let cleanupCalls = 0;
  let reauthenticationCalls = 0;
  const reconciledUsers = [];
  for (const action of actions) {
    if (action.kind === "cleanup_private_storage") {
      cleanupCalls += 1;
      await database.clearOfflineDatabaseContents();
    } else if (action.kind === "require_reauthentication") {
      reauthenticationCalls += 1;
    } else {
      reconciledUsers.push(action.userId);
      if (sessionBoundary.requiresPrivateOfflineCleanup(
        storedUserId,
        action.userId,
      )) {
        cleanupCalls += 1;
        await database.clearOfflineDatabaseContents();
      }
    }
  }
  return { cleanupCalls, reauthenticationCalls, reconciledUsers };
}

function authSession(userId) {
  return { user: { id: userId } };
}

async function verify(partition, fetcher) {
  return verification.verifyOfflinePartition(partition, {
    fetcher,
    timeoutMs: 20,
  });
}

function envelope(partition, validatedAt) {
  const generatedAt = iso(validatedAt);
  return {
    authority: {
      expiresAt: iso(validatedAt + pwa.OFFLINE_AUTH_GRACE_DAYS * day),
      validatedAt: generatedAt,
    },
    data: {
      calendarItems: [],
      generatedAt,
      pieces: [{
        composer: null,
        ensembleIds: ["40000000-0000-4000-8000-000000000001"],
        id: "50000000-0000-4000-8000-000000000001",
        status: "ready",
        tags: [],
        title: "Offline Piece",
      }],
      practiceAssignments: [],
      recentRehearsals: [],
      upcomingRehearsals: [],
    },
    generatedAt,
    organizationId: partition.organizationId,
    partition: {
      membershipId: partition.membershipId,
      userId: partition.userId,
    },
    schemaVersion: 7,
  };
}

function part(userId, organizationId, membershipId) {
  return { membershipId, organizationId, userId };
}

function iso(value) {
  return new Date(value).toISOString();
}

function source(file) {
  return readFile(file, "utf8");
}

async function importBundled(entryPoint, fresh = false) {
  const result = await build({
    absWorkingDir: process.cwd(),
    bundle: true,
    entryPoints: [entryPoint],
    format: "esm",
    platform: "node",
    target: "node22",
    write: false,
  });
  const suffix = fresh ? `#restart-${++importSequence}` : "";
  return import(
    `data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}${suffix}`
  );
}
