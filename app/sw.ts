import type { PrecacheEntry, SerwistGlobalConfig } from "serwist";
import {
  CacheableResponsePlugin,
  CacheFirst,
  ExpirationPlugin,
  NetworkOnly,
  Serwist,
} from "serwist";
import {
  deleteLegacyOfflineDataCaches,
  deleteOfflinePartition,
  isExplicitlyNetworkOnlyRequest,
} from "@/lib/pwa-service-worker";
import { isCanonicalPwaUuid, offlineDataCacheName } from "@/lib/pwa";

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope;

const CACHE_PREFIX = "choirspace-pwa";
const CACHE_VERSION = "v1";
const STATIC_CACHE = `${CACHE_PREFIX}-${CACHE_VERSION}-static`;

function isAllowedStaticAsset(url: URL, request: Request) {
  if (url.origin !== self.location.origin) {
    return false;
  }

  if (url.pathname.startsWith("/_next/static/")) {
    return ["script", "style", "font", ""].includes(request.destination);
  }

  return (
    url.pathname === "/manifest.webmanifest" ||
    url.pathname === "/favicon.ico" ||
    url.pathname === "/brand/choirspace-logo.svg" ||
    url.pathname.startsWith("/icons/")
  );
}

const serwist = new Serwist({
  clientsClaim: true,
  fallbacks: {
    entries: [
      {
        matcher({ request }) {
          return request.destination === "document";
        },
        url: "/offline",
      },
    ],
  },
  navigationPreload: true,
  precacheEntries: self.__SW_MANIFEST,
  precacheOptions: {
    plugins: [{
      // Classic script loads use no-cors, where Serwist skips cache repair.
      // Only restore same-origin chunks with a build-time integrity digest.
      async cachedResponseWillBeUsed({ cachedResponse, cacheName, request, event }): Promise<Response | undefined> {
        if (cachedResponse || !(event instanceof FetchEvent)) return cachedResponse;
        const url = new URL(request.url);
        if (url.origin !== self.location.origin || !url.pathname.startsWith("/_next/static/chunks/")) return;
        const integrity = serwist.getIntegrityForPrecacheKey(url.href);
        if (!integrity) return;
        const response = await fetch(url, { integrity, mode: "same-origin" });
        if (response.ok) {
          try {
            await (await caches.open(cacheName)).put(request, response.clone());
          } catch {
            // Storage can be full. Still let the verified online player start.
          }
        }
        return response;
      },
    }],
  },
  runtimeCaching: [
    {
      handler: new NetworkOnly(),
      matcher({ request }) {
        return isExplicitlyNetworkOnlyRequest(
          request,
          self.location.origin,
        );
      },
    },
    {
      handler: new NetworkOnly(),
      matcher({ request }) {
        return request.mode === "navigate" || request.destination === "document";
      },
    },
    {
      handler: new CacheFirst({
        cacheName: STATIC_CACHE,
        plugins: [
          new CacheableResponsePlugin({
            statuses: [200],
          }),
          new ExpirationPlugin({
            maxAgeSeconds: 30 * 24 * 60 * 60,
            maxEntries: 96,
            purgeOnQuotaError: true,
          }),
        ],
      }),
      matcher({ request, url }) {
        return request.method === "GET" && isAllowedStaticAsset(url, request);
      },
    },
  ],
  skipWaiting: true,
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    Promise.all([
      deleteLegacyOfflineDataCaches(caches),
      caches.delete(offlineDataCacheName),
    ]).then(() => undefined),
  );
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "CHOIRSPACE_DELETE_PWA_PARTITION") {
    const organizationId = event.data.organizationId;
    const membershipId = event.data.membershipId;
    const userId = event.data.userId;
    if (
      isCanonicalPwaUuid(organizationId) &&
      isCanonicalPwaUuid(membershipId) &&
      isCanonicalPwaUuid(userId)
    ) {
      event.waitUntil(
        deleteOfflinePartition(
          caches,
          { membershipId, organizationId, userId },
          self.location.origin,
        ),
      );
    }
    return;
  }

  if (event.data?.type !== "CHOIRSPACE_CLEAR_PRIVATE_PWA_STATE") {
    return;
  }

  event.waitUntil(
    caches
      .keys()
      .then((cacheNames) =>
        Promise.all(
          cacheNames
            .filter((cacheName) =>
              cacheName === offlineDataCacheName ||
              cacheName === `${CACHE_PREFIX}-v2-offline-data` ||
              cacheName === `${CACHE_PREFIX}-v1-offline-data`
            )
            .map((cacheName) => caches.delete(cacheName)),
        ),
      ),
  );
});

serwist.addEventListeners();
