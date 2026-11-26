import { fetchPrepLists } from "@/lib/offline/snapshot-queries";
import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { useNavigate } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowUp,
  CookingPot,
  DotsSixVertical,
  Star,
  Trash,
  X,
} from "@phosphor-icons/react";
import type { MealPayload, PrepListGenerateInput } from "@shared/types";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

import { fetchJson, isApiError } from "@/lib/api";
import { isServerConfigReady } from "@/lib/config";
import { useServerConfig } from "@/lib/use-server-config";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { BufferedInput, BufferedTextarea } from "@/components/ui/buffered-input";
import { Button } from "@/components/ui/button";
import { ModalShell } from "@/components/ui/ModalShell";
import { PageHeader } from "@/components/ui/PageHeader";
import { VisualIcon } from "@/components/ui/icon";
import { useToast } from "@/components/providers/toast-provider";
import {
  PREP_GROUP_OPTIONS,
  PREP_QUICK_FILTERS,
  PREP_SORT_OPTIONS,
  derivePrepList,
  formatPrepDate,
  isToday,
  isUpcoming,
  moveItem,
  removePrepListFromCollection,
  sortPrepItems,
  sortPrepLists,
  type PrepItem,
  type PrepList,
  type PrepQuickFilter,
  updatePrepListInCollection,
  upsertPrepList,
} from "@/lib/prep-lists";
import { QUICK_FILTER_ICON_REGISTRY } from "@/lib/icon-registry";
import { LIST_REFETCH_INTERVAL_MS } from "@/lib/query-intervals";
import { useOfflineLock } from "@/lib/offline/use-offline";
import { isServerUnreachable } from "@/lib/offline/offline-store";
import { NeedsConnectionState } from "@/components/offline/NeedsConnectionState";

import styles from "@/components/grocery-list/grocery-list.module.css";

type DraftMode = "manual" | "generated";
type GeneratedMode = PrepListGenerateInput["sourceMode"];

const PREP_SOURCE_MODE_LABELS: Record<PrepList["sourceMode"], string> = {
  manual: "Manual",
  "single-meal": "Single Meal",
  "meal-slot": "Meal Slot",
  day: "Day",
  week: "Week",
  month: "Month",
  "date-range": "Date Range",
  historical: "Historical",
};

function toLocalDateInput(value: Date) {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function toLocalNoonIso(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day, 12, 0, 0, 0).toISOString();
}

function toLocalStartIso(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day, 0, 0, 0, 0).toISOString();
}

function toLocalEndIso(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day, 23, 59, 59, 999).toISOString();
}

function startOfWeek(date: Date) {
  const next = new Date(date);
  const day = next.getDay();
  const diff = (day + 6) % 7;
  next.setDate(next.getDate() - diff);
  next.setHours(0, 0, 0, 0);
  return next;
}

function endOfWeek(date: Date) {
  const next = startOfWeek(date);
  next.setDate(next.getDate() + 6);
  next.setHours(23, 59, 59, 999);
  return next;
}

function startOfMonth(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function endOfMonth(date: Date) {
  return new Date(date.getFullYear(), date.getMonth() + 1, 0, 23, 59, 59, 999);
}

function computeRange(
  mode: GeneratedMode,
  anchor: string,
  from: string,
  to: string
) {
  const anchorDate = new Date(toLocalNoonIso(anchor));

  if (mode === "day" || mode === "meal-slot") {
    return {
      fromDate: toLocalStartIso(anchor),
      toDate: toLocalEndIso(anchor),
      date: toLocalNoonIso(anchor),
    };
  }
  if (mode === "week") {
    return {
      fromDate: startOfWeek(anchorDate).toISOString(),
      toDate: endOfWeek(anchorDate).toISOString(),
      date: toLocalNoonIso(anchor),
    };
  }
  if (mode === "month") {
    return {
      fromDate: startOfMonth(anchorDate).toISOString(),
      toDate: endOfMonth(anchorDate).toISOString(),
      date: toLocalNoonIso(anchor),
    };
  }

  return {
    fromDate: from ? toLocalStartIso(from) : null,
    toDate: to ? toLocalEndIso(to) : null,
    date: from ? toLocalNoonIso(from) : null,
  };
}

function arraysEqual(left: string[], right: string[]) {
  return (
    left.length === right.length &&
    left.every((value, index) => value === right[index])
  );
}

function isDateLikeSourceLabel(value: string) {
  return /\d{4}-\d{2}-\d{2}/.test(value);
}

function formatPrepSourceRange(list: PrepList) {
  if (list.fromDate && list.toDate) {
    const formattedFrom = formatPrepDate(list.fromDate);
    const formattedTo = formatPrepDate(list.toDate);
    return formattedFrom === formattedTo
      ? formattedFrom
      : `${formattedFrom} - ${formattedTo}`;
  }

  if (list.fromDate) {
    return formatPrepDate(list.fromDate);
  }

  if (list.toDate) {
    return formatPrepDate(list.toDate);
  }

  if (list.date) {
    return formatPrepDate(list.date);
  }

  return null;
}

function formatPrepSourceSummary(list: PrepList) {
  const parts = [PREP_SOURCE_MODE_LABELS[list.sourceMode]];
  const sourceLabel = list.sourceLabel?.trim();
  const sourceRange = formatPrepSourceRange(list);

  if (sourceLabel && !sourceRange && !parts.includes(sourceLabel)) {
    parts.push(sourceLabel);
  }

  if (
    sourceLabel &&
    sourceRange &&
    !isDateLikeSourceLabel(sourceLabel) &&
    !parts.includes(sourceLabel)
  ) {
    parts.push(sourceLabel);
  }

  if (sourceRange && !parts.includes(sourceRange)) {
    parts.push(sourceRange);
  }

  return parts.join(" · ");
}

function formatPrepSourceTooltip(list: PrepList) {
  const details: string[] = [];

  if (list.fromDate) {
    details.push(`Start: ${new Date(list.fromDate).toLocaleString()}`);
  }

  if (list.toDate) {
    details.push(`End: ${new Date(list.toDate).toLocaleString()}`);
  }

  if (!list.fromDate && !list.toDate && list.date) {
    details.push(`Date: ${new Date(list.date).toLocaleString()}`);
  }

  return details.join("\n");
}

function normalizeListNotes(value: string | null | undefined) {
  if (!value) {
    return null;
  }

  return value.trim().length > 0 ? value : null;
}

export default function PrepListsPage() {
  const config = useServerConfig();
  const apiReady = isServerConfigReady(config);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { offline, writesLocked } = useOfflineLock();
  const listsQueryKey = ["prep-lists"] as const;
  const today = toLocalDateInput(new Date());

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeFilter, setActiveFilter] = useState<PrepQuickFilter>("today");
  const [upcomingDays, setUpcomingDays] = useState(7);
  const [showModal, setShowModal] = useState(false);
  const [isSubmittingList, setIsSubmittingList] = useState(false);
  const [deleteCandidateId, setDeleteCandidateId] = useState<string | null>(
    null
  );
  const [isDeletingList, setIsDeletingList] = useState(false);
  const [draftMode, setDraftMode] = useState<DraftMode>("generated");
  const [newName, setNewName] = useState("");
  const [newDate, setNewDate] = useState(today);
  const [newOngoing, setNewOngoing] = useState(false);
  const [generatedMode, setGeneratedMode] = useState<GeneratedMode>("week");
  const [rangeAnchor, setRangeAnchor] = useState(today);
  const [rangeFrom, setRangeFrom] = useState(today);
  const [rangeTo, setRangeTo] = useState(today);
  const [mealType, setMealType] = useState("DINNER");
  const [selectedMealId, setSelectedMealId] = useState<string>("");
  const [mealSearch, setMealSearch] = useState("");
  const [includeTasks, setIncludeTasks] = useState(true);
  const [includeIngredients, setIncludeIngredients] = useState(true);
  const [includeQuantities, setIncludeQuantities] = useState(true);
  const [includeTypes, setIncludeTypes] = useState(true);
  const [includeSourceLabels, setIncludeSourceLabels] = useState(true);
  const [excludePantryStaples, setExcludePantryStaples] = useState(false);
  const [newItemName, setNewItemName] = useState("");
  const [newItemKind, setNewItemKind] =
    useState<PrepItem["kind"]>("ingredient");
  const [notesDraft, setNotesDraft] = useState("");
  const [showNotesModal, setShowNotesModal] = useState(false);
  const [draggedItemId, setDraggedItemId] = useState<string | null>(null);
  const [dragOverState, setDragOverState] = useState<{
    itemId: string;
    position: "before" | "after";
  } | null>(null);
  const notesSaveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const pendingNotesSaveRef = useRef<{
    listId: string;
    notes: string | null;
  } | null>(null);

  const listsQuery = useQuery({
    queryKey: listsQueryKey,
    enabled: apiReady && !offline,
    refetchInterval: LIST_REFETCH_INTERVAL_MS,
    queryFn: fetchPrepLists,
  });

  const mealOptionsQuery = useQuery({
    queryKey: ["prep-generator-meals", rangeAnchor],
    enabled: apiReady && showModal && !offline,
    queryFn: () => {
      const from = new Date(toLocalStartIso(rangeAnchor));
      from.setDate(from.getDate() - 14);
      const to = new Date(toLocalEndIso(rangeAnchor));
      to.setDate(to.getDate() + 14);
      return fetchJson<{ data: MealPayload[] }>(
        `/api/meals?from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(to.toISOString())}`
      ).then((response) => response.data);
    },
  });

  const lists = useMemo(
    () => sortPrepLists(listsQuery.data ?? []),
    [listsQuery.data]
  );
  const missingOfflineSnapshot = offline && !listsQuery.data;

  const nearbyMeals = useMemo(
    () => mealOptionsQuery.data ?? [],
    [mealOptionsQuery.data]
  );
  const filteredMeals = useMemo(() => {
    const query = mealSearch.trim().toLowerCase();
    return nearbyMeals.filter((meal) => {
      if (!query) {
        return true;
      }
      return [meal.name, meal.mealType, meal.date ?? ""]
        .join(" ")
        .toLowerCase()
        .includes(query);
    });
  }, [mealSearch, nearbyMeals]);

  const selectedSingleMeal = useMemo(
    () => nearbyMeals.find((meal) => meal.id === selectedMealId) ?? null,
    [nearbyMeals, selectedMealId]
  );

  const slotPreviewMeals = useMemo(() => {
    const slotDate = computeRange("meal-slot", rangeAnchor, rangeFrom, rangeTo);
    return nearbyMeals.filter(
      (meal) =>
        meal.date &&
        meal.mealType === mealType &&
        meal.date >= slotDate.fromDate! &&
        meal.date <= slotDate.toDate!
    );
  }, [mealType, nearbyMeals, rangeAnchor, rangeFrom, rangeTo]);

  const duplicateSourceLists = useMemo(() => {
    if (draftMode !== "generated") {
      return [] as PrepList[];
    }

    const range = computeRange(generatedMode, rangeAnchor, rangeFrom, rangeTo);
    const nextMealIds =
      generatedMode === "single-meal" && selectedMealId ? [selectedMealId] : [];

    return lists.filter((list) => {
      if (list.sourceMode !== generatedMode) {
        return false;
      }
      if (generatedMode === "single-meal") {
        return arraysEqual(list.sourceMealIds, nextMealIds);
      }
      if (generatedMode === "meal-slot") {
        return (
          list.fromDate === range.fromDate &&
          list.toDate === range.toDate &&
          list.sourceLabel?.startsWith(mealType)
        );
      }
      return list.fromDate === range.fromDate && list.toDate === range.toDate;
    });
  }, [
    draftMode,
    generatedMode,
    lists,
    mealType,
    rangeAnchor,
    rangeFrom,
    rangeTo,
    selectedMealId,
  ]);

  const selectedList = useMemo(() => {
    if (selectedId) {
      const match = lists.find((list) => list.id === selectedId);
      if (match) {
        return match;
      }
    }
    return lists[0] ?? null;
  }, [lists, selectedId]);

  const deleteCandidate = useMemo(
    () => lists.find((list) => list.id === deleteCandidateId) ?? null,
    [deleteCandidateId, lists]
  );

  const filteredQuick = useMemo(() => {
    if (activeFilter === "today") {
      return sortPrepLists(lists.filter((list) => isToday(list.date)));
    }
    if (activeFilter === "upcoming") {
      return sortPrepLists(
        lists.filter((list) => isUpcoming(list.date, upcomingDays))
      );
    }
    if (activeFilter === "ongoing") {
      return sortPrepLists(lists.filter((list) => list.date === null));
    }
    if (activeFilter === "fav") {
      return sortPrepLists(lists.filter((list) => list.favourite));
    }
    if (activeFilter === "recent") {
      return sortPrepLists(lists).slice(0, 5);
    }
    return sortPrepLists(lists);
  }, [activeFilter, lists, upcomingDays]);

  const orderedItems = useMemo(() => {
    if (!selectedList) {
      return [];
    }
    return sortPrepItems(selectedList.items, selectedList.sortMode);
  }, [selectedList]);

  const isManualSort = selectedList?.sortMode === "manual";

  const setListsCache = (updater: (current: PrepList[]) => PrepList[]) => {
    queryClient.setQueryData<PrepList[]>(listsQueryKey, (current) =>
      sortPrepLists(updater(current ?? []))
    );
  };

  const setListCache = (
    listId: string,
    updater: (current: PrepList) => PrepList
  ) => {
    queryClient.setQueryData<PrepList | undefined>(
      ["prep-list", listId],
      (current) => (current ? derivePrepList(updater(current)) : current)
    );
  };

  const applyItemOrder = (list: PrepList, itemIds: string[]) => ({
    ...list,
    items: itemIds
      .map((itemId, index) => {
        const item = list.items.find((entry) => entry.id === itemId);
        return item ? { ...item, sortOrder: index } : null;
      })
      .filter((item): item is PrepItem => item !== null),
  });

  const syncList = (nextList: PrepList, previousId?: string) => {
    if (previousId && previousId !== nextList.id) {
      setListsCache((current) =>
        removePrepListFromCollection(current, previousId)
      );
      queryClient.removeQueries({
        queryKey: ["prep-list", previousId],
        exact: true,
      });
    }

    setListsCache((current) => upsertPrepList(current, nextList));
    queryClient.setQueryData(
      ["prep-list", nextList.id],
      derivePrepList(nextList, nextList.updatedAt)
    );
  };

  const rollback = (
    previousLists: PrepList[] | undefined,
    previousList: PrepList | undefined,
    listId: string,
    clearList = false
  ) => {
    queryClient.setQueryData(listsQueryKey, previousLists);
    if (clearList) {
      queryClient.removeQueries({
        queryKey: ["prep-list", listId],
        exact: true,
      });
      return;
    }
    queryClient.setQueryData(["prep-list", listId], previousList);
  };

  const listMutationInFlightRef = useRef<Map<string, Promise<unknown>>>(new Map());
  const listMutationVersionRef = useRef<Map<string, number>>(new Map());
  const deletingItemIdsRef = useRef<Set<string>>(new Set());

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

  const patchList = async (id: string, payload: Partial<PrepList>) => {
    if (writesLocked || isServerUnreachable()) return;
    const previousLists = queryClient.getQueryData<PrepList[]>(listsQueryKey);
    const previousList = queryClient.getQueryData<PrepList>(["prep-list", id]);

    setListsCache((current) =>
      updatePrepListInCollection(current, id, (list) => ({
        ...list,
        ...payload,
      }))
    );
    setListCache(id, (list) => ({ ...list, ...payload }));

    const { version, promise } = runSerializedListMutation(id, () =>
      fetchJson<{ data: PrepList }>(`/api/prep-lists/${id}`, {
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
        rollback(previousLists, previousList, id);
      } else {
        void queryClient.invalidateQueries?.({ queryKey: listsQueryKey });
        void queryClient.invalidateQueries?.({ queryKey: ["prep-list", id] });
      }
      throw error;
    }
  };

  const saveListNotes = async (listId: string, notes: string | null) => {
    if (writesLocked || isServerUnreachable()) return;
    try {
      await patchList(listId, { notes });
    } catch (error) {
      const description = isApiError(error)
        ? error.message
        : "Unable to save notes";
      toast({
        title: "Notes save failed",
        description,
        variant: "error",
      });
    }
  };

  const flushPendingListNotes = () => {
    if (writesLocked) {
      if (notesSaveTimeoutRef.current) clearTimeout(notesSaveTimeoutRef.current);
      notesSaveTimeoutRef.current = null;
      pendingNotesSaveRef.current = null;
      return;
    }
    if (notesSaveTimeoutRef.current) {
      clearTimeout(notesSaveTimeoutRef.current);
      notesSaveTimeoutRef.current = null;
    }

    const pending = pendingNotesSaveRef.current;
    pendingNotesSaveRef.current = null;

    if (!pending) {
      return;
    }

    void saveListNotes(pending.listId, pending.notes);
  };

  const scheduleListNotesSave = (listId: string, nextValue: string) => {
    if (writesLocked || isServerUnreachable()) return;
    const normalizedNext = normalizeListNotes(nextValue);
    const currentList = lists.find((list) => list.id === listId);
    const normalizedCurrent = normalizeListNotes(currentList?.notes ?? null);

    if (normalizedNext === normalizedCurrent) {
      if (notesSaveTimeoutRef.current) {
        clearTimeout(notesSaveTimeoutRef.current);
        notesSaveTimeoutRef.current = null;
      }
      pendingNotesSaveRef.current = null;
      return;
    }

    if (
      pendingNotesSaveRef.current &&
      pendingNotesSaveRef.current.listId !== listId
    ) {
      flushPendingListNotes();
    }

    if (notesSaveTimeoutRef.current) {
      clearTimeout(notesSaveTimeoutRef.current);
    }

    pendingNotesSaveRef.current = { listId, notes: normalizedNext };
    notesSaveTimeoutRef.current = setTimeout(() => {
      notesSaveTimeoutRef.current = null;
      const pending = pendingNotesSaveRef.current;
      pendingNotesSaveRef.current = null;

      if (!pending || isServerUnreachable()) {
        return;
      }

      void saveListNotes(pending.listId, pending.notes);
    }, 500);
  };

  useEffect(() => {
    if (!writesLocked) return;
    if (notesSaveTimeoutRef.current) {
      clearTimeout(notesSaveTimeoutRef.current);
      notesSaveTimeoutRef.current = null;
    }
    pendingNotesSaveRef.current = null;
  }, [writesLocked]);

  const selectList = (listId: string | null) => {
    flushPendingListNotes();
    setSelectedId(listId);
  };

  const closeNotesModal = () => {
    flushPendingListNotes();
    setShowNotesModal(false);
  };

  const patchItem = async (
    listId: string,
    itemId: string,
    payload: Partial<PrepItem>
  ) => {
    if (writesLocked) return;
    const previousLists = queryClient.getQueryData<PrepList[]>(listsQueryKey);
    const previousList = queryClient.getQueryData<PrepList>([
      "prep-list",
      listId,
    ]);
    const applyItemUpdate = (list: PrepList) => ({
      ...list,
      items: list.items.map((item) =>
        item.id === itemId ? { ...item, ...payload } : item
      ),
    });

    setListsCache((current) =>
      updatePrepListInCollection(current, listId, applyItemUpdate)
    );
    setListCache(listId, applyItemUpdate);

    const { version, promise } = runSerializedListMutation(listId, () =>
      fetchJson<{ data: PrepList }>(
        `/api/prep-lists/${listId}/items/${itemId}`,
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
        rollback(previousLists, previousList, listId);
      } else {
        void queryClient.invalidateQueries?.({ queryKey: listsQueryKey });
        void queryClient.invalidateQueries?.({ queryKey: ["prep-list", listId] });
      }
      throw error;
    }
  };

  const clearDragState = () => {
    setDraggedItemId(null);
    setDragOverState(null);
  };

  const reorderSelectedItems = async (itemIds: string[]) => {
    if (writesLocked || !selectedList || !isManualSort) {
      return;
    }

    const previousLists = queryClient.getQueryData<PrepList[]>(listsQueryKey);
    const previousList = queryClient.getQueryData<PrepList>([
      "prep-list",
      selectedList.id,
    ]);
    const applyReorder = (list: PrepList) => applyItemOrder(list, itemIds);

    setListsCache((current) =>
      updatePrepListInCollection(current, selectedList.id, applyReorder)
    );
    setListCache(selectedList.id, applyReorder);

    try {
      const response = await fetchJson<{ data: PrepList }>(
        `/api/prep-lists/${selectedList.id}/reorder`,
        {
          method: "POST",
          body: JSON.stringify({ itemIds }),
        }
      );
      syncList(response.data);
    } catch (error) {
      rollback(previousLists, previousList, selectedList.id);
      throw error;
    }
  };

  const movePrepItem = async (itemId: string, delta: -1 | 1) => {
    if (writesLocked || !selectedList || !isManualSort) {
      return;
    }

    const currentItems = orderedItems;
    const index = currentItems.findIndex((item) => item.id === itemId);
    const target = index + delta;
    if (index < 0 || target < 0 || target >= currentItems.length) {
      return;
    }

    const next = moveItem(currentItems, index, target);
    await reorderSelectedItems(next.map((item) => item.id));
  };

  const getDropPosition = (event: DragEvent<HTMLDivElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    return event.clientY < bounds.top + bounds.height / 2 ? "before" : "after";
  };

  const dropPrepItem = async (
    targetItemId: string,
    position: "before" | "after"
  ) => {
    if (writesLocked) { clearDragState(); return; }
    if (
      !selectedList ||
      !isManualSort ||
      !draggedItemId ||
      draggedItemId === targetItemId
    ) {
      clearDragState();
      return;
    }

    const draggedItem = orderedItems.find((item) => item.id === draggedItemId);
    if (!draggedItem) {
      clearDragState();
      return;
    }

    const remaining = orderedItems.filter((item) => item.id !== draggedItemId);
    const targetIndex = remaining.findIndex((item) => item.id === targetItemId);

    if (targetIndex === -1) {
      clearDragState();
      return;
    }

    const insertIndex = position === "before" ? targetIndex : targetIndex + 1;
    const next = [...remaining];
    next.splice(insertIndex, 0, draggedItem);

    if (next.every((item, index) => item.id === orderedItems[index]?.id)) {
      clearDragState();
      return;
    }

    clearDragState();
    await reorderSelectedItems(next.map((item) => item.id));
  };

  const createManualList = async () => {
    if (writesLocked) return;
    const response = await fetchJson<{ data: PrepList }>("/api/prep-lists", {
      method: "POST",
      body: JSON.stringify({
        name: newName.trim() || "New Prep List",
        date: newOngoing ? null : toLocalNoonIso(newDate),
      }),
    });
    syncList(response.data);
    selectList(response.data.id);
  };

  const generateList = async () => {
    if (writesLocked) return;
    const range = computeRange(generatedMode, rangeAnchor, rangeFrom, rangeTo);
    const payload: PrepListGenerateInput = {
      name: newName.trim() || undefined,
      sourceMode: generatedMode,
      mealIds:
        generatedMode === "single-meal" && selectedMealId
          ? [selectedMealId]
          : undefined,
      mealType: generatedMode === "meal-slot" ? mealType : undefined,
      fromDate: range.fromDate,
      toDate: range.toDate,
      date: range.date,
      includeIngredients,
      includeTasks,
      includeQuantities,
      includeIngredientTypes: includeTypes,
      includeSourceLabels,
      excludePantryStaples,
    };

    const response = await fetchJson<{ data: PrepList }>(
      "/api/prep-lists/generate",
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    );
    syncList(response.data);
    selectList(response.data.id);
  };

  const submitNewList = async () => {
    if (writesLocked || isSubmittingList) {
      return;
    }

    setIsSubmittingList(true);
    try {
      if (draftMode === "generated" && duplicateSourceLists.length > 0) {
        const confirmed = window.confirm(
          `A prep list for this source already exists (${duplicateSourceLists
            .map((list) => list.name)
            .join(", ")}). Create another one?`
        );
        if (!confirmed) {
          return;
        }
      }

      if (draftMode === "manual") {
        await createManualList();
      } else {
        await generateList();
      }
      setShowModal(false);
      setNewName("");
      toast({ title: "Prep list ready" });
    } catch (error) {
      const description = isApiError(error)
        ? error.message
        : "Unable to save prep list";
      toast({ title: "Prep list failed", description, variant: "error" });
    } finally {
      setIsSubmittingList(false);
    }
  };

  const deleteList = async (listId: string) => {
    if (writesLocked) return;
    const previousLists = queryClient.getQueryData<PrepList[]>(listsQueryKey);
    setListsCache((current) => removePrepListFromCollection(current, listId));
    if (selectedId === listId) {
      selectList(null);
    }

    try {
      await fetchJson<{ data: { id: string } }>(`/api/prep-lists/${listId}`, {
        method: "DELETE",
      });
      queryClient.removeQueries({
        queryKey: ["prep-list", listId],
        exact: true,
      });
    } catch (error) {
      queryClient.setQueryData(listsQueryKey, previousLists);
      throw error;
    }
  };

  const confirmDeleteList = async () => {
    if (writesLocked || !deleteCandidate) {
      return;
    }

    setIsDeletingList(true);
    try {
      await deleteList(deleteCandidate.id);
      setDeleteCandidateId(null);
    } catch (error) {
      const description = isApiError(error)
        ? error.message
        : "Unable to delete prep list";
      toast({ title: "Delete failed", description, variant: "error" });
    } finally {
      setIsDeletingList(false);
    }
  };

  const createItem = async () => {
    if (writesLocked || !selectedList || !newItemName.trim()) {
      return;
    }

    const response = await fetchJson<{ data: PrepList }>(
      `/api/prep-lists/${selectedList.id}/items`,
      {
        method: "POST",
        body: JSON.stringify({
          name: newItemName.trim(),
          kind: newItemKind,
        }),
      }
    );

    syncList(response.data);
    setNewItemName("");
    setNewItemKind("ingredient");
  };

  const deleteItem = async (listId: string, itemId: string) => {
    if (writesLocked) return;
    deletingItemIdsRef.current.add(itemId);
    const { version, promise } = runSerializedListMutation(listId, () =>
      fetchJson<{ data: PrepList }>(
        `/api/prep-lists/${listId}/items/${itemId}`,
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
    } finally {
      deletingItemIdsRef.current.delete(itemId);
    }
  };

  const regenerateSelectedList = async () => {
    if (writesLocked || !selectedList || selectedList.sourceMode === "manual") {
      return;
    }

    try {
      const response = await fetchJson<{ data: PrepList }>(
        `/api/prep-lists/${selectedList.id}/regenerate`,
        { method: "POST" }
      );
      syncList(response.data);
      toast({ title: "Prep list regenerated" });
    } catch (error) {
      const description = isApiError(error)
        ? error.message
        : "Unable to regenerate prep list";
      toast({
        title: "Regeneration failed",
        description,
        variant: "error",
      });
    }
  };

  useEffect(() => {
    setNotesDraft(selectedList?.notes ?? "");
    setShowNotesModal(false);
  }, [selectedList?.id]);

  useEffect(() => {
    return () => {
      if (notesSaveTimeoutRef.current) {
        clearTimeout(notesSaveTimeoutRef.current);
      }
    };
  }, []);

  return (
    <>
      <PageHeader
        actions={
          <button
            className={styles.btnNewList}
            disabled={writesLocked}
            onClick={() => { if (!writesLocked) setShowModal(true); }}
            type="button"
          >
            + New Prep List
          </button>
        }
        eyebrow="Prep Lists"
        subtitle={
          listsQuery.isLoading && !listsQuery.data
            ? "Loading prep lists..."
            : `${lists.length} list${lists.length === 1 ? "" : "s"} · ingredients and prep tasks in one place`
        }
        title="Prep Workflows"
      />

      {writesLocked ? <p className={styles.offlineWriteNotice} role="status">Prep lists are read-only while offline.</p> : null}
      {missingOfflineSnapshot ? <NeedsConnectionState variant="no-snapshot" /> : null}

      <div className={styles.sectionLabel}>Quick Reference</div>
      <div className={styles.filterTabs}>
        {PREP_QUICK_FILTERS.map((filter) => (
          <button
            className={`${styles.filterTab} ${activeFilter === filter.id ? styles.filterTabActive : ""}`}
            key={filter.id}
            onClick={() => setActiveFilter(filter.id)}
            type="button"
          >
            <VisualIcon
              aria-hidden="true"
              icon={QUICK_FILTER_ICON_REGISTRY[filter.icon]}
            />
            <span>{filter.label}</span>
          </button>
        ))}
        {activeFilter === "upcoming" ? (
          <label className={styles.upcomingControl}>
            Days:
            <input
              aria-label="Upcoming filter days"
              className={styles.upcomingInput}
              max={60}
              min={1}
              onChange={(event) =>
                setUpcomingDays(Number(event.target.value) || 1)
              }
              type="number"
              value={upcomingDays}
            />
          </label>
        ) : null}
      </div>
      <div className={styles.carouselWrap}>
        <div className={styles.carousel}>
          {filteredQuick.length === 0 ? (
            <div className={styles.quickEmpty}>
              No prep lists match this filter.
            </div>
          ) : null}
          {filteredQuick.map((list) => (
            <div
              className={`${styles.quickCard} ${selectedList?.id === list.id ? styles.quickCardSelected : ""}`}
              key={list.id}
            >
              <Tooltip>
                <TooltipTrigger asChild>
                  <button aria-label={`${list.favourite ? "Remove" : "Add"} ${list.name} ${list.favourite ? "from" : "to"} favourites`} className={`${styles.quickCardFav} ${list.favourite ? styles.quickCardFavActive : ""}`} disabled={writesLocked} onClick={(event) => { event.stopPropagation(); if (!writesLocked) void patchList(list.id, { favourite: !list.favourite }); }} type="button">
                    <Star aria-hidden="true" size={18} weight={list.favourite ? "bold" : "regular"} />
                  </button>
                </TooltipTrigger>
                <TooltipContent>{list.favourite ? "Remove from favourites" : "Add to favourites"}</TooltipContent>
              </Tooltip>
              <button
                className={styles.quickCardAction}
                onClick={() => selectList(list.id)}
                type="button"
              >
                <div className={styles.quickCardName}>{list.name}</div>
                <div className={styles.quickCardDate}>
                  {formatPrepDate(list.date)} · {list.totalItems} items
                </div>
                <div className={styles.quickCardMeta}>{list.sourceMode}</div>
                <div className={styles.quickCardProgress}>
                  <div
                    className={styles.quickCardFill}
                    style={{ width: `${list.completionPercentage}%` }}
                  />
                </div>
                <div className={styles.quickCardPct}>
                  {list.completionPercentage}% complete
                </div>
              </button>
            </div>
          ))}
        </div>
      </div>

      <div className={styles.mainCols}>
        <div className={styles.listsSidebar}>
          <div className={styles.sidebarHeader}>
            <div className={styles.sidebarTitle}>All Prep Lists</div>
            <div className={styles.sidebarCount}>{lists.length}</div>
          </div>
          {lists.map((list) => (
            <div
              className={`${styles.listRow} ${selectedList?.id === list.id ? styles.listRowSelected : ""}`}
              key={list.id}
              onClick={() => selectList(list.id)}
              role="button"
              tabIndex={0}
            >
              <div className={styles.listRowInfo}>
                <div className={styles.listRowName}>{list.name}</div>
                <div className={styles.listRowMeta}>
                  {formatPrepDate(list.date)} · {list.sourceMode}
                </div>
              </div>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button aria-label={`${list.favourite ? "Remove" : "Add"} ${list.name} ${list.favourite ? "from" : "to"} favourites`} className={`${styles.listRowFav} ${list.favourite ? styles.listRowFavOn : ""}`} disabled={writesLocked} onClick={(event) => { event.stopPropagation(); if (!writesLocked) void patchList(list.id, { favourite: !list.favourite }); }} type="button">
                    <Star aria-hidden="true" size={18} weight={list.favourite ? "bold" : "regular"} />
                  </button>
                </TooltipTrigger>
                <TooltipContent>{list.favourite ? "Remove from favourites" : "Add to favourites"}</TooltipContent>
              </Tooltip>
              <div className={styles.listRowPct}>
                {list.completionPercentage}%
              </div>
            </div>
          ))}
        </div>

        {selectedList ? (
          <div className={styles.editorPanel} key={selectedList.id}>
            <div className={`${styles.editorHeader} ${styles.prepEditorHeader}`}>
              <div className={styles.editorTitleRow}>
                <BufferedTextarea
                  allowEmpty={false}
                  aria-label="Prep list name"
                  className={styles.editorNameInput}
                  commitOnEnter
                  disabled={writesLocked}
                  entityKey={`${selectedList.id}:name`}
                  onCommit={(name) => patchList(selectedList.id, { name })}
                  rows={1}
                  serverValue={selectedList.name}
                  trimOnCommit
                />
                <div className={styles.editorHeaderMeta}>
                  <span
                    className={styles.editorMetaChip}
                    title={formatPrepSourceTooltip(selectedList) || undefined}
                  >
                    <span className={styles.editorMetaChipLabel}>Source</span>
                    <span>{formatPrepSourceSummary(selectedList)}</span>
                  </span>
                  <span className={styles.editorMetaChip}>
                    <span className={styles.editorMetaChipLabel}>Created</span>
                    <span>{formatPrepDate(selectedList.createdAt)}</span>
                  </span>
                </div>
              </div>

              <div className={styles.editorHeaderActions}>
                <button
                  className={styles.btnShop}
                  onClick={() => {
                    flushPendingListNotes();
                    navigate(`/prep-lists/prep/${selectedList.id}`);
                  }}
                  type="button"
                >
                  Prep
                </button>
                {selectedList.sourceMode !== "manual" ? (
                  <button
                    className={styles.btnGhost}
                    disabled={writesLocked}
                    onClick={() => void regenerateSelectedList()}
                    type="button"
                  >
                    Regenerate
                  </button>
                ) : null}
                <div className={styles.selectStack}>
                  <label className={styles.compactSelectField}>
                    <span className={styles.compactSelectLabel}>Sort</span>
                    <select
                      aria-label="Sort prep items"
                      className={`${styles.itemCatSelect} ${styles.sortSelect}`}
                      disabled={writesLocked}
                      onChange={(event) =>
                        void patchList(selectedList.id, {
                          sortMode: event.target.value as PrepList["sortMode"],
                        })
                      }
                      value={selectedList.sortMode}
                    >
                      {PREP_SORT_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className={styles.compactSelectField}>
                    <span className={styles.compactSelectLabel}>Group</span>
                    <select
                      aria-label="Group prep items"
                      className={`${styles.itemCatSelect} ${styles.groupSelect}`}
                      disabled={writesLocked}
                      onChange={(event) =>
                        void patchList(selectedList.id, {
                          groupBy: event.target.value as PrepList["groupBy"],
                        })
                      }
                      value={selectedList.groupBy}
                    >
                      {PREP_GROUP_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button aria-label={`Delete list ${selectedList.name}`} className={styles.btnDeleteList} disabled={writesLocked} onClick={() => { if (!writesLocked) setDeleteCandidateId(selectedList.id); }} type="button">
                      <Trash aria-hidden="true" size={18} />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent>Delete list</TooltipContent>
                </Tooltip>
              </div>
            </div>

            <div className={styles.editorProgress}>
              <div className={styles.progressBarBg}>
                <div
                  className={styles.progressBarFill}
                  style={{ width: `${selectedList.completionPercentage}%` }}
                />
              </div>
              <span className={styles.progressLabel}>
                {selectedList.checkedCount} of {selectedList.totalItems}{" "}
                complete · {selectedList.completionPercentage}%
              </span>
            </div>

            <div className={styles.listNotesSection}>
              <div className={styles.listNotesHeader}>
                <span className={styles.listNotesLabel}>List Notes</span>
                <button
                  className={styles.btnGhost}
                  onClick={() => setShowNotesModal(true)}
                  type="button"
                >
                  Expand
                </button>
              </div>
              <textarea
                aria-label="List notes"
                className={styles.listNotesInput}
                disabled={writesLocked}
                onChange={(event) => {
                  const nextValue = event.target.value;
                  setNotesDraft(nextValue);
                  scheduleListNotesSave(selectedList.id, nextValue);
                }}
                placeholder="Add notes for this prep list..."
                rows={2}
                value={notesDraft}
              />
            </div>

            <div className={styles.editorItems}>
              {orderedItems.map((item, index) => (
                <div
                  className={`${styles.itemRow} ${draggedItemId === item.id ? styles.itemRowDragging : ""} ${dragOverState?.itemId === item.id && dragOverState.position === "before" ? styles.itemRowDropBefore : ""} ${dragOverState?.itemId === item.id && dragOverState.position === "after" ? styles.itemRowDropAfter : ""}`}
                  data-prep-list-drag-source="prep-item"
                  draggable={isManualSort && !writesLocked}
                  key={item.id}
                  onDragEnd={clearDragState}
                  onDragOver={(event) => {
                    if (!isManualSort || !draggedItemId) {
                      return;
                    }
                    event.preventDefault();
                    setDragOverState({
                      itemId: item.id,
                      position: getDropPosition(event),
                    });
                  }}
                  onDragStart={(event) => {
                    if (!isManualSort) {
                      return;
                    }
                    event.dataTransfer.effectAllowed = "move";
                    event.dataTransfer.setData("text/plain", item.id);
                    setDraggedItemId(item.id);
                  }}
                  onDrop={(event) => {
                    if (!isManualSort) {
                      return;
                    }
                    event.preventDefault();
                    void dropPrepItem(item.id, getDropPosition(event));
                  }}
                >
                  <div className={styles.itemRowMain}>
                    <span
                      className={styles.dragHandle}
                      style={{
                        cursor: isManualSort ? "grab" : "not-allowed",
                        opacity: isManualSort ? 1 : 0.4,
                      }}
                      title={
                        isManualSort
                          ? "Drag to reorder"
                          : "Switch sort mode to Manual to reorder"
                      }
                    >
                      <DotsSixVertical aria-hidden="true" size={18} />
                    </span>
                    <label className={styles.itemCheckTarget}>
                      <input
                        aria-label={`Mark ${item.name} complete`}
                        checked={item.checked}
                        className={styles.itemCheck}
                        disabled={writesLocked}
                        onChange={(event) =>
                          void patchItem(selectedList.id, item.id, {
                            checked: event.target.checked,
                          })
                        }
                        type="checkbox"
                      />
                    </label>
                    <BufferedInput
                      allowEmpty={false}
                      aria-label="Prep item name"
                      className={`${styles.itemNameInput} ${item.checked ? styles.itemDone : ""}`}
                      disabled={writesLocked}
                      entityKey={`${item.id}:name`}
                      onCommit={(name) =>
                        patchItem(selectedList.id, item.id, { name })
                      }
                      serverValue={item.name}
                      shouldFlushOnUnmount={() =>
                        !deletingItemIdsRef.current.has(item.id)
                      }
                      trimOnCommit
                    />
                    <div className={styles.itemQtyRow}>
                      <BufferedInput
                        aria-label={`Quantity for ${item.name}`}
                        className={styles.itemQtyInput}
                        disabled={writesLocked}
                        entityKey={`${item.id}:qty`}
                        onCommit={(qty) =>
                          patchItem(selectedList.id, item.id, {
                            qty: qty || null,
                          })
                        }
                        placeholder="qty"
                        serverValue={item.qty ?? ""}
                        shouldFlushOnUnmount={() =>
                          !deletingItemIdsRef.current.has(item.id)
                        }
                      />
                      <BufferedInput
                        aria-label={`Unit for ${item.name}`}
                        className={styles.itemUnitSelect}
                        disabled={writesLocked}
                        entityKey={`${item.id}:unit`}
                        onCommit={(unit) =>
                          patchItem(selectedList.id, item.id, {
                            unit: unit || null,
                          })
                        }
                        placeholder="unit"
                        serverValue={item.unit ?? ""}
                        shouldFlushOnUnmount={() =>
                          !deletingItemIdsRef.current.has(item.id)
                        }
                      />
                    </div>
                    <div className={styles.itemRowActions}>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <button aria-label={`Move ${item.name} up`} aria-disabled={writesLocked || !isManualSort || index === 0} className={styles.iconBtn} disabled={writesLocked || (isManualSort && index === 0)} onClick={() => { if (!writesLocked && isManualSort) void movePrepItem(item.id, -1); }} type="button">
                            <ArrowUp aria-hidden="true" size={18} />
                          </button>
                        </TooltipTrigger>
                        <TooltipContent>{isManualSort ? "Move up" : "Reorder only in Manual sort"}</TooltipContent>
                      </Tooltip>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <button aria-label={`Move ${item.name} down`} aria-disabled={writesLocked || !isManualSort || index === orderedItems.length - 1} className={styles.iconBtn} disabled={writesLocked || (isManualSort && index === orderedItems.length - 1)} onClick={() => { if (!writesLocked && isManualSort) void movePrepItem(item.id, 1); }} type="button">
                            <ArrowDown aria-hidden="true" size={18} />
                          </button>
                        </TooltipTrigger>
                        <TooltipContent>{isManualSort ? "Move down" : "Reorder only in Manual sort"}</TooltipContent>
                      </Tooltip>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <button aria-label={`Remove ${item.name}`} className={`${styles.iconBtn} ${styles.itemDeleteBtn}`} disabled={writesLocked} onClick={() => { if (!writesLocked) void deleteItem(selectedList.id, item.id); }} type="button">
                            <X aria-hidden="true" size={18} />
                          </button>
                        </TooltipTrigger>
                        <TooltipContent>Remove item</TooltipContent>
                      </Tooltip>
                    </div>
                  </div>
                  <div className={styles.itemRowExtra}>
                    <div className={styles.itemExtraField}>
                      <span className={styles.itemExtraLabel}>Type</span>
                      <select
                        aria-label={`Type for ${item.name}`}
                        className={styles.itemCatSelect}
                        disabled={writesLocked}
                        onChange={(event) =>
                          void patchItem(selectedList.id, item.id, {
                            kind: event.target.value as PrepItem["kind"],
                          })
                        }
                        value={item.kind}
                      >
                        <option value="ingredient">Ingredient</option>
                        <option value="task">Task</option>
                      </select>
                    </div>
                    <div className={styles.itemExtraField}>
                      <span className={styles.itemExtraLabel}>Dish</span>
                      <BufferedInput
                        aria-label={`Dish for ${item.name}`}
                        className={styles.itemExtraInput}
                        disabled={writesLocked}
                        entityKey={`${item.id}:dish`}
                        onCommit={(dish) =>
                          patchItem(selectedList.id, item.id, {
                            dish: dish || null,
                          })
                        }
                        placeholder="Dish"
                        serverValue={item.dish ?? ""}
                        shouldFlushOnUnmount={() =>
                          !deletingItemIdsRef.current.has(item.id)
                        }
                      />
                    </div>
                    <div className={styles.itemExtraField}>
                      <span className={styles.itemExtraLabel}>
                        Ingredient Type
                      </span>
                      <BufferedInput
                        aria-label={`Ingredient type for ${item.name}`}
                        className={styles.itemExtraInput}
                        disabled={writesLocked}
                        entityKey={`${item.id}:ingredientType`}
                        onCommit={(ingredientType) =>
                          patchItem(selectedList.id, item.id, {
                            ingredientType: ingredientType || null,
                          })
                        }
                        placeholder="Type"
                        serverValue={item.ingredientType ?? item.prepGroup ?? ""}
                        shouldFlushOnUnmount={() =>
                          !deletingItemIdsRef.current.has(item.id)
                        }
                      />
                    </div>
                    <div className={styles.itemExtraField}>
                      <span className={styles.itemExtraLabel}>Notes</span>
                      <BufferedInput
                        aria-label={`Notes for ${item.name}`}
                        className={styles.itemExtraInput}
                        disabled={writesLocked}
                        entityKey={`${item.id}:notes`}
                        onCommit={(notes) =>
                          patchItem(selectedList.id, item.id, {
                            notes: notes || null,
                          })
                        }
                        placeholder="Notes"
                        serverValue={item.notes ?? ""}
                        shouldFlushOnUnmount={() =>
                          !deletingItemIdsRef.current.has(item.id)
                        }
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className={styles.editorAddRow}>
              <select
                aria-label="New prep item kind"
                className={styles.itemCatSelect}
                disabled={writesLocked}
                onChange={(event) =>
                  setNewItemKind(event.target.value as PrepItem["kind"])
                }
                value={newItemKind}
              >
                <option value="ingredient">Ingredient</option>
                <option value="task">Task</option>
              </select>
              <input
                aria-label="Add prep item"
                className={styles.editorAddInput}
                disabled={writesLocked}
                onChange={(event) => setNewItemName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    void createItem();
                  }
                }}
                placeholder="Add a prep item..."
                value={newItemName}
              />
              <button
                className={styles.btnAddItem}
                disabled={writesLocked}
                onClick={() => { if (!writesLocked) void createItem(); }}
                type="button"
              >
                + Add
              </button>
            </div>
          </div>
        ) : (
          <div className={styles.editorPlaceholder}>
            <CookingPot
              aria-hidden="true"
              className={styles.editorPlaceholderIcon}
              size={40}
            />
            <p className={styles.editorPlaceholderText}>
              Select a prep list to edit it.
            </p>
          </div>
        )}
      </div>

      <AlertDialog
        onOpenChange={(open) => {
          if (!open && !isDeletingList) {
            setDeleteCandidateId(null);
          }
        }}
        open={Boolean(deleteCandidate)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete List</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteCandidate
                ? `Are you sure you want to delete ${deleteCandidate.name}? This cannot be undone.`
                : "This action cannot be undone."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
              <AlertDialogCancel asChild>
              <Button disabled={isDeletingList} type="button" variant="outline">
                Cancel
              </Button>
            </AlertDialogCancel>
            <AlertDialogAction asChild>
              <Button
                disabled={writesLocked || isDeletingList || !deleteCandidate}
                onClick={() => void confirmDeleteList()}
                type="button"
                variant="accent"
              >
                {isDeletingList ? "Deleting..." : "Delete"}
              </Button>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {showModal ? (
        <ModalShell
          open
          bodyClassName={styles.newListBody}
          closeDisabled={isSubmittingList}
          onClose={() => setShowModal(false)}
          title="Create Prep List"
          footerLeft={
            <button
              className={styles.btnGhost}
              onClick={() => setShowModal(false)}
              type="button"
            >
              Cancel
            </button>
          }
          footerRight={
            <button
              className={styles.btnCreate}
              disabled={writesLocked || isSubmittingList}
              onClick={() => void submitNewList()}
              type="button"
            >
              {isSubmittingList
                ? draftMode === "manual"
                  ? "Creating..."
                  : "Generating..."
                : draftMode === "manual"
                  ? "Create List"
                  : "Generate List"}
            </button>
          }
        >
          <fieldset className="m-0 min-w-0 border-0 p-0" disabled={writesLocked}>
          <div className={styles.formGroup}>
            <label className={styles.formLabel}>Mode</label>
            <div className={styles.inlineActionRow}>
              <button
                className={
                  draftMode === "generated" ? styles.btnShop : styles.btnGhost
                }
                onClick={() => setDraftMode("generated")}
                type="button"
              >
                Generate
              </button>
              <button
                className={
                  draftMode === "manual" ? styles.btnShop : styles.btnGhost
                }
                onClick={() => setDraftMode("manual")}
                type="button"
              >
                Manual
              </button>
            </div>
          </div>

          <div className={styles.formGroup}>
            <label className={styles.formLabel}>Name</label>
            <input
              aria-label="Prep list name"
              className={styles.formInput}
              onChange={(event) => setNewName(event.target.value)}
              value={newName}
            />
          </div>

          {draftMode === "manual" ? (
            <div className={styles.formGroup}>
              <label className={styles.formLabel}>Date</label>
              <label className={styles.formCheckboxRow}>
                <input
                  aria-label="Ongoing prep list"
                  checked={newOngoing}
                  className={styles.formCheckbox}
                  onChange={(event) => setNewOngoing(event.target.checked)}
                  type="checkbox"
                />
                Ongoing list (no date)
              </label>
              <input
                aria-label="Prep list date"
                className={styles.formInput}
                disabled={newOngoing}
                onChange={(event) => setNewDate(event.target.value)}
                type="date"
                value={newDate}
              />
            </div>
          ) : (
            <>
              {duplicateSourceLists.length > 0 ? (
                <div className={styles.warningCard}>
                  <div className={styles.warningTitle}>
                    Duplicate Source Warning
                  </div>
                  <div className={styles.warningText}>
                    A prep list already exists for this source:{" "}
                    {duplicateSourceLists.map((list) => list.name).join(", ")}.
                    You can still create another one, or regenerate the existing
                    list from its editor.
                  </div>
                </div>
              ) : null}

              <div className={styles.formGroup}>
                <label className={styles.formLabel}>Source</label>
                <select
                  aria-label="Prep source"
                  className={styles.formInput}
                  onChange={(event) =>
                    setGeneratedMode(event.target.value as GeneratedMode)
                  }
                  value={generatedMode}
                >
                  <option value="single-meal">Single meal</option>
                  <option value="meal-slot">Meal slot</option>
                  <option value="day">Entire day</option>
                  <option value="week">Entire week</option>
                  <option value="month">Entire month</option>
                  <option value="date-range">Date range</option>
                  <option value="historical">Historical range</option>
                </select>
              </div>

              {generatedMode === "day" ||
              generatedMode === "week" ||
              generatedMode === "month" ||
              generatedMode === "meal-slot" ? (
                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>Anchor date</label>
                  <input
                    aria-label="Anchor date"
                    className={styles.formInput}
                    onChange={(event) => setRangeAnchor(event.target.value)}
                    type="date"
                    value={rangeAnchor}
                  />
                </div>
              ) : null}

              {generatedMode === "date-range" ||
              generatedMode === "historical" ? (
                <div className="grid gap-3 md:grid-cols-2">
                  <div className={styles.formGroup}>
                    <label className={styles.formLabel}>From</label>
                    <input
                      aria-label="Range start"
                      className={styles.formInput}
                      onChange={(event) => setRangeFrom(event.target.value)}
                      type="date"
                      value={rangeFrom}
                    />
                  </div>
                  <div className={styles.formGroup}>
                    <label className={styles.formLabel}>To</label>
                    <input
                      aria-label="Range end"
                      className={styles.formInput}
                      onChange={(event) => setRangeTo(event.target.value)}
                      type="date"
                      value={rangeTo}
                    />
                  </div>
                </div>
              ) : null}

              {generatedMode === "single-meal" ? (
                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>Meal</label>
                  <input
                    aria-label="Search nearby meals"
                    className={styles.formInput}
                    onChange={(event) => setMealSearch(event.target.value)}
                    placeholder="Search nearby meals"
                    value={mealSearch}
                  />
                  <div className={styles.pickerGrid}>
                    {filteredMeals.map((meal) => (
                      <button
                        className={`${styles.pickerCard} ${selectedMealId === meal.id ? styles.pickerCardSelected : ""}`}
                        key={meal.id}
                        onClick={() => setSelectedMealId(meal.id)}
                        type="button"
                      >
                        <div className={styles.pickerTitle}>{meal.name}</div>
                        <div className={styles.pickerMeta}>
                          {meal.mealType} ·{" "}
                          {meal.date
                            ? formatPrepDate(meal.date)
                            : "Unscheduled"}
                        </div>
                      </button>
                    ))}
                  </div>
                  {selectedSingleMeal ? (
                    <div className={styles.warningCard}>
                      <div className={styles.warningTitle}>Selected Meal</div>
                      <div className={styles.warningText}>
                        {selectedSingleMeal.name} ·{" "}
                        {selectedSingleMeal.mealType} ·{" "}
                        {selectedSingleMeal.date
                          ? formatPrepDate(selectedSingleMeal.date)
                          : "Unscheduled"}
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {generatedMode === "meal-slot" ? (
                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>Meal slot</label>
                  <select
                    aria-label="Meal slot"
                    className={styles.formInput}
                    onChange={(event) => setMealType(event.target.value)}
                    value={mealType}
                  >
                    <option value="BREAKFAST">Breakfast</option>
                    <option value="LUNCH">Lunch</option>
                    <option value="DINNER">Dinner</option>
                    <option value="SNACK">Snack</option>
                  </select>
                  <div className={styles.warningCard}>
                    <div className={styles.warningTitle}>Slot Preview</div>
                    <div className={styles.warningText}>
                      {slotPreviewMeals.length > 0
                        ? slotPreviewMeals.map((meal) => meal.name).join(", ")
                        : `No meals found in ${mealType} for ${rangeAnchor}`}
                    </div>
                  </div>
                </div>
              ) : null}

              <div className="grid gap-3 md:grid-cols-2">
                <label className={styles.formCheckboxRow}>
                  <input
                    checked={includeIngredients}
                    className={styles.formCheckbox}
                    onChange={(event) =>
                      setIncludeIngredients(event.target.checked)
                    }
                    type="checkbox"
                  />
                  Include ingredients
                </label>
                <label className={styles.formCheckboxRow}>
                  <input
                    checked={includeTasks}
                    className={styles.formCheckbox}
                    onChange={(event) => setIncludeTasks(event.target.checked)}
                    type="checkbox"
                  />
                  Include prep tasks
                </label>
                <label className={styles.formCheckboxRow}>
                  <input
                    checked={includeQuantities}
                    className={styles.formCheckbox}
                    onChange={(event) =>
                      setIncludeQuantities(event.target.checked)
                    }
                    type="checkbox"
                  />
                  Include quantities
                </label>
                <label className={styles.formCheckboxRow}>
                  <input
                    checked={includeTypes}
                    className={styles.formCheckbox}
                    onChange={(event) => setIncludeTypes(event.target.checked)}
                    type="checkbox"
                  />
                  Include type labels
                </label>
                <label className={styles.formCheckboxRow}>
                  <input
                    checked={includeSourceLabels}
                    className={styles.formCheckbox}
                    onChange={(event) =>
                      setIncludeSourceLabels(event.target.checked)
                    }
                    type="checkbox"
                  />
                  Include source dish labels
                </label>
                <label className={styles.formCheckboxRow}>
                  <input
                    checked={excludePantryStaples}
                    className={styles.formCheckbox}
                    onChange={(event) =>
                      setExcludePantryStaples(event.target.checked)
                    }
                    type="checkbox"
                  />
                  Exclude pantry staples
                </label>
              </div>
            </>
          )}
          </fieldset>
        </ModalShell>
      ) : null}

      {showNotesModal && selectedList ? (
        <ModalShell
          open
          bodyClassName={styles.notesModalBody}
          className={styles.notesModal}
          onClose={closeNotesModal}
          title="Prep List Notes"
          footerRight={
            <button
              className={styles.btnCreate}
              onClick={closeNotesModal}
              type="button"
            >
              Done
            </button>
          }
        >
          <div className={styles.notesModalMeta}>{selectedList.name}</div>
          <textarea
            aria-label="Prep list detailed notes"
            className={styles.notesModalInput}
            disabled={writesLocked}
            onChange={(event) => {
              const nextValue = event.target.value;
              setNotesDraft(nextValue);
              scheduleListNotesSave(selectedList.id, nextValue);
            }}
            placeholder="Add detailed prep notes for this list..."
            rows={12}
            value={notesDraft}
          />
        </ModalShell>
      ) : null}
    </>
  );
}
