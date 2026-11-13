import { describe, expect, it, vi } from "vitest";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { ApiError } from "@/lib/api";
import { coalesce, toRequest, type GroceryOp, type QueuedGroceryOp } from "./grocery-ops";
import { createGroceryOutbox } from "./grocery-outbox";
import { createMemoryOfflineStorage } from "./storage";
import { getOfflineState, resetOfflineStoreForTests } from "./offline-store";
const meta = { opId: "op", createdAt: "2026-01-01T00:00:00Z", label: "change", attempts: 0, sending: false };
const q = (op: GroceryOp): QueuedGroceryOp => ({ op, ...meta });
const ops: GroceryOp[] = [
  { type: "list.create", listId: "a", name: "A", date: null },
  { type: "list.update", listId: "a", patch: { name: "B" } },
  { type: "list.delete", listId: "a" },
  { type: "item.create", listId: "a", itemId: "i", fields: { name: "I" } },
  { type: "item.update", listId: "a", itemId: "i", patch: { checked: true } },
  { type: "item.delete", listId: "a", itemId: "i" },
  { type: "list.reorder", listId: "a", itemIds: ["i"] },
];
describe("grocery operation contracts", () => {
  it.each(ops.map((op, index) => [op, ["POST", "PATCH", "DELETE", "POST", "PATCH", "DELETE", "POST"][index]] as const))("maps $type to %s", (op, method) => {
    const request = toRequest(q(op)); expect(request.method).toBe(method); expect(request.path).toContain("/api/grocery-lists");
  });
  it("merges item creates and updates, and drops related unsent work on deletion", () => {
    const created = q(ops[3]); const updated = q(ops[4]); const deleted = q(ops[5]);
    expect(coalesce([created], updated)).toEqual([{ ...created, op: { ...created.op, fields: { name: "I", checked: true } } }]);
    expect(coalesce([created, updated], deleted)).toEqual([]);
    expect(coalesce([updated], deleted)).toEqual([deleted]);
    expect(coalesce([updated], q({ type: "item.update", listId: "a", itemId: "i", patch: { name: "new" } }))).toEqual([q({ type: "item.update", listId: "a", itemId: "i", patch: { checked: true, name: "new" } })]);
    expect(coalesce([q(ops[1])], q(ops[2]))).toEqual([q(ops[2])]);
  });
  it("merges independent updates without crossing dependent work or retries", () => {
    const update = q(ops[4]); const other = q({ type: "item.update", listId: "a", itemId: "j", patch: { name: "other" } });
    expect(coalesce([update, other], update)).toHaveLength(2);
    expect(coalesce([q(ops[6]), other], q(ops[6]))).toHaveLength(2);
    expect(coalesce([update, q(ops[6])], update)).toHaveLength(3);
    expect(coalesce([q(ops[6]), q(ops[3])], q(ops[6]))).toHaveLength(3);
    expect(coalesce([{ ...update, sending: true }, other], update)).toHaveLength(3);
    expect(coalesce([{ ...update, attempts: 1 }], update)).toHaveLength(2);
  });
  it.each(ops.map((op) => [op] as const))("classifies 404 for $type", async (op) => {
    resetOfflineStoreForTests();
    const outbox = createGroceryOutbox({ storage: createMemoryOfflineStorage(), scopeKey: "scope", queryClient: new QueryClient(), execute: vi.fn().mockRejectedValue(new ApiError("missing", 404)), isOnline: () => true });
    await outbox.submit(op, "change"); await outbox.flush();
    expect(outbox.pendingCount()).toBe(0);
    expect(getOfflineState().skipped).toHaveLength(op.type.endsWith("delete") ? 0 : 1);
    await outbox.dispose();
  });
  it("skips repeated server failures after five attempts", async () => {
    resetOfflineStoreForTests();
    const execute = vi.fn().mockRejectedValue(new ApiError("server", 500));
    const outbox = createGroceryOutbox({ storage: createMemoryOfflineStorage(), scopeKey: "scope", queryClient: new QueryClient(), execute, isOnline: () => true });
    await outbox.submit(ops[1], "change"); for (let i = 0; i < 6; i++) await outbox.flush();
    expect(execute).toHaveBeenCalledTimes(5); expect(outbox.pendingCount()).toBe(0); expect(getOfflineState().skipped).toHaveLength(1); await outbox.dispose();
  });
  it("awaits a pending write before disposal and blocks queued work after clear", async () => {
    resetOfflineStoreForTests();
    const storage = createMemoryOfflineStorage(); const original = storage.set.bind(storage);
    let release!: () => void; let started!: () => void;
    const entered = new Promise<void>((resolve) => { started = resolve; });
    const gate = new Promise<void>((resolve) => { release = resolve; });
    storage.set = async (key, value) => { started(); await gate; await original(key, value); };
    const outbox = createGroceryOutbox({ storage, scopeKey: "scope", queryClient: new QueryClient(), isOnline: () => false });
    const first = outbox.submit(ops[1], "first"); await entered;
    const second = outbox.submit(ops[3], "second"); const cleared = outbox.clear();
    release(); await expect(first).rejects.toThrow(); await expect(second).rejects.toThrow(); await cleared; await outbox.dispose();
    expect(await storage.get("queue:scope")).toBeUndefined();
  });
  it("does not refresh active grocery queries until drain completes", async () => {
    resetOfflineStoreForTests();
    const client = new QueryClient(); const fetcher = vi.fn().mockResolvedValue([]);
    client.setQueryData(["grocery-lists"], []);
    const observer = new QueryObserver(client, { queryKey: ["grocery-lists"], queryFn: fetcher, staleTime: Infinity });
    const unsubscribe = observer.subscribe(() => {});
    let finish!: () => void; let started!: () => void;
    const entered = new Promise<void>((resolve) => { started = resolve; });
    const request = new Promise<void>((resolve) => { finish = resolve; });
    const outbox = createGroceryOutbox({ storage: createMemoryOfflineStorage(), scopeKey: "scope", queryClient: client, execute: () => { started(); return request; }, isOnline: () => true });
    await outbox.submit(ops[1], "change"); const flush = outbox.flush(); await entered;
    expect(fetcher).not.toHaveBeenCalled(); finish(); await flush;
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
    unsubscribe(); await outbox.dispose();
  });
  it("waits for a storage write before dispose resolves", async () => {
    resetOfflineStoreForTests();
    const storage = createMemoryOfflineStorage(); const original = storage.set.bind(storage);
    let release!: () => void; let started!: () => void;
    const entered = new Promise<void>((resolve) => { started = resolve; });
    const gate = new Promise<void>((resolve) => { release = resolve; });
    storage.set = async (key, value) => { started(); await gate; await original(key, value); };
    const outbox = createGroceryOutbox({ storage, scopeKey: "scope", queryClient: new QueryClient(), isOnline: () => false });
    const submission = outbox.submit(ops[1], "change"); await entered;
    let disposed = false; const disposing = outbox.dispose().then(() => { disposed = true; });
    await Promise.resolve(); expect(disposed).toBe(false); release();
    await expect(submission).rejects.toThrow(); await disposing;
    await storage.delete("queue:scope");
    expect(await storage.get("queue:scope")).toBeUndefined();
  });

});
