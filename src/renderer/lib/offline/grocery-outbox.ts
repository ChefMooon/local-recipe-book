import type { QueryClient } from "@tanstack/react-query";
import { ApiError, fetchJson } from "@/lib/api";
import { applyGroceryOperation, coalesceGroceryQueue, groceryRequest, type GroceryOperation, type GroceryQueueEntry } from "./grocery-ops";
import { isServerUnreachable, registerQueueDrainer, requestConnectionRecheck, setPendingCount, setReplaying, setSkippedChanges } from "./offline-store";
import type { OfflineStorage } from "./storage";

let replayOwner: symbol | null = null;

export function createGroceryOutbox({ storage, scopeKey, queryClient, execute = fetchJson, isOnline = () => !isServerUnreachable(), canSubmit = () => true }: {
  storage: OfflineStorage; scopeKey: string; queryClient: QueryClient;
  execute?: (path: string, init?: RequestInit) => Promise<unknown>; isOnline?: () => boolean;
  canSubmit?: () => boolean;
}) {
  const key = `queue:${scopeKey}`;
  let queue: GroceryQueueEntry[] = [];
  let disposed = false;
  let generation = 0;
  let serial: Promise<unknown> = Promise.resolve();
  let flight: Promise<{ drained: boolean }> | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let flushRequested = false;
  const owner = Symbol("grocery outbox");
  const stopReplaying = () => {
    if (replayOwner === owner) { replayOwner = null; setReplaying(false); }
  };
  const locked = <T>(work: () => Promise<T>): Promise<T> => {
    const result = serial.then(work, work);
    serial = result.catch(() => {});
    return result;
  };
  const save = (value: GroceryQueueEntry[]) => storage.set(key, value);
  const count = () => { if (!disposed) setPendingCount(queue.length); };
  const schedule = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    if (!disposed && queue.length && isOnline() && canSubmit()) timer = setTimeout(() => { timer = null; void flush().catch(() => {}); }, 30000);
  };
  const load = (canApply: () => boolean = () => true) => { const epoch = generation; return locked(async () => {
    if (disposed || epoch !== generation) return;
    const stored = await storage.get<GroceryQueueEntry[]>(key);
    if (disposed || epoch !== generation || !canApply()) return;
    const next: GroceryQueueEntry[] = (stored ?? []).map((entry) => ({ ...entry, sending: false }));
    if (stored?.some((entry) => entry.sending)) await save(next);
    if (disposed || epoch !== generation || !canApply()) return;
    queue = next;
    for (const entry of queue) applyGroceryOperation(queryClient, entry);
    count(); schedule();
  }); };
  const submit = (operation: GroceryOperation, label: string) => { const epoch = generation; return locked(async () => {
    if (disposed || epoch !== generation) throw new Error("Grocery outbox is disposed");
    if (!canSubmit()) throw new Error("Offline grocery editing is not ready in this tab");
    await Promise.all([queryClient.cancelQueries({ queryKey: ["grocery-lists"] }), queryClient.cancelQueries({ queryKey: ["grocery-list"] })]);
    if (disposed || epoch !== generation) throw new Error("Grocery outbox is disposed");
    const entry: GroceryQueueEntry = { op: operation, opId: crypto.randomUUID(), createdAt: new Date().toISOString(), label, attempts: 0, sending: false };
    const next = coalesceGroceryQueue(queue, entry);
    await save(next);
    if (disposed || epoch !== generation) throw new Error("Grocery outbox is disposed");
    queue = next;
    applyGroceryOperation(queryClient, entry);
    count(); schedule();
  }).then(() => { if (!disposed && epoch === generation && isOnline()) void flush().catch(() => {}); }); };
  const flush = (): Promise<{ drained: boolean }> => {
    if (disposed || !canSubmit()) return Promise.resolve({ drained: false });
    if (flight) { flushRequested = true; return flight; }
    flushRequested = false;
    let retainedFailure = false;
    const epoch = generation;
    flight = (async () => {
      if (!disposed) { replayOwner = owner; setReplaying(true); }
      try {
        while (!disposed && epoch === generation && isOnline() && canSubmit()) {
          const entry = await locked(async () => {
            if (disposed || epoch !== generation || !queue.length) return null;
            const next = queue.map((value, index) => index === 0 ? { ...value, sending: true, attempts: value.attempts + 1 } : value);
            await save(next);
            if (disposed || epoch !== generation) return null;
            queue = next;
            return next[0];
          });
          if (!entry) break;
          let error: unknown;
          try { const request = groceryRequest(entry); await execute(request.path, { method: request.method, ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }) }); } catch (caught) { error = caught; }
          let stop = false;
          await locked(async () => {
            if (disposed || epoch !== generation) return;
            const status = error instanceof ApiError ? error.status : undefined;
            let next = queue.slice(1);
            let reason: string | undefined;
            let noticeLabel = entry.label;
            if (error) {
              if (status !== undefined && status >= 500 && entry.attempts >= 5) {
                reason = "server error";
              } else if (status === undefined || status === 401 || status === 408 || status === 429 || status >= 500) {
                next = [{ ...entry, sending: false }, ...next]; stop = true;
                if (status !== 401) requestConnectionRecheck();
              } else if (status === 404 && (entry.op.type === "list.delete" || entry.op.type === "item.delete")) {
                // Already deleted.
              } else if (status === 404 && (entry.op.type === "list.create" || entry.op.type === "list.update" || entry.op.type === "item.create")) {
                const dropped = next.filter((value) => value.op.listId === entry.op.listId);
                next = next.filter((value) => value.op.listId !== entry.op.listId);
                const list = queryClient.getQueryData<{ name: string }>(["grocery-list", entry.op.listId]) ?? queryClient.getQueryData<{ id: string; name: string }[]>(["grocery-lists"])?.find((value) => value.id === entry.op.listId);
                const listLabel = list?.name ?? (entry.op.type === "list.create" ? entry.op.name : entry.label);
                reason = `was removed at home (${dropped.length + 1} changes not applied)`;
                noticeLabel = listLabel;
              } else if (status === 404 && entry.op.type === "item.update") reason = "was removed at home";
              else if (status === 404 && entry.op.type === "list.reorder") reason = "could not be applied because the list changed at home";
              else if (status === 409) reason = "could not be added (already exists in another list)";
              else reason = `was rejected by the server: ${error instanceof ApiError ? error.message : "Unknown error"}`;
            }
            await save(next);
            if (disposed || epoch !== generation) return;
            queue = next;
            count();
            if (reason) {
              setSkippedChanges([{ label: noticeLabel, reason }]);
            }
          });
          if (stop) { retainedFailure = true; break; }
        }
      } finally {
        stopReplaying();
        if (!disposed && epoch === generation) {
          schedule();
          // Mark stale without starting guarded GETs while the drainer is still active.
          if (queue.length === 0) await Promise.all([queryClient.invalidateQueries({ queryKey: ["grocery-lists"], refetchType: "none" }), queryClient.invalidateQueries({ queryKey: ["grocery-list"], refetchType: "none" })]);
        }
      }
      return { drained: !disposed && epoch === generation && queue.length === 0 };
    })().finally(() => {
      flight = null;
      if (flushRequested && (!retainedFailure || epoch !== generation) && !disposed && queue.length && isOnline()) void flush().catch(() => {});
      if (!disposed && epoch === generation && queue.length === 0) {
        setTimeout(() => {
          if (!disposed && epoch === generation && queue.length === 0) {
            void Promise.all([queryClient.refetchQueries({ queryKey: ["grocery-lists"], type: "active" }), queryClient.refetchQueries({ queryKey: ["grocery-list"], type: "active" })]);
          }
        }, 0);
      }
    });
    return flight;
  };
  const unregister = registerQueueDrainer(async () => { await flush(); });
  const clear = () => { generation++; stopReplaying(); return locked(async () => { await storage.delete(key); queue = []; count(); schedule(); }); };
  const dispose = async () => { disposed = true; generation++; stopReplaying(); if (timer) clearTimeout(timer); unregister(); await serial; };
  return { load, submit, flush, clear, dispose, pendingCount: () => queue.length };
}
export type GroceryOutbox = ReturnType<typeof createGroceryOutbox>;
let current: GroceryOutbox | null = null;
export const getGroceryOutbox = () => current;
export const setGroceryOutbox = (outbox: GroceryOutbox | null) => { current = outbox; };
