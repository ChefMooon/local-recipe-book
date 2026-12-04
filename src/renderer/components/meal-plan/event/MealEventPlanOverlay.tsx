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
import {
  TooltipProvider,
} from "@/components/ui/tooltip";
import { parseMealEventSearchParams } from "@/lib/meal-event-search-params";
import { ApiError } from "@/lib/api";
import { toDateInputValue } from "@/lib/calendar";
import {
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
import { FOCUSABLE_SELECTOR, useEventFocusTrap } from "./use-event-focus-trap";
import { useEventNotes } from "./use-event-notes";
import { EventPlanHeader } from "./EventPlanHeader";
import { EventPlanToolbar } from "./EventPlanToolbar";

export interface MealEventPlanOverlayProps {
  eventId: string;
  /** Offline / locked: ticking and layout changes are paused. */
  writesDisabled: boolean;
  onClose: () => void;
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

export function MealEventPlanOverlay({
  eventId,
  writesDisabled,
  onClose,
}: MealEventPlanOverlayProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const mountedRef = useRef(true);
  const canvasRef = useRef<EventCanvasHandle | null>(null);
  const [selectedDishId, setSelectedDishId] = useState<string | null>(null);
  const [pendingEdits, setPendingEdits] = useState(0);
  const [editFailed, setEditFailed] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const renameDone = useRef(false);
  const compact = useMediaQuery(COMPACT_TOOLBAR_QUERY);
  const phone = useIsPhone();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const eventSearchParams = parseMealEventSearchParams(searchParams);
  // `?view=list` (reminder chip) and phones open on the list; everything else on the canvas.
  const openedFromReminder = useRef(eventSearchParams.view === "list");
  const [chosenView, setChosenView] = useState<PlanView | null>(
    openedFromReminder.current ? "list" : null
  );
  const view: PlanView = chosenView ?? (phone ? "list" : "canvas");

  const query = useMealEventGraph(eventId, { live: true });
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

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);
  const requestCloseRef = useRef<() => void>(() => {});
  useEventFocusTrap({
    rootRef,
    initialFocusRef: rootRef,
    selector: FOCUSABLE_SELECTOR,
    onClose: () => requestCloseRef.current(),
    lockScroll: true,
    focusRootWhenEmpty: true,
    rootIsFirst: true,
    respectDefaultPrevented: true,
  });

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
  const notes = useEventNotes({ eventId, graph, query, updateEvent, mountedRef, graphRef,
    writesDisabledRef, onClose, handleEditStatus, requestCloseRef });
  const { requestClose } = notes;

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
      ? resolveFocusDayKey(graph, toDateInputValue(new Date()), eventSearchParams.day)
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
        <EventPlanHeader
          graph={graph}
          notFound={notFound}
          renaming={renaming}
          nameDraft={nameDraft}
          setNameDraft={setNameDraft}
          finishRename={finishRename}
          notes={notes}
          rootRef={rootRef}
          writesDisabled={writesDisabled}
          progress={progress}
          requestClose={requestClose}
        />

        <EventPlanToolbar
          showCanvasTools={showCanvasTools}
          toolbarDisabled={toolbarDisabled}
          canvasRef={canvasRef}
          phone={phone}
          collapsibleDishIds={collapsibleDishIds}
          allCollapseIcon={allCollapseIcon}
          allCollapseLabel={allCollapseLabel}
          toggleAllCollapsed={toggleAllCollapsed}
          compact={compact}
          writesDisabled={writesDisabled}
          handleTidy={handleTidy}
          liveDishes={liveDishes}
          setAllDetails={setAllDetails}
          detailsIcon={detailsIcon}
          allDetailsLabel={allDetailsLabel}
          graph={graph}
          handleEditStatus={handleEditStatus}
          addDishes={addDishes}
          eventId={eventId}
          renameDone={renameDone}
          setNameDraft={setNameDraft}
          setRenaming={setRenaming}
          setConfirm={setConfirm}
          setChosenView={setChosenView}
          view={view}
          saving={saving}
        />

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
