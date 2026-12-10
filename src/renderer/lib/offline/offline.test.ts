const feature = vi.hoisted(() => ({ enabled: true }));
vi.mock("@shared/config/public-base-url", () => ({ get HTTPS_SETUP_ENABLED() { return feature.enabled; } }));
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  detectOfflineTier,
  getOfflineState,
  registerQueueDrainer,
  registerRecheck,
  requestConnectionRecheck,
  resetOfflineStoreForTests,
  runAfterQueueDrain,
  setOfflineState,
  subscribeOfflineState,
  initOfflineStore,
  setSkippedChanges,
  dismissSkippedChanges,
  setReachability,
  isServerUnreachable,
  waitForQueueDrain,
} from "./offline-store";
import { selectOfflineLocks } from "./use-offline";
import {
  computeScopeKey,
  MemoryOfflineStorage,
  IndexedDbOfflineStorage,
} from "./storage";
import { isServerUnreachableError, ServerUnreachableError } from "./errors";

afterEach(() => {
  feature.enabled = true;
  resetOfflineStoreForTests();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("offline primitives", () => {
  it("defaults to inert and derives locks by tier and reachability", () => {
    expect(getOfflineState().tier).toBe("none");
    for (const tier of ["none", "readonly", "full"] as const) {
      setOfflineState({ tier, reachability: "offline" });
      expect(selectOfflineLocks(getOfflineState())).toEqual({
        writesLocked: tier !== "none",
        groceryWritesLocked: tier === "readonly",
        groceryQueueEnabled: tier === "full",
      });
    }
    setOfflineState({ reachability: "online" });
    expect(selectOfflineLocks(getOfflineState()).writesLocked).toBe(false);
  });
  it("detects browser capabilities and excludes Electron", () => {
    const capabilities = {
      runtime: "browser" as const,
      isSecureContext: true,
      hasIndexedDb: true,
      hasServiceWorker: true,
    };
    expect(detectOfflineTier({ ...capabilities, runtime: "electron" })).toBe(
      "none"
    );
    expect(detectOfflineTier({ ...capabilities, isSecureContext: false })).toBe(
      "readonly"
    );
    expect(detectOfflineTier(capabilities)).toBe("full");
    feature.enabled = false;
    expect(detectOfflineTier(capabilities)).toBe("readonly");
    feature.enabled = true;
    expect(detectOfflineTier({ ...capabilities, hasIndexedDb: false })).toBe(
      "readonly"
    );
    expect(
      detectOfflineTier({ ...capabilities, hasServiceWorker: false })
    ).toBe("readonly");
  });
  it("initializes state and appends and dismisses skipped changes", () => {
    expect(getOfflineState().snapshotReady).toBe(true);
    initOfflineStore({ tier: "full", initialReachability: "online" });
    setReachability("offline");
    expect(isServerUnreachable()).toBe(true);
    setSkippedChanges([{ label: "milk", reason: "removed" }]);
    setSkippedChanges([{ label: "eggs", reason: "missing" }]);
    expect(getOfflineState().skipped).toHaveLength(2);
    dismissSkippedChanges();
    expect(getOfflineState().skipped).toEqual([]);
  });
  it("does not publish when appending no skipped changes", () => {
    const listener = vi.fn();
    subscribeOfflineState(listener);
    const initial = getOfflineState();
    setSkippedChanges([]);
    dismissSkippedChanges();
    expect(getOfflineState()).toBe(initial);
    expect(listener).not.toHaveBeenCalled();
    setSkippedChanges([{ label: "milk", reason: "removed" }]);
    const withChange = getOfflineState();
    setSkippedChanges([]);
    expect(getOfflineState()).toBe(withChange);
    expect(listener).toHaveBeenCalledOnce();
  });
  it("isolates and freezes skipped changes in every published snapshot", () => {
    expect(Object.isFrozen(getOfflineState().skipped)).toBe(true);
    const listener = vi.fn();
    subscribeOfflineState(listener);
    const change = { label: "milk", reason: "removed" };
    const changes = [change];
    setOfflineState({ skipped: changes });
    const snapshot = getOfflineState();
    change.label = "eggs";
    changes.push({ label: "bread", reason: "missing" });
    expect(snapshot.skipped).toEqual([
      { label: "milk", reason: "removed" },
    ]);
    expect(Object.isFrozen(snapshot.skipped)).toBe(true);
    expect(Object.isFrozen(snapshot.skipped[0])).toBe(true);
    expect(Reflect.set(snapshot.skipped[0], "label", "changed")).toBe(
      false
    );
    expect(Reflect.set(snapshot.skipped, "0", change)).toBe(false);
    expect(listener).toHaveBeenCalledOnce();
    setSkippedChanges([{ label: "eggs", reason: "missing" }]);
    expect(snapshot.skipped).toEqual([
      { label: "milk", reason: "removed" },
    ]);
    dismissSkippedChanges();
    expect(Object.isFrozen(getOfflineState().skipped)).toBe(true);
    resetOfflineStoreForTests();
    expect(Object.isFrozen(getOfflineState().skipped)).toBe(true);
  });
  it("uses a deterministic scope key without Web Crypto", async () => {
    vi.stubGlobal("crypto", undefined);
    const key = await computeScopeKey("url", "secret");
    expect(key).toMatch(/^fallback-[0-9a-f]{16}$/);
    expect(await computeScopeKey("url", "secret")).toBe(key);
    expect(await computeScopeKey("url", "other")).not.toBe(key);
    expect(key).not.toContain("secret");
  });
  it("publishes immutable snapshots and debounces checks", async () => {
    vi.useFakeTimers();
    const listener = vi.fn(),
      check = vi.fn();
    subscribeOfflineState(listener);
    registerRecheck(check);
    requestConnectionRecheck();
    setOfflineState({ tier: "full" });
    const old = getOfflineState();
    setOfflineState({ pendingCount: 1 });
    expect(old.pendingCount).toBe(0);
    expect(listener).toHaveBeenCalledTimes(2);
    requestConnectionRecheck();
    requestConnectionRecheck();
    await vi.advanceTimersByTimeAsync(999);
    expect(check).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(check).toHaveBeenCalledTimes(1);
  });
  it("runs immediately without a queue and absorbs drainer failures", async () => {
    const callback = vi.fn();
    runAfterQueueDrain(callback);
    expect(callback).toHaveBeenCalledOnce();
    setOfflineState({ tier: "full", pendingCount: 1 });
    registerQueueDrainer(() => {
      throw new Error("failed");
    });
    await expect(waitForQueueDrain()).resolves.toBeUndefined();
  });
  it("unregisters rechecks and queue drainers with null", async () => {
    vi.useFakeTimers();
    setOfflineState({ tier: "full", pendingCount: 1 });
    const check = vi.fn();
    const drain = vi.fn();
    registerRecheck(check);
    requestConnectionRecheck();
    registerRecheck(null);
    await vi.advanceTimersByTimeAsync(1000);
    requestConnectionRecheck();
    await vi.advanceTimersByTimeAsync(1000);
    expect(check).not.toHaveBeenCalled();
    registerQueueDrainer(drain);
    registerQueueDrainer(null);
    await waitForQueueDrain();
    expect(drain).not.toHaveBeenCalled();
  });
  it("clones memory values and separates scopes", async () => {
    const store = new MemoryOfflineStorage();
    const value = { list: [1] };
    await store.set("one", value);
    value.list.push(2);
    const loaded = await store.get<typeof value>("one");
    loaded?.list.push(3);
    expect(await store.get("one")).toEqual({ list: [1] });
    expect(await computeScopeKey("url", "secret")).toBe(
      await computeScopeKey("url", "secret")
    );
    expect(await computeScopeKey("url", "secret")).not.toBe(
      await computeScopeKey("url", "other")
    );
    expect(await computeScopeKey("url", "secret")).not.toContain("secret");
    await store.delete("one");
    expect(await store.get("one")).toBeUndefined();
  });
  it("surfaces storage failures and identifies network errors", async () => {
    const factory = {
      open: () => {
        throw new Error("unavailable");
      },
    } as unknown as IDBFactory;
    const store = new IndexedDbOfflineStorage(factory);
    await expect(store.get("x")).rejects.toThrow("unavailable");
    expect(isServerUnreachableError(new ServerUnreachableError())).toBe(true);
    expect(isServerUnreachableError(new Error())).toBe(false);
  });
});
