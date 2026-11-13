import { describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { ApiError } from "@/lib/api";
import { createMemoryOfflineStorage } from "./storage";
import { createGroceryOutbox } from "./grocery-outbox";
import { coalesceGroceryQueue, groceryRequest, type GroceryQueueEntry } from "./grocery-ops";
import { getOfflineState, resetOfflineStoreForTests } from "./offline-store";

const base = { opId: "one", createdAt: "2026-01-01T00:00:00.000Z", label: "change", attempts: 0, sending: false };
const create: GroceryQueueEntry = { ...base, op: { type: "list.create", listId: "list", name: "Groceries", date: null } };
const update: GroceryQueueEntry = { ...base, opId: "two", op: { type: "list.update", listId: "list", patch: { name: "New" } } };
const del: GroceryQueueEntry = { ...base, opId: "three", op: { type: "list.delete", listId: "list" } };

describe("grocery queue", () => {
  it("coalesces unsent updates and cancels an unsent create and delete", () => {
    const merged = coalesceGroceryQueue([create], update);
    expect(merged).toEqual([{ ...create, op: { ...create.op, name: "New" } }]);
    expect(coalesceGroceryQueue(merged, del)).toEqual([]);
    expect(coalesceGroceryQueue([{ ...create, sending: true }], del)).toHaveLength(2);
    expect(coalesceGroceryQueue([{ ...create, attempts: 1 }], del)).toHaveLength(2);
  });
  it("preserves reorder barriers and stable checked operation identity", () => {
    const reorder: GroceryQueueEntry = { ...base, op: { type: "list.reorder", listId: "list", itemIds: ["item"] } };
    expect(coalesceGroceryQueue([create, reorder], del)).toEqual([]);
    expect(coalesceGroceryQueue([{ ...create, sending: true }, reorder], del)).toHaveLength(3);
    expect(coalesceGroceryQueue([reorder], { ...reorder, opId: "new" })).toHaveLength(1);
    const request = groceryRequest({ ...base, op: { type: "item.update", listId: "list", itemId: "item", patch: { checked: true } } });
    expect((request.body as { operationIdentity: string }).operationIdentity).toBe("grocery-queue:one");
  });
  it("persists before optimistic application and replays idempotently", async () => {
    resetOfflineStoreForTests();
    const storage = createMemoryOfflineStorage();
    const client = new QueryClient(); client.setQueryData(["grocery-lists"], []);
    const outbox = createGroceryOutbox({ storage, scopeKey: "a", queryClient: client, isOnline: () => false });
    await outbox.submit(create.op, "create");
    expect(await storage.get("queue:a")).toEqual([{ opId: expect.any(String), createdAt: expect.any(String), op: { type: "list.create", listId: "list", name: "Groceries", date: null }, label: "create", attempts: 0, sending: false }]);
    await outbox.load(); await outbox.load();
    expect(client.getQueryData<unknown[]>(["grocery-lists"])).toHaveLength(1);
    expect(outbox.pendingCount()).toBe(1);
    outbox.dispose();
  });
  it.each([undefined, 408, 429, 500, 503, 401])("retains retryable failure %s", async (status) => {
    resetOfflineStoreForTests();
    const client = new QueryClient();
    const execute = vi.fn().mockRejectedValue(status ? new ApiError("failure", status) : new TypeError("network"));
    const outbox = createGroceryOutbox({ storage: createMemoryOfflineStorage(), scopeKey: "a", queryClient: client, execute, isOnline: () => true });
    await outbox.submit(create.op, "create"); await outbox.flush();
    expect(outbox.pendingCount()).toBe(1); expect(execute).toHaveBeenCalledTimes(1);
    outbox.dispose();
  });
  it.each([400, 404, 409])("removes rejected failure %s with notice", async (status) => {
    resetOfflineStoreForTests();
    const outbox = createGroceryOutbox({ storage: createMemoryOfflineStorage(), scopeKey: "a", queryClient: new QueryClient(), execute: vi.fn().mockRejectedValue(new ApiError("failure", status)), isOnline: () => true });
    await outbox.submit(update.op, "update"); await outbox.flush();
    expect(outbox.pendingCount()).toBe(0); expect(getOfflineState().skipped).toHaveLength(1);
    outbox.dispose();
  });
  it("skips an entry that keeps failing with 5xx after 5 attempts so the queue drains", async () => {
    resetOfflineStoreForTests();
    const execute = vi.fn().mockRejectedValue(new ApiError("down", 503));
    const outbox = createGroceryOutbox({ storage: createMemoryOfflineStorage(), scopeKey: "a", queryClient: new QueryClient(), execute, isOnline: () => true });
    await outbox.submit(create.op, "Groceries");
    for (let i = 0; i < 4; i++) { await outbox.flush(); expect(outbox.pendingCount()).toBe(1); }
    const result = await outbox.flush();
    expect(result.drained).toBe(true);
    expect(outbox.pendingCount()).toBe(0);
    expect(execute).toHaveBeenCalledTimes(5);
    expect(getOfflineState().skipped).toEqual([{ label: "Groceries", reason: "server error" }]);
    outbox.dispose();
  });
  it("does not apply an edit if persistence fails", async () => {
    resetOfflineStoreForTests();
    const storage = createMemoryOfflineStorage(); storage.set = vi.fn().mockRejectedValue(new Error("disk"));
    const client = new QueryClient(); client.setQueryData(["grocery-lists"], []);
    const outbox = createGroceryOutbox({ storage, scopeKey: "a", queryClient: client, isOnline: () => false });
    await expect(outbox.submit(create.op, "create")).rejects.toThrow("disk");
    expect(client.getQueryData(["grocery-lists"])).toEqual([]); expect(outbox.pendingCount()).toBe(0);
    outbox.dispose();
  });
  it("rejects writes when durable queue ownership is unavailable", async () => {
    resetOfflineStoreForTests();
    const storage = createMemoryOfflineStorage();
    const client = new QueryClient(); client.setQueryData(["grocery-lists"], []);
    const outbox = createGroceryOutbox({ storage, scopeKey: "scope", queryClient: client, canSubmit: () => false, isOnline: () => false });
    await expect(outbox.submit(create.op, "create")).rejects.toThrow("not ready");
    expect(await storage.get("queue:scope")).toBeUndefined();
    expect(client.getQueryData(["grocery-lists"])).toEqual([]);
    await outbox.dispose();
  });
  it.each(["clear", "dispose"] as const)("resets replay state on %s during an active request", async (action) => {
    resetOfflineStoreForTests();
    let release!: () => void;
    let started!: () => void;
    const entered = new Promise<void>((resolve) => { started = resolve; });
    const execute = vi.fn(() => { started(); return new Promise<void>((resolve) => { release = resolve; }); });
    const outbox = createGroceryOutbox({ storage: createMemoryOfflineStorage(), scopeKey: "old", queryClient: new QueryClient(), execute, isOnline: () => true });
    await outbox.submit(create.op, "create"); await entered;
    expect(getOfflineState().replaying).toBe(true);
    await outbox[action]();
    expect(getOfflineState().replaying).toBe(false);
    release(); await outbox.flush();
    expect(getOfflineState().replaying).toBe(false);
    await outbox.dispose();
  });
  it("does not let an old outbox clear a newer replay's state", async () => {
    resetOfflineStoreForTests();
    let releaseOld!: () => void; let releaseNew!: () => void;
    let startedOld!: () => void; let startedNew!: () => void;
    const oldStarted = new Promise<void>((resolve) => { startedOld = resolve; });
    const newStarted = new Promise<void>((resolve) => { startedNew = resolve; });
    const old = createGroceryOutbox({ storage: createMemoryOfflineStorage(), scopeKey: "old", queryClient: new QueryClient(), isOnline: () => true, execute: () => { startedOld(); return new Promise<void>((resolve) => { releaseOld = resolve; }); } });
    const newer = createGroceryOutbox({ storage: createMemoryOfflineStorage(), scopeKey: "new", queryClient: new QueryClient(), isOnline: () => true, execute: () => { startedNew(); return new Promise<void>((resolve) => { releaseNew = resolve; }); } });
    await old.submit(create.op, "old"); await oldStarted;
    await newer.submit(create.op, "new"); await newStarted;
    await old.dispose(); releaseOld(); await old.flush();
    expect(getOfflineState().replaying).toBe(true);
    releaseNew(); await newer.flush();
    expect(getOfflineState().replaying).toBe(false);
    await newer.dispose();
  });
  it("replays a new submission promptly after clearing an active request", async () => {
    resetOfflineStoreForTests();
    let release!: () => void; let started!: () => void;
    const entered = new Promise<void>((resolve) => { started = resolve; });
    const execute = vi.fn().mockImplementationOnce(() => { started(); return new Promise<void>((resolve) => { release = resolve; }); }).mockResolvedValue(undefined);
    const outbox = createGroceryOutbox({ storage: createMemoryOfflineStorage(), scopeKey: "scope", queryClient: new QueryClient(), execute, isOnline: () => true });
    await outbox.submit(create.op, "old"); await entered;
    await outbox.clear(); await outbox.submit(update.op, "new");
    expect(execute).toHaveBeenCalledTimes(1);
    release();
    await vi.waitFor(() => expect(execute).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(outbox.pendingCount()).toBe(0));
    await outbox.dispose();
  });
});
