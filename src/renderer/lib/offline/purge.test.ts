// @vitest-environment jsdom
import { QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OFFLINE_PURGE_MARKER, purgeOfflineData, registerOfflinePurge } from "./purge";
import { createMemoryOfflineStorage, setOfflineStorageForTests } from "./storage";

afterEach(() => {
  registerOfflinePurge(null);
  setOfflineStorageForTests(null);
  Reflect.deleteProperty(window, "api");
  vi.restoreAllMocks();
});

describe("offline purge", () => {
  it("clears the query cache when lifecycle cleanup rejects", async () => {
    const client = new QueryClient();
    client.setQueryData(["recipes", "all"], [{ id: "private" }]);
    registerOfflinePurge(async () => { throw new Error("storage unavailable"); });

    await expect(purgeOfflineData(client)).rejects.toThrow("storage unavailable");
    expect(client.getQueryCache().getAll()).toHaveLength(0);
    await expect(purgeOfflineData(client)).rejects.toThrow("storage unavailable");
  });

  it("serializes concurrent purge callbacks", async () => {
    const order: number[] = [];
    let release!: () => void;
    registerOfflinePurge(async () => {
      const id = order.length + 1;
      order.push(id);
      if (id === 1) await new Promise<void>((resolve) => { release = resolve; });
    });
    const first = purgeOfflineData();
    const second = purgeOfflineData();
    await Promise.resolve();
    expect(order).toEqual([1]);
    release();
    await Promise.all([first, second]);
    expect(order).toEqual([1, 2]);
  });

  it("purges every stored scope and leaves no marker after verified cleanup", async () => {
    const storage = createMemoryOfflineStorage();
    setOfflineStorageForTests(storage);
    await storage.set("snapshot:old", [1]);
    await storage.set("queue:old", [2]);
    await storage.set("snapshot:current", [3]);
    await storage.set("unrecognized-record", { private: true });
    await purgeOfflineData();
    expect(await storage.keys()).toEqual([]);
  });

  it("keeps the marker and rejects when clearing cannot be verified", async () => {
    const storage = createMemoryOfflineStorage();
    await storage.set("snapshot:scope", [1]);
    storage.clearExcept = async () => {};
    setOfflineStorageForTests(storage);
    await expect(purgeOfflineData()).rejects.toThrow("could not be verified");
    expect(await storage.get(OFFLINE_PURGE_MARKER)).toBe(true);
  });

  it("does not touch offline storage in Electron", async () => {
    const storage = createMemoryOfflineStorage();
    setOfflineStorageForTests(storage);
    const set = vi.spyOn(storage, "set");
    const clearExcept = vi.spyOn(storage, "clearExcept");
    const keys = vi.spyOn(storage, "keys");
    Object.defineProperty(window, "api", { configurable: true, value: {} });
    const client = new QueryClient();
    client.setQueryData(["recipes", "all"], [{ id: "private" }]);

    await purgeOfflineData(client);

    expect(client.getQueryCache().getAll()).toHaveLength(0);
    expect(set).not.toHaveBeenCalled();
    expect(clearExcept).not.toHaveBeenCalled();
    expect(keys).not.toHaveBeenCalled();
    Reflect.deleteProperty(window, "api");
  });
});
