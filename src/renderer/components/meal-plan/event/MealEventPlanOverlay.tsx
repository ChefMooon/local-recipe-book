import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { useNavigate, useSearchParams } from "react-router";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { VisualIcon } from "@/components/ui/icon";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { ApiError } from "@/lib/api";
import { formatMealEventDay, toDateInputValue } from "@/lib/calendar";
import { SegmentedControl } from "@/components/settings/SegmentedControl";
import {
  MEAL_EVENT_ICON_REGISTRY,
  MEAL_EVENT_PLAN_ICON_REGISTRY,
} from "@/lib/icon-registry";
import {
  useAddMealEventDishes,
  useDeleteMealEvent,
  useMarkDishDone,
  useMealEventGraph,
  useRemoveMealEventDish,
  useResetMealEventDishChecklist,
  useTickDish,
  useTickItem,
  useUpdateMealEvent,
  useUpdateMealEventDish,
  useUpdateMealEventLayout,
} from "@/lib/meal-events-api";
import { useIsPhone, useMediaQuery } from "@/lib/use-media-query";
import {
  MEAL_EVENT_NAME_MAX,
  MEAL_EVENT_NOTES_MAX,
} from "@shared/schemas/meal-event-schemas";
import {
  autoLayout,
  getEventProgress,
  isLiveDish,
  itemsForDish,
} from "@shared/meal-event-graph";
import type {
  MealEventDishView,
  MealEventGraph,
} from "@shared/meal-event-types";

import {
  MenuItem,
  PopoverMenu,
  trackEdit,
  type EditStatus,
} from "./DishChecklist";
import { DishNodeActionsContext } from "./DishNode";
import { DishSheet } from "./DishSheet";
import { EventCanvas, type EventCanvasHandle } from "./EventCanvas";
import { EventConfirmPanel } from "./EventConfirmPanel";
import { EventNowList, resolveFocusDayKey } from "./EventNowList";
import { useEventCollapseState } from "./use-event-collapse";
import planStyles from "./event-plan.module.css";

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface MealEventPlanOverlayProps {
  eventId: string;
  /** Offline / locked: ticking and layout changes are paused. */
  writesDisabled: boolean;
  onClose: () => void;
}

function formatMealType(mealType: string): string {
  return mealType
    .toLowerCase()
    .split(/[_\s]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

const COMPACT_TOOLBAR_QUERY = "(max-width: 1023px)";

type PlanView = "canvas" | "list";

type ConfirmState =
  | { kind: "reset"; dish: MealEventDishView }
  | { kind: "remove"; dish: MealEventDishView }
  | { kind: "delete" };

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

function confirmMessage(confirm: ConfirmState, graph: MealEventGraph): string {
  if (confirm.kind === "delete") {
    const meals = graph.dishes.filter((dish) => dish.mealId !== null).length;
    return `Delete ${graph.event.name}? The plan, checklists and arrows will be deleted. The ${plural(meals, "meal")} stay on your calendar.`;
  }
  const dishName = confirm.dish.name ?? "this dish";
  if (confirm.kind === "reset") {
    return `Replace ${dishName}'s checklist with its current steps? Edits and ticks for this dish will be lost.`;
  }
  const arrows = graph.arrows.filter(
    (arrow) =>
      arrow.sourceDishId === confirm.dish.id ||
      arrow.targetDishId === confirm.dish.id
  ).length;
  return `Remove ${dishName} from ${graph.event.name}? Its event checklist and ${plural(arrows, "arrow")} will be deleted. The meal stays on your calendar.`;
}

function confirmLabel(confirm: ConfirmState): string {
  if (confirm.kind === "remove") return "Remove dish";
  if (confirm.kind === "delete") return "Delete event";
  return "Reset checklist";
}

function ToolbarIconButton({
  label,
  icon,
  onClick,
  disabled,
}: {
  label: string;
  icon: (typeof MEAL_EVENT_PLAN_ICON_REGISTRY)[keyof typeof MEAL_EVENT_PLAN_ICON_REGISTRY];
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          aria-label={label}
          className={planStyles.toolbarButton}
          disabled={disabled}
          onClick={onClick}
          size="icon"
          type="button"
          variant="ghost"
        >
          <VisualIcon aria-hidden="true" icon={icon} size={20} />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

export function MealEventPlanOverlay({
  eventId,
  writesDisabled,
  onClose,
}: MealEventPlanOverlayProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const mountedRef = useRef(true);
  const canvasRef = useRef<EventCanvasHandle | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [selectedDishId, setSelectedDishId] = useState<string | null>(null);
  const [pendingEdits, setPendingEdits] = useState(0);
  const [editFailed, setEditFailed] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const renameDone = useRef(false);
  const notesTriggerRef = useRef<HTMLButtonElement | null>(null);
  const notesPanelRef = useRef<HTMLDivElement | null>(null);
  const notesTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [notesOpen, setNotesOpen] = useState(false);
  const [notesPosition, setNotesPosition] = useState<{ top: number; left: number; maxHeight: number } | null>(null);
  const [notesDraft, setNotesDraft] = useState("");
  const notesDraftRef = useRef("");
  const confirmedNotesRef = useRef<string | null>(null);
  const notesInitializedRef = useRef(false);
  const notesConfirmedAtRef = useRef(0);
  const notesIgnoreInFlightRefetchRef = useRef(false);
  const notesDataUpdatedAtRef = useRef(0);
  const notesIsFetchingRef = useRef(false);
  const [notesSaving, setNotesSaving] = useState(false);
  const notesSaveRef = useRef<Promise<void> | null>(null);
  const notesRetryRef = useRef(false);
  const [notesSaveFailed, setNotesSaveFailed] = useState(false);
  const notesFailedRef = useRef(false);
  const parentClosePendingRef = useRef(false);
  const notesOpenRef = useRef(false);
  notesOpenRef.current = notesOpen;
  const compact = useMediaQuery(COMPACT_TOOLBAR_QUERY);
  const phone = useIsPhone();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  // `?view=list` (reminder chip) and phones open on the list; everything else on the canvas.
  const openedFromReminder = useRef(searchParams.get("view") === "list");
  const [chosenView, setChosenView] = useState<PlanView | null>(
    openedFromReminder.current ? "list" : null
  );
  const view: PlanView = chosenView ?? (phone ? "list" : "canvas");

  const query = useMealEventGraph(eventId, { live: true });
  notesDataUpdatedAtRef.current = query.dataUpdatedAt;
  notesIsFetchingRef.current = query.isFetching;
  const tick = useTickItem();
  const tickDish = useTickDish();
  const layout = useUpdateMealEventLayout();
  const updateEvent = useUpdateMealEvent();
  const deleteEvent = useDeleteMealEvent();
  const addDishes = useAddMealEventDishes();
  const removeDish = useRemoveMealEventDish();
  const resetChecklist = useResetMealEventDishChecklist();
  const updateDish = useUpdateMealEventDish();
  const markDishDone = useMarkDishDone();
  const graph = query.data;
  const { collapsedDishIds, toggleDish, setAllCollapsed } =
    useEventCollapseState(eventId);

  // Focus, scroll lock and focus restore. Focus moves to the dialog container so
  // the Close button does not show a focus ring or tooltip on open; the opener gets it back.
  useEffect(() => {
    mountedRef.current = true;
    const opener =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const body = document.body;
    const previousOverflow = body.style.overflow;
    body.style.overflow = "hidden";
    rootRef.current?.focus();
    return () => {
      mountedRef.current = false;
      body.style.overflow = previousOverflow;
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  // Escape and Tab. The overlay is the only layer for now; later layers
  // (menus, dialogs) should call preventDefault on Escape to claim it first.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.key === "Escape") {
        event.preventDefault();
        requestCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const root = rootRef.current;
      if (!root) return;
      const focusable = Array.from(
        root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
      );
      if (focusable.length === 0) {
        event.preventDefault();
        root.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (!root.contains(active)) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && (active === first || active === root)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const notFound =
    query.error instanceof ApiError && query.error.status === 404;
  const loadFailed = Boolean(query.error) && !notFound && !graph;
  const progress = graph ? getEventProgress(graph) : null;
  const saving =
    tick.isPending ||
    tickDish.isPending ||
    layout.isPending ||
    pendingEdits > 0;
  const saveFailed =
    tick.isError || tickDish.isError || layout.isError || editFailed;
  const pendingItemId = tick.isPending
    ? (tick.variables?.itemId ?? null)
    : null;
  const pendingDishId = tickDish.isPending
    ? (tickDish.variables?.dishId ?? null)
    : null;

  const handleEditStatus = useCallback((status: EditStatus) => {
    if (!mountedRef.current) return;
    if (status === "start") {
      setPendingEdits((count) => count + 1);
      setEditFailed(false);
      return;
    }
    setPendingEdits((count) => Math.max(0, count - 1));
    if (status === "error") setEditFailed(true);
  }, []);

  const graphRef = useRef(graph);
  graphRef.current = graph;
  const writesDisabledRef = useRef(writesDisabled);
  writesDisabledRef.current = writesDisabled;
  const markDishDoneMutateAsync = markDishDone.mutateAsync;
  const tickDishMutateAsync = tickDish.mutateAsync;
  const updateEventMutateAsync = updateEvent.mutateAsync;

  const setNotes = (value: string) => {
    notesDraftRef.current = value;
    setNotesDraft(value);
    notesFailedRef.current = false;
  };

  const saveNotes = useCallback(() => {
    if (notesSaveRef.current) return notesSaveRef.current;
    const current = notesDraftRef.current.trim() ? notesDraftRef.current : null;
    if (!notesRetryRef.current && current === confirmedNotesRef.current) return Promise.resolve();
    if (writesDisabledRef.current) return Promise.resolve();
    const saveStartedAt = query.dataUpdatedAt;
    notesIgnoreInFlightRefetchRef.current = notesIgnoreInFlightRefetchRef.current || query.isFetching;
    const saveLoop = async () => {
      while (true) {
        const raw = notesDraftRef.current;
        const next = raw.trim() ? raw : null;
        if ((next === confirmedNotesRef.current && !notesRetryRef.current) || (next !== null && next.length > MEAL_EVENT_NOTES_MAX)) return;
        handleEditStatus("start");
        notesFailedRef.current = false;
        try {
          await updateEventMutateAsync({ eventId, input: { notes: next } });
          confirmedNotesRef.current = next;
          notesConfirmedAtRef.current = Date.now();
          if (!notesIsFetchingRef.current || (
            notesDataUpdatedAtRef.current > saveStartedAt &&
            graphRef.current?.event.notes === next
          )) {
            notesIgnoreInFlightRefetchRef.current = false;
          }
          notesRetryRef.current = false;
          setNotesSaveFailed(false);
          handleEditStatus("done");
        } catch {
          handleEditStatus("error");
          if (mountedRef.current) setNotesSaveFailed(true);
          notesFailedRef.current = true;
          notesRetryRef.current = true;
          return;
        }
        const latest = notesDraftRef.current.trim() ? notesDraftRef.current : null;
        if (latest === confirmedNotesRef.current) return;
      }
    };
    if (mountedRef.current) setNotesSaving(true);
    const request = saveLoop().finally(() => {
      notesSaveRef.current = null;
      if (mountedRef.current) setNotesSaving(false);
      const latest = notesDraftRef.current.trim() ? notesDraftRef.current : null;
      const eligible = latest === null || latest.length <= MEAL_EVENT_NOTES_MAX;
      if (mountedRef.current) setNotesSaving(false);
      if ((latest !== confirmedNotesRef.current || notesRetryRef.current) && eligible && !writesDisabledRef.current && !notesFailedRef.current) void saveNotes();
    });
    notesSaveRef.current = request;
    return request;
  }, [eventId, handleEditStatus, query.dataUpdatedAt, query.isFetching, updateEventMutateAsync]);

  const closeNotes = useCallback((restoreFocus = false) => {
    const current = notesDraftRef.current.trim() ? notesDraftRef.current : null;
    if (writesDisabledRef.current && current !== confirmedNotesRef.current) {
      setNotesSaveFailed(true);
      return;
    }
    setNotesOpen(false);
    setNotesPosition(null);
    void saveNotes();
    if (restoreFocus) notesTriggerRef.current?.focus();
  }, [saveNotes]);

  const requestClose = useCallback(() => {
    if (parentClosePendingRef.current) return;
    const raw = notesDraftRef.current;
    const next = raw.trim() ? raw : null;
    const dirty = next !== confirmedNotesRef.current;
    const hasPendingSave = notesSaveRef.current !== null || notesRetryRef.current;
    if (dirty && next !== null && next.length > MEAL_EVENT_NOTES_MAX) {
      const rect = notesTriggerRef.current?.getBoundingClientRect();
      if (rect) setNotesPosition({ top: Math.max(8, rect.bottom + 4), left: Math.max(8, rect.left), maxHeight: Math.max(120, window.innerHeight - 16) });
      setNotesOpen(true);
      notesTextareaRef.current?.focus({ preventScroll: true });
      return;
    }
    if (dirty && writesDisabledRef.current) {
      setNotesSaveFailed(true);
      if (!notesPosition) {
        const rect = notesTriggerRef.current?.getBoundingClientRect();
        if (rect) setNotesPosition({ top: Math.max(8, rect.bottom + 4), left: Math.max(8, rect.left), maxHeight: Math.max(120, window.innerHeight - 16) });
      }
      setNotesOpen(true);
      return;
    }
    if (notesOpenRef.current || dirty) {
      setNotesOpen(false);
      setNotesPosition(null);
    }
    if (dirty || hasPendingSave) {
      parentClosePendingRef.current = true;
      void saveNotes().then(() => {
        parentClosePendingRef.current = false;
        if (!notesFailedRef.current) onCloseRef.current();
      });
      return;
    }
    onCloseRef.current();
  }, [notesPosition, saveNotes]);
  const requestCloseRef = useRef(requestClose);
  requestCloseRef.current = requestClose;

  useEffect(() => {
    if (!graph) return;
    const serverNotes = graph.event.notes;
    if (!notesInitializedRef.current) {
      notesInitializedRef.current = true;
      confirmedNotesRef.current = serverNotes;
      notesDraftRef.current = serverNotes ?? "";
      setNotesDraft(serverNotes ?? "");
    } else if (query.dataUpdatedAt > notesConfirmedAtRef.current) {
      if (notesIgnoreInFlightRefetchRef.current) {
        notesIgnoreInFlightRefetchRef.current = false;
        return;
      }
      if (notesSaveRef.current || notesOpenRef.current || notesSaveFailed) return;
      const wasUnchanged = notesDraftRef.current === (confirmedNotesRef.current ?? "");
      if (wasUnchanged) {
        confirmedNotesRef.current = serverNotes;
        notesDraftRef.current = serverNotes ?? "";
        setNotesDraft(serverNotes ?? "");
      }
      notesConfirmedAtRef.current = query.dataUpdatedAt;
    } else if (notesIgnoreInFlightRefetchRef.current) {
      // A refetch with an equal timestamp cannot be proven newer than the save.
      // Consume it so it does not cause the next genuinely newer refresh to be ignored.
      notesIgnoreInFlightRefetchRef.current = false;
    }
  }, [graph, notesSaveFailed, query.dataUpdatedAt]);

  useEffect(() => {
    if (!notesOpen) return;
    const trigger = notesTriggerRef.current;
    const panel = notesPanelRef.current;
    if (!trigger || !panel) return;
    const rect = trigger.getBoundingClientRect();
    const width = Math.min(272, window.innerWidth - 16);
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    const maxHeight = Math.max(120, window.innerHeight - 16);
    const measuredHeight = Math.min(panel.scrollHeight, maxHeight);
    let top = rect.bottom + 4;
    if (top + measuredHeight > window.innerHeight - 8) {
      const above = rect.top - measuredHeight - 4;
      top = above >= 8 ? above : Math.max(8, window.innerHeight - measuredHeight - 8);
    }
    setNotesPosition({ top, left, maxHeight });
    notesTextareaRef.current?.focus({ preventScroll: true });
  }, [notesOpen]);

  useEffect(() => {
    if (!notesOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      closeNotes(true);
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (notesPanelRef.current?.contains(target) || notesTriggerRef.current?.contains(target)) return;
      closeNotes(false);
    };
    const onResize = () => closeNotes(false);
    window.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("resize", onResize);
    };
  }, [closeNotes, notesOpen]);

  const handleMarkAllDone = useCallback(
    (dish: MealEventDishView) => {
      const currentGraph = graphRef.current;
      if (!currentGraph || writesDisabledRef.current) return;
      const dishItems = currentGraph.items.filter(
        (item) => item.dishId === dish.id
      );
      if (dishItems.length === 0) {
        const currentDish = currentGraph.dishes.find((d) => d.id === dish.id);
        if (
          !currentDish ||
          !isLiveDish(currentDish) ||
          currentDish.doneAt !== null
        ) {
          return;
        }
        trackEdit(
          handleEditStatus,
          tickDishMutateAsync({ eventId, dishId: dish.id, done: true })
        );
        return;
      }
      const itemIds = dishItems
        .filter((item) => item.doneAt === null)
        .map((item) => item.id);
      if (itemIds.length === 0) return;
      trackEdit(
        handleEditStatus,
        markDishDoneMutateAsync({ eventId, itemIds })
      );
    },
    [eventId, handleEditStatus, markDishDoneMutateAsync, tickDishMutateAsync]
  );

  const handleOpenRecipe = useCallback(
    (recipeId: string) => {
      navigate(`/recipes/${recipeId}`);
    },
    [navigate]
  );

  const actions = useMemo(
    () => ({
      onEditStatus: handleEditStatus,
      onMarkAllDone: handleMarkAllDone,
      onOpenRecipe: handleOpenRecipe,
      onRequestReset: (dish: MealEventDishView) =>
        setConfirm({ kind: "reset", dish }),
      onRequestRemove: (dish: MealEventDishView) =>
        setConfirm({ kind: "remove", dish }),
    }),
    [handleEditStatus, handleMarkAllDone, handleOpenRecipe]
  );

  const runConfirmed = () => {
    if (!confirm || writesDisabled) return;
    const current = confirm;
    const request =
      current.kind === "reset"
        ? resetChecklist.mutateAsync({ eventId, dishId: current.dish.id })
        : current.kind === "remove"
          ? removeDish.mutateAsync({ eventId, dishId: current.dish.id })
          : deleteEvent.mutateAsync(eventId);
    setConfirmBusy(true);
    trackEdit(handleEditStatus, request);
    request.then(
      () => {
        setConfirmBusy(false);
        setConfirm(null);
        if (current.kind === "delete") requestCloseRef.current();
      },
      () => {
        setConfirmBusy(false);
        setConfirm(null);
      }
    );
  };

  const finishRename = (save: boolean) => {
    if (renameDone.current) return;
    renameDone.current = true;
    setRenaming(false);
    const name = nameDraft.trim();
    if (save && name && graph && name !== graph.event.name) {
      trackEdit(
        handleEditStatus,
        updateEvent.mutateAsync({ eventId, input: { name } })
      );
    }
  };

  const liveDishes = graph ? graph.dishes.filter(isLiveDish) : [];
  const collapsibleDishIds = graph
    ? liveDishes
        .filter((dish) => graph.items.some((item) => item.dishId === dish.id))
        .map((dish) => dish.id)
    : [];
  const allCollapsed =
    collapsibleDishIds.length > 0 &&
    collapsibleDishIds.every((dishId) => collapsedDishIds.has(dishId));
  const allCollapseLabel = allCollapsed ? "Expand all" : "Collapse all";
  const allCollapseIcon = allCollapsed
    ? MEAL_EVENT_PLAN_ICON_REGISTRY["expand-all"]
    : MEAL_EVENT_PLAN_ICON_REGISTRY["collapse-all"];
  const toggleAllCollapsed = () => {
    if (!graph || collapsibleDishIds.length === 0) return;
    setAllCollapsed(collapsibleDishIds, !allCollapsed);
  };
  const allDetailsVisible =
    liveDishes.length > 0 && liveDishes.every((dish) => dish.detailsVisible);
  const allDetailsLabel = allDetailsVisible
    ? "Hide all details"
    : "Show all details";
  const setAllDetails = () => {
    if (!graph || writesDisabled || liveDishes.length === 0) return;
    const detailsVisible = !allDetailsVisible;
    for (const dish of liveDishes) {
      if (dish.detailsVisible === detailsVisible) continue;
      trackEdit(
        handleEditStatus,
        updateDish.mutateAsync({
          eventId,
          dishId: dish.id,
          input: { detailsVisible },
        })
      );
    }
  };
  const detailsIcon = allDetailsVisible
    ? MEAL_EVENT_PLAN_ICON_REGISTRY["eye-off"]
    : MEAL_EVENT_PLAN_ICON_REGISTRY.eye;

  const handleTick = (itemId: string, done: boolean) => {
    if (writesDisabled) return;
    tick.mutate({ eventId, itemId, done });
  };

  const handleTickDish = (dishId: string, done: boolean) => {
    if (writesDisabled) return;
    tickDish.mutate({ eventId, dishId, done });
  };

  const handleTidy = () => {
    if (writesDisabled || !graph) return;
    const heights = canvasRef.current?.getNodeHeights();
    const positions = autoLayout(graph, { heights });
    layout.mutate(
      { eventId, input: { positions } },
      { onSuccess: () => canvasRef.current?.fit(positions) }
    );
  };

  const showCanvasTools = view === "canvas";
  const sheetDish =
    phone && graph
      ? graph.dishes.find((dish) => dish.id === selectedDishId)
      : undefined;
  const focusDayKey =
    openedFromReminder.current && graph
      ? resolveFocusDayKey(graph, toDateInputValue(new Date()), searchParams.get("day"))
      : undefined;

  let body: ReactNode;
  if (notFound) {
    body = (
      <div className={planStyles.view}>
        <div className={planStyles.centered}>
          <p className="m-0">This event no longer exists</p>
          <Button onClick={onClose} type="button" variant="outline">
            Close
          </Button>
        </div>
      </div>
    );
  } else if (loadFailed) {
    body = (
      <div className={planStyles.view}>
        <div className={planStyles.centered}>
          <div
            className={`${planStyles.banner} ${planStyles.bannerError}`}
            role="alert"
          >
            <span>Couldn&apos;t load this event.</span>
            <button
              className={planStyles.bannerButton}
              onClick={() => void query.refetch()}
              type="button"
            >
              Retry
            </button>
          </div>
        </div>
      </div>
    );
  } else if (!graph) {
    body = (
      <div aria-busy="true" className={planStyles.view}>
        <div className={planStyles.skeletons} data-testid="event-plan-skeleton">
          <div className={planStyles.skeleton} />
          <div className={planStyles.skeleton} />
          <div className={planStyles.skeleton} />
        </div>
      </div>
    );
  } else {
    body =
      view === "list" ? (
        <div className={planStyles.listView}>
          <EventNowList
            graph={graph}
            onTickDish={handleTickDish}
            onTickItem={handleTick}
            pendingDishId={pendingDishId}
            pendingItemId={pendingItemId}
            scrollToDayKey={focusDayKey}
            writesDisabled={writesDisabled}
          />
        </div>
      ) : (
        <EventCanvas
          collapsedDishIds={collapsedDishIds}
          graph={graph}
          onSelect={setSelectedDishId}
          onToggleCollapse={toggleDish}
          onTickDish={handleTickDish}
          onTickItem={handleTick}
          pendingDishId={pendingDishId}
          pendingItemId={pendingItemId}
          readOnly={writesDisabled || phone}
          ref={canvasRef}
          selectedDishId={selectedDishId}
        />
      );
  }

  const toolbarDisabled = !graph || notFound;

  return createPortal(
    <TooltipProvider delayDuration={300}>
      <div
        aria-labelledby="event-plan-title"
        aria-modal="true"
        className={`${planStyles.overlay} fixed inset-0 z-[1060]`}
        data-event-plan-root=""
        ref={rootRef}
        role="dialog"
        tabIndex={-1}
      >
        <header className={planStyles.header}>
          <span aria-hidden="true" className={planStyles.headerBadge}>
            <VisualIcon
              aria-hidden="true"
              className={planStyles.headerBadgeIcon}
              icon={MEAL_EVENT_ICON_REGISTRY.event}
              size={18}
            />
          </span>
          <div className={planStyles.headerText}>
            <p className={planStyles.eyebrow}>
              {graph
                ? `Event plan · ${formatMealEventDay(graph.event.date)} · ${formatMealType(graph.event.mealType)}`
                : "Event plan"}
            </p>
            {renaming ? (
              <Input
                aria-label="Event name"
                autoFocus
                className={planStyles.renameInput}
                maxLength={MEAL_EVENT_NAME_MAX}
                onBlur={() => finishRename(true)}
                onChange={(event) => setNameDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    finishRename(true);
                  } else if (event.key === "Escape") {
                    event.preventDefault();
                    finishRename(false);
                  }
                }}
                value={nameDraft}
              />
            ) : null}
            <h2
              className={planStyles.title}
              hidden={renaming}
              id="event-plan-title"
            >
              {graph?.event.name ?? (notFound ? "Event" : "Loading...")}
            </h2>
          </div>
          {graph ? (
            <div className={planStyles.notesControl}>
              <Button
                aria-controls="event-notes-panel"
                aria-expanded={notesOpen}
                aria-label={notesDraft.trim() ? "Notes, has notes" : "Notes"}
                className={planStyles.notesTrigger}
                onClick={() => {
                  if (notesOpen) closeNotes(true);
                  else {
                    const retryNotes = notesSaveFailed;
                    const current = graph.event.notes ?? "";
                    if (!notesInitializedRef.current) {
                      notesInitializedRef.current = true;
                      confirmedNotesRef.current = graph.event.notes;
                      setNotes(current);
                    }
                    const rect = notesTriggerRef.current?.getBoundingClientRect();
                    if (rect) {
                      const width = Math.min(272, window.innerWidth - 16);
                      setNotesPosition({
                        top: Math.max(8, Math.min(rect.bottom + 4, window.innerHeight - 120)),
                        left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
                        maxHeight: Math.max(120, window.innerHeight - 16),
                      });
                    }
                    setNotesOpen(true);
                    if (retryNotes) {
                      notesFailedRef.current = false;
                      void saveNotes();
                    }
                  }
                }}
                ref={notesTriggerRef}
                type="button"
                variant="outline"
              >
                Notes
                {notesDraft.trim() ? <span aria-hidden="true" className={planStyles.notesDot} /> : null}
              </Button>
              {notesOpen && notesPosition
                ? createPortal(
                    <div
                      aria-labelledby="event-notes-label"
                      className={planStyles.notesPanel}
                      id="event-notes-panel"
                      onBlur={(event) => {
                        const next = event.relatedTarget as Node | null;
                        if (next && (notesPanelRef.current?.contains(next) || notesTriggerRef.current?.contains(next))) return;
                        closeNotes(false);
                      }}
                      onClick={(event) => event.stopPropagation()}
                      ref={notesPanelRef}
                      role="group"
                      style={{ top: notesPosition.top, left: notesPosition.left, width: Math.min(272, window.innerWidth - 16), maxHeight: notesPosition.maxHeight }}
                    >
                      <label className={planStyles.notesLabel} htmlFor="event-notes-textarea" id="event-notes-label">Notes</label>
                      <Textarea
                        aria-describedby={[
                          notesDraft.length > MEAL_EVENT_NOTES_MAX ? "event-notes-hint" : "",
                          notesSaveFailed ? "event-notes-error" : "",
                        ].filter(Boolean).join(" ") || undefined}
                        className={planStyles.notesTextarea}
                        maxLength={MEAL_EVENT_NOTES_MAX}
                        onChange={(event) => setNotes(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key !== "Tab") return;
                          event.preventDefault();
                          const root = rootRef.current;
                          const trigger = notesTriggerRef.current;
                          if (!root || !trigger) return;
                          const focusable = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
                            .filter((element) => !notesPanelRef.current?.contains(element));
                          const triggerIndex = focusable.indexOf(trigger);
                          const nextIndex = triggerIndex + (event.shiftKey ? -1 : 1);
                          const target = focusable[nextIndex] ?? focusable[event.shiftKey ? focusable.length - 1 : 0];
                          closeNotes(false);
                          target?.focus();
                        }}
                        readOnly={writesDisabled}
                        ref={notesTextareaRef}
                        value={notesDraft}
                        id="event-notes-textarea"
                      />
                      <span aria-live="polite" className={planStyles.notesStatus} role="status">
                        {notesSaving ? "Saving..." : ""}
                      </span>
                      {notesDraft.length > MEAL_EVENT_NOTES_MAX ? (
                        <p className={planStyles.notesHint} id="event-notes-hint">Shorten notes to 2,000 characters before saving.</p>
                      ) : null}
                      {notesSaveFailed ? (
                        <p className={planStyles.notesError} id="event-notes-error" role="alert">
                          {writesDisabled ? "Reconnect to save these notes." : "Couldn't save notes. Close and reopen to retry."}
                        </p>
                      ) : null}
                    </div>,
                    rootRef.current ?? document.body
                  )
                : null}
            </div>
          ) : null}
          {notesSaveFailed && !notesOpen ? (
            <p className={`${planStyles.notesError} ${planStyles.notesErrorAlert}`} id="event-notes-error" role="alert">
              Couldn&apos;t save notes. Close and reopen to retry.
            </p>
          ) : null}
          <div
            aria-live="polite"
            className={`${planStyles.progress} ${
              progress &&
              progress.totalCount > 0 &&
              progress.doneCount === progress.totalCount
                ? planStyles.progressComplete
                : ""
            }`}
          >
            {progress ? (
              <>
                <span className={planStyles.progressLabel}>
                  {progress.doneCount} of {progress.totalCount} tasks done
                </span>
                {progress.totalCount > 0 ? (
                  <span aria-hidden="true" className={planStyles.progressBar}>
                    <span
                      className={planStyles.progressFill}
                      style={{
                        transform: `scaleX(${Number(
                          Math.min(1, Math.max(0, progress.fraction)).toFixed(4)
                        )})`,
                      }}
                    />
                  </span>
                ) : null}
              </>
            ) : null}
          </div>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                aria-label="Close event plan"
                className={`${planStyles.toolbarButton} ${planStyles.closeButton}`}
                onClick={requestClose}
                size="icon"
                type="button"
                variant="ghost"
              >
                <VisualIcon
                  aria-hidden="true"
                  icon={MEAL_EVENT_PLAN_ICON_REGISTRY.close}
                  size={22}
                />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Close</TooltipContent>
          </Tooltip>
        </header>

        <div
          aria-label="Canvas controls"
          className={planStyles.toolbar}
          role="toolbar"
        >
          {showCanvasTools ? (
            <>
              <ToolbarIconButton
                disabled={toolbarDisabled}
                icon={MEAL_EVENT_PLAN_ICON_REGISTRY["zoom-in"]}
                label="Zoom in"
                onClick={() => canvasRef.current?.zoomIn()}
              />
              <ToolbarIconButton
                disabled={toolbarDisabled}
                icon={MEAL_EVENT_PLAN_ICON_REGISTRY["zoom-out"]}
                label="Zoom out"
                onClick={() => canvasRef.current?.zoomOut()}
              />
              <ToolbarIconButton
                disabled={toolbarDisabled}
                icon={MEAL_EVENT_PLAN_ICON_REGISTRY.fit}
                label="Fit to screen"
                onClick={() => canvasRef.current?.fit()}
              />
              {phone ? (
                <ToolbarIconButton
                  disabled={toolbarDisabled || collapsibleDishIds.length === 0}
                  icon={allCollapseIcon}
                  label={allCollapseLabel}
                  onClick={toggleAllCollapsed}
                />
              ) : null}
            </>
          ) : null}
          {compact || phone || !showCanvasTools ? null : (
            <>
              <span aria-hidden="true" className={planStyles.toolbarDivider} />
              <Button
                className={planStyles.tidyButton}
                disabled={toolbarDisabled || writesDisabled}
                onClick={handleTidy}
                type="button"
                variant="ghost"
              >
                <VisualIcon
                  aria-hidden="true"
                  icon={MEAL_EVENT_PLAN_ICON_REGISTRY.tidy}
                  size={18}
                />
                Tidy layout
              </Button>
              <Button
                className={planStyles.tidyButton}
                disabled={
                  toolbarDisabled || writesDisabled || !liveDishes.length
                }
                onClick={setAllDetails}
                type="button"
                variant="ghost"
              >
                <VisualIcon aria-hidden="true" icon={detailsIcon} size={18} />
                {allDetailsLabel}
              </Button>
              <Button
                className={planStyles.tidyButton}
                disabled={toolbarDisabled || collapsibleDishIds.length === 0}
                onClick={toggleAllCollapsed}
                type="button"
                variant="ghost"
              >
                <VisualIcon aria-hidden="true" icon={allCollapseIcon} size={18} />
                {allCollapseLabel}
              </Button>
            </>
          )}
          {phone ? null : (
            <>
              {showCanvasTools ? (
                <span
                  aria-hidden="true"
                  className={planStyles.toolbarDivider}
                />
              ) : null}
              <PopoverMenu
                align="start"
                disabled={toolbarDisabled || writesDisabled}
                icon={MEAL_EVENT_PLAN_ICON_REGISTRY.add}
                label="Add dish"
                panelRole="group"
                text="Add dish"
                triggerClassName={planStyles.tidyButton}
              >
                {(close) =>
                  graph && graph.availableSlotMeals.length > 0 ? (
                    <ul className={planStyles.menuList}>
                      {graph.availableSlotMeals.map((meal) => (
                        <li className={planStyles.menuListRow} key={meal.id}>
                          <span className={planStyles.menuListText}>
                            {meal.name}
                          </span>
                          <Button
                            aria-label={`Add ${meal.name}`}
                            className={planStyles.tidyButton}
                            onClick={() => {
                              close();
                              trackEdit(
                                handleEditStatus,
                                addDishes.mutateAsync({
                                  eventId,
                                  mealIds: [meal.id],
                                })
                              );
                            }}
                            type="button"
                            variant="outline"
                          >
                            Add
                          </Button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className={planStyles.menuEmpty}>
                      Add meals to this slot on the calendar first.
                    </p>
                  )
                }
              </PopoverMenu>
            </>
          )}
          {phone ? null : (
            <PopoverMenu
              align="start"
              disabled={
                toolbarDisabled ||
                (writesDisabled &&
                  !(compact && showCanvasTools && collapsibleDishIds.length > 0))
              }
              icon={MEAL_EVENT_PLAN_ICON_REGISTRY.more}
              label="More"
              triggerClassName={planStyles.toolbarButton}
            >
              {(close) => (
                <>
                  {compact && showCanvasTools ? (
                    <>
                      <MenuItem
                        icon={MEAL_EVENT_PLAN_ICON_REGISTRY.tidy}
                        disabled={writesDisabled}
                        onSelect={() => {
                          close();
                          handleTidy();
                        }}
                      >
                        Tidy layout
                      </MenuItem>
                      <MenuItem
                        disabled={writesDisabled || !liveDishes.length}
                        icon={detailsIcon}
                        onSelect={() => {
                          close();
                          setAllDetails();
                        }}
                      >
                        {allDetailsLabel}
                      </MenuItem>
                      <MenuItem
                        disabled={!collapsibleDishIds.length}
                        icon={allCollapseIcon}
                        onSelect={() => {
                          close();
                          toggleAllCollapsed();
                        }}
                      >
                        {allCollapseLabel}
                      </MenuItem>
                    </>
                  ) : null}
                  <MenuItem
                    icon={MEAL_EVENT_PLAN_ICON_REGISTRY.edit}
                    disabled={writesDisabled}
                    onSelect={() => {
                      close(false);
                      renameDone.current = false;
                      setNameDraft(graph?.event.name ?? "");
                      setRenaming(true);
                    }}
                  >
                    Rename event
                  </MenuItem>
                  <MenuItem
                    danger
                    disabled={writesDisabled}
                    icon={MEAL_EVENT_PLAN_ICON_REGISTRY.delete}
                    onSelect={() => {
                      close(false);
                      setConfirm({ kind: "delete" });
                    }}
                  >
                    Delete event
                  </MenuItem>
                </>
              )}
            </PopoverMenu>
          )}
          <span className={planStyles.toolbarSpacer} />
          <div aria-label="View" className={planStyles.viewSwitch} role="group">
            <SegmentedControl
              onChange={(next) =>
                setChosenView(next === "list" ? "list" : "canvas")
              }
              options={[
                { label: phone ? "Map" : "Canvas", value: "canvas" },
                { label: "List", value: "list" },
              ]}
              value={view}
            />
          </div>
          <span aria-live="polite" className={planStyles.status} role="status">
            {saving ? "Saving..." : ""}
          </span>
        </div>

        {writesDisabled ? (
          <div className={planStyles.banner}>
            You&apos;re offline. Ticking is paused until you reconnect.
          </div>
        ) : null}
        {saveFailed ? (
          <div
            className={`${planStyles.banner} ${planStyles.bannerError}`}
            role="alert"
          >
            Couldn&apos;t save. Try again.
          </div>
        ) : null}

        <DishNodeActionsContext.Provider value={actions}>
          {body}
        </DishNodeActionsContext.Provider>

        {sheetDish && graph && view === "canvas" ? (
          <DishSheet
            dish={sheetDish}
            items={itemsForDish(graph.items, sheetDish.id)}
            onClose={() => setSelectedDishId(null)}
            onOpenRecipe={handleOpenRecipe}
            onTick={handleTick}
            onTickDish={handleTickDish}
            pendingDish={pendingDishId === sheetDish.id}
            pendingItemId={pendingItemId}
            writesDisabled={writesDisabled}
          />
        ) : null}

        {confirm && graph ? (
          <EventConfirmPanel
            busy={confirmBusy}
            confirmLabel={confirmLabel(confirm)}
            message={confirmMessage(confirm, graph)}
            onCancel={() => setConfirm(null)}
            onConfirm={runConfirmed}
            title={confirmLabel(confirm)}
          />
        ) : null}
      </div>
    </TooltipProvider>,
    document.body
  );
}
