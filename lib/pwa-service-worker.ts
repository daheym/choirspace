import {
  buildOfflineDataUrl,
  isOfflineAuthorityFresh,
  isOfflineSnapshotEnvelope,
  legacyOfflineDataCacheNames,
  offlineDataCacheName,
  parseOfflineDataUrl,
  type OfflinePartition,
} from "@/lib/pwa";

const offlineSnapshotMaxEntries = 24;
const authorizationLossStatuses = new Set([401, 403, 404, 410]);
const privateContentExtensions =
  /\.(?:mp3|m4a|aac|ogg|wav|mp4|webm|pdf|musicxml|mxl|xml|zip|csv)$/i;

export type OfflineDataRuntime = Readonly<{
  cacheStorage: Pick<CacheStorage, "delete" | "keys" | "open">;
  fetcher: (request: Request) => Promise<Response>;
  now?: () => number;
  origin: string;
}>;

export function isCanonicalOfflineDataRequest(
  request: Request,
  origin: string,
) {
  return request.method === "GET" &&
    parseOfflineDataUrl(request.url, origin) !== null;
}

export function isExplicitlyNetworkOnlyRequest(
  request: Request,
  origin: string,
) {
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== origin) {
    return false;
  }

  return (
    url.pathname === "/admin" ||
    url.pathname.startsWith("/admin/") ||
    /^\/o\/[^/]+\/admin(?:\/|$)/u.test(url.pathname) ||
    url.pathname === "/api" ||
    url.pathname.startsWith("/api/") ||
    url.pathname === "/auth" ||
    url.pathname.startsWith("/auth/") ||
    url.pathname === "/login" ||
    url.pathname.startsWith("/login/") ||
    url.pathname === "/logout" ||
    url.pathname.startsWith("/logout/") ||
    url.pathname === "/register" ||
    url.pathname.startsWith("/register/") ||
    privateContentExtensions.test(url.pathname) ||
    [...url.searchParams.keys()].some((key) =>
      /^(?:token|signature|x-amz-|x-goog-)/iu.test(key)
    )
  );
}

export async function handleOfflineDataRequest(
  request: Request,
  runtime: OfflineDataRuntime,
) {
  const partition = request.method === "GET"
    ? parseOfflineDataUrl(request.url, runtime.origin)
    : null;
  if (!partition) {
    return offlineUnavailableResponse();
  }

  const cache = await runtime.cacheStorage.open(offlineDataCacheName);
  let networkResponse: Response;
  try {
    networkResponse = await runtime.fetcher(request);
  } catch {
    return validatedCachedResponse(cache, request, partition, runtime.now);
  }

  if (authorizationLossStatuses.has(networkResponse.status)) {
    await cache.delete(request);
    return networkResponse;
  }

  if (!networkResponse.ok) {
    if (networkResponse.status >= 500) {
      return validatedCachedResponse(cache, request, partition, runtime.now);
    }

    await cache.delete(request);
    return networkResponse;
  }

  const envelope = await validatedEnvelope(networkResponse, partition);
  if (!envelope || networkResponse.redirected) {
    await cache.delete(request);
    return offlineUnavailableResponse();
  }

  await cache.put(request, await cacheableResponseCopy(networkResponse));
  await deletePreviousMembershipEntries(cache, partition, runtime.origin);
  await pruneOfflineDataCache(cache, runtime.origin, runtime.now);
  return networkResponse;
}

export async function deleteOfflinePartition(
  cacheStorage: Pick<CacheStorage, "open">,
  partition: OfflinePartition,
  origin: string,
) {
  const cache = await cacheStorage.open(offlineDataCacheName);
  return cache.delete(new URL(buildOfflineDataUrl(partition), origin).toString());
}

export async function deleteLegacyOfflineDataCaches(
  cacheStorage: Pick<CacheStorage, "delete">,
) {
  await Promise.all(
    legacyOfflineDataCacheNames.map((cacheName) => cacheStorage.delete(cacheName)),
  );
}

async function cacheableResponseCopy(response: Response) {
  const headers = new Headers(response.headers);
  headers.delete("Vary");
  return new Response(await response.clone().blob(), {
    headers,
    status: response.status,
    statusText: response.statusText,
  });
}

async function validatedCachedResponse(
  cache: Pick<Cache, "delete" | "match">,
  request: Request,
  partition: OfflinePartition,
  now: (() => number) | undefined,
) {
  const cached = await cache.match(request);
  if (!cached) {
    return offlineUnavailableResponse();
  }

  const envelope = await validatedEnvelope(cached, partition);
  if (!envelope || !isOfflineAuthorityFresh(envelope, now?.())) {
    await cache.delete(request);
    return offlineUnavailableResponse();
  }

  return cached;
}

async function pruneOfflineDataCache(
  cache: Pick<Cache, "delete" | "keys" | "match">,
  origin: string,
  now: (() => number) | undefined,
) {
  const retained: Array<{ generatedAt: number; request: Request }> = [];
  for (const request of await cache.keys()) {
    const partition = parseOfflineDataUrl(request.url, origin);
    const response = partition ? await cache.match(request) : undefined;
    const envelope = response && partition
      ? await validatedEnvelope(response, partition)
      : null;
    if (!envelope || !isOfflineAuthorityFresh(envelope, now?.())) {
      await cache.delete(request);
      continue;
    }

    retained.push({
      generatedAt: Date.parse(envelope.generatedAt),
      request,
    });
  }

  retained.sort((a, b) => b.generatedAt - a.generatedAt);
  await Promise.all(
    retained
      .slice(offlineSnapshotMaxEntries)
      .map(({ request }) => cache.delete(request)),
  );
}

async function deletePreviousMembershipEntries(
  cache: Pick<Cache, "delete" | "keys">,
  current: OfflinePartition,
  origin: string,
) {
  await Promise.all(
    (await cache.keys()).map((request) => {
      const candidate = parseOfflineDataUrl(request.url, origin);
      return candidate &&
          candidate.userId === current.userId &&
          candidate.organizationId === current.organizationId &&
          candidate.membershipId !== current.membershipId
        ? cache.delete(request)
        : Promise.resolve(false);
    }),
  );
}

async function validatedEnvelope(
  response: Response,
  partition: OfflinePartition,
) {
  if (
    !response.ok ||
    response.redirected ||
    !response.headers.get("content-type")?.toLowerCase().includes("application/json")
  ) {
    return null;
  }

  try {
    const value: unknown = await response.clone().json();
    return isOfflineSnapshotEnvelope(value, partition) ? value : null;
  } catch {
    return null;
  }
}

function offlineUnavailableResponse() {
  return Response.json(
    { error: "offline_snapshot_unavailable" },
    {
      status: 503,
      headers: {
        "Cache-Control": "no-store",
        "X-Choirspace-PWA-Offline": "unavailable",
      },
    },
  );
}
