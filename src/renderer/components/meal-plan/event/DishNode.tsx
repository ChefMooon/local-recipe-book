import {
  createContext,
  useContext,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";

import { Button } from "@/components/ui/button";
import { VisualIcon } from "@/components/ui/icon";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  MEAL_EVENT_ICON_REGISTRY,
  MEAL_EVENT_PLAN_ICON_REGISTRY,
} from "@/lib/icon-registry";
import { useUpdateMealEventDish } from "@/lib/meal-events-api";
import {
  getDishFacts,
  isLiveDish,
  type DishState,
} from "@shared/meal-event-graph";
import type {
  MealEventDishView,
  MealEventItem,
} from "@shared/meal-event-types";

import {
  DishChecklist,
  MenuItem,
  PopoverMenu,
  trackEdit,
  type EditStatus,
} from "./DishChecklist";
import planStyles from "./event-plan.module.css";


/** Overlay-owned hooks for node actions, so the canvas does not need to thread them through. */
export interface DishNodeActions {
  onEditStatus?: (status: EditStatus) => void;
  onMarkAllDone?: (dish: MealEventDishView) => void;
  onOpenRecipe?: (recipeId: string) => void;
  onRequestReset?: (dish: MealEventDishView) => void;
  onRequestRemove?: (dish: MealEventDishView) => void;
}

export const DishNodeActionsContext = createContext<DishNodeActions>({});

export const DISH_NODE_WIDTH = 280;

/** Pointer and keyboard handlers for the Move handle; the handle is hidden when omitted. */
export interface DishNodeMoveHandlers {
  onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerMove: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerEnd: (event: ReactPointerEvent<HTMLElement>) => void;
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
}

/** Highlight while a connection is being dragged over this node. */
type DishNodeConnectState = "valid" | "invalid";

export interface DishNodeProps {
  dish: MealEventDishView;
  items: readonly MealEventItem[];
  state: DishState;
  selected: boolean;
  /** Writes disabled (offline): ticking and every edit control are disabled. */
  readOnly: boolean;
  /** Item whose tick is being saved; its checkbox is disabled until it settles. */
  pendingItemId?: string | null;
  /** True while this 0-step dish's tick is being saved; its checkbox is disabled until it settles. */
  pendingDish?: boolean;
  /** Item whose connector port is currently hovered or active. */
  highlightedItemId?: string | null;
  /** Whether this dish's checklist is collapsed on the canvas. */
  collapsed?: boolean;
  /** Toggle this dish's checklist visibility. */
  onToggleCollapse?: (dishId: string) => void;
  /** Re-measure canvas node and port positions after checklist layout changes. */
  onLayoutChange?: () => void;
  onSelect: (dishId: string) => void;
  onTick: (itemId: string, done: boolean) => void;
  onTickDish: (dishId: string, done: boolean) => void;
  /** Omit to hide the Move handle (read-only). */
  move?: DishNodeMoveHandlers;
  dragging?: boolean;
  /** Set while an arrow is dragged over this node. */
  connectState?: DishNodeConnectState | null;
  /** The Connect trigger (and its popover), placed between Show details and More. */
  connectMenu?: ReactNode;
}

function blockerText(blocker: DishState["blockedBy"][number]): string {
  const dish = blocker.sourceDishName ?? "another dish";
  return blocker.sourceItemText ? `${dish}: ${blocker.sourceItemText}` : dish;
}

export function DishNode({
  dish,
  items,
  state,
  selected,
  readOnly: writesDisabled,
  pendingItemId = null,
  pendingDish = false,
  highlightedItemId = null,
  collapsed = false,
  onToggleCollapse,
  onLayoutChange,
  onSelect,
  onTick,
  onTickDish,
  move,
  dragging = false,
  connectState = null,
  connectMenu,
}: DishNodeProps) {
  const {
    onEditStatus,
    onMarkAllDone,
    onOpenRecipe,
    onRequestReset,
    onRequestRemove,
  } = useContext(DishNodeActionsContext);
  const updateDish = useUpdateMealEventDish();
  const name = dish.name ?? "Untitled dish";
  const detailRows = getDishFacts(dish);
  const canOpenRecipe = Boolean(dish.recipeId && onOpenRecipe);
  const hasDetails =
    detailRows.length > 0 ||
    Boolean(dish.description) ||
    Boolean(dish.notes) ||
    canOpenRecipe;
  const detailsLabel = dish.detailsVisible ? "Hide details" : "Show details";
  const isDone =
    !state.locked &&
    state.totalCount > 0 &&
    state.doneCount === state.totalCount;
  const hasSteps = state.totalCount > 0;
  const canCollapse = items.length > 0 && Boolean(onToggleCollapse);
  const isCollapsed = canCollapse && collapsed;
  const collapseLabel = isCollapsed ? "Expand steps" : "Collapse steps";
  const hasBodyBelowHeader = !isCollapsed || dish.detailsVisible || state.locked;
  const progressScale = hasSteps
    ? Number(
        Math.min(1, Math.max(0, state.doneCount / state.totalCount)).toFixed(4)
      )
    : 0;
  const waitingOn = state.blockedBy.map(
    (blocker) => blocker.sourceDishName ?? "another dish"
  );
  const progressText =
    items.length === 0 && dish.mealId !== null
      ? dish.doneAt !== null
        ? "done"
        : "not done"
      : `${state.doneCount} of ${state.totalCount} steps done`;
  const label =
    `${name}, ${progressText}` +
    (state.locked ? `, waiting on ${waitingOn.join(" and ")}` : "");

  const classes = [
    planStyles.node,
    selected ? planStyles.nodeSelected : "",
    state.locked ? planStyles.nodeLocked : "",
    isDone ? planStyles.nodeDone : "",
    dragging ? planStyles.nodeDragging : "",
    isCollapsed ? planStyles.nodeCollapsed : "",
    connectState === "valid" ? planStyles.nodeConnectValid : "",
    connectState === "invalid" ? planStyles.nodeConnectInvalid : "",
  ]
    .filter(Boolean)
    .join(" ");

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onSelect(dish.id);
    }
  };

  return (
    <article
      aria-label={label}
      className={classes}
      data-collapsed={isCollapsed ? "true" : undefined}
      data-dish-id={dish.id}
      onClick={() => onSelect(dish.id)}
      onKeyDown={onKeyDown}
      role="group"
      tabIndex={0}
    >
      <div className={planStyles.nodeHeader}>
        <div
          className={planStyles.nodeHeaderTitle}
          data-dish-header-anchor=""
        >
          {move ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  aria-label={`Move ${name}`}
                  className={`${planStyles.iconButton} ${planStyles.moveHandle}`}
                  data-canvas-interactive=""
                  onClick={(event) => event.stopPropagation()}
                  onKeyDown={move.onKeyDown}
                  onPointerCancel={move.onPointerEnd}
                  onPointerDown={move.onPointerDown}
                  onPointerMove={move.onPointerMove}
                  onPointerUp={move.onPointerEnd}
                  type="button"
                >
                  <VisualIcon
                    aria-hidden="true"
                    icon={MEAL_EVENT_PLAN_ICON_REGISTRY.move}
                    size={20}
                  />
                </button>
              </TooltipTrigger>
              <TooltipContent>Move (drag, or use arrow keys)</TooltipContent>
            </Tooltip>
          ) : null}
          <h3 className={planStyles.nodeName} title={name}>
            {name}
          </h3>
        </div>
        <div
          className={`${planStyles.nodeHeaderActions} ${!hasBodyBelowHeader ? planStyles.nodeHeaderActionsFlush : ""}`}
        >
          <div className={planStyles.nodeProgress}>
            <span
              aria-hidden="true"
              className={`${planStyles.chip} ${isDone ? planStyles.chipDone : ""}`}
            >
              {state.doneCount}/{state.totalCount}
            </span>
            {isDone ? (
              <span className={planStyles.nodeDoneBadge}>
                <VisualIcon
                  aria-hidden="true"
                  icon={MEAL_EVENT_PLAN_ICON_REGISTRY.done}
                  size={14}
                  weight="fill"
                />
                Done
              </span>
            ) : hasSteps ? (
              <span
                aria-hidden="true"
                className={planStyles.nodeProgressTrack}
                data-testid={`dish-progress-track-${dish.id}`}
              >
                <span
                  className={planStyles.nodeProgressFill}
                  style={{ transform: `scaleX(${progressScale})` }}
                />
              </span>
            ) : null}
          </div>
          <div className={planStyles.nodeHeaderControls}>
            {canCollapse ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    aria-expanded={!isCollapsed}
                    aria-label={collapseLabel}
                    className={planStyles.iconButton}
                    onClick={(event) => {
                      event.stopPropagation();
                      onToggleCollapse?.(dish.id);
                    }}
                    size="icon"
                    type="button"
                    variant="ghost"
                  >
                    <VisualIcon
                      aria-hidden="true"
                      icon={
                        isCollapsed
                          ? MEAL_EVENT_PLAN_ICON_REGISTRY.expand
                          : MEAL_EVENT_PLAN_ICON_REGISTRY.collapse
                      }
                      size={20}
                    />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{collapseLabel}</TooltipContent>
              </Tooltip>
            ) : null}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  aria-label={detailsLabel}
                  aria-pressed={dish.detailsVisible}
                  className={planStyles.iconButton}
                  disabled={writesDisabled}
                  onClick={(event) => {
                    event.stopPropagation();
                    trackEdit(
                      onEditStatus,
                      updateDish.mutateAsync({
                        eventId: dish.eventId,
                        dishId: dish.id,
                        input: { detailsVisible: !dish.detailsVisible },
                      })
                    );
                  }}
                  size="icon"
                  type="button"
                  variant="ghost"
                >
                  <VisualIcon
                    aria-hidden="true"
                    icon={
                      dish.detailsVisible
                        ? MEAL_EVENT_PLAN_ICON_REGISTRY["eye-off"]
                        : MEAL_EVENT_PLAN_ICON_REGISTRY.eye
                    }
                    size={20}
                  />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{detailsLabel}</TooltipContent>
            </Tooltip>
            {connectMenu}
            <PopoverMenu
              disabled={writesDisabled && !canOpenRecipe}
              icon={MEAL_EVENT_PLAN_ICON_REGISTRY.more}
              label="More"
            >
              {(close) => (
                <>
                  {dish.recipeId && onOpenRecipe ? (
                    <MenuItem
                      icon={MEAL_EVENT_ICON_REGISTRY.open}
                      onSelect={() => {
                        close(false);
                        onOpenRecipe(dish.recipeId as string);
                      }}
                    >
                      Open recipe
                    </MenuItem>
                  ) : null}
                  <MenuItem
                    disabled={writesDisabled || state.doneCount === state.totalCount}
                    icon={MEAL_EVENT_PLAN_ICON_REGISTRY.done}
                    onSelect={() => {
                      close();
                      onMarkAllDone?.(dish);
                    }}
                  >
                    Mark all done
                  </MenuItem>
                  <MenuItem
                    disabled={writesDisabled}
                    onSelect={() => {
                      close(false);
                      onRequestReset?.(dish);
                    }}
                  >
                    Reset checklist
                  </MenuItem>
                  <MenuItem
                    danger
                    disabled={writesDisabled}
                    icon={MEAL_EVENT_PLAN_ICON_REGISTRY.delete}
                    onSelect={() => {
                      close(false);
                      onRequestRemove?.(dish);
                    }}
                  >
                    Remove from event
                  </MenuItem>
                </>
              )}
            </PopoverMenu>
          </div>
        </div>
      </div>

      {dish.detailsVisible ? (
        <div
          className={planStyles.details}
          data-testid={`dish-details-${dish.id}`}
        >
          {hasDetails ? (
            <>
              {detailRows.length > 0 ? (
                <dl className={planStyles.detailList}>
                  {detailRows.map(([term, value]) => (
                    <div className={planStyles.detailRow} key={term}>
                      <dt>{term}</dt>
                      <dd>{value}</dd>
                    </div>
                  ))}
                </dl>
              ) : null}
              {dish.description ? (
                <p className={planStyles.detailText}>{dish.description}</p>
              ) : null}
              {dish.notes ? (
                <p className={planStyles.detailText}>
                  <strong>Notes: </strong>
                  {dish.notes}
                </p>
              ) : null}
              {dish.recipeId && onOpenRecipe ? (
                <button
                  className={planStyles.openRecipeButton}
                  onClick={(event) => {
                    event.stopPropagation();
                    onOpenRecipe(dish.recipeId as string);
                  }}
                  type="button"
                >
                  Open recipe
                  <VisualIcon
                    aria-hidden="true"
                    icon={MEAL_EVENT_ICON_REGISTRY.open}
                    size={15}
                  />
                </button>
              ) : null}
            </>
          ) : (
            <p className={planStyles.emptyRows}>No details for this meal.</p>
          )}
        </div>
      ) : null}

      {state.locked ? (
        <div className={`${planStyles.nodeStatus} ${planStyles.statusLocked}`}>
          <VisualIcon
            aria-hidden="true"
            className={planStyles.statusLockedIcon}
            icon={MEAL_EVENT_PLAN_ICON_REGISTRY.lock}
            size={16}
          />
          <div>
            {state.blockedBy.map((blocker) => (
              <p
                className="m-0"
                key={`${blocker.sourceDishId}:${blocker.sourceItemId ?? ""}`}
              >
                Waiting on {blockerText(blocker)}
              </p>
            ))}
          </div>
        </div>
      ) : null}

      {!isCollapsed ? (
        <DishChecklist
          clampSteps
          dishDoneAt={dish.doneAt}
          dishId={dish.id}
          dishPending={pendingDish}
          eventId={dish.eventId}
          highlightedItemId={highlightedItemId}
          items={items}
          onEditStatus={onEditStatus}
          onLayoutChange={onLayoutChange}
          onTick={onTick}
          onTickDish={
            isLiveDish(dish) ? (done) => onTickDish(dish.id, done) : undefined
          }
          pendingItemId={pendingItemId}
          writesDisabled={writesDisabled}
        />
      ) : null}
    </article>
  );
}
