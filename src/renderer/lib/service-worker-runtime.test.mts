import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

type WorkerEvent = {
  waitUntil?: (promise: Promise<unknown>) => void;
  request?: { url: string; method: string; mode: string };
  respondWith?: (promise: Promise<Response>) => void;
};

const workerSource = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");

function createWorker(fetchImpl: typeof fetch = fetch) {
  const listeners = new Map<string, (event: WorkerEvent) => void>();
  const entries = new Map<string, Response>();
  const cache = {
    match: vi.fn(async (key: string | Request) => entries.get(typeof key === "string" ? key : new URL(key.url).pathname) ?? null),
    put: vi.fn(async (key: string, response: Response) => { entries.set(key, response); }),
  };
  const cachesApi = {
    open: vi.fn(async () => cache),
    delete: vi.fn(async () => true),
    keys: vi.fn(async () => []),
  };
  const self = {
    __LRB_PRECACHE__: { buildId: "abc123", urls: ["/index.html", "/assets/app.js"] },
    location: { origin: "http://app.test" },
    addEventListener: (type: string, listener: (event: WorkerEvent) => void) => listeners.set(type, listener),
    skipWaiting: vi.fn(async () => {}),
    clients: { matchAll: vi.fn(async () => [{ id: "open" }]), claim: vi.fn(async () => {}) },
  };
  runInNewContext(workerSource, { self, caches: cachesApi, fetch: fetchImpl, URL, Response });
  return { listeners, cache, cachesApi, self, entries };
}

describe("service worker", () => {
  it("preloads every URL without HTTP cache and activates only after success", async () => {
    const fetchMock = vi.fn(async () => new Response("asset", { status: 200 }));
    const worker = createWorker(fetchMock as typeof fetch);
    let completion!: Promise<void>;
    worker.listeners.get("install")?.({ waitUntil: (promise: Promise<void>) => { completion = promise; } });
    await completion;

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenCalledWith("/index.html", { cache: "no-store" });
    expect(worker.self.skipWaiting).toHaveBeenCalledOnce();
  });

  it("rejects an HTML response for an asset and removes the incomplete cache", async () => {
    const worker = createWorker(async () => new Response("<html>fallback</html>", {
      status: 200,
      headers: { "content-type": "text/html" },
    }));
    let completion!: Promise<void>;
    worker.listeners.get("install")?.({ waitUntil: (promise: Promise<void>) => { completion = promise; } });

    await expect(completion).rejects.toThrow("Unexpected HTML response");
    expect(worker.cachesApi.delete).toHaveBeenCalledWith("lrb-precache-abc123");
    expect(worker.self.skipWaiting).not.toHaveBeenCalled();
  });

  it("serves the cached app shell for offline navigation and bypasses APIs", async () => {
    const fetchMock = vi.fn(async () => { throw new Error("offline"); });
    const worker = createWorker(fetchMock as typeof fetch);
    worker.entries.set("/index.html", new Response("cached app"));
    let responsePromise!: Promise<Response>;
    worker.listeners.get("fetch")?.({
      request: { url: "http://app.test/recipes", method: "GET", mode: "navigate" },
      respondWith: (promise: Promise<Response>) => { responsePromise = promise; },
    });
    expect(await (await responsePromise).text()).toBe("cached app");

    worker.listeners.get("fetch")?.({
      request: { url: "http://app.test/api/health", method: "GET", mode: "cors" },
      respondWith: vi.fn(),
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("keeps previous build assets available to already-open clients", async () => {
    const fetchMock = vi.fn(async () => new Response("network"));
    const worker = createWorker(fetchMock as typeof fetch);
    worker.entries.set("/assets/old-page.js", new Response("older build asset"));
    worker.cachesApi.keys = vi.fn(async () => ["lrb-precache-older", "lrb-precache-abc123"]);
    let responsePromise!: Promise<Response>;
    worker.listeners.get("fetch")?.({
      request: { url: "http://app.test/assets/old-page.js", method: "GET", mode: "cors" },
      respondWith: (promise) => { responsePromise = promise; },
    });

    expect(await (await responsePromise).text()).toBe("older build asset");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("removes stale build caches on activation when no clients remain", async () => {
    const worker = createWorker();
    worker.self.clients.matchAll = vi.fn(async () => []);
    worker.cachesApi.keys = vi.fn(async () => [
      "lrb-precache-older",
      "unrelated-cache",
      "lrb-precache-abc123",
    ]);
    let completion!: Promise<void>;
    worker.listeners.get("activate")?.({ waitUntil: (promise: Promise<void>) => { completion = promise; } });
    await completion;

    expect(worker.cachesApi.delete).toHaveBeenCalledExactlyOnceWith("lrb-precache-older");
    expect(worker.cachesApi.delete).not.toHaveBeenCalledWith("unrelated-cache");
    expect(worker.cachesApi.delete).not.toHaveBeenCalledWith("lrb-precache-abc123");
  });

  it("retains stale build caches on activation while clients may need old assets", async () => {
    const worker = createWorker();
    worker.cachesApi.keys = vi.fn(async () => ["lrb-precache-older", "lrb-precache-abc123"]);
    let completion!: Promise<void>;
    worker.listeners.get("activate")?.({ waitUntil: (promise: Promise<void>) => { completion = promise; } });
    await completion;

    expect(worker.cachesApi.delete).not.toHaveBeenCalled();
  });

  it("cleans stale caches on a later event once all window clients are gone", async () => {
    const worker = createWorker();
    worker.cachesApi.keys = vi.fn(async () => ["lrb-precache-older", "lrb-precache-abc123"]);
    worker.self.clients.matchAll = vi.fn(async () => []);
    let completion!: Promise<unknown>;

    worker.listeners.get("message")?.({ waitUntil: (promise) => { completion = promise; } });
    await completion;

    expect(worker.cachesApi.delete).toHaveBeenCalledExactlyOnceWith("lrb-precache-older");
    expect(worker.cachesApi.delete).not.toHaveBeenCalledWith("lrb-precache-abc123");
  });

  it("keeps stale caches when a later event still has window clients", async () => {
    const worker = createWorker();
    worker.cachesApi.keys = vi.fn(async () => ["lrb-precache-older", "lrb-precache-abc123"]);
    let completion!: Promise<unknown>;

    worker.listeners.get("message")?.({ waitUntil: (promise) => { completion = promise; } });
    await completion;

    expect(worker.cachesApi.delete).not.toHaveBeenCalled();
  });
});
