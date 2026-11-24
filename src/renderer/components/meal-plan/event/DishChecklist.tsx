import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

import { Button } from "@/components/ui/button";
import { VisualIcon, type VisualIconComponent } from "@/components/ui/icon";
import { Input } from "@/components/ui/input";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { MEAL_EVENT_PLAN_ICON_REGISTRY } from "@/lib/icon-registry";
import {
  useAddMealEventItem,
  useDeleteMealEventItem,
  useReorderMealEventItems,
  useUpdateMealEventItem,
} from "@/lib/meal-events-api";
import type { MealEventItem } from "@shared/meal-event-types";

import planStyles from "./event-plan.module.css";

export type EditStatus = "start" | "done" | "error";

/** Reports the lifecycle of an edit to the overlay (saving indicator and error banner). */
export function trackEdit(
  onEditStatus: ((status: EditStatus) => void) | undefined,
  request: Promise<unknown>
): void {
  onEditStatus?.("start");
  request.then(
    () => onEditStatus?.("done"),
    () => onEditStatus?.("error")
  );
}

export function formatDayOffset(dayOffset: number): string {
  if (dayOffset <= 0) return "Event day";
  if (dayOffset === 1) return "Day before";
  return `${dayOffset} days before`;
}

const DAY_OFFSETS = [0, 1, 2, 3, 4, 5, 6, 7] as const;
const PANEL_WIDTH = 272;
const PANEL_FOCUSABLE =
  "button:not([disabled]), select:not([disabled]), input:not([disabled])";

export interface PopoverMenuProps {
  label: string;
  icon: VisualIconComponent;
  /** Visible text beside the icon; the trigger is icon-only without it. */
  text?: string;
  disabled?: boolean;
  align?: "start" | "end";
  panelRole?: "menu" | "group";
  triggerClassName?: string;
  children: (close: (restoreFocus?: boolean) => void) => ReactNode;
}

/**
 * Small popover used by the plan's menus. The panel is portaled into the overlay root (so the
 * focus trap and z-index still apply) and positioned from the trigger, because plan nodes sit
 * inside a transformed, clipped canvas.
 */
export function PopoverMenu({
  label,
  icon,
  text,
  disabled = false,
  align = "end",
  panelRole = "menu",
  triggerClassName,
  children,
}: PopoverMenuProps) {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [position, setPosition] = useState<{
    top: number;
    left: number;
  } | null>(null);
  const [host, setHost] = useState<HTMLElement | null>(null);
  const open = position !== null;

  const close = (restoreFocus = true) => {
    setPosition(null);
    if (restoreFocus) triggerRef.current?.focus();
  };
  const closeRef = useRef(close);
  closeRef.current = close;

  const toggle = () => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    if (open) {
      close();
      return;
    }
    const rect = trigger.getBoundingClientRect();
    const rawLeft = align === "end" ? rect.right - PANEL_WIDTH : rect.left;
    const left = Math.max(
      8,
      Math.min(rawLeft, window.innerWidth - PANEL_WIDTH - 8)
    );
    setHost(
      trigger.closest<HTMLElement>("[data-event-plan-root]") ?? document.body
    );
    setPosition({ top: Math.max(8, rect.bottom + 4), left });
  };

  useLayoutEffect(() => {
    if (!open) return;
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
  }, [open]);

  useEffect(() => {
    if (!open) return;
    // Capture phase so Escape closes only the menu, not the plan overlay behind it.
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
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
    if (disabled && open) setPosition(null);
  }, [disabled, open]);

  const button = (
    <Button
      aria-expanded={open}
      aria-haspopup={panelRole === "menu" ? "menu" : "dialog"}
      aria-label={text ? undefined : label}
      className={triggerClassName ?? planStyles.iconButton}
      disabled={disabled}
      onClick={(event) => {
        event.stopPropagation();
        toggle();
      }}
      ref={triggerRef}
      size={text ? "default" : "icon"}
      type="button"
      variant="ghost"
    >
      <VisualIcon aria-hidden="true" icon={icon} size={text ? 18 : 20} />
      {text}
    </Button>
  );

  return (
    <>
      {text ? (
        button
      ) : (
        <Tooltip>
          <TooltipTrigger asChild>{button}</TooltipTrigger>
          <TooltipContent>{label}</TooltipContent>
        </Tooltip>
      )}
      {position && host
        ? createPortal(
            <div
              aria-label={label}
              className={planStyles.menuPanel}
              onClick={(event) => event.stopPropagation()}
              ref={panelRef}
              role={panelRole}
              style={{
                top: position.top,
                left: position.left,
                width: PANEL_WIDTH,
              }}
            >
              {children(close)}
            </div>,
            host
          )
        : null}
    </>
  );
}

export function MenuItem({
  icon,
  danger = false,
  disabled = false,
  onSelect,
  children,
}: {
  icon?: VisualIconComponent;
  danger?: boolean;
  disabled?: boolean;
  onSelect: () => void;
  children: ReactNode;
}) {
  return (
    <button
      className={`${planStyles.menuItem} ${danger ? planStyles.menuItemDanger : ""}`}
      disabled={disabled}
      onClick={onSelect}
      role="menuitem"
      type="button"
    >
      {icon ? <VisualIcon aria-hidden="true" icon={icon} size={18} /> : null}
      {children}
    </button>
  );
}

export interface DishChecklistProps {
  eventId: string;
  dishId: string;
  /** In display order. */
  items: readonly MealEventItem[];
  /** No edit controls at all; ticking still works unless writes are disabled. */
  readOnly?: boolean;
  /** Offline / locked: ticking and every edit control are disabled. */
  writesDisabled?: boolean;
  pendingItemId?: string | null;
  /** Step whose connector port is hovered or being dragged from. */
  highlightedItemId?: string | null;
  onTick: (itemId: string, done: boolean) => void;
  /** Completion timestamp for a 0-step dish; used when `items` is empty and `onTickDish` is set. */
  dishDoneAt?: string | null;
  /** Provided for live dishes; renders the single "Mark done" row when `items` is empty. */
  onTickDish?: (done: boolean) => void;
  /** True while this 0-step dish's tick is in flight. */
  dishPending?: boolean;
  onEditStatus?: (status: EditStatus) => void;
  /** Clamp rendered step text to two lines; opt in for canvas cards only. */
  clampSteps?: boolean;
  /** Synchronously notify the canvas after a step changes height. */
  onLayoutChange?: () => void;
}

export function DishChecklist({
  eventId,
  dishId,
  items,
  readOnly = false,
  writesDisabled = false,
  pendingItemId = null,
  highlightedItemId = null,
  onTick,
  dishDoneAt = null,
  onTickDish,
  dishPending = false,
  onEditStatus,
  clampSteps = false,
  onLayoutChange,
}: DishChecklistProps) {
  const dishDoneTextId = useId();
  const updateItem = useUpdateMealEventItem();
  const addItem = useAddMealEventItem();
  const deleteItem = useDeleteMealEventItem();
  const reorder = useReorderMealEventItems();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [newText, setNewText] = useState("");
  const editDone = useRef(false);
  const [expandedItemIds, setExpandedItemIds] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  const [overflowingItemIds, setOverflowingItemIds] = useState<
    ReadonlySet<string>
  >(() => new Set());
  const expandedIdsRef = useRef(expandedItemIds);
  expandedIdsRef.current = expandedItemIds;
  const textRefs = useRef(new Map<string, HTMLSpanElement>());
  const listRef = useRef<HTMLUListElement | null>(null);
  const previousTextsRef = useRef(
    new Map(items.map((item) => [item.id, item.text]))
  );
  const layoutChangeMountedRef = useRef(false);

  const measureOverflow = () => {
    if (!clampSteps) return;
    const next = new Set<string>();
    textRefs.current.forEach((element, itemId) => {
      if (
        !expandedIdsRef.current.has(itemId) &&
        element.scrollHeight > element.clientHeight + 1
      ) {
        next.add(itemId);
      }
    });
    setOverflowingItemIds((current) => {
      if (
        current.size === next.size &&
        [...current].every((id) => next.has(id))
      )
        return current;
      return next;
    });
  };

  useLayoutEffect(() => {
    const previous = previousTextsRef.current;
    const nextTexts = new Map(items.map((item) => [item.id, item.text]));
    const resetIds = new Set<string>();
    previous.forEach((text, itemId) => {
      if (!nextTexts.has(itemId) || nextTexts.get(itemId) !== text)
        resetIds.add(itemId);
    });
    previousTextsRef.current = nextTexts;
    if (resetIds.size) {
      setExpandedItemIds((current) => {
        const next = new Set(current);
        resetIds.forEach((itemId) => next.delete(itemId));
        return next.size === current.size ? current : next;
      });
      setOverflowingItemIds((current) => {
        const next = new Set(current);
        resetIds.forEach((itemId) => next.delete(itemId));
        return next.size === current.size ? current : next;
      });
    }
  }, [items]);

  useLayoutEffect(() => {
    measureOverflow();
  }, [clampSteps, items, editingId, expandedItemIds, readOnly]);

  useLayoutEffect(() => {
    if (
      !clampSteps ||
      !listRef.current ||
      typeof ResizeObserver === "undefined"
    )
      return;
    const observer = new ResizeObserver(measureOverflow);
    observer.observe(listRef.current);
    return () => observer.disconnect();
  }, [clampSteps, items, editingId]);

  useEffect(() => {
    if (!clampSteps || !document.fonts?.ready) return;
    let active = true;
    void document.fonts.ready.then(() => {
      if (active) measureOverflow();
    });
    return () => {
      active = false;
    };
  }, [clampSteps, items, editingId]);

  useLayoutEffect(() => {
    if (!layoutChangeMountedRef.current) {
      layoutChangeMountedRef.current = true;
      return;
    }
    onLayoutChange?.();
  }, [expandedItemIds, onLayoutChange]);

  const toggleExpanded = (itemId: string) => {
    setExpandedItemIds((current) => {
      const next = new Set(current);
      if (next.has(itemId)) next.delete(itemId);
      else next.add(itemId);
      return next;
    });
  };

  const startEdit = (item: MealEventItem) => {
    setExpandedItemIds((current) => {
      if (!current.has(item.id)) return current;
      const next = new Set(current);
      next.delete(item.id);
      return next;
    });
    editDone.current = false;
    setDraft(item.text);
    setEditingId(item.id);
  };

  const finishEdit = (item: MealEventItem, save: boolean) => {
    if (editDone.current) return;
    editDone.current = true;
    setEditingId(null);
    const text = draft.trim();
    if (save && text && text !== item.text) {
      trackEdit(
        onEditStatus,
        updateItem.mutateAsync({ eventId, itemId: item.id, input: { text } })
      );
    }
  };

  const onEditKeyDown = (
    event: KeyboardEvent<HTMLInputElement>,
    item: MealEventItem
  ) => {
    if (event.key === "Enter") {
      event.preventDefault();
      finishEdit(item, true);
    } else if (event.key === "Escape") {
      event.preventDefault();
      finishEdit(item, false);
    }
  };

  const move = (index: number, delta: -1 | 1) => {
    const ids = items.map((item) => item.id);
    const target = index + delta;
    if (target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target], ids[index]];
    trackEdit(
      onEditStatus,
      reorder.mutateAsync({ eventId, dishId, itemIds: ids })
    );
  };

  const submitNew = () => {
    const text = newText.trim();
    if (!text || writesDisabled) return;
    setNewText("");
    trackEdit(
      onEditStatus,
      addItem.mutateAsync({ eventId, dishId, input: { text } })
    );
  };

  const dishChecked = dishDoneAt !== null;
  const dishDisabled = writesDisabled || dishPending;
  const dishRowClasses = [
    planStyles.row,
    dishChecked ? planStyles.rowDone : "",
    dishPending ? planStyles.rowPending : "",
    dishDisabled ? planStyles.rowDisabled : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={planStyles.checklist}>
      {items.length === 0 ? (
        onTickDish ? (
          <ul className={planStyles.rows}>
            <li aria-busy={dishPending || undefined} className={dishRowClasses}>
              <label className={planStyles.rowLabel}>
                <input
                  aria-labelledby={dishDoneTextId}
                  checked={dishChecked}
                  className={planStyles.checkbox}
                  disabled={dishDisabled}
                  onChange={(event) => onTickDish(event.target.checked)}
                  type="checkbox"
                />
                <span className={planStyles.rowText} id={dishDoneTextId}>
                  Mark done
                </span>
              </label>
            </li>
          </ul>
        ) : (
          <p className={planStyles.emptyRows}>
            {readOnly ? "No steps yet" : "No steps. Add one below."}
          </p>
        )
      ) : (
        <ul className={planStyles.rows} ref={listRef}>
          {items.map((item, index) => {
            const checked = item.doneAt !== null;
            const pending = pendingItemId === item.id;
            const disabled = writesDisabled || pending;
            const rowClasses = [
              planStyles.row,
              checked ? planStyles.rowDone : "",
              pending ? planStyles.rowPending : "",
              disabled ? planStyles.rowDisabled : "",
              highlightedItemId === item.id ? planStyles.rowPortHighlight : "",
            ]
              .filter(Boolean)
              .join(" ");
            const textId = `event-item-${item.id}-text`;
            const isExpanded = expandedItemIds.has(item.id);

            if (editingId === item.id) {
              return (
                <li
                  className={planStyles.row}
                  data-item-id={item.id}
                  key={item.id}
                >
                  <Input
                    aria-label="Step text"
                    autoFocus
                    className={planStyles.textInput}
                    maxLength={500}
                    onBlur={() => finishEdit(item, true)}
                    onChange={(event) => setDraft(event.target.value)}
                    onKeyDown={(event) => onEditKeyDown(event, item)}
                    value={draft}
                  />
                </li>
              );
            }

            return (
              <li
                aria-busy={pending || undefined}
                className={rowClasses}
                data-item-id={item.id}
                data-port-highlighted={
                  highlightedItemId === item.id ? "true" : undefined
                }
                key={item.id}
              >
                <div className={planStyles.rowContent}>
                  <label className={planStyles.rowLabel}>
                    <input
                      aria-labelledby={textId}
                      checked={checked}
                      className={planStyles.checkbox}
                      disabled={disabled}
                      onChange={(event) =>
                        onTick(item.id, event.target.checked)
                      }
                      type="checkbox"
                    />
                    <span
                      className={`${planStyles.rowText} ${clampSteps && !isExpanded ? planStyles.rowTextClamped : ""}`}
                      id={textId}
                      ref={(element) => {
                        if (element) textRefs.current.set(item.id, element);
                        else textRefs.current.delete(item.id);
                      }}
                    >
                      {item.text}
                    </span>
                  </label>
                  {clampSteps &&
                  (isExpanded || overflowingItemIds.has(item.id)) ? (
                    <button
                      aria-controls={textId}
                      aria-expanded={isExpanded}
                      aria-label={`${isExpanded ? "Less" : "More"} — ${item.text}`}
                      className={planStyles.rowExpandButton}
                      onClick={(event) => {
                        event.stopPropagation();
                        toggleExpanded(item.id);
                      }}
                      type="button"
                    >
                      {isExpanded ? "Less" : "More"}
                    </button>
                  ) : null}
                </div>
                {item.dayOffset > 0 ? (
                  <span className={planStyles.chip}>
                    {formatDayOffset(item.dayOffset)}
                  </span>
                ) : null}
                {readOnly ? null : (
                  <PopoverMenu
                    disabled={writesDisabled}
                    icon={MEAL_EVENT_PLAN_ICON_REGISTRY.more}
                    label="Step options"
                  >
                    {(close) => (
                      <>
                        <MenuItem
                          icon={MEAL_EVENT_PLAN_ICON_REGISTRY.edit}
                          onSelect={() => {
                            close(false);
                            startEdit(item);
                          }}
                        >
                          Edit text
                        </MenuItem>
                        <label className={planStyles.menuField}>
                          <span>Day</span>
                          <select
                            className={planStyles.select}
                            onChange={(event) => {
                              const dayOffset = Number(event.target.value);
                              close();
                              trackEdit(
                                onEditStatus,
                                updateItem.mutateAsync({
                                  eventId,
                                  itemId: item.id,
                                  input: { dayOffset },
                                })
                              );
                            }}
                            value={item.dayOffset}
                          >
                            {DAY_OFFSETS.map((offset) => (
                              <option key={offset} value={offset}>
                                {formatDayOffset(offset)}
                              </option>
                            ))}
                          </select>
                        </label>
                        <MenuItem
                          disabled={index === 0}
                          icon={MEAL_EVENT_PLAN_ICON_REGISTRY.up}
                          onSelect={() => {
                            close();
                            move(index, -1);
                          }}
                        >
                          Move up
                        </MenuItem>
                        <MenuItem
                          disabled={index === items.length - 1}
                          icon={MEAL_EVENT_PLAN_ICON_REGISTRY.down}
                          onSelect={() => {
                            close();
                            move(index, 1);
                          }}
                        >
                          Move down
                        </MenuItem>
                        <MenuItem
                          danger
                          icon={MEAL_EVENT_PLAN_ICON_REGISTRY.delete}
                          onSelect={() => {
                            close(false);
                            trackEdit(
                              onEditStatus,
                              deleteItem.mutateAsync({
                                eventId,
                                itemId: item.id,
                              })
                            );
                          }}
                        >
                          Delete step
                        </MenuItem>
                      </>
                    )}
                  </PopoverMenu>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {readOnly ? null : (
        <form
          className={planStyles.addRow}
          onSubmit={(event) => {
            event.preventDefault();
            submitNew();
          }}
        >
          <Input
            aria-label="New step"
            className={planStyles.textInput}
            disabled={writesDisabled}
            maxLength={500}
            onChange={(event) => setNewText(event.target.value)}
            placeholder="Add a step"
            value={newText}
          />
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                aria-label="Add step"
                className={planStyles.iconButton}
                disabled={writesDisabled || newText.trim() === ""}
                size="icon"
                type="submit"
                variant="outline"
              >
                <VisualIcon
                  aria-hidden="true"
                  icon={MEAL_EVENT_PLAN_ICON_REGISTRY.add}
                  size={18}
                />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Add step</TooltipContent>
          </Tooltip>
        </form>
      )}
    </div>
  );
}
