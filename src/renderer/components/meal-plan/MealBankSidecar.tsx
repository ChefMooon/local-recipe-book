import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type ReactNode,
} from "react";
import {
  ArrowDown,
  ArrowUp,
  CalendarBlank,
  CaretLeft,
  CaretRight,
  CaretUp,
  Copy,
  PencilSimple,
  Plus,
  Trash,
} from "@phosphor-icons/react";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

import {
  getMealPlanDragPayload,
  setMealPlanDragPayload,
  type BankMeal,
  type CalendarMealType,
} from "@/lib/calendar";
import { cn } from "@/lib/utils";
import type { MealTypeDefinitionPayload } from "@shared/types";

import styles from "./meal-plan.module.css";

export type MealBankPlacement = "left" | "right" | "bottom";

type BankCardActionProps = {
  ariaLabel: string;
  danger?: boolean;
  disabled?: boolean;
  icon: ReactNode;
  onClick: () => void;
  suppressTooltip: boolean;
  tooltip: string;
};

function BankCardAction({
  ariaLabel,
  danger = false,
  disabled = false,
  icon,
  onClick,
  suppressTooltip,
  tooltip,
}: BankCardActionProps) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          aria-label={ariaLabel}
          className={`${styles.mealBankActionBtn} ${danger ? styles.mealBankActionBtnDanger : ""}`}
          disabled={disabled}
          onClick={onClick}
          type="button"
        >
          {icon}
        </button>
      </TooltipTrigger>
      {suppressTooltip ? null : <TooltipContent>{tooltip}</TooltipContent>}
    </Tooltip>
  );
}

type MealBankSidecarProps = {
  activeDate: Date;
  collapsed: boolean;
  dragDisabled?: boolean;
  writesDisabled?: boolean;
  error?: unknown;
  isCalendarMealDragging?: boolean;
  isLoading: boolean;
  mealTypes: MealTypeDefinitionPayload[];
  meals: BankMeal[];
  placement: MealBankPlacement;
  onAddCustomMeal: () => void;
  onAddFromRecipe: () => void;
  onDelete: (meal: BankMeal) => void;
  onDuplicate: (meal: BankMeal) => void;
  onDropMealToBank: (mealId: string) => Promise<void>;
  onEdit: (meal: BankMeal) => void;
  onReorder: (orderedIds: string[]) => Promise<void>;
  onSchedule: (meal: BankMeal, mealType: CalendarMealType) => Promise<void>;
  onToggleCollapsed: (collapsed: boolean) => void;
};

function formatActiveDate(date: Date) {
  return date.toLocaleDateString("default", {
    month: "short",
    day: "numeric",
  });
}

export function MealBankSidecar({
  activeDate,
  collapsed,
  dragDisabled = false,
  writesDisabled = dragDisabled,
  error,
  isCalendarMealDragging = false,
  isLoading,
  mealTypes,
  meals,
  placement,
  onAddCustomMeal,
  onAddFromRecipe,
  onDelete,
  onDuplicate,
  onDropMealToBank,
  onEdit,
  onReorder,
  onSchedule,
  onToggleCollapsed,
}: MealBankSidecarProps) {
  const [dropActive, setDropActive] = useState(false);
  const [pulsing, setPulsing] = useState(false);
  const previousCountRef = useRef({ count: meals.length, isLoading });
  const [isBankCardDragging, setIsBankCardDragging] = useState(false);
  const [hoverOpening, setHoverOpening] = useState(false);
  const [showAddMenu, setShowAddMenu] = useState(false);
  const panelId = useId();
  const countDescriptionId = useId();
  const [animate, setAnimate] = useState(false);
  const handleRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const hoverOpenTimerRef = useRef<number | null>(null);
  const addMenuRef = useRef<HTMLDivElement | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const collapseUntilRef = useRef(0);
  const enabledMealTypes = mealTypes.filter((mealType) => mealType.enabled);
  const targetDateLabel = formatActiveDate(activeDate);
  const suppressTooltips =
    Boolean(isCalendarMealDragging) || isBankCardDragging;
  const placementClass =
    placement === "left"
      ? styles.mealBankLeft
      : placement === "bottom"
        ? styles.mealBankBottom
        : styles.mealBankRight;
  const isVerticalHandle = placement !== "bottom";
  const ChevronIcon =
    placement === "right" ? CaretLeft : placement === "left" ? CaretRight : CaretUp;
  const countDescription = `${meals.length} banked ${meals.length === 1 ? "meal" : "meals"}`;

  const clearHoverOpenTimer = () => {
    if (hoverOpenTimerRef.current === null) {
      return;
    }

    window.clearTimeout(hoverOpenTimerRef.current);
    hoverOpenTimerRef.current = null;
    setHoverOpening(false);
  };

  useEffect(() => clearHoverOpenTimer, []);

  useEffect(() => {
    const previous = previousCountRef.current;
    previousCountRef.current = { count: meals.length, isLoading };
    if (!isLoading && !previous.isLoading && meals.length > previous.count) {
      setPulsing(true);
      const timer = window.setTimeout(() => setPulsing(false), 420);
      return () => window.clearTimeout(timer);
    }
    setPulsing(false);
  }, [isLoading, meals.length]);

  useEffect(() => () => dragCleanupRef.current?.(), []);

  const stopBankDrag = () => {
    dragCleanupRef.current?.();
    setIsBankCardDragging(false);
  };

  const startBankDrag = () => {
    dragCleanupRef.current?.();
    const reset = () => stopBankDrag();
    window.addEventListener("dragend", reset, true);
    window.addEventListener("drop", reset, true);
    dragCleanupRef.current = () => {
      window.removeEventListener("dragend", reset, true);
      window.removeEventListener("drop", reset, true);
      dragCleanupRef.current = null;
    };
    setIsBankCardDragging(true);
  };

  useEffect(() => {
    if (!showAddMenu || collapsed) {
      return;
    }

    const handlePointerDown = (event: MouseEvent) => {
      if (!addMenuRef.current?.contains(event.target as Node | null)) {
        setShowAddMenu(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setShowAddMenu(false);
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [showAddMenu, collapsed]);

  useEffect(() => {
    if (collapsed || showAddMenu) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") {
        return;
      }
      if (document.querySelector('[role="dialog"]')) {
        return;
      }

      setAnimate(true);
      clearHoverOpenTimer();
      collapseUntilRef.current = Date.now() + 260;
      onToggleCollapsed(true);
      handleRef.current?.focus();
    };

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [collapsed, onToggleCollapsed, showAddMenu]);

  useLayoutEffect(() => {
    if (!collapsed) return;
    const panel = panelRef.current;
    const active = document.activeElement;
    if (panel && active && panel.contains(active)) {
      handleRef.current?.focus();
    }
  }, [collapsed]);

  useEffect(() => {
    if (!isCalendarMealDragging) {
      setDropActive(false);
      clearHoverOpenTimer();
    }
  }, [isCalendarMealDragging]);

  useEffect(() => {
    if (collapsed) {
      setShowAddMenu(false);
    }
  }, [collapsed]);

  const moveMeal = async (fromIndex: number, toIndex: number) => {
    if (writesDisabled) return;
    if (toIndex < 0 || toIndex >= meals.length) {
      return;
    }

    const nextMeals = [...meals];
    const [movedMeal] = nextMeals.splice(fromIndex, 1);
    if (!movedMeal) {
      return;
    }

    nextMeals.splice(toIndex, 0, movedMeal);
    await onReorder(nextMeals.map((meal) => meal.id));
  };

  const handleDragOver = (event: DragEvent<HTMLElement>) => {
    if (dragDisabled || !isCalendarMealDragging) {
      return;
    }

    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    setDropActive(true);

    if (!collapsed || Date.now() < collapseUntilRef.current || hoverOpenTimerRef.current !== null) {
      return;
    }

    setHoverOpening(true);
    hoverOpenTimerRef.current = window.setTimeout(() => {
      hoverOpenTimerRef.current = null;
      setHoverOpening(false);
      setAnimate(true);
      onToggleCollapsed(false);
    }, 450);
  };

  const handleDrop = async (event: DragEvent<HTMLElement>) => {
    if (dragDisabled) return;
    event.preventDefault();
    setDropActive(false);
    clearHoverOpenTimer();

    const payload = getMealPlanDragPayload(event.dataTransfer);
    if (!payload || payload.kind !== "meal") {
      return;
    }

    await onDropMealToBank(payload.mealId);
  };

  return (
    <aside
      aria-label="Meal Bank"
      className={`${styles.mealBank} ${placementClass} ${collapsed ? styles.mealBankCollapsed : styles.mealBankOpen} ${animate ? styles.mealBankAnimated : ""} ${dropActive ? styles.mealBankDropActive : ""} ${hoverOpening ? styles.mealBankHoverOpening : ""} ${isCalendarMealDragging && !dragDisabled ? styles.mealBankDragTarget : ""}`}
      data-placement={placement}
      onDragEnd={() => {
        setDropActive(false);
        clearHoverOpenTimer();
      }}
      onDragLeave={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) {
          return;
        }

        setDropActive(false);
        clearHoverOpenTimer();
      }}
      onDragOver={handleDragOver}
      onDrop={(event) => {
        void handleDrop(event);
      }}
    >
      <button
        aria-controls={panelId}
        aria-describedby={countDescriptionId}
        aria-expanded={!collapsed}
        aria-label="Toggle Meal Bank drawer"
        className={`${styles.mealBankHandle} ${isVerticalHandle ? styles.mealBankHandleVertical : styles.mealBankHandleHorizontal}`}
        onClick={() => {
          setAnimate(true);
          if (!collapsed) {
            clearHoverOpenTimer();
            collapseUntilRef.current = Date.now() + 260;
          }
          onToggleCollapsed(!collapsed);
        }}
        ref={handleRef}
        type="button"
      >
        <span
          aria-hidden="true"
          className={`${styles.mealBankHandleChevron} ${collapsed ? "" : styles.mealBankHandleChevronOpen}`}
        >
          <ChevronIcon aria-hidden="true" size={16} weight="regular" />
        </span>
        <span className={styles.mealBankHandleLabel}>MEALS</span>
        <strong
          className={cn(styles.mealBankHandleCount, meals.length === 0 && styles.mealBankHandleCountEmpty, pulsing && styles.mealBankHandleCountPulse)}
        >
          {meals.length}
        </strong>
      </button>
      <span
        className={styles.mealBankVisuallyHidden}
        id={countDescriptionId}
      >
        {countDescription}
      </span>
      <div
        // Testing Library does not model inert in role queries.
        aria-hidden={collapsed ? true : undefined}
        className={styles.mealBankPanel}
        id={panelId}
        inert={collapsed}
        ref={panelRef}
      >
        {dropActive && isCalendarMealDragging ? (
          <div className={styles.mealBankDropHint} role="status">
            Drop to move to Meal Bank
          </div>
        ) : null}
        <div className={styles.mealBankPanelHeader}>
          <div className={styles.mealBankHeader}>
            <div>
              <h2 className={styles.mealBankTitle}>Meal Bank</h2>
            </div>
            <div className={styles.mealBankHeaderActions} ref={addMenuRef}>
              <button
                aria-expanded={showAddMenu && !collapsed}
                aria-haspopup="menu"
                aria-label="Add a meal to the Meal Bank"
                className={styles.mealBankAddButton}
                disabled={writesDisabled}
                onClick={() => setShowAddMenu((open) => writesDisabled ? false : !open)}
                type="button"
              >
                <Plus
                  aria-hidden="true"
                  className={styles.mealBankAddGlyph}
                  size={18}
                  weight="regular"
                />
              </button>
              {showAddMenu && !collapsed ? (
                <div className={styles.mealBankAddMenu} role="menu">
                  <button
                    className={styles.mealBankAddMenuItem}
                    onClick={() => {
                      if (writesDisabled) return;
                      setShowAddMenu(false);
                      onAddCustomMeal();
                    }}
                    role="menuitem"
                    type="button"
                  >
                    Custom Meal
                  </button>
                  <button
                    className={styles.mealBankAddMenuItem}
                    onClick={() => {
                      if (writesDisabled) return;
                      setShowAddMenu(false);
                      onAddFromRecipe();
                    }}
                    role="menuitem"
                    type="button"
                  >
                    From Recipe
                  </button>
                </div>
              ) : null}
            </div>
          </div>
          <p className={styles.mealBankHint}>Hold meals off-calendar until you need them.</p>
          <span className={styles.mealBankDateChip}>
            <CalendarBlank aria-hidden="true" size={14} weight="regular" />
            Scheduling to {targetDateLabel}
          </span>
        </div>
        <div className={styles.mealBankPanelBody}>
          {isLoading ? (
            <div className={styles.mealBankEmpty}>Loading banked meals...</div>
          ) : error ? (
            <div className={styles.mealBankEmpty}>
              Unable to load the Meal Bank.
            </div>
          ) : meals.length === 0 ? (
            <div className={styles.mealBankEmpty}>
              Drag a meal here to remove it from the calendar without deleting
              it.
            </div>
          ) : (
            <div className={styles.mealBankList}>
              {meals.map((meal, index) => (
                <article className={styles.mealBankCard} key={meal.id}>
                  <button
                    className={styles.mealBankCardMain}
                    draggable={!dragDisabled}
                    onClick={() => onEdit(meal)}
                    onDragStart={(event) => {
                      event.dataTransfer.effectAllowed = "move";
                      setMealPlanDragPayload(event.dataTransfer, {
                        kind: "bank-meal",
                        mealId: meal.id,
                      });
                      startBankDrag();
                    }}
                    onDragEnd={stopBankDrag}
                    type="button"
                  >
                    <span className={styles.mealBankMealName}>{meal.name}</span>
                    {meal.cuisine ? (
                      <span className={styles.mealBankMealMeta}>
                        {meal.cuisine}
                      </span>
                    ) : null}
                    {meal.notes ? (
                      <span className={styles.mealBankMealNotes}>
                        {meal.notes}
                      </span>
                    ) : null}
                  </button>
                  <div className={styles.mealBankActions}>
                    <BankCardAction
                      ariaLabel={`Move ${meal.name} up`}
                      disabled={writesDisabled || index === 0}
                      icon={
                        <ArrowUp
                          aria-hidden="true"
                          size={16}
                          weight="regular"
                        />
                      }
                      onClick={() => {
                        void moveMeal(index, index - 1);
                      }}
                      suppressTooltip={suppressTooltips}
                      tooltip="Move up"
                    />
                    <BankCardAction
                      ariaLabel={`Move ${meal.name} down`}
                      disabled={writesDisabled || index === meals.length - 1}
                      icon={
                        <ArrowDown
                          aria-hidden="true"
                          size={16}
                          weight="regular"
                        />
                      }
                      onClick={() => {
                        void moveMeal(index, index + 1);
                      }}
                      suppressTooltip={suppressTooltips}
                      tooltip="Move down"
                    />
                    <BankCardAction
                      ariaLabel={`Edit ${meal.name}`}
                      disabled={writesDisabled}
                      icon={
                        <PencilSimple
                          aria-hidden="true"
                          size={16}
                          weight="regular"
                        />
                      }
                      onClick={() => onEdit(meal)}
                      suppressTooltip={suppressTooltips}
                      tooltip="Edit"
                    />
                    <BankCardAction
                      ariaLabel={`Duplicate ${meal.name}`}
                      disabled={writesDisabled}
                      icon={
                        <Copy aria-hidden="true" size={16} weight="regular" />
                      }
                      onClick={() => onDuplicate(meal)}
                      suppressTooltip={suppressTooltips}
                      tooltip="Duplicate"
                    />
                    <BankCardAction
                      ariaLabel={`Remove ${meal.name}`}
                      danger
                      disabled={writesDisabled}
                      icon={
                        <Trash aria-hidden="true" size={16} weight="regular" />
                      }
                      onClick={() => onDelete(meal)}
                      suppressTooltip={suppressTooltips}
                      tooltip="Remove"
                    />
                  </div>
                  <div className={styles.mealBankScheduleRow}>
                    {enabledMealTypes.map((mealType) => (
                      <button
                        aria-label={`Schedule ${meal.name} as ${mealType.name}`}
                        className={styles.mealBankScheduleButton}
                        disabled={writesDisabled}
                        key={mealType.id}
                        onClick={() => {
                          void onSchedule(meal, mealType.slug);
                        }}
                        style={{
                          "--meal-type-color": mealType.color,
                        } as CSSProperties}
                        type="button"
                      >
                        <span
                          aria-hidden="true"
                          className={styles.mealBankScheduleDot}
                          style={{ backgroundColor: mealType.color }}
                        />
                        {mealType.name}
                      </button>
                    ))}
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
