import { describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { ApiError } from "@/lib/api";
import { applyGroceryOperation, coalesceGroceryQueue, toRequest, type GroceryQueueEntry } from "./grocery-ops";
import { createGroceryOutbox } from "./grocery-outbox";
import { createMemoryOfflineStorage } from "./storage";
import { getOfflineState, resetOfflineStoreForTests } from "./offline-store";

const meta = { opId: "op", createdAt: "2026-01-01T00:00:00Z", label: "change", attempts: 0, sending: false };
const create: GroceryQueueEntry = { ...meta, op: { type: "item.create", listId: "list", itemId: "new", fields: { name: "Milk" } } };
const reorder: GroceryQueueEntry = { ...meta, op: { type: "list.reorder", listId: "list", itemIds: ["existing", "new"] } };
const remove: GroceryQueueEntry = { ...meta, op: { type: "item.delete", listId: "list", itemId: "new" } };

describe("grocery operations and durable replay", () => {
  it("removes a never-sent created item from queued reorders without crossing in-flight work", () => {
    expect(coalesceGroceryQueue([create, reorder], remove)).toEqual([{ ...reorder, op: { ...reorder.op, itemIds: ["existing"] } }]);
    expect(coalesceGroceryQueue([create, { ...reorder, attempts: 1 }], remove)).toEqual([create, { ...reorder, attempts: 1 }, remove]);
  });
  it("appends using the highest existing sort order", () => {
    const client = new QueryClient();
    client.setQueryData(["grocery-list", "list"], { id: "list", name: "List", date: null, favourite: false, createdAt: meta.createdAt, updatedAt: meta.createdAt, items: [{ id: "existing", name: "Eggs", qty: null, unit: null, category: "Other", notes: null, meal: null, checked: false, sortOrder: 9 }], checkedCount: 0, totalItems: 1, completionPercentage: 0 });
    applyGroceryOperation(client, create);
    expect(client.getQueryData<{ items: { sortOrder: number }[] }>(["grocery-list", "list"])?.items[1].sortOrder).toBe(10);
  });
  it("returns the request contract and stable checked identity", () => {
    const op: GroceryQueueEntry = { ...meta, op: { type: "item.update", listId: "list", itemId: "item", patch: { checked: true } } };
    expect(toRequest(op)).toEqual({ method: "PATCH", path: "/api/grocery-lists/list/items/item", body: { checked: true, operationIdentity: "grocery-queue:op" } });
  });
  it("reopens persisted optimistic work in a new outbox and query client", async () => {
    resetOfflineStoreForTests();
    const storage = createMemoryOfflineStorage();
    const first = createGroceryOutbox({ storage, scopeKey: "reopen", queryClient: new QueryClient(), isOnline: () => false });
    await first.submit({ type: "list.create", listId: "list", name: "List", date: null }, "list");
    await first.submit(create.op, "milk");
    await first.dispose();
    const client = new QueryClient(); client.setQueryData(["grocery-lists"], []);
    const second = createGroceryOutbox({ storage, scopeKey: "reopen", queryClient: client, isOnline: () => false });
    await second.load();
    expect(second.pendingCount()).toBe(2);
    expect(client.getQueryData<{ items: { name: string }[] }>(["grocery-list", "list"])?.items[0].name).toBe("Milk");
    expect(await second.flush()).toEqual({ drained: false });
    await second.dispose();
  });
  it("starts an online submission immediately and keeps checked identity across failed retries", async () => {
    resetOfflineStoreForTests();
    const execute = vi.fn().mockRejectedValueOnce(new ApiError("uncertain", 500)).mockResolvedValue({});
    const outbox = createGroceryOutbox({ storage: createMemoryOfflineStorage(), scopeKey: "retry", queryClient: new QueryClient(), execute, isOnline: () => true });
    await outbox.submit({ type: "item.update", listId: "list", itemId: "item", patch: { checked: true } }, "check");
    await vi.waitFor(() => expect(execute).toHaveBeenCalledTimes(1));
    expect(await outbox.flush()).toEqual({ drained: true });
    expect(execute).toHaveBeenCalledTimes(2);
    expect(JSON.parse(execute.mock.calls[0][1].body).operationIdentity).toBe(JSON.parse(execute.mock.calls[1][1].body).operationIdentity);
    await outbox.dispose();
  });
  it("keeps optimistic queries fresh on retained failure and reports server messages", async () => {
    resetOfflineStoreForTests();
    const client = new QueryClient(); client.setQueryData(["grocery-lists"], []);
    const execute = vi.fn().mockRejectedValueOnce(new ApiError("unavailable", 503)).mockRejectedValueOnce(new ApiError("Specific rejection", 400));
    const outbox = createGroceryOutbox({ storage: createMemoryOfflineStorage(), scopeKey: "errors", queryClient: client, execute, isOnline: () => true });
    await outbox.submit({ type: "list.create", listId: "list", name: "List", date: null }, "list");
    await vi.waitFor(() => expect(execute).toHaveBeenCalledTimes(1));
    expect(client.getQueryState(["grocery-lists"])?.isInvalidated).toBe(false);
    await outbox.flush();
    expect(getOfflineState().skipped[0].reason).toBe("was rejected by the server: Specific rejection");
    await outbox.dispose();
  });
});
