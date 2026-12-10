// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("@shared/config/public-base-url", () => ({ HTTPS_SETUP_ENABLED: true }));
import type { ServerConfig } from "@/lib/platform";
import { useOfflineRuntime } from "./use-offline-runtime";
import { computeScopeKey, MemoryOfflineStorage, setOfflineStorageForTests } from "./storage";
import * as storageModule from "./storage";
import * as offlineStoreModule from "./offline-store";
import { getOfflineState, initOfflineStore, requestConnectionRecheck, resetOfflineStoreForTests, setReachability } from "./offline-store";
import { saveSnapshot } from "./snapshot";
import * as warmerModule from "./snapshot-warmer";
import * as invalidationModule from "@/lib/query-invalidation";

const config: ServerConfig = { url: "http://example.test", token: "token", mode: "local" };
function Probe({ connection = "disconnected" as const, retry = () => {} }: { connection?: "connected" | "disconnected" | "connecting"; retry?: () => void }) {
  useOfflineRuntime(config, connection, retry);
  return null;
}
afterEach(() => {
  cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); resetOfflineStoreForTests(); setOfflineStorageForTests(null);
  for (const key of ["isSecureContext", "indexedDB"]) Reflect.deleteProperty(window, key);
  Reflect.deleteProperty(navigator, "serviceWorker"); Reflect.deleteProperty(navigator, "locks");
});

describe("mounted offline runtime", () => {
  it("does not activate offline effects or create storage for tier none", async () => {
    const storage = vi.spyOn(storageModule, "getOfflineStorage");
    const subscribe = vi.spyOn(offlineStoreModule, "subscribeOfflineState");
    const register = vi.spyOn(offlineStoreModule, "registerRecheck");
    const retry = vi.fn();
    initOfflineStore({ tier: "none", initialReachability: "offline" });
    const client = new QueryClient();
    const querySubscribe = vi.spyOn(client.getQueryCache(), "subscribe");
    render(<QueryClientProvider client={client}><Probe connection="connected" retry={retry} /></QueryClientProvider>);
    await act(async () => { await Promise.resolve(); requestConnectionRecheck(0); await new Promise((resolve) => setTimeout(resolve, 5)); });
    expect(getOfflineState().reachability).toBe("offline");
    expect(retry).not.toHaveBeenCalled();
    expect(storage).not.toHaveBeenCalled();
    expect(subscribe).not.toHaveBeenCalled();
    expect(register).not.toHaveBeenCalled();
    expect(querySubscribe).not.toHaveBeenCalled();
  });

  it("reflects browser write locks on the document root across offline state changes", async () => {
    initOfflineStore({ tier: "readonly", initialReachability: "offline" });
    const client = new QueryClient();
    const view = render(<QueryClientProvider client={client}><Probe /></QueryClientProvider>);
    expect(document.documentElement.dataset.offlineLocked).toBe("true");

    const disabledControls = ["button", "input", "select", "textarea"].map((tagName) => {
      const control = document.createElement(tagName);
      control.setAttribute("disabled", "");
      document.body.append(control);
      return control;
    });
    expect(Array.from(document.querySelectorAll(':root[data-offline-locked="true"] :is(button, input, select, textarea):disabled'))).toEqual(disabledControls);

    act(() => setReachability("online"));
    expect(document.documentElement.dataset.offlineLocked).toBeUndefined();
    act(() => setReachability("offline"));
    expect(document.documentElement.dataset.offlineLocked).toBe("true");
    act(() => initOfflineStore({ tier: "full", initialReachability: "offline" }));
    expect(document.documentElement.dataset.offlineLocked).toBe("true");
    act(() => initOfflineStore({ tier: "none", initialReachability: "offline" }));
    expect(document.documentElement.dataset.offlineLocked).toBeUndefined();
    act(() => initOfflineStore({ tier: "readonly", initialReachability: "offline" }));
    expect(document.documentElement.dataset.offlineLocked).toBe("true");

    view.unmount();
    expect(document.documentElement.dataset.offlineLocked).toBeUndefined();
    disabledControls.forEach((control) => control.remove());
  });

  it("leaves the document lock attribute untouched in Electron runtime", () => {
    Object.defineProperty(window, "api", { configurable: true, value: {} });
    document.documentElement.dataset.offlineLocked = "true";
    initOfflineStore({ tier: "readonly", initialReachability: "offline" });
    const view = render(<QueryClientProvider client={new QueryClient()}><Probe /></QueryClientProvider>);
    expect(document.documentElement.dataset.offlineLocked).toBe("true");
    view.unmount();
    expect(document.documentElement.dataset.offlineLocked).toBe("true");
    delete document.documentElement.dataset.offlineLocked;
    Reflect.deleteProperty(window, "api");
  });

  it("advances freshness only for a successful online snapshot query fetch", async () => {
    Object.defineProperty(window, "isSecureContext", { configurable: true, value: true });
    Object.defineProperty(window, "indexedDB", { configurable: true, value: {} });
    Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: {} });
    Object.defineProperty(navigator, "locks", { configurable: true, value: { request: async (_name: string, _options: unknown, callback: (lock: unknown) => Promise<void>) => callback({}) } });
    const storage = new MemoryOfflineStorage();
    setOfflineStorageForTests(storage);
    initOfflineStore({ tier: "full", initialReachability: "online" });
    const scope = await computeScopeKey(config.url, config.token);
    const client = new QueryClient();
    render(<QueryClientProvider client={client}><Probe connection="connected" /></QueryClientProvider>);
    await waitFor(() => expect(getOfflineState().snapshotReady).toBe(true));
    expect(getOfflineState().lastSyncedAt).toBeNull();
    client.setQueryData(["meal-types", "profiles"], [{ id: "manual" }]);
    client.setQueryData(["not-snapshot-data"], { id: "unrelated" });
    expect(getOfflineState().lastSyncedAt).toBeNull();
    await client.fetchQuery({ queryKey: ["not-snapshot-data"], queryFn: async () => ({ id: "fetched" }) });
    expect(getOfflineState().lastSyncedAt).toBeNull();
    await client.fetchQuery({ queryKey: ["meal-types"], queryFn: async () => ([{ id: "fresh" }]) });
    const syncedAt = getOfflineState().lastSyncedAt;
    expect(syncedAt).not.toBeNull();
    window.dispatchEvent(new Event("pagehide"));
    await waitFor(async () => expect((await storage.get<{ lastSyncedAt: number | null }>(`snapshot:${scope}`))?.lastSyncedAt).toBe(syncedAt));
  });

  it("tracks successful snapshot fetches in the browser readonly tier only while online", async () => {
    initOfflineStore({ tier: "readonly", initialReachability: "online" });
    const client = new QueryClient();
    const querySubscribe = vi.spyOn(client.getQueryCache(), "subscribe");
    render(<QueryClientProvider client={client}><Probe connection="connected" /></QueryClientProvider>);
    await waitFor(() => expect(querySubscribe).toHaveBeenCalled());

    client.setQueryData(["meal-types"], [{ id: "manual" }]);
    expect(getOfflineState().lastSyncedAt).toBeNull();
    await client.fetchQuery({ queryKey: ["not-snapshot-data"], queryFn: async () => ({ id: "unrelated" }) });
    expect(getOfflineState().lastSyncedAt).toBeNull();
    await expect(client.fetchQuery({ queryKey: ["meal-types"], queryFn: async () => { throw new Error("network failure"); }, retry: false })).rejects.toThrow("network failure");
    expect(getOfflineState().lastSyncedAt).toBeNull();

    setReachability("offline");
    await client.fetchQuery({ queryKey: ["meal-types"], queryFn: async () => ([{ id: "cached" }]), staleTime: 0 });
    expect(getOfflineState().lastSyncedAt).toBeNull();

    setReachability("online");
    await client.fetchQuery({ queryKey: ["meal-types"], queryFn: async () => ([{ id: "fresh" }]), staleTime: 0 });
    expect(getOfflineState().lastSyncedAt).not.toBeNull();
  });

  it("restores a saved query snapshot before publishing readiness", async () => {
    Object.defineProperty(window, "isSecureContext", { configurable: true, value: true });
    Object.defineProperty(window, "indexedDB", { configurable: true, value: {} });
    Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: {} });
    Object.defineProperty(navigator, "locks", { configurable: true, value: { request: async (_name: string, _options: unknown, callback: (lock: unknown) => Promise<void>) => callback({}) } });
    const storage = new MemoryOfflineStorage(); setOfflineStorageForTests(storage);
    initOfflineStore({ tier: "full", initialReachability: "offline" });
    const scope = await computeScopeKey(config.url, config.token);
    const client = new QueryClient();
    client.setQueryData(["meal-types", "profiles"], [{ id: "saved" }]);
    client.setQueryData(["grocery-lists"], []);
    await saveSnapshot(storage, scope, client, 123);
    await storage.set(`queue:${scope}`, [{
      opId: "queued-1", createdAt: new Date(0).toISOString(), label: "Pending list", attempts: 0, sending: false,
      op: { type: "list.create", listId: "temp-list-1", name: "Pending list", date: null },
    }]);
    client.clear();
    render(<QueryClientProvider client={client}><Probe /></QueryClientProvider>);
    await waitFor(() => expect(getOfflineState().snapshotReady).toBe(true));
    expect(getOfflineState().tier).toBe("full");
    expect(getOfflineState().ownership).toBe("owned");
    expect(client.getQueryData(["meal-types", "profiles"])).toEqual([{ id: "saved" }]);
    expect(client.getQueryData<{ id: string; name: string }[]>(["grocery-lists"])?.map(({ id, name }) => ({ id, name }))).toEqual([{ id: "temp-list-1", name: "Pending list" }]);
    expect(getOfflineState().queueReady).toBe(true);
  });

  it("finishes a restore that resolves after the restore timeout without overwriting newer data", async () => {
    vi.useFakeTimers();
    Object.defineProperty(window, "isSecureContext", { configurable: true, value: true });
    Object.defineProperty(window, "indexedDB", { configurable: true, value: {} });
    Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: {} });
    Object.defineProperty(navigator, "locks", { configurable: true, value: { request: async (_name: string, _options: unknown, callback: (lock: unknown) => Promise<void>) => callback({}) } });
    initOfflineStore({ tier: "full", initialReachability: "offline" });
    let resolveSnapshot!: (value: unknown) => void;
    const storage = new MemoryOfflineStorage();
    const scope = await computeScopeKey(config.url, config.token);
    const persistedClient = new QueryClient();
    persistedClient.setQueryData(["meal-types", "profiles"], [{ id: "late" }]);
    await saveSnapshot(storage, scope, persistedClient, null);
    const persistedSnapshot = await storage.get(`snapshot:${scope}`);
    const get = vi.spyOn(storage, "get").mockImplementation((key) => key.startsWith("snapshot:")
      ? new Promise((resolve) => { resolveSnapshot = resolve; })
      : Promise.resolve(undefined));
    setOfflineStorageForTests(storage);
    const client = new QueryClient();
    render(<QueryClientProvider client={client}><Probe connection="connecting" /></QueryClientProvider>);
    await vi.waitFor(() => expect(get).toHaveBeenCalled());
    await act(async () => { await vi.advanceTimersByTimeAsync(1600); });
    expect(getOfflineState().snapshotReady).toBe(true);
    expect(getOfflineState().queueReady).toBe(false);
    client.setQueryData(["meal-types", "profiles"], [{ id: "newer" }]);
    resolveSnapshot(persistedSnapshot);
    await act(async () => { await vi.advanceTimersByTimeAsync(50); });
    expect(client.getQueryData(["meal-types", "profiles"])).toEqual([{ id: "newer" }]);
    expect(getOfflineState().queueReady).toBe(true);
    expect(get).toHaveBeenCalled();
  });

  it("flushes, invalidates, then warms after reconnect", async () => {
    Object.defineProperty(window, "isSecureContext", { configurable: true, value: true });
    Object.defineProperty(window, "indexedDB", { configurable: true, value: {} });
    Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: {} });
    Object.defineProperty(navigator, "locks", { configurable: true, value: { request: async (_name: string, _options: unknown, callback: (lock: unknown) => Promise<void>) => callback({}) } });
    setOfflineStorageForTests(new MemoryOfflineStorage());
    initOfflineStore({ tier: "full", initialReachability: "offline" });
    const order: string[] = [];
    vi.spyOn(invalidationModule, "invalidateDataManagementQueries").mockImplementation(async () => { order.push("invalidate"); });
    vi.spyOn(warmerModule, "createSnapshotWarmer").mockReturnValue({ run: async () => { order.push("warm"); } });
    const client = new QueryClient();
    const view = render(<QueryClientProvider client={client}><Probe connection="disconnected" /></QueryClientProvider>);
    await waitFor(() => expect(getOfflineState().snapshotReady).toBe(true));
    view.rerender(<QueryClientProvider client={client}><Probe connection="connected" /></QueryClientProvider>);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 3100)); });
    expect(order).toEqual(["invalidate", "warm"]);
  });

  it("does not replay as a non-owner and replays after lock takeover", async () => {
    Object.defineProperty(window, "isSecureContext", { configurable: true, value: true });
    Object.defineProperty(window, "indexedDB", { configurable: true, value: {} });
    Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: {} });
    let takeOwnership!: (lock: unknown) => Promise<void>;
    Object.defineProperty(navigator, "locks", { configurable: true, value: { request: async (_name: string, options: { ifAvailable?: true }, callback: (lock: unknown | null) => Promise<void>) => {
      if (options.ifAvailable) return callback(null);
      takeOwnership = callback;
    } } });
    const storage = new MemoryOfflineStorage(); setOfflineStorageForTests(storage);
    initOfflineStore({ tier: "full", initialReachability: "online" });
    const scope = await computeScopeKey(config.url, config.token);
    await storage.set(`queue:${scope}`, [{
      opId: "queued-1", createdAt: new Date(0).toISOString(), label: "Pending list", attempts: 0, sending: false,
      op: { type: "list.create", listId: "temp-list-1", name: "Pending list", date: null },
    }]);
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    render(<QueryClientProvider client={new QueryClient()}><Probe connection="connected" /></QueryClientProvider>);
    await waitFor(() => expect(getOfflineState().ownership).toBe("other-tab"));
    await waitFor(() => expect(getOfflineState().queueReady).toBe(true));
    expect(fetchMock).not.toHaveBeenCalled();
    await act(async () => { void takeOwnership({}); await Promise.resolve(); });
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  });

  it("preserves navigator reachability while the server connection is connecting", async () => {
    initOfflineStore({ tier: "readonly", initialReachability: "offline" });
    render(<QueryClientProvider client={new QueryClient()}><Probe connection="connecting" /></QueryClientProvider>);
    await Promise.resolve();
    expect(getOfflineState().reachability).toBe("offline");
  });
});
