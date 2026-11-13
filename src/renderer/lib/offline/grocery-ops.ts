import type { QueryClient } from "@tanstack/react-query";
import { deriveGroceryList, removeGroceryListFromCollection, upsertGroceryList, type GroceryItem, type GroceryList } from "@/lib/grocery";

export type ListPatch = Partial<Pick<GroceryList, "name" | "date" | "favourite">>;
export type ItemPatch = Partial<Pick<GroceryItem, "name" | "qty" | "unit" | "category" | "notes" | "meal" | "checked">>;
type Operation =
  | { type: "list.create"; listId: string; name: string; date: string | null }
  | { type: "list.update"; listId: string; patch: ListPatch }
  | { type: "list.delete"; listId: string }
  | { type: "item.create"; listId: string; itemId: string; fields: ItemPatch & { name: string } }
  | { type: "item.update"; listId: string; itemId: string; patch: ItemPatch }
  | { type: "item.delete"; listId: string; itemId: string }
  | { type: "list.reorder"; listId: string; itemIds: string[] };
export type GroceryOperation = Operation;
export type GroceryQueueEntry = { opId: string; createdAt: string; op: Operation; label: string; attempts: number; sending: boolean };
type FlatEntry = Operation & Omit<GroceryQueueEntry, "op">;
const flatten = ({ op, ...entry }: GroceryQueueEntry): FlatEntry => ({ ...entry, ...op });
const nest = ({ opId, createdAt, label, attempts, sending, ...op }: FlatEntry): GroceryQueueEntry => ({ opId, createdAt, op, label, attempts, sending });

function coalesceFlat(queue: FlatEntry[], entry: FlatEntry): FlatEntry[] {
  const next = [...queue];
  // Retried and in-flight operations are immutable barriers. Other operations
  // on the same list are barriers whenever their effects may depend on order.
  const sameItem = (a: FlatEntry) => "itemId" in a && "itemId" in entry && a.listId === entry.listId && a.itemId === entry.itemId;
  let start = next.length;
  while (start > 0 && !next[start - 1].sending && next[start - 1].attempts === 0 && next[start - 1].type !== "list.reorder") start--;
  if (entry.type === "list.update" || entry.type === "item.update" || entry.type === "list.reorder") {
    for (let i = next.length - 1; i >= 0; i--) {
      const prior = next[i];
      if (prior.sending || prior.attempts !== 0) break;
      const op = entry;
      if (prior.listId !== op.listId) continue;
      if (op.type === "list.reorder" && prior.type === "list.reorder") {
        next[i] = { ...prior, itemIds: op.itemIds }; return next;
      }
      if (op.type === "list.update" && prior.type === "list.update") {
        next[i] = { ...prior, patch: { ...prior.patch, ...op.patch } }; return next;
      }
      if (op.type === "list.update" && prior.type === "list.create" && op.patch.favourite === undefined) {
        next[i] = { ...prior, ...op.patch }; return next;
      }
      if (op.type === "item.update" && sameItem(prior) && prior.type === "item.update") {
        next[i] = { ...prior, patch: { ...prior.patch, ...op.patch } }; return next;
      }
      if (op.type === "item.update" && sameItem(prior) && prior.type === "item.create") {
        next[i] = { ...prior, fields: { ...prior.fields, ...op.patch } }; return next;
      }
      // Different items' field updates are independent. List metadata updates
      // are independent of item field updates, but structural work is not.
      if (op.type === "item.update" && (prior.type === "item.update" || prior.type === "list.update") && !sameItem(prior)) continue;
      if (op.type === "list.update" && prior.type === "item.update") continue;
      if (op.type === "list.reorder" && (prior.type === "item.update" || prior.type === "list.update")) continue;
      break;
    }
  }
  if (entry.type === "item.delete") {
    let barrier = next.length;
    while (barrier > 0 && !next[barrier - 1].sending && next[barrier - 1].attempts === 0) barrier--;
    const created = next.slice(barrier).some((value) => value.type === "item.create" && sameItem(value));
    if (created) {
      return next.flatMap((value, index) => {
        if (index < barrier) return [value];
        if (sameItem(value)) return [];
        if (value.type === "list.reorder" && value.listId === entry.listId) return [{ ...value, itemIds: value.itemIds.filter((id) => id !== entry.itemId) }];
        return [value];
      });
    }
  }
  if (entry.type === "list.delete") {
    let barrier = next.length;
    while (barrier > 0 && !next[barrier - 1].sending && next[barrier - 1].attempts === 0) barrier--;
    if (next.slice(barrier).some((value) => value.type === "list.create" && value.listId === entry.listId)) {
      return next.filter((value, index) => index < barrier || value.listId !== entry.listId);
    }
  }
  if (entry.type === "list.delete" || entry.type === "item.delete") {
    const matches = (a: FlatEntry) => entry.type === "list.delete" ? a.listId === entry.listId : sameItem(a);
    const segment = next.slice(start);
    const create = segment.find((a) => matches(a) && (a.type === "list.create" || a.type === "item.create"));
    const retained = next.filter((a, i) => i < start || !matches(a));
    return create ? retained : [...retained, entry];
  }
  return [...next, entry];
}

function requestFlat(entry: FlatEntry): { method: string; path: string; body?: unknown } {
  const list = `/api/grocery-lists/${encodeURIComponent(entry.listId)}`;
  const item = "itemId" in entry ? `${list}/items/${encodeURIComponent(entry.itemId)}` : list;
  let path = item;
  let method = "PATCH";
  let body: unknown = "patch" in entry ? entry.patch : undefined;
  switch (entry.type) {
    case "list.create": path = "/api/grocery-lists"; method = "POST"; body = { id: entry.listId, name: entry.name, date: entry.date }; break;
    case "item.create": path = `${list}/items`; method = "POST"; body = { ...entry.fields, id: entry.itemId }; break;
    case "list.delete": case "item.delete": method = "DELETE"; break;
    case "list.reorder": path = `${list}/reorder`; method = "POST"; body = { itemIds: entry.itemIds }; break;
    case "item.update": if (entry.patch.checked !== undefined) body = { ...entry.patch, operationIdentity: `grocery-queue:${entry.opId}` }; break;
  }
  return { method, path, ...(body === undefined ? {} : { body }) };
}

function applyFlat(client: QueryClient, op: FlatEntry): void {
  const key = ["grocery-list", op.listId];
  const lists = client.getQueryData<GroceryList[]>(["grocery-lists"]);
  let list = client.getQueryData<GroceryList>(key) ?? lists?.find((value) => value.id === op.listId);
  if (op.type === "list.delete") {
    if (lists) client.setQueryData(["grocery-lists"], removeGroceryListFromCollection(lists, op.listId));
    client.removeQueries({ queryKey: key, exact: true });
    return;
  }
  if (op.type === "list.create") list = list ?? { id: op.listId, name: op.name, date: op.date, favourite: false, createdAt: op.createdAt, updatedAt: op.createdAt, items: [], checkedCount: 0, totalItems: 0, completionPercentage: 0 };
  if (!list) return;
  switch (op.type) {
    case "list.update": list = { ...list, ...op.patch }; break;
    case "item.create": if (!list.items.some((item) => item.id === op.itemId)) list = { ...list, items: [...list.items, { id: op.itemId, qty: null, unit: null, category: "Other", notes: null, meal: null, checked: false, sortOrder: Math.max(-1, ...list.items.map((item) => item.sortOrder)) + 1, ...op.fields }] }; break;
    case "item.update": list = { ...list, items: list.items.map((item) => item.id === op.itemId ? { ...item, ...op.patch } : item) }; break;
    case "item.delete": list = { ...list, items: list.items.filter((item) => item.id !== op.itemId) }; break;
    case "list.reorder": { const order = new Map(op.itemIds.map((id, index) => [id, index])); list = { ...list, items: [...list.items].sort ( (a, b) => (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity)).map((item, sortOrder) => ({ ...item, sortOrder })) }; break; }
  }
  list = deriveGroceryList(list, op.createdAt);
  client.setQueryData(key, list);
  if (lists) client.setQueryData(["grocery-lists"], upsertGroceryList(lists, list));
}

export function coalesceGroceryQueue(queue: GroceryQueueEntry[], entry: GroceryQueueEntry): GroceryQueueEntry[] {
  return coalesceFlat(queue.map(flatten), flatten(entry)).map(nest);
}
export function groceryRequest(entry: GroceryQueueEntry) { return requestFlat(flatten(entry)); }
export function applyGroceryOperation(client: QueryClient, entry: GroceryQueueEntry): void { applyFlat(client, flatten(entry)); }

export type GroceryOp = GroceryOperation;
export type QueuedGroceryOp = GroceryQueueEntry;
export const coalesce = coalesceGroceryQueue;
export const applyGroceryOpToCache = applyGroceryOperation;
export const toRequest = groceryRequest;

