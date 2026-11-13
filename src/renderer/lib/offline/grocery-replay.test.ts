import { describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { ApiError } from "@/lib/api";
import { createMemoryOfflineStorage } from "./storage";
import { createGroceryOutbox } from "./grocery-outbox";
import type { GroceryOperation } from "./grocery-ops";
import { getOfflineState, resetOfflineStoreForTests } from "./offline-store";

describe("grocery outbox replay", () => {
  it("cascades a missing list and retains work for other lists", async () => {
    resetOfflineStoreForTests();
    const execute = vi.fn().mockRejectedValueOnce(new ApiError("missing", 404)).mockResolvedValue({});
    let online = false;
    const outbox = createGroceryOutbox({ storage: createMemoryOfflineStorage(), scopeKey: "scope", queryClient: new QueryClient(), execute, isOnline: () => online });
    await outbox.submit({ type: "list.update", listId: "a", patch: { name: "a" } }, "list a");
    await outbox.submit({ type: "item.create", listId: "a", itemId: "i", fields: { name: "item" } }, "item");
    await outbox.submit({ type: "list.update", listId: "b", patch: { name: "b" } }, "list b");
    online = true; await outbox.flush();
    expect(execute).toHaveBeenCalledTimes(2); expect(outbox.pendingCount()).toBe(0);
    expect(getOfflineState().skipped).toHaveLength(1);
    expect(getOfflineState().skipped[0].reason).toBe("was removed at home (2 changes not applied)"); outbox.dispose();
  });
  it.each([
    [{ type: "item.update", listId: "a", itemId: "i", patch: { name: "x" } }, 404, "was removed at home"],
    [{ type: "list.reorder", listId: "a", itemIds: ["i"] }, 404, "could not be applied because the list changed at home"],
    [{ type: "item.create", listId: "a", itemId: "i", fields: { name: "x" } }, 409, "could not be added (already exists in another list)"],
    [{ type: "item.update", listId: "a", itemId: "i", patch: { name: "x" } }, 400, "was rejected by the server: detail"],
  ] satisfies [GroceryOperation, number, string][])("reports the specific rejected operation", async (op, status, reason) => {
    resetOfflineStoreForTests();
    const outbox = createGroceryOutbox({ storage: createMemoryOfflineStorage(), scopeKey: "notice", queryClient: new QueryClient(), execute: vi.fn().mockRejectedValue(new ApiError("detail", status)), isOnline: () => true });
    await outbox.submit(op, "Milk"); await outbox.flush();
    expect(getOfflineState().skipped).toEqual([{ label: "Milk", reason }]);
    await outbox.dispose();
  });
  it("treats missing deletes as successful", async () => {
    resetOfflineStoreForTests();
    const outbox = createGroceryOutbox({ storage: createMemoryOfflineStorage(), scopeKey: "scope", queryClient: new QueryClient(), execute: vi.fn().mockRejectedValue(new ApiError("missing", 404)), isOnline: () => true });
    await outbox.submit({ type: "item.delete", listId: "a", itemId: "i" }, "delete"); await outbox.flush();
    expect(outbox.pendingCount()).toBe(0); expect(getOfflineState().skipped).toHaveLength(0); outbox.dispose();
  });
  it("keeps a submitted update behind an in-flight request", async () => {
    resetOfflineStoreForTests();
    let finish!: () => void;
    const request = new Promise<void>((resolve) => { finish = resolve; });
    const execute = vi.fn().mockReturnValueOnce(request).mockResolvedValue({});
    const outbox = createGroceryOutbox({ storage: createMemoryOfflineStorage(), scopeKey: "scope", queryClient: new QueryClient(), execute, isOnline: () => true });
    await outbox.submit({ type: "list.update", listId: "a", patch: { name: "first" } }, "first");
    const flush = outbox.flush();
    while (!execute.mock.calls.length) await new Promise((resolve) => setTimeout(resolve, 0));
    await outbox.submit({ type: "list.update", listId: "a", patch: { name: "second" } }, "second");
    expect(outbox.pendingCount()).toBe(2); finish(); await flush;
    expect(execute).toHaveBeenCalledTimes(2); outbox.dispose();
  });
  it("does not resurrect a cleared queue when an in-flight request completes", async () => {
    resetOfflineStoreForTests();
    let finish!: () => void;
    const request = new Promise<void>((resolve) => { finish = resolve; });
    const storage = createMemoryOfflineStorage();
    const execute = vi.fn().mockReturnValue(request);
    const outbox = createGroceryOutbox({ storage, scopeKey: "scope", queryClient: new QueryClient(), execute, isOnline: () => true });
    await outbox.submit({ type: "list.delete", listId: "a" }, "delete");
    const flush = outbox.flush();
    while (!execute.mock.calls.length) await new Promise((resolve) => setTimeout(resolve, 0));
    await outbox.clear(); finish(); await flush;
    expect(await storage.get("queue:scope")).toBeUndefined(); expect(outbox.pendingCount()).toBe(0); outbox.dispose();
  });
});

