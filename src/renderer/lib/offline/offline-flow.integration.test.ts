import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api";

import { createGroceryOutbox } from "./grocery-outbox";
import { getOfflineState, resetOfflineStoreForTests } from "./offline-store";
import { restoreSnapshot, saveSnapshot } from "./snapshot";
import { computeScopeKey, createMemoryOfflineStorage } from "./storage";

const seededList = {
  id: "list-1",
  name: "Weekly",
  date: null,
  favourite: false,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  items: [
    {
      id: "item-1",
      name: "Milk",
      qty: 1,
      unit: "l",
      category: "dairy",
      notes: "",
      meal: "",
      checked: false,
      sortOrder: 0,
    },
    {
      id: "item-2",
      name: "Eggs",
      qty: 12,
      unit: "",
      category: "dairy",
      notes: "",
      meal: "",
      checked: false,
      sortOrder: 1,
    },
  ],
};

function seededClient() {
  const client = new QueryClient();
  client.setQueryData(["grocery-lists"], [seededList]);
  client.setQueryData(["grocery-list", "list-1"], seededList);
  return client;
}

describe("offline flow", () => {
  beforeEach(() => resetOfflineStoreForTests());

  it("survives reopen, replays in order with one skipped item, and never invalidates early", async () => {
    const storage = createMemoryOfflineStorage();
    const scopeKey = await computeScopeKey("https://home.example", "token-a");
    const client = seededClient();
    await saveSnapshot(storage, scopeKey, client, 1000);

    const offlineOutbox = createGroceryOutbox({
      storage,
      scopeKey,
      queryClient: client,
      isOnline: () => false,
    });
    await offlineOutbox.submit(
      { type: "list.create", listId: "new-list", name: "Party", date: null },
      "Party"
    );
    await offlineOutbox.submit(
      {
        type: "item.create",
        listId: "new-list",
        itemId: "new-item",
        fields: { name: "Cake" },
      },
      "Cake"
    );
    await offlineOutbox.submit(
      {
        type: "item.update",
        listId: "list-1",
        itemId: "item-1",
        patch: { checked: true },
      },
      "Milk"
    );
    await offlineOutbox.submit(
      {
        type: "item.update",
        listId: "list-1",
        itemId: "item-2",
        patch: { name: "Free eggs" },
      },
      "Eggs"
    );
    await offlineOutbox.submit(
      { type: "item.delete", listId: "list-1", itemId: "item-2" },
      "Eggs"
    );
    offlineOutbox.dispose();

    // Reopen: fresh client, restore the snapshot, load the queue.
    const reopened = new QueryClient();
    const restored = await restoreSnapshot(storage, scopeKey, reopened);
    expect(restored.restored).toBe(true);
    expect(restored.lastSyncedAt).toBe(1000);

    const calls: string[] = [];
    const invalidate = vi.spyOn(reopened, "invalidateQueries");
    const execute = vi.fn(async (path: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? "GET"} ${path}`);
      expect(invalidate).not.toHaveBeenCalled();
      if (path.includes("/items/item-1")) throw new ApiError("gone", 404);
      return {};
    });
    const outbox = createGroceryOutbox({
      storage,
      scopeKey,
      queryClient: reopened,
      execute,
      isOnline: () => true,
    });
    await outbox.load();

    const lists =
      reopened.getQueryData<
        Array<{ id: string; items: Array<{ id: string; checked: boolean }> }>
      >(["grocery-lists"]) ?? [];
    expect(lists.some((list) => list.id === "new-list")).toBe(true);
    expect(
      lists
        .find((list) => list.id === "list-1")
        ?.items.find((i) => i.id === "item-1")?.checked
    ).toBe(true);
    expect(
      lists
        .find((list) => list.id === "list-1")
        ?.items.some((i) => i.id === "item-2")
    ).toBe(false);
    expect(outbox.pendingCount()).toBe(4);

    const result = await outbox.flush();
    expect(result.drained).toBe(true);
    expect(outbox.pendingCount()).toBe(0);
    expect(calls).toEqual([
      "POST /api/grocery-lists",
      "POST /api/grocery-lists/new-list/items",
      "PATCH /api/grocery-lists/list-1/items/item-1",
      "DELETE /api/grocery-lists/list-1/items/item-2",
    ]);
    expect(calls.every((call) => !call.startsWith("GET"))).toBe(true);
    expect(
      getOfflineState()
        .skipped.map((s) => s.label + s.reason)
        .join(" ")
    ).toContain("Milk");
    expect(invalidate).toHaveBeenCalled();
    expect(await storage.get(`queue:${scopeKey}`)).toEqual([]);
    outbox.dispose();
  });

  it("restores nothing under a different token", async () => {
    const storage = createMemoryOfflineStorage();
    const keyA = await computeScopeKey("https://home.example", "token-a");
    const keyB = await computeScopeKey("https://home.example", "token-b");
    await saveSnapshot(storage, keyA, seededClient(), 1);
    const other = new QueryClient();
    expect((await restoreSnapshot(storage, keyB, other)).restored).toBe(false);
    expect(other.getQueryData(["grocery-lists"])).toBeUndefined();
  });

  it("keeps storage intact after a network failure", async () => {
    const storage = createMemoryOfflineStorage();
    const scopeKey = await computeScopeKey("https://home.example", "token-a");
    const client = seededClient();
    await saveSnapshot(storage, scopeKey, client, 1);
    const execute = vi.fn().mockRejectedValue(new TypeError("network"));
    const outbox = createGroceryOutbox({
      storage,
      scopeKey,
      queryClient: client,
      execute,
      isOnline: () => true,
    });
    await outbox.submit(
      {
        type: "item.update",
        listId: "list-1",
        itemId: "item-1",
        patch: { checked: true },
      },
      "Milk"
    );
    await outbox.flush();
    expect(outbox.pendingCount()).toBe(1);
    expect(await storage.get(`snapshot:${scopeKey}`)).toBeDefined();
    expect(await storage.get(`queue:${scopeKey}`)).toHaveLength(1);
    outbox.dispose();
  });
});
