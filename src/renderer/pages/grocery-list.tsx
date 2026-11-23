import { fetchGroceryLists } from "@/lib/offline/snapshot-queries";
import { useMemo, useRef, useState } from "react";
import { ShoppingCart } from "@phosphor-icons/react";
import { useNavigate } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { fetchJson, isApiError } from "@/lib/api";
import { useToast } from "@/components/providers/toast-provider";
import { isServerConfigReady } from "@/lib/config";
import { useServerConfig } from "@/lib/use-server-config";
import {
  deriveGroceryList,
  isToday,
  isUpcoming,
  removeGroceryListFromCollection,
  sortGroceryLists,
  upsertGroceryList,
  updateGroceryListInCollection,
  type GroceryItem,
  type GroceryList,
  type QuickFilter,
} from "@/lib/grocery";

import styles from "@/components/grocery-list/grocery-list.module.css";
import { ListEditor } from "@/components/grocery-list/ListEditor";
import { ListsSidebar } from "@/components/grocery-list/ListsSidebar";
import { NewListModal } from "@/components/grocery-list/NewListModal";
import { QuickReference } from "@/components/grocery-list/QuickReference";
import { PageHeader } from "@/components/ui/PageHeader";
import { NeedsConnectionState } from "@/components/offline/NeedsConnectionState";

import { LIST_REFETCH_INTERVAL_MS } from "@/lib/query-intervals";
import { useOfflineLock } from "@/lib/offline/use-offline";
import { getOfflineState } from "@/lib/offline/offline-store";
import { getGroceryOutbox } from "@/lib/offline/grocery-outbox";
import type { GroceryOperation } from "@/lib/offline/grocery-ops";
import { createUuid } from "@/lib/uuid";

export default function GroceryListPage() {
  const config = useServerConfig();
  const apiReady = isServerConfigReady(config);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const listsQueryKey = ["grocery-lists"] as const;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeFilter, setActiveFilter] = useState<QuickFilter>("today");
  const [upcomingDays, setUpcomingDays] = useState(7);
  const [showNewModal, setShowNewModal] = useState(false);
  const { toast } = useToast();
  const offline = useOfflineLock();
  const offlineState = getOfflineState();
  const queuedWritesReady = offline.groceryQueueEnabled && offlineState.ownership === "owned" && offlineState.snapshotReady && offlineState.queueReady && !!getGroceryOutbox();
  const readOnly = offline.groceryWritesLocked || (offline.groceryQueueEnabled && !queuedWritesReady);
  const reportWriteError = (error: unknown) => toast({ title: "Could not save grocery change.", description: error instanceof Error ? error.message : "Please check your connection and try again.", variant: "error" });
  const submitQueued = async (op: GroceryOperation, label: string) => {
    if (!queuedWritesReady) { const error = new Error("Offline grocery changes are unavailable until this tab owns the ready offline queue."); reportWriteError(error); throw error; }
    const outbox = getGroceryOutbox();
    if (!outbox) { const error = new Error("Offline grocery queue is unavailable. No change was saved."); reportWriteError(error); throw error; }
    try { await outbox.submit(op, label); }
    catch (error) { reportWriteError(error); throw error; }
  };

  const listsQuery = useQuery({
    queryKey: ["grocery-lists"],
    enabled: apiReady,
    refetchInterval: offline.pendingCount > 0 ? false : LIST_REFETCH_INTERVAL_MS,
    queryFn: fetchGroceryLists,
  });

  const lists = useMemo(
    () => sortGroceryLists(listsQuery.data ?? []),
    [listsQuery.data]
  );
  const isInitialListLoad = !listsQuery.data && listsQuery.isLoading;
  const missingOfflineSnapshot = offline.offline && !listsQuery.data;

  const selectedList = useMemo(() => {
    if (selectedId) {
      const found = lists.find((list) => list.id === selectedId);
      if (found) {
        return found;
      }
    }

    return lists[0] ?? null;
  }, [lists, selectedId]);

  const filteredQuick = useMemo(() => {
    if (activeFilter === "today") {
      return sortGroceryLists(lists.filter((list) => isToday(list.date)));
    }
    if (activeFilter === "upcoming") {
      return sortGroceryLists(
        lists.filter((list) => isUpcoming(list.date, upcomingDays))
      );
    }
    if (activeFilter === "ongoing") {
      return sortGroceryLists(lists.filter((list) => list.date === null));
    }
    if (activeFilter === "fav") {
      return sortGroceryLists(lists.filter((list) => list.favourite));
    }
    if (activeFilter === "recent") {
      return sortGroceryLists(lists).slice(0, 5);
    }
    return sortGroceryLists(lists);
  }, [activeFilter, lists, upcomingDays]);

  const setListsCache = (
    updater: (current: GroceryList[]) => GroceryList[]
  ) => {
    queryClient.setQueryData<GroceryList[]>(listsQueryKey, (current) =>
      sortGroceryLists(updater(current ?? []))
    );
  };

  const setListCache = (
    listId: string,
    updater: (current: GroceryList) => GroceryList
  ) => {
    queryClient.setQueryData<GroceryList | undefined>(
      ["grocery-list", listId],
      (current) => (current ? deriveGroceryList(updater(current)) : current)
    );
  };

  const syncList = (nextList: GroceryList, previousId?: string) => {
    if (previousId && previousId !== nextList.id) {
      setListsCache((current) =>
        removeGroceryListFromCollection(current, previousId)
      );
      queryClient.removeQueries({
        queryKey: ["grocery-list", previousId],
        exact: true,
      });
    }

    setListsCache((current) => upsertGroceryList(current, nextList));
    queryClient.setQueryData(
      ["grocery-list", nextList.id],
      deriveGroceryList(nextList, nextList.updatedAt)
    );
  };

  const rollbackListSnapshots = (
    previousLists: GroceryList[] | undefined,
    previousList: GroceryList | undefined,
    listId: string,
    clearList = false
  ) => {
    queryClient.setQueryData(listsQueryKey, previousLists);
    if (clearList) {
      queryClient.removeQueries({
        queryKey: ["grocery-list", listId],
        exact: true,
      });
    } else {
      queryClient.setQueryData(["grocery-list", listId], previousList);
    }
  };

  const listMutationInFlightRef = useRef<Map<string, Promise<unknown>>>(new Map());
  const listMutationVersionRef = useRef<Map<string, number>>(new Map());

  const runSerializedListMutation = <T,>(
    listId: string,
    work: () => Promise<T>
  ): { version: number; promise: Promise<T> } => {
    const version = (listMutationVersionRef.current.get(listId) ?? 0) + 1;
    listMutationVersionRef.current.set(listId, version);
    const previous = listMutationInFlightRef.current.get(listId);
    const next = previous ? previous.then(work, work) : work();
    const tracked = next.finally(() => {
      if (listMutationInFlightRef.current.get(listId) === tracked) {
        listMutationInFlightRef.current.delete(listId);
      }
    });
    listMutationInFlightRef.current.set(listId, tracked);
    return { version, promise: next };
  };

  const isLatestListMutation = (listId: string, version: number) =>
    listMutationVersionRef.current.get(listId) === version;

  const patchList = async (id: string, payload: Partial<GroceryList>) => {
    if (offline.groceryQueueEnabled) { await submitQueued({ type: "list.update", listId: id, patch: payload }, `Update ${lists.find((list) => list.id === id)?.name ?? "grocery list"}`); return; }
    if (offline.groceryWritesLocked) throw new Error("Grocery editing is unavailable while offline in read-only mode.");
    const previousLists =
      queryClient.getQueryData<GroceryList[]>(listsQueryKey);
    const previousList = queryClient.getQueryData<GroceryList>([
      "grocery-list",
      id,
    ]);

    setListsCache((current) =>
      updateGroceryListInCollection(current, id, (list) => ({
        ...list,
        ...payload,
      }))
    );
    setListCache(id, (list) => ({ ...list, ...payload }));

    const { version, promise } = runSerializedListMutation(id, () =>
      fetchJson<{ data: GroceryList }>(`/api/grocery-lists/${id}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      })
    );

    try {
      const response = await promise;
      if (isLatestListMutation(id, version)) {
        syncList(response.data);
      }
    } catch (error) {
      if (isLatestListMutation(id, version)) {
        rollbackListSnapshots(previousLists, previousList, id);
      } else {
        void queryClient.invalidateQueries?.({ queryKey: listsQueryKey });
        void queryClient.invalidateQueries?.({ queryKey: ["grocery-list", id] });
      }
      throw error;
    }
  };

  const patchItem = async (
    listId: string,
    itemId: string,
    payload: Partial<GroceryItem>
  ) => {
    if (offline.groceryQueueEnabled) {
      const itemName = payload.name?.trim() || lists
        .find((list) => list.id === listId)?.items.find((item) => item.id === itemId)?.name.trim() || "grocery item";
      await submitQueued({ type: "item.update", listId, itemId, patch: payload }, `Update ${itemName}`);
      return;
    }
    if (offline.groceryWritesLocked) throw new Error("Grocery editing is unavailable while offline in read-only mode.");
    const previousLists =
      queryClient.getQueryData<GroceryList[]>(listsQueryKey);
    const previousList = queryClient.getQueryData<GroceryList>([
      "grocery-list",
      listId,
    ]);

    const applyItemUpdate = (list: GroceryList) => ({
      ...list,
      items: list.items.map((item) =>
        item.id === itemId ? { ...item, ...payload } : item
      ),
    });

    setListsCache((current) =>
      updateGroceryListInCollection(current, listId, applyItemUpdate)
    );
    setListCache(listId, applyItemUpdate);

    const { version, promise } = runSerializedListMutation(listId, () =>
      fetchJson<{ data: GroceryList }>(
        `/api/grocery-lists/${listId}/items/${itemId}`,
        {
          method: "PATCH",
          body: JSON.stringify(payload),
        }
      )
    );

    try {
      const response = await promise;
      if (isLatestListMutation(listId, version)) {
        syncList(response.data);
      }
    } catch (error) {
      if (isLatestListMutation(listId, version)) {
        rollbackListSnapshots(previousLists, previousList, listId);
      } else {
        void queryClient.invalidateQueries?.({ queryKey: listsQueryKey });
        void queryClient.invalidateQueries?.({ queryKey: ["grocery-list", listId] });
      }
      throw error;
    }
  };

  return (
    <>
      <PageHeader
        actions={
          <button
            className={styles.btnNewList}
            disabled={readOnly}
            onClick={() => setShowNewModal(true)}
            type="button"
          >
            + New List
          </button>
        }
        eyebrow="Grocery Lists"
        subtitle={
          isInitialListLoad
            ? "Loading grocery lists..."
            : `${lists.length} list${lists.length === 1 ? "" : "s"} · select one to edit`
        }
        title="Your Lists"
      />

      {readOnly ? <p className={styles.offlineWriteNotice} role="status">{offline.groceryWritesLocked ? "Grocery lists are read-only while offline." : "Grocery editing is paused until this tab can safely save offline changes."}</p> : null}

      {missingOfflineSnapshot ? <NeedsConnectionState variant="no-snapshot" /> : isInitialListLoad ? (
        <div className={styles.mainCols}>
          <div className={styles.editorPlaceholder}>
            <ShoppingCart aria-hidden="true" className={styles.editorPlaceholderIcon} size={40} />
            <p className={styles.editorPlaceholderText}>
              Loading grocery lists...
            </p>
          </div>
        </div>
      ) : (
        <>
          <QuickReference
            activeFilter={activeFilter}
            lists={filteredQuick}
            onChangeUpcomingDays={setUpcomingDays}
            onSelectFilter={setActiveFilter}
            onSelectList={setSelectedId}
            onToggleFav={(id, nextValue) =>
              void patchList(id, { favourite: nextValue }).catch(reportWriteError)
            }
            readOnly={readOnly}
            selectedId={selectedList?.id ?? null}
            upcomingDays={upcomingDays}
          />

          <div className={styles.mainCols}>
            <ListsSidebar
              lists={lists}
              onSelect={setSelectedId}
              onToggleFav={(id, nextValue) =>
                void patchList(id, { favourite: nextValue }).catch(reportWriteError)
              }
              readOnly={readOnly}
              selectedId={selectedList?.id ?? null}
            />

            {selectedList ? (
              <ListEditor
                list={selectedList}
                readOnly={readOnly}
                onCreateItem={async (listId, payload) => {
                  if (offline.groceryQueueEnabled) { const itemId = createUuid(); await submitQueued({ type: "item.create", listId, itemId, fields: { ...payload, category: "Produce", unit: "", qty: "", notes: "", meal: "", checked: false } }, `Add ${payload.name}`); return; }
                  if (offline.groceryWritesLocked) throw new Error("Grocery editing is unavailable while offline in read-only mode.");
                  const previousLists =
                    queryClient.getQueryData<GroceryList[]>(listsQueryKey);
                  const previousList = queryClient.getQueryData<GroceryList>([
                    "grocery-list",
                    listId,
                  ]);
                  const tempItem: GroceryItem = {
                    id: `temp-${Date.now()}`,
                    name: payload.name,
                    category: "Produce",
                    unit: "",
                    qty: "",
                    notes: "",
                    meal: "",
                    checked: false,
                    sortOrder: selectedList?.items.length ?? 0,
                  };
                  const applyCreate = (list: GroceryList) => ({
                    ...list,
                    items: [...list.items, tempItem],
                  });

                  setListsCache((current) =>
                    updateGroceryListInCollection(current, listId, applyCreate)
                  );
                  setListCache(listId, applyCreate);

                  const { version, promise } = runSerializedListMutation(listId, () =>
                    fetchJson<{ data: GroceryList }>(
                      `/api/grocery-lists/${listId}/items`,
                      {
                        method: "POST",
                        body: JSON.stringify({
                          ...payload,
                          category: "Produce",
                          unit: "",
                          qty: "",
                          notes: "",
                          meal: "",
                          checked: false,
                        }),
                      }
                    )
                  );

                  try {
                    const response = await promise;
                    if (isLatestListMutation(listId, version)) {
                      syncList(response.data);
                    }
                  } catch (error) {
                    if (isLatestListMutation(listId, version)) {
                      rollbackListSnapshots(previousLists, previousList, listId);
                    } else {
                      void queryClient.invalidateQueries?.({ queryKey: listsQueryKey });
                      void queryClient.invalidateQueries?.({ queryKey: ["grocery-list", listId] });
                    }
                    throw error;
                  }
                }}
                onDeleteItem={async (listId, itemId) => {
                  if (offline.groceryQueueEnabled) { await submitQueued({ type: "item.delete", listId, itemId }, `Remove ${selectedList.items.find((item) => item.id === itemId)?.name ?? "grocery item"}`); return; }
                  if (offline.groceryWritesLocked) throw new Error("Grocery editing is unavailable while offline in read-only mode.");
                  const previousLists =
                    queryClient.getQueryData<GroceryList[]>(listsQueryKey);
                  const previousList = queryClient.getQueryData<GroceryList>([
                    "grocery-list",
                    listId,
                  ]);
                  const applyDelete = (list: GroceryList) => ({
                    ...list,
                    items: list.items.filter((item) => item.id !== itemId),
                  });

                  setListsCache((current) =>
                    updateGroceryListInCollection(current, listId, applyDelete)
                  );
                  setListCache(listId, applyDelete);

                  const { version, promise } = runSerializedListMutation(listId, () =>
                    fetchJson<{ data: GroceryList }>(
                      `/api/grocery-lists/${listId}/items/${itemId}`,
                      {
                        method: "DELETE",
                      }
                    )
                  );

                  try {
                    const response = await promise;
                    if (isLatestListMutation(listId, version)) {
                      syncList(response.data);
                    }
                  } catch (error) {
                    if (isLatestListMutation(listId, version)) {
                      rollbackListSnapshots(previousLists, previousList, listId);
                    } else {
                      void queryClient.invalidateQueries?.({ queryKey: listsQueryKey });
                      void queryClient.invalidateQueries?.({ queryKey: ["grocery-list", listId] });
                    }
                    throw error;
                  }
                }}
                onDeleteList={async (id) => {
                  if (offline.groceryQueueEnabled) { await submitQueued({ type: "list.delete", listId: id }, `Delete ${selectedList.name}`); const remaining = lists.filter((list) => list.id !== id); setSelectedId(remaining[0]?.id ?? null); return; }
                  if (offline.groceryWritesLocked) throw new Error("Grocery editing is unavailable while offline in read-only mode.");
                  const previousLists =
                    queryClient.getQueryData<GroceryList[]>(listsQueryKey);
                  const previousList = queryClient.getQueryData<GroceryList>([
                    "grocery-list",
                    id,
                  ]);
                  const remaining = removeGroceryListFromCollection(
                    previousLists ?? [],
                    id
                  );

                  setListsCache((current) =>
                    removeGroceryListFromCollection(current, id)
                  );
                  queryClient.removeQueries({
                    queryKey: ["grocery-list", id],
                    exact: true,
                  });
                  if (selectedList?.id === id) {
                    setSelectedId(remaining[0]?.id ?? null);
                  }

                  try {
                    await fetchJson<{ data: { id: string } }>(
                      `/api/grocery-lists/${id}`,
                      {
                        method: "DELETE",
                      }
                    );
                  } catch (error) {
                    rollbackListSnapshots(previousLists, previousList, id);
                    throw error;
                  }
                }}
                onReorder={async (listId, itemIds) => {
                  if (offline.groceryQueueEnabled) { await submitQueued({ type: "list.reorder", listId, itemIds }, `Reorder ${selectedList.name}`); return; }
                  if (offline.groceryWritesLocked) throw new Error("Grocery editing is unavailable while offline in read-only mode.");
                  const previousLists =
                    queryClient.getQueryData<GroceryList[]>(listsQueryKey);
                  const previousList = queryClient.getQueryData<GroceryList>([
                    "grocery-list",
                    listId,
                  ]);
                  const applyReorder = (list: GroceryList) => ({
                    ...list,
                    items: itemIds
                      .map((itemId, index) => {
                        const item = list.items.find(
                          (entry) => entry.id === itemId
                        );
                        return item ? { ...item, sortOrder: index } : null;
                      })
                      .filter((item): item is GroceryItem => item !== null),
                  });

                  setListsCache((current) =>
                    updateGroceryListInCollection(current, listId, applyReorder)
                  );
                  setListCache(listId, applyReorder);

                  const { version, promise } = runSerializedListMutation(listId, () =>
                    fetchJson<{ data: GroceryList }>(
                      `/api/grocery-lists/${listId}/reorder`,
                      {
                        method: "POST",
                        body: JSON.stringify({ itemIds }),
                      }
                    )
                  );

                  try {
                    const response = await promise;
                    if (isLatestListMutation(listId, version)) {
                      syncList(response.data);
                    }
                  } catch (error) {
                    if (isLatestListMutation(listId, version)) {
                      rollbackListSnapshots(previousLists, previousList, listId);
                    } else {
                      void queryClient.invalidateQueries?.({ queryKey: listsQueryKey });
                      void queryClient.invalidateQueries?.({ queryKey: ["grocery-list", listId] });
                    }
                    throw error;
                  }
                }}
                onShop={() => {
                  navigate(`/grocery-list/shop/${selectedList.id}`);
                }}
                onUpdateItem={async (...args) => {
                  if (!offline.groceryQueueEnabled) { await patchItem(...args); return; }
                  try { await patchItem(...args); } catch { /* submitQueued already reported the error. */ }
                }}
                onUpdateList={async (id, updates) => {
                  if (!offline.groceryQueueEnabled) { await patchList(id, updates); return; }
                  try { await patchList(id, updates); } catch { /* submitQueued already reported the error. */ }
                }}
              />
            ) : (
              <div className={styles.editorPlaceholder}>
                <ShoppingCart aria-hidden="true" className={styles.editorPlaceholderIcon} size={40} />
                <p className={styles.editorPlaceholderText}>
                  Select a list to start editing.
                </p>
              </div>
            )}
          </div>
        </>
      )}

      {showNewModal ? (
        <NewListModal
          onClose={() => setShowNewModal(false)}
          onCreate={async ({ name, date }) => {
            if (offline.groceryQueueEnabled) { const listId = createUuid(); const normalizedDate = date ? new Date(`${date}T12:00:00`).toISOString() : null; await submitQueued({ type: "list.create", listId, name, date: normalizedDate }, `Create ${name}`); setSelectedId(listId); setShowNewModal(false); return; }
            if (offline.groceryWritesLocked) throw new Error("Grocery editing is unavailable while offline in read-only mode.");
            const previousLists =
              queryClient.getQueryData<GroceryList[]>(listsQueryKey);
            const tempId = `temp-list-${Date.now()}`;
            const optimisticList = deriveGroceryList({
              id: tempId,
              name,
              date: date
                ? new Date(`${date}T12:00:00`).toISOString()
                : null,
              favourite: false,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
              checkedCount: 0,
              totalItems: 0,
              completionPercentage: 0,
              items: [],
            });

            setListsCache((current) => [...current, optimisticList]);
            queryClient.setQueryData(["grocery-list", tempId], optimisticList);
            setSelectedId(tempId);
            setShowNewModal(false);

            try {
              const response = await fetchJson<{ data: GroceryList }>(
                "/api/grocery-lists",
                {
                  method: "POST",
                  body: JSON.stringify({
                    name,
                    date: date
                      ? new Date(`${date}T12:00:00`).toISOString()
                      : null,
                  }),
                }
              );
              syncList(response.data, tempId);
              setSelectedId(response.data.id);
            } catch (error) {
              queryClient.setQueryData(listsQueryKey, previousLists);
              queryClient.removeQueries({
                queryKey: ["grocery-list", tempId],
                exact: true,
              });
              setSelectedId(previousLists?.[0]?.id ?? null);

              const description = isApiError<{ error?: string }>(error)
                ? (error.data?.error ?? error.message)
                : "Please try again.";

              toast({
                title: "Could not create grocery list.",
                description,
                variant: "error",
              });
            }
          }}
        />
      ) : null}
    </>
  );
}
