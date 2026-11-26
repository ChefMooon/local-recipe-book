import {
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

import { Button } from "@/components/ui/button";
import { VisualIcon } from "@/components/ui/icon";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { MEAL_EVENT_PLAN_ICON_REGISTRY } from "@/lib/icon-registry";
import {
  useAddMealEventArrow,
  useDeleteMealEventArrow,
  useUpdateMealEventArrow,
} from "@/lib/meal-events-api";
import { isLiveDish, itemsForDish, wouldCreateCycle } from "@shared/meal-event-graph";
import type {
  MealEventArrow,
  MealEventDishView,
  MealEventGraph,
  MealEventItem,
} from "@shared/meal-event-types";

import { trackEdit } from "./DishChecklist";
import { DishNodeActionsContext } from "./DishNode";
import planStyles from "./event-plan.module.css";

const LOOP_REASON = "Would create a loop";
const DUPLICATE_REASON = "Arrow already exists";

const PANEL_WIDTH = 320;
const PANEL_FOCUSABLE =
  "button:not([disabled]), select:not([disabled]), input:not([disabled])";

/**
 * Why an arrow from `sourceDishId` (optionally anchored to a step) to `targetDishId` cannot be
 * added, or null when it can. Shared by the menu and by dragging an arrow onto a node.
 */
export function getConnectBlockReason(
  arrows: readonly Pick<
    MealEventArrow,
    "sourceDishId" | "sourceItemId" | "targetDishId"
  >[],
  sourceDishId: string,
  sourceItemId: string | null,
  targetDishId: string
): string | null {
  if (wouldCreateCycle(arrows, sourceDishId, targetDishId)) return LOOP_REASON;
  const duplicate = arrows.some(
    (arrow) =>
      arrow.sourceDishId === sourceDishId &&
      arrow.targetDishId === targetDishId &&
      (arrow.sourceItemId ?? null) === sourceItemId
  );
  return duplicate ? DUPLICATE_REASON : null;
}

type ConnectGraph = Pick<MealEventGraph, "dishes" | "items" | "arrows">;

export interface ConnectMenuProps {
  graph: ConnectGraph;
  eventId: string;
  dish: MealEventDishView;
  /** Offline / locked: the trigger is disabled and an open panel closes. */
  disabled?: boolean;
  /** Controlled, so a port can open the menu with a step preselected. */
  open: boolean;
  /** Step preselected in "Start from" each time the menu opens. */
  initialItemId?: string | null;
  onOpenChange: (open: boolean) => void;
}

function StartFromOptions({ items }: { items: readonly MealEventItem[] }) {
  return (
    <>
      <option value="">Whole dish</option>
      {items.map((item) => (
        <option key={item.id} value={item.id}>
          {item.text}
        </option>
      ))}
    </>
  );
}

export function ConnectMenu({
  graph,
  eventId,
  dish,
  disabled = false,
  open,
  initialItemId = null,
  onOpenChange,
}: ConnectMenuProps) {
  const { onEditStatus } = useContext(DishNodeActionsContext);
  const addArrow = useAddMealEventArrow();
  const updateArrow = useUpdateMealEventArrow();
  const deleteArrow = useDeleteMealEventArrow();
  const groupName = useId();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const [position, setPosition] = useState<{
    top: number;
    left: number;
    width: number;
  } | null>(null);
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [sourceItemId, setSourceItemId] = useState("");
  const [targetId, setTargetId] = useState<string | null>(null);

  const name = dish.name ?? "Untitled dish";
  const label = `Connect ${name}`;
  const dishById = new Map(graph.dishes.map((entry) => [entry.id, entry]));
  const liveArrows = graph.arrows.filter((arrow) => {
    const source = dishById.get(arrow.sourceDishId);
    const target = dishById.get(arrow.targetDishId);
    return Boolean(source && target && isLiveDish(source) && isLiveDish(target));
  });
  const ownItems = itemsForDish(graph.items, dish.id);
  const targets = graph.dishes
    .filter((entry) => entry.id !== dish.id && isLiveDish(entry))
    .sort((a, b) => a.sortOrder - b.sortOrder);
  const outgoing = liveArrows.filter((arrow) => arrow.sourceDishId === dish.id);
  const incoming = liveArrows.filter((arrow) => arrow.targetDishId === dish.id);

  const restoreFocus = () => {
    const opener = openerRef.current;
    (opener?.isConnected ? opener : triggerRef.current)?.focus();
  };
  const close = (restore = true) => {
    onOpenChange(false);
    if (restore) restoreFocus();
  };
  const closeRef = useRef(close);
  closeRef.current = close;

  // Position from the trigger (nodes sit in a transformed, clipped canvas) and reset the form.
  useLayoutEffect(() => {
    if (!open) {
      setPosition(null);
      return;
    }
    const trigger = triggerRef.current;
    if (!trigger) return;
    const active = document.activeElement;
    // Focus returns to the port it was opened from, otherwise to the Connect button.
    openerRef.current =
      active instanceof HTMLElement && active.closest("[data-port]")
        ? active
        : trigger;
    const rect = trigger.getBoundingClientRect();
    const width = Math.min(PANEL_WIDTH, Math.max(0, window.innerWidth - 16));
    const rawLeft = rect.right - width;
    const left = Math.max(
      8,
      Math.min(rawLeft, window.innerWidth - width - 8)
    );
    const top = Math.max(8, rect.bottom + 4);
    setHost(
      trigger.closest<HTMLElement>("[data-event-plan-root]") ?? document.body
    );
    setSourceItemId(initialItemId ?? "");
    setTargetId(null);
    setPosition({ top, left, width });
    // Only reopening resets the form, not a changing preselection.
  }, [open]);

  const shown = position !== null;
  useLayoutEffect(() => {
    if (!shown) return;
    const panel = panelRef.current;
    if (!panel) return;
    const trigger = triggerRef.current;
    if (trigger) {
      const { height } = panel.getBoundingClientRect();
      if (height > 0) {
        const rect = trigger.getBoundingClientRect();
        const maxBottom = window.innerHeight - 8;
        setPosition((current) => {
          if (!current) return current;
          let nextTop = current.top;
          if (nextTop + height > maxBottom) {
            const aboveTop = rect.top - height - 4;
            const clamped = Math.max(8, maxBottom - height);
            nextTop = aboveTop >= 8 ? Math.min(aboveTop, clamped) : clamped;
          }
          if (nextTop < 8) nextTop = 8;
          return nextTop === current.top
            ? current
            : { ...current, top: nextTop };
        });
      }
    }
    panel
      .querySelector<HTMLElement>(PANEL_FOCUSABLE)
      ?.focus({ preventScroll: true });
  }, [shown]);

  useEffect(() => {
    if (!open) return;
    // Capture phase so Escape closes only the menu, not the plan overlay behind it.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      closeRef.current();
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (
        panelRef.current?.contains(target) ||
        triggerRef.current?.contains(target)
      )
        return;
      closeRef.current(false);
    };
    const onResize = () => closeRef.current(false);
    window.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("resize", onResize);
    };
  }, [open]);

  useEffect(() => {
    if (disabled && open) onOpenChange(false);
  }, [disabled, onOpenChange, open]);

  const selectedItemId = sourceItemId || null;
  const blockReason = targetId
    ? getConnectBlockReason(liveArrows, dish.id, selectedItemId, targetId)
    : null;

  const submit = () => {
    if (!targetId || blockReason || disabled) return;
    const request = addArrow.mutateAsync({
      eventId,
      input: {
        sourceDishId: dish.id,
        ...(selectedItemId ? { sourceItemId: selectedItemId } : {}),
        targetDishId: targetId,
      },
    });
    trackEdit(onEditStatus, request);
    close();
  };

  const renderArrowRow = (arrow: MealEventArrow, direction: "to" | "from") => {
    const otherId =
      direction === "to" ? arrow.targetDishId : arrow.sourceDishId;
    const otherName = dishById.get(otherId)?.name ?? "Untitled dish";
    const anchorItems = itemsForDish(graph.items, arrow.sourceDishId);
    const removeLabel = `Remove arrow ${direction} ${otherName}`;
    return (
      <li className={planStyles.connectArrowRow} key={arrow.id}>
        <span className={planStyles.connectArrowText}>
          {direction === "to" ? "To" : "From"} {otherName}
        </span>
        <select
          aria-label={`Start from for arrow ${direction} ${otherName}`}
          className={planStyles.select}
          disabled={disabled}
          onChange={(event) =>
            trackEdit(
              onEditStatus,
              updateArrow.mutateAsync({
                eventId,
                arrowId: arrow.id,
                sourceItemId: event.target.value || null,
              })
            )
          }
          value={arrow.sourceItemId ?? ""}
        >
          <StartFromOptions items={anchorItems} />
        </select>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              aria-label={removeLabel}
              className={planStyles.iconButton}
              disabled={disabled}
              onClick={() =>
                trackEdit(
                  onEditStatus,
                  deleteArrow.mutateAsync({ eventId, arrowId: arrow.id })
                )
              }
              size="icon"
              type="button"
              variant="ghost"
            >
              <VisualIcon
                aria-hidden="true"
                icon={MEAL_EVENT_PLAN_ICON_REGISTRY.delete}
                size={18}
              />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Remove arrow</TooltipContent>
        </Tooltip>
      </li>
    );
  };

  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            aria-expanded={open}
            aria-haspopup="dialog"
            aria-label={label}
            className={planStyles.iconButton}
            disabled={disabled}
            onClick={(event) => {
              event.stopPropagation();
              onOpenChange(!open);
            }}
            ref={triggerRef}
            size="icon"
            type="button"
            variant="ghost"
          >
            <VisualIcon
              aria-hidden="true"
              icon={MEAL_EVENT_PLAN_ICON_REGISTRY.connect}
              size={20}
            />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Connect</TooltipContent>
      </Tooltip>
      {position && host
        ? createPortal(
            <div
              aria-label={label}
              className={`${planStyles.menuPanel} ${planStyles.connectPanel}`}
              onClick={(event) => event.stopPropagation()}
              onPointerDown={(event) => event.stopPropagation()}
              ref={panelRef}
              role="dialog"
              style={{
                top: position.top,
                left: position.left,
                width: position.width,
              }}
            >
              <label className={planStyles.menuField}>
                <span>Start from</span>
                <select
                  className={planStyles.select}
                  disabled={disabled}
                  onChange={(event) => setSourceItemId(event.target.value)}
                  value={sourceItemId}
                >
                  <StartFromOptions items={ownItems} />
                </select>
              </label>

              <p
                className={planStyles.connectHeading}
                id={`${groupName}-label`}
              >
                Then
              </p>
              {targets.length === 0 ? (
                <p className={planStyles.menuEmpty}>
                  Add another dish to connect.
                </p>
              ) : (
                <div
                  aria-labelledby={`${groupName}-label`}
                  className={planStyles.connectRadios}
                  role="radiogroup"
                >
                  {targets.map((target) => {
                    const loop = wouldCreateCycle(
                      liveArrows,
                      dish.id,
                      target.id
                    );
                    const hintId = `${groupName}-${target.id}-hint`;
                    return (
                      <label
                        className={`${planStyles.connectRadio} ${loop ? planStyles.connectRadioDisabled : ""}`}
                        key={target.id}
                      >
                        <input
                          aria-describedby={loop ? hintId : undefined}
                          checked={targetId === target.id}
                          className={planStyles.radio}
                          disabled={disabled || loop}
                          name={groupName}
                          onChange={() => setTargetId(target.id)}
                          type="radio"
                          value={target.id}
                        />
                        <span className={planStyles.connectRadioText}>
                          {target.name ?? "Untitled dish"}
                          {loop ? (
                            <span
                              className={planStyles.connectReason}
                              id={hintId}
                            >
                              {LOOP_REASON}
                            </span>
                          ) : null}
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}

              <div className={planStyles.connectActions}>
                {blockReason ? (
                  <span className={planStyles.connectReason} role="status">
                    {blockReason}
                  </span>
                ) : null}
                <Button
                  className={planStyles.controlButton}
                  disabled={disabled || !targetId || blockReason !== null}
                  onClick={submit}
                  type="button"
                  variant="default"
                >
                  Add arrow
                </Button>
              </div>

              {outgoing.length > 0 || incoming.length > 0 ? (
                <>
                  <p className={planStyles.connectHeading}>Arrows</p>
                  <ul className={planStyles.connectArrowList}>
                    {outgoing.map((arrow) => renderArrowRow(arrow, "to"))}
                    {incoming.map((arrow) => renderArrowRow(arrow, "from"))}
                  </ul>
                </>
              ) : null}
            </div>,
            host
          )
        : null}
    </>
  );
}
