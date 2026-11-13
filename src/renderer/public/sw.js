const precache = self.__LRB_PRECACHE__ || { buildId: "dev", urls: [] };
const cacheName = `lrb-precache-${precache.buildId}`;

async function removeUnusedPrecacheCaches() {
  const keys = await caches.keys();
  await Promise.all(
    keys
      .filter((key) => key.startsWith("lrb-precache-") && key !== cacheName)
      .map((key) => caches.delete(key))
  );
}

async function removeUnusedCachesWhenIdle() {
  const clients = await self.clients.matchAll({ includeUncontrolled: true });
  if (clients.length === 0) await removeUnusedPrecacheCaches();
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(cacheName);
      try {
        for (const url of precache.urls) {
          const response = await fetch(url, { cache: "no-store" });
          if (!response.ok) throw new Error(`Could not precache ${url}`);
          const contentType = response.headers.get("content-type") || "";
          if (url !== "/index.html" && contentType.includes("text/html")) {
            throw new Error(`Unexpected HTML response for ${url}`);
          }
          await cache.put(url, response);
        }
        await self.skipWaiting();
      } catch (error) {
        await caches.delete(cacheName);
        throw error;
      }
    })()
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      // Retain older build caches while open clients may still request their chunks.
      await removeUnusedCachesWhenIdle();
      await self.clients.claim();
    })()
  );
});

// Recheck on later worker events; old caches remain until no window clients can need them.
self.addEventListener("message", (event) => {
  event.waitUntil(removeUnusedCachesWhenIdle());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const requestUrl = new URL(request.url);
  if (requestUrl.origin !== self.location.origin || request.method !== "GET") return;
  if (
    requestUrl.pathname.startsWith("/api/") ||
    requestUrl.pathname === "/runtime-config.json" ||
    requestUrl.pathname === "/sw.js"
  ) return;

  event.respondWith(
    (async () => {
      const cache = await caches.open(cacheName);
      if (request.mode === "navigate") {
        const cachedPage = await cache.match("/index.html");
        if (cachedPage) return cachedPage;
        try {
          return await fetch(request);
        } catch {
          return new Response("Local Recipe Book is offline. Reconnect to the desktop app and refresh.", {
            headers: { "Content-Type": "text/plain; charset=utf-8" },
          });
        }
      }

      const cached = await cache.match(request);
      if (cached) return cached;
      const previousCaches = (await caches.keys()).filter(
        (key) => key.startsWith("lrb-precache-") && key !== cacheName
      );
      for (const previousCacheName of previousCaches) {
        const previousCache = await caches.open(previousCacheName);
        const previousResponse = await previousCache.match(request);
        if (previousResponse) return previousResponse;
      }
      return fetch(request);
    })()
  );
});
