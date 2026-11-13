// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setCachedConfigForTests } from "./config";
import {
  applyDataArchive,
  exportDataArchive,
  fetchJson,
  ingestRecipe,
  previewDataArchive,
  validateDataArchive,
} from "./api";
import { registerQueueDrainer, resetOfflineStoreForTests, setOfflineState, registerRecheck } from "./offline/offline-store";
import { ServerUnreachableError } from "./offline/errors";

const tokenRejectionMocks = vi.hoisted(() => ({
  purgeFails: false,
  purgeCalls: 0,
  staleReasons: [] as string[],
}));

vi.mock("./offline/purge", () => ({
  purgeOfflineData: async () => {
    tokenRejectionMocks.purgeCalls += 1;
    if (tokenRejectionMocks.purgeFails) throw new Error("cleanup failed");
  },
}));

vi.mock("./platform", () => ({
  getPlatform: () => ({ runtime: "browser" }),
  markBrowserConnectionStale: (reason: string) => {
    tokenRejectionMocks.staleReasons.push(reason);
  },
}));

describe("ingestRecipe SSE client", () => {
  beforeEach(() => {
    setCachedConfigForTests({
      mode: "remote",
      token: "test-token",
      url: "http://localhost:4173",
    });
  });

  it("processes a terminal result when EOF omits the final blank-line delimiter", async () => {
    const result = {
      duplicate: true as const,
      existing: {
        id: "recipe-1",
        title: "Macaroni Salad",
        description: null,
        servings: 4,
        prepTime: null,
        cookTime: null,
        difficulty: null,
        cuisine: null,
        instructions: ["Mix ingredients."],
        sourceUrl: "https://example.com/macaroni-salad/",
        sourceLabel: null,
        origin: "imported" as const,
        favourite: false,
        rating: null,
        cookNotes: null,
        lastMadeAt: null,
        tags: [],
        ingredients: [],
      },
    };
    const frame = `data: ${JSON.stringify({ type: "result", data: result })}`;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(frame));
        controller.close();
      },
    });

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(stream, {
          status: 200,
          headers: { "Content-Type": "text/event-stream" },
        })
      )
    );

    await expect(ingestRecipe("https://example.com/recipe")).resolves.toEqual(result);
  });

  it("accepts the legacy JSON envelope while an older server is still running", async () => {
    const result = {
      duplicate: false as const,
      recipe: {
        title: "Macaroni Salad",
        instructions: ["Mix ingredients."],
        ingredients: [],
        sourceUrl: "https://example.com/macaroni-salad/",
        sourceLabel: "example.com",
        origin: "imported" as const,
        linkedSubRecipes: [],
        tags: [],
      },
      flaggedIngredients: [],
    };

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ data: result }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      )
    );

    await expect(ingestRecipe("https://example.com/recipe")).resolves.toEqual(result);
  });
});

describe("data management archive API", () => {
  beforeEach(() => {
    setCachedConfigForTests({
      mode: "remote",
      token: "test-token",
      url: "http://localhost:4173",
    });
  });

  it("returns archive bytes with stable filename and content metadata", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(new Uint8Array([80, 75, 3, 4]), {
        status: 200,
        headers: {
          "Content-Type": "application/zip",
          "Content-Disposition":
            'attachment; filename="local-recipe-book-recipes-2026-08-19.lrb"',
          "Content-Length": "4",
        },
      })
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await exportDataArchive("recipes");

    expect(result.fileName).toBe(
      "local-recipe-book-recipes-2026-08-19.lrb"
    );
    expect(result.contentType).toBe("application/zip");
    expect(result.contentLength).toBe(4);
    expect(new Uint8Array(await result.blob.arrayBuffer())).toEqual(
      new Uint8Array([80, 75, 3, 4])
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:4173/api/data-management/export?scope=recipes&history=state",
      expect.objectContaining({
        cache: "no-store",
        headers: expect.objectContaining({ Authorization: "Bearer test-token" }),
      })
    );
  });

  it("encodes archive bytes for validation and preserves structured API errors", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: { valid: true } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: false,
            error: "Archive is invalid.",
            code: "DATA_ARCHIVE_VALIDATION_FAILED",
            details: [{ path: "manifest.json", message: "Invalid manifest" }],
          }),
          {
            status: 422,
            headers: { "Content-Type": "application/json" },
          }
        )
      );
    vi.stubGlobal("fetch", fetchMock);

    await expect(validateDataArchive(new Uint8Array([0, 255, 1]))).resolves.toEqual({
      valid: true,
    });
    const request = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(JSON.parse(String(request.body))).toEqual({ archive: "AP8B" });

    await expect(previewDataArchive(new Blob(["archive"]))).rejects.toMatchObject({
      status: 422,
      code: "DATA_ARCHIVE_VALIDATION_FAILED",
      data: expect.objectContaining({ ok: false }),
    });
  });

  it("sends explicit apply decisions and returns the import summary", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: {
            summary: {
              mode: "merge",
              imported: 1,
              skipped: 2,
              replaced: 0,
              unresolved: 0,
              conflicts: 1,
              assets: { imported: 0, skipped: 0, failed: 0 },
              preferencesRestored: false,
            },
          },
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      applyDataArchive(new Uint8Array([1, 2]), {
        mode: "merge",
        bulkDecision: "keep-local",
        decisions: [
          { conflictId: "recipe:recipe-1", decision: "import" },
        ],
      })
    ).resolves.toEqual(
      expect.objectContaining({
        summary: expect.objectContaining({ imported: 1 }),
      })
    );

    const request = JSON.parse(
      String((fetchMock.mock.calls[0]?.[1] as RequestInit).body)
    ) as Record<string, unknown>;
    expect(request).toEqual(
      expect.objectContaining({
        archive: "AQI=",
        mode: "merge",
        bulkDecision: "keep-local",
      })
    );
  });
});

describe("browser token rejection cleanup", () => {
  const originalLocation = window.location;
  let replace: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    tokenRejectionMocks.purgeFails = false;
    tokenRejectionMocks.purgeCalls = 0;
    tokenRejectionMocks.staleReasons = [];
    setCachedConfigForTests({ mode: "remote", token: "secret-browser-token", url: "http://localhost:4173" });
    setOfflineState({ tier: "none", reachability: "online" });
    replace = vi.fn();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...originalLocation, pathname: "/", replace },
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 401 })));
  });

  afterEach(() => {
    Object.defineProperty(window, "location", { configurable: true, value: originalLocation });
    setCachedConfigForTests(null);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("redirects with an unverified cleanup marker when purge fails and never exposes the token", async () => {
    tokenRejectionMocks.purgeFails = true;
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(fetchJson("/api/meals")).rejects.toMatchObject({ status: 401 });

    expect(tokenRejectionMocks.purgeCalls).toBe(1);
    expect(replace).toHaveBeenCalledWith("/connect?offlineCleanup=unverified");
    expect(replace.mock.calls.flat().join(" ")).not.toContain("secret-browser-token");
    expect(tokenRejectionMocks.staleReasons.join(" ")).not.toContain("secret-browser-token");
    expect(consoleError).toHaveBeenCalledOnce();
  });

  it("redirects to connect without a cleanup warning after purge succeeds", async () => {
    await expect(fetchJson("/api/meals")).rejects.toMatchObject({ status: 401 });

    expect(tokenRejectionMocks.purgeCalls).toBe(1);
    expect(replace).toHaveBeenCalledWith("/connect");
    expect(replace.mock.calls.flat().join(" ")).not.toContain("offlineCleanup=unverified");
  });
});

describe("offline API request guard", () => {
  beforeEach(() => {
    delete (window as Window & { api?: unknown }).api;
    setCachedConfigForTests({ mode: "remote", token: "test-token", url: "http://localhost:4173" });
    setOfflineState({ tier: "full", reachability: "offline" });
    vi.stubGlobal("fetch", vi.fn());
  });
  afterEach(() => {
    resetOfflineStoreForTests();
    vi.unstubAllGlobals();
  });

  it("blocks browser GET and POST before fetch", async () => {
    const fetchMock = vi.mocked(fetch);
    await expect(fetchJson("/api/meals")).rejects.toBeInstanceOf(ServerUnreachableError);
    await expect(fetchJson("/api/meals", { method: "POST" })).rejects.toBeInstanceOf(ServerUnreachableError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("blocks binary downloads and recipe ingest before fetch", async () => {
    await expect(exportDataArchive("recipes")).rejects.toBeInstanceOf(ServerUnreachableError);
    await expect(ingestRecipe("https://example.com/recipe")).rejects.toBeInstanceOf(ServerUnreachableError);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("keeps desktop requests unguarded", async () => {
    (window as Window & { api?: unknown }).api = {};
    setOfflineState({ tier: "none" });
    vi.mocked(fetch).mockResolvedValue(new Response("{}", { status: 200 }));
    await expect(fetchJson("/api/meals")).resolves.toEqual({});
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("requests a recheck and rethrows the same network error", async () => {
    setOfflineState({ reachability: "online" });
    vi.useFakeTimers();
    const recheck = vi.fn();
    registerRecheck(recheck);
    const networkError = new TypeError("failed");
    vi.mocked(fetch).mockRejectedValue(networkError);
    await expect(fetchJson("/api/meals")).rejects.toBe(networkError);
    await vi.advanceTimersByTimeAsync(1000);
    expect(recheck).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });

  it("waits for pending grocery changes and rejects if they remain", async () => {
    setOfflineState({ pendingCount: 1 });
    let finish!: () => void;
    registerQueueDrainer(() => new Promise<void>((resolve) => { finish = resolve; }));
    const request = fetchJson("/api/grocery-lists");
    await Promise.resolve();
    finish();
    await expect(request).rejects.toThrow("Pending grocery changes have not synced yet");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("does not drain for unrelated GET requests", async () => {
    setOfflineState({ pendingCount: 1 });
    const drainer = vi.fn();
    registerQueueDrainer(drainer);
    await expect(fetchJson("/api/meals")).rejects.toBeInstanceOf(ServerUnreachableError);
    expect(drainer).not.toHaveBeenCalled();
  });

  it("waits for an online grocery queue to drain before fetching", async () => {
    setOfflineState({ reachability: "online", pendingCount: 1 });
    let finish!: () => void;
    registerQueueDrainer(() => new Promise<void>((resolve) => { finish = resolve; }));
    vi.mocked(fetch).mockResolvedValue(new Response("{}", { status: 200 }));
    const request = fetchJson("/api/grocery-lists");
    await Promise.resolve();
    expect(fetch).not.toHaveBeenCalled();
    setOfflineState({ pendingCount: 0 });
    finish();
    await expect(request).resolves.toEqual({});
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("blocks an online grocery request when draining fails", async () => {
    setOfflineState({ reachability: "online", pendingCount: 1 });
    registerQueueDrainer(() => Promise.reject(new Error("drain failed")));
    await expect(fetchJson("/api/grocery-lists")).rejects.toThrow("Pending grocery changes have not synced yet");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("blocks when the queue clears but the server remains offline", async () => {
    setOfflineState({ pendingCount: 1 });
    registerQueueDrainer(() => setOfflineState({ pendingCount: 0 }));
    await expect(fetchJson("/api/grocery-lists")).rejects.toBeInstanceOf(ServerUnreachableError);
    expect(fetch).not.toHaveBeenCalled();
  });
  it("blocks grocery writes until the durable offline queue is ready", async () => {
    setOfflineState({ reachability: "online", queueReady: false });
    await expect(fetchJson("/api/grocery-lists/list", { method: "PATCH", body: "{}" })).rejects.toThrow("durable offline queue");
    expect(fetch).not.toHaveBeenCalled();
  });
});
