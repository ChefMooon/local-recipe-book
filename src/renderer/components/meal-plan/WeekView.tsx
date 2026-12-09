import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
} from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Copy,
} from "@phosphor-icons/react";

import {
  createEmptyMealForSlot,
  createMealSlots,
  DAYS,
  getMealRenderKey,
  getMealPlanDragPayload,
  getMonday,
  toDateInputValue,
  hasMealPlanDragTypes,
  getMealTypeProfileContext,
  getMealTypeProfileContexts,
  hasMultipleProfiles,
  isProfileMuted,
  getTypeConfig,
  mergeMealTypeDefinitions,
  shiftCalendarDays,
  type CalendarMealType,
  isSameDay,
  type EditableMeal,
  type MealPlanDropAnchor,
  type MealPlanDropTarget,
  type MealPlanDragPayload,
} from "@/lib/calendar";
import type {
  MealTypeDefinitionPayload,
  MealTypeProfilePayload,
} from "@shared/types";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  findEventForSlot,
  getReminderEntriesForDate,
  type OpenMealEventHandler,
} from "@/lib/meal-events-api";
import type { MealEventSummary } from "@shared/meal-event-types";

import { EventReminderRow, SlotEventHeader } from "./SlotEventHeader";
import { PeriodNavigation } from "./PeriodNavigation";
import { SlotActionMenu, useSlotActionMenu } from "./SlotActionMenu";
import { SlotActionsRow, SlotEmpty, SlotMealCard } from "./SlotParts";
import { useSlotDrag } from "./use-slot-drag";
import styles from "./meal-plan.module.css";

type WeekViewProps = {
  date: Date;
  meals: EditableMeal[];
  mealTypeProfiles: MealTypeProfilePayload[];
  isDuplicateMealOpen?: boolean;
  highlightedProfileId?: string | null;
  dragDisabled?: boolean;
  writesDisabled?: boolean;
  setDate: (date: Date) => void;
  onEdit: (meal: EditableMeal) => void;
  onAddMeal?: (meal: EditableMeal) => void;
  onDuplicateMeal: (meal: EditableMeal) => void;
  onOpenSlotManager: (date: Date, type: CalendarMealType) => void;
  events?: MealEventSummary[];
  onOpenEvent?: OpenMealEventHandler;
  onPlanEvent?: (
    date: Date,
    type: CalendarMealType,
    slotMeals: EditableMeal[]
  ) => void;
  onDropPayload: (
    payload: MealPlanDragPayload,
    target: MealPlanDropTarget,
    anchor: MealPlanDropAnchor
  ) => Promise<void>;
};

type EdgeDirection = "previous" | "next";

type AutoScrollBand = "left" | "right" | "top" | "bottom";
type BandActivity = Record<AutoScrollBand, boolean>;

type WeekScrollState = {
  canScrollLeft: boolean;
  canScrollRight: boolean;
  canScrollTop: boolean;
  canScrollBottom: boolean;
  isOverflowingX: boolean;
  isOverflowingY: boolean;
};

type DuplicateMealActionProps = {
  disabled: boolean;
  isModalOpen: boolean;
  meal: EditableMeal;
  onDuplicate: (meal: EditableMeal) => void;
};

function DuplicateMealAction({
  disabled,
  isModalOpen,
  meal,
  onDuplicate,
}: DuplicateMealActionProps) {
  const [isTooltipOpen, setIsTooltipOpen] = useState(false);
  const [isTooltipSuppressed, setIsTooltipSuppressed] = useState(false);

  useEffect(() => {
    if (!isModalOpen) {
      setIsTooltipSuppressed(false);
    }
  }, [isModalOpen]);

  const duplicateButton = (
    <button
      aria-label={`Duplicate ${meal.name}`}
      className={styles.weekMealActionBtn}
      disabled={disabled}
      onClick={(event) => {
        event.stopPropagation();
        setIsTooltipSuppressed(true);
        setIsTooltipOpen(false);
        onDuplicate(meal);
      }}
      type="button"
    >
      <Copy
        aria-hidden="true"
        className={styles.weekMealActionIcon}
        size={18}
        weight="regular"
      />
    </button>
  );

  if (isModalOpen) {
    return duplicateButton;
  }

  return (
    <Tooltip
      open={isTooltipOpen && !isTooltipSuppressed}
      onOpenChange={(open) => {
        if (!isTooltipSuppressed) {
          setIsTooltipOpen(open);
        }
      }}
    >
      <TooltipTrigger asChild>
        {duplicateButton}
      </TooltipTrigger>
      <TooltipContent>Duplicate meal</TooltipContent>
    </Tooltip>
  );
}

const initialWeekScrollState: WeekScrollState = {
  canScrollLeft: false,
  canScrollRight: false,
  canScrollTop: false,
  canScrollBottom: false,
  isOverflowingX: false,
  isOverflowingY: false,
};

const noActiveBands: BandActivity = {
  left: false,
  right: false,
  top: false,
  bottom: false,
};

const AUTO_SCROLL_BANDS: AutoScrollBand[] = ["left", "right", "top", "bottom"];

const WALL_PUSH_FLIP_DELAY_MS = 500;
const EDGE_SCROLL_BAND_PX = 72;
const EDGE_SCROLL_BAND_Y_PX = 64;
const EDGE_SCROLL_MIN_SPEED = 3;
const EDGE_SCROLL_MAX_SPEED = 14;

const WEEK_SCROLL_BAND_CLASS: Record<AutoScrollBand, string> = {
  left: styles.weekScrollBandLeft,
  right: styles.weekScrollBandRight,
  top: styles.weekScrollBandTop,
  bottom: styles.weekScrollBandBottom,
};

const WEEK_SCROLL_BAND_ICON: Record<AutoScrollBand, typeof ArrowLeft> = {
  left: ArrowLeft,
  right: ArrowRight,
  top: ArrowUp,
  bottom: ArrowDown,
};

const WEEK_SCROLL_FADE_CLASS: Record<AutoScrollBand, string> = {
  left: styles.weekScrollFadeLeft,
  right: styles.weekScrollFadeRight,
  top: styles.weekScrollFadeTop,
  bottom: styles.weekScrollFadeBottom,
};

const WEEK_SCROLL_CLIP_KEY: Record<AutoScrollBand, keyof WeekScrollState> = {
  left: "canScrollLeft",
  right: "canScrollRight",
  top: "canScrollTop",
  bottom: "canScrollBottom",
};

export function WeekView({
  date,
  meals,
  mealTypeProfiles,
  isDuplicateMealOpen = false,
  highlightedProfileId,
  dragDisabled = false,
  writesDisabled = false,
  setDate,
  onEdit,
  onAddMeal = onEdit,
  onDuplicateMeal,
  onOpenSlotManager,
  events,
  onOpenEvent,
  onPlanEvent,
  onDropPayload,
}: WeekViewProps) {
  const weekStart = getMonday(date);
  const [edgeHoverDirection, setEdgeHoverDirection] =
    useState<EdgeDirection | null>(null);
  const [scrollState, setScrollState] = useState<WeekScrollState>(
    initialWeekScrollState
  );
  const [autoScrollBands, setAutoScrollBands] =
    useState<BandActivity>(noActiveBands);
  const {
    menu: slotActionMenu,
    position: slotActionMenuPosition,
    menuRef,
    toggle: toggleSlotActionMenu,
    close: closeSlotActionMenu,
  } = useSlotActionMenu();
  const boardRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const scrollStateRef = useRef<WeekScrollState>(initialWeekScrollState);
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null);
  const autoScrollRafIdRef = useRef<number | null>(null);
  const isAutoScrollLoopActiveRef = useRef(false);
  const autoScrollFrameRef = useRef<() => void>(() => {});
  const bandActiveRef = useRef<BandActivity>(noActiveBands);
  const edgeNavigationTimersRef = useRef<Record<EdgeDirection, number | null>>({
    previous: null,
    next: null,
  });
  const edgeHoverDirectionRef = useRef<EdgeDirection | null>(null);
  const edgeNavigationLockedRef = useRef(false);

  const days = Array.from({ length: 7 }, (_, index) => {
    const day = new Date(weekStart);
    day.setDate(day.getDate() + index);
    return day;
  });
  const dayProfileContexts = useMemo(
    () => getMealTypeProfileContexts(days, mealTypeProfiles),
    [days, mealTypeProfiles]
  );
  const showProfileChip = hasMultipleProfiles(dayProfileContexts);
  const navigationProfileContext = getMealTypeProfileContext(
    date,
    mealTypeProfiles
  );
  const slotsByDay = useMemo(
    () =>
      dayProfileContexts.map(({ mealTypes }, index) => {
        const day = days[index];
        return {
          day,
          mealTypes,
          slots: createMealSlots(meals, day, mealTypes),
        };
      }),
    [dayProfileContexts, days, meals]
  );

  const startLabel =
    days[0]?.toLocaleDateString("default", {
      month: "short",
      day: "numeric",
    }) ?? "";
  const endLabel =
    days[6]?.toLocaleDateString("default", {
      month: "short",
      day: "numeric",
      year: "numeric",
    }) ?? "";
  const today = new Date();

  const changeWeek = (offset: number) => {
    setDate(shiftCalendarDays(date, offset));
  };

  const nextWeek = () => {
    changeWeek(7);
  };

  const mergedMealTypes = useMemo(
    () =>
      mergeMealTypeDefinitions(slotsByDay.map(({ mealTypes }) => mealTypes)),
    [slotsByDay]
  );
  const rowMealTypes = useMemo(() => {
    const types = Array.from(
      new Set(slotsByDay.flatMap(({ slots }) => slots.map((slot) => slot.type)))
    );

    return types.sort((left, right) => {
      const leftConfig = getTypeConfig(left, mergedMealTypes);
      const rightConfig = getTypeConfig(right, mergedMealTypes);

      return (
        leftConfig.sortOrder - rightConfig.sortOrder ||
        leftConfig.label.localeCompare(rightConfig.label)
      );
    });
  }, [mergedMealTypes, slotsByDay]);
  const rowMealTypeConfigs = useMemo(() => {
    const activeDefinitions = new Map(
      navigationProfileContext.mealTypes.map((definition) => [
        definition.slug,
        definition,
      ])
    );
    const candidatesByType = new Map<
      string,
      Map<string, { definition: MealTypeDefinitionPayload; count: number }>
    >();

    for (const { mealTypes } of slotsByDay) {
      for (const definition of mealTypes) {
        const candidates = candidatesByType.get(definition.slug) ?? new Map();
        const candidate = candidates.get(definition.id);

        if (candidate) {
          candidate.count += 1;
        } else {
          candidates.set(definition.id, { definition, count: 1 });
        }

        candidatesByType.set(definition.slug, candidates);
      }
    }

    return new Map(
      rowMealTypes.map((type) => {
        const candidates = Array.from(
          candidatesByType.get(type)?.values() ?? []
        );
        const activeDefinition = activeDefinitions.get(type);
        const selected = candidates.sort((left, right) => {
          const leftIsActive = left.definition.id === activeDefinition?.id;
          const rightIsActive = right.definition.id === activeDefinition?.id;

          return (
            Number(rightIsActive) - Number(leftIsActive) ||
            right.count - left.count ||
            left.definition.sortOrder - right.definition.sortOrder ||
            left.definition.name.localeCompare(right.definition.name)
          );
        })[0]?.definition;

        return [
          type,
          selected
            ? getTypeConfig(type, [selected])
            : getTypeConfig(type, mergedMealTypes),
        ] as const;
      })
    );
  }, [
    mergedMealTypes,
    navigationProfileContext.mealTypes,
    rowMealTypes,
    slotsByDay,
  ]);
  const clearEdgeTimers = () => {
    for (const direction of ["previous", "next"] as const) {
      const timer = edgeNavigationTimersRef.current[direction];
      if (timer !== null) {
        window.clearTimeout(timer);
        edgeNavigationTimersRef.current[direction] = null;
      }
    }
  };

  const clearEdgeNavigationState = () => {
    clearEdgeTimers();
    edgeHoverDirectionRef.current = null;
    edgeNavigationLockedRef.current = false;
    setEdgeHoverDirection(null);
  };

  const setBandActivity = (next: BandActivity) => {
    const previous = bandActiveRef.current;
    if (
      previous.left === next.left &&
      previous.right === next.right &&
      previous.top === next.top &&
      previous.bottom === next.bottom
    ) {
      return;
    }

    bandActiveRef.current = next;
    setAutoScrollBands(next);
  };

  const stopAutoScrollLoop = () => {
    if (autoScrollRafIdRef.current !== null) {
      window.cancelAnimationFrame(autoScrollRafIdRef.current);
      autoScrollRafIdRef.current = null;
    }
    isAutoScrollLoopActiveRef.current = false;
    setBandActivity(noActiveBands);
  };

  const drag = useSlotDrag({
    dragDisabled,
    onDropPayload,
    dropPayloadSource: "transfer-then-state",
    showMealDragPreview: true,
    trackInsertAfter: true,
    onClear: () => {
      stopAutoScrollLoop();
      clearEdgeNavigationState();
      closeSlotActionMenu();
    },
    onBeforeApply: () => {
      stopAutoScrollLoop();
    },
    onSlotDragStart: () => {
      closeSlotActionMenu();
    },
  });
  const {
    draggedPayload,
    dropTargetKey,
    dropInsertAfter,
    isApplyingDrop,
    canHandleDragOver,
    setDraggedPayload,
    getSlotContainerDropProps,
  } = drag;

  const computeEdgeSpeed = (
    distanceToEdge: number,
    bandPx: number,
    sign: 1 | -1
  ) => {
    const ratio = Math.min(Math.max(1 - distanceToEdge / bandPx, 0), 1);
    return (
      sign *
      (EDGE_SCROLL_MIN_SPEED +
        (EDGE_SCROLL_MAX_SPEED - EDGE_SCROLL_MIN_SPEED) * ratio)
    );
  };

  const getPointerBands = (): BandActivity => {
    const scroller = scrollerRef.current;
    const pointer = lastPointerRef.current;
    if (!scroller || !pointer) {
      return noActiveBands;
    }

    const rect = scroller.getBoundingClientRect();
    return {
      left:
        pointer.x >= rect.left && pointer.x < rect.left + EDGE_SCROLL_BAND_PX,
      right:
        pointer.x <= rect.right && pointer.x > rect.right - EDGE_SCROLL_BAND_PX,
      top:
        pointer.y >= rect.top && pointer.y < rect.top + EDGE_SCROLL_BAND_Y_PX,
      bottom:
        pointer.y <= rect.bottom &&
        pointer.y > rect.bottom - EDGE_SCROLL_BAND_Y_PX,
    };
  };

  const getScrollBands = (pointerBands: BandActivity): BandActivity => {
    const { isOverflowingX, isOverflowingY } = scrollStateRef.current;
    return {
      left: pointerBands.left && isOverflowingX,
      right: pointerBands.right && isOverflowingX,
      top: pointerBands.top && isOverflowingY,
      bottom: pointerBands.bottom && isOverflowingY,
    };
  };

  const runAutoScrollFrame = () => {
    autoScrollRafIdRef.current = null;
    const scroller = scrollerRef.current;
    const pointer = lastPointerRef.current;
    if (!scroller || !pointer || !isAutoScrollLoopActiveRef.current) {
      return;
    }

    const pointerBands = getPointerBands();
    const scrollBands = getScrollBands(pointerBands);
    const rect = scroller.getBoundingClientRect();
    let vx = 0;
    let vy = 0;
    if (scrollBands.left) {
      vx = computeEdgeSpeed(pointer.x - rect.left, EDGE_SCROLL_BAND_PX, -1);
    } else if (scrollBands.right) {
      vx = computeEdgeSpeed(rect.right - pointer.x, EDGE_SCROLL_BAND_PX, 1);
    }
    if (scrollBands.top) {
      vy = computeEdgeSpeed(pointer.y - rect.top, EDGE_SCROLL_BAND_Y_PX, -1);
    } else if (scrollBands.bottom) {
      vy = computeEdgeSpeed(rect.bottom - pointer.y, EDGE_SCROLL_BAND_Y_PX, 1);
    }

    const maxScrollLeft = Math.max(
      scroller.scrollWidth - scroller.clientWidth,
      0
    );
    const maxScrollTop = Math.max(
      scroller.scrollHeight - scroller.clientHeight,
      0
    );
    scroller.scrollLeft = Math.min(
      Math.max(scroller.scrollLeft + vx, 0),
      maxScrollLeft
    );
    scroller.scrollTop = Math.min(
      Math.max(scroller.scrollTop + vy, 0),
      maxScrollTop
    );

    setBandActivity(scrollBands);

    const atWallLeft = pointerBands.left && scroller.scrollLeft <= 0;
    const atWallRight =
      pointerBands.right && scroller.scrollLeft >= maxScrollLeft;
    if (atWallLeft) {
      scheduleEdgeNavigation("previous");
    } else if (atWallRight) {
      scheduleEdgeNavigation("next");
    } else {
      clearEdgeNavigationState();
    }

    autoScrollRafIdRef.current =
      window.requestAnimationFrame(stepAutoScrollFrame);
  };

  const stepAutoScrollFrame = () => {
    autoScrollFrameRef.current();
  };

  autoScrollFrameRef.current = runAutoScrollFrame;

  const startAutoScrollLoop = () => {
    if (isAutoScrollLoopActiveRef.current) {
      return;
    }

    isAutoScrollLoopActiveRef.current = true;
    autoScrollRafIdRef.current =
      window.requestAnimationFrame(stepAutoScrollFrame);
  };

  const scheduleEdgeNavigation = (direction: EdgeDirection) => {
    if (edgeHoverDirectionRef.current !== direction) {
      clearEdgeTimers();
      edgeNavigationLockedRef.current = false;
      edgeHoverDirectionRef.current = direction;
      setEdgeHoverDirection(direction);
    } else if (edgeNavigationLockedRef.current) {
      return;
    }

    if (edgeNavigationTimersRef.current[direction] !== null) {
      return;
    }

    edgeNavigationTimersRef.current[direction] = window.setTimeout(() => {
      edgeNavigationTimersRef.current[direction] = null;

      if (edgeNavigationLockedRef.current) {
        return;
      }

      const offset = direction === "previous" ? -7 : 7;

      edgeNavigationLockedRef.current = true;
      setEdgeHoverDirection(direction);
      setDate(shiftCalendarDays(date, offset));
    }, WALL_PUSH_FLIP_DELAY_MS);
  };

  const updateScrollState = () => {
    const scroller = scrollerRef.current;
    if (!scroller) {
      return;
    }

    const next: WeekScrollState = {
      canScrollLeft: scroller.scrollLeft > 0,
      canScrollRight:
        scroller.scrollLeft < scroller.scrollWidth - scroller.clientWidth - 1,
      canScrollTop: scroller.scrollTop > 0,
      canScrollBottom:
        scroller.scrollTop < scroller.scrollHeight - scroller.clientHeight - 1,
      isOverflowingX: scroller.scrollWidth > scroller.clientWidth + 1,
      isOverflowingY: scroller.scrollHeight > scroller.clientHeight + 1,
    };
    const previous = scrollStateRef.current;

    if (
      previous.canScrollLeft !== next.canScrollLeft ||
      previous.canScrollRight !== next.canScrollRight ||
      previous.canScrollTop !== next.canScrollTop ||
      previous.canScrollBottom !== next.canScrollBottom ||
      previous.isOverflowingX !== next.isOverflowingX ||
      previous.isOverflowingY !== next.isOverflowingY
    ) {
      scrollStateRef.current = next;
      setScrollState(next);
    }
  };

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) {
      return;
    }

    updateScrollState();
    scroller.addEventListener("scroll", updateScrollState, { passive: true });
    window.addEventListener("resize", updateScrollState);
    const resizeObserver =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(updateScrollState);
    resizeObserver?.observe(scroller);

    return () => {
      scroller.removeEventListener("scroll", updateScrollState);
      window.removeEventListener("resize", updateScrollState);
      resizeObserver?.disconnect();
    };
  }, [date]);

  useEffect(() => {
    closeSlotActionMenu();
  }, [closeSlotActionMenu, date]);

  useEffect(() => {
    return () => {
      clearEdgeTimers();
      if (autoScrollRafIdRef.current !== null) {
        window.cancelAnimationFrame(autoScrollRafIdRef.current);
        autoScrollRafIdRef.current = null;
      }
      isAutoScrollLoopActiveRef.current = false;
    };
  }, []);

  const handleDragTerminated = () => {
    stopAutoScrollLoop();
    clearEdgeNavigationState();
  };

  const onBoardDragOverCapture = (event: DragEvent<HTMLDivElement>) => {
    const transferPayload = getMealPlanDragPayload(event.dataTransfer);
    const hasRecognizedDragType = hasMealPlanDragTypes(event.dataTransfer);
    const activePayload =
      transferPayload ?? (hasRecognizedDragType ? draggedPayload : null);

    lastPointerRef.current = { x: event.clientX, y: event.clientY };

    if (!canHandleDragOver(event, activePayload)) {
      return;
    }

    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    if (activePayload && draggedPayload === null) {
      setDraggedPayload(activePayload);
    }

    startAutoScrollLoop();
  };

  const onBoardDragLeaveCapture = (event: DragEvent<HTMLDivElement>) => {
    const relatedTarget = event.relatedTarget;
    if (
      relatedTarget instanceof Node &&
      boardRef.current?.contains(relatedTarget)
    ) {
      return;
    }

    stopAutoScrollLoop();
    clearEdgeNavigationState();
  };

  return (
    <div className={styles.weekView}>
      <PeriodNavigation
        accentColor={navigationProfileContext.accentColor}
        className={styles.weekNav}
        nextLabel="Go to next week"
        onNext={nextWeek}
        onPrevious={() => changeWeek(-7)}
        previousLabel="Go to previous week"
      >
        <span className={styles.weekNavLabel}>
          {startLabel} - {endLabel}
        </span>
      </PeriodNavigation>
      <div className={styles.weekBoardScrollerWrap}>
        <div className={styles.weekBoardScroller} ref={scrollerRef}>
          <div
            className={styles.weekBoard}
            onDragLeaveCapture={onBoardDragLeaveCapture}
            onDragOverCapture={onBoardDragOverCapture}
            onDragEndCapture={handleDragTerminated}
            onDropCapture={handleDragTerminated}
            ref={boardRef}
          >
            <div
              className={`${styles.weekBoardHeader} ${scrollState.canScrollBottom ? styles.weekShadowBottom : ""}`}
            >
              <div
                className={`${styles.weekBoardCorner} ${scrollState.canScrollRight ? styles.weekShadowRight : ""}`}
              >
                Meal
              </div>
              {days.map((day, index) => {
                const todayMatch = isSameDay(day, today);
                const profileContext = dayProfileContexts[index];
                const isMuted = isProfileMuted(
                  highlightedProfileId,
                  profileContext.profile.id
                );

                return (
                  <div
                    className={`${styles.weekDayHeader} ${todayMatch ? styles.weekDayHeaderToday : ""} ${profileContext.isProfileStart ? styles.weekDayHeaderProfileStart : ""} ${isMuted ? styles.weekProfileMuted : ""}`}
                    data-week-day-index={index}
                    key={`header-${day.toISOString()}`}
                  >
                    <span className={styles.weekColWeekday}>
                      {DAYS[day.getDay()]}
                    </span>
                    <span
                      className={`${styles.weekColNum} ${todayMatch ? styles.weekColNumToday : ""}`}
                    >
                      {day.getDate()}
                    </span>
                    {showProfileChip ? (
                      <span
                        className={styles.weekProfileChip}
                        title={profileContext.profile.name}
                        style={
                          {
                            "--profile-accent": profileContext.accentColor,
                          } as CSSProperties
                        }
                      >
                        {profileContext.profile.name}
                        {profileContext.rangeLabel ||
                        profileContext.profile.description ? (
                          <span className="sr-only">
                            {profileContext.rangeLabel ??
                              profileContext.profile.description}
                          </span>
                        ) : null}
                      </span>
                    ) : profileContext.rangeLabel ||
                      profileContext.profile.description ? (
                      <span className="sr-only">
                        {profileContext.rangeLabel ??
                          profileContext.profile.description}
                      </span>
                    ) : null}
                    {onOpenEvent
                      ? (() => {
                          const reminders = getReminderEntriesForDate(
                            events,
                            toDateInputValue(day)
                          );
                          return reminders.length > 0 ? (
                            <EventReminderRow dayKey={toDateInputValue(day)} entries={reminders} onOpen={onOpenEvent} />
                          ) : null;
                        })()
                      : null}
                    <span
                      aria-hidden="true"
                      className={styles.weekDayHeaderAccent}
                      style={{ backgroundColor: profileContext.accentColor }}
                    />
                  </div>
                );
              })}
            </div>

            {days.length > 0
              ? rowMealTypes.map((type) => {
                  const typeConfig =
                    rowMealTypeConfigs.get(type) ??
                    getTypeConfig(type, mergedMealTypes);

                  return (
                    <div
                      className={styles.weekBoardRow}
                      data-week-board-row={type}
                      key={type}
                    >
                      <div
                        className={`${styles.weekTypeCell} ${scrollState.canScrollRight ? styles.weekTypeCellShadowRight : ""}`}
                      >
                        <span
                          className={styles.weekTypeDot}
                          style={{ background: typeConfig.dot }}
                        />
                        <span className={styles.weekTypeLabel}>
                          {typeConfig.label}
                        </span>
                      </div>
                      {slotsByDay.map(({ day, mealTypes, slots }, index) => {
                        const todayMatch = isSameDay(day, today);
                        const slot = slots.find(
                          (currentSlot) => currentSlot.type === type
                        );
                        const slotMeals = slot?.meals ?? [];
                        const isUnavailable = !slot;
                        const emptyTargetKey = `week-slot-${day.toISOString()}-${type}`;
                        const profileContext = dayProfileContexts[index];
                        const isMuted = isProfileMuted(
                          highlightedProfileId,
                          profileContext.profile.id
                        );
                        const slotEvent = isUnavailable
                          ? undefined
                          : findEventForSlot(events, day, type);

                        return (
                          <div
                            className={`${styles.weekSlotCell} ${slotEvent && onOpenEvent ? styles.weekSlotCellWithEvent : ""} ${todayMatch ? styles.weekSlotCellToday : ""} ${isUnavailable ? styles.weekSlotCellUnavailable : ""} ${isMuted ? styles.weekProfileMuted : ""}`}
                            key={`${day.toISOString()}-${type}`}
                          >
                            {isUnavailable ? (
                              <div className={styles.weekSlotUnavailable}>
                                <span
                                  className={styles.weekSlotUnavailableLabel}
                                >
                                  Not in profile
                                </span>
                                <span
                                  className={styles.weekSlotUnavailableProfile}
                                >
                                  {profileContext.profile.name}
                                </span>
                              </div>
                            ) : null}
                            {slotEvent && onOpenEvent ? (
                              <SlotEventHeader
                                event={slotEvent}
                                onOpen={() => onOpenEvent(slotEvent.id)}
                              />
                            ) : null}
                            {isUnavailable ? null : slotMeals.length === 0 ? (
                              <SlotEmpty
                                className={styles.weekSlotEmpty}
                                clearInsertAfterOnLeave
                                disabled={writesDisabled}
                                drag={drag}
                                onAdd={() =>
                                  onAddMeal(
                                    createEmptyMealForSlot(day, type, mealTypes)
                                  )
                                }
                                slotDate={day}
                                slotType={type}
                                targetKey={emptyTargetKey}
                              />
                            ) : (
                              <div
                                className={`${styles.weekSlotStack} ${slotMeals.length === 1 ? styles.weekSlotStackSingle : ""} ${dropTargetKey === emptyTargetKey ? styles.slotDropTarget : ""}`}
                                {...getSlotContainerDropProps({
                                  targetKey: emptyTargetKey,
                                  slotDate: day,
                                  slotType: type,
                                  clearInsertAfterOnLeave: false,
                                })}
                              >
                                {slotMeals.map((meal) => {
                                  const mealTargetKey = `week-meal-${meal.id}`;
                                  const hasSubType = Boolean(
                                    meal.mealSubTypeDefinition
                                  );
                                  const hasNotes = Boolean(meal.notes);
                                  const isTitleOnly = !hasSubType && !hasNotes;

                                  return (
                                    <div
                                      className={`${styles.weekMealCardShell} ${hasSubType ? styles.weekCardHasSubType : ""} ${hasNotes ? styles.weekCardHasNotes : ""} ${isTitleOnly ? styles.weekCardTitleOnly : ""}`}
                                      key={getMealRenderKey(meal)}
                                    >
                                      {dropTargetKey === mealTargetKey &&
                                      dropInsertAfter !== null ? (
                                        <div
                                          aria-hidden="true"
                                          className={`${styles.slotInsertCaret} ${dropInsertAfter ? styles.slotInsertCaretBottom : styles.slotInsertCaretTop}`}
                                          data-week-insert-caret={mealTargetKey}
                                        />
                                      ) : null}
                                      <SlotMealCard
                                        className={`${styles.weekSlotMealCard} ${hasSubType ? styles.weekSlotMealCardHasSubType : ""} ${hasNotes ? styles.weekSlotMealCardHasNotes : ""} ${isTitleOnly ? styles.weekSlotMealCardTitleOnly : ""}`}
                                        drag={drag}
                                        includeMealIdAttribute
                                        meal={meal}
                                        nameClassName={styles.weekChipName}
                                        notesClassName={styles.weekMealNotes}
                                        onEdit={onEdit}
                                        subTypeClassName={styles.weekMealSubType}
                                        targetKey={mealTargetKey}
                                        typeColor={typeConfig.dot}
                                      />

                                      <DuplicateMealAction
                                        disabled={isApplyingDrop || dragDisabled}
                                        isModalOpen={isDuplicateMealOpen}
                                        meal={meal}
                                        onDuplicate={onDuplicateMeal}
                                      />
                                    </div>
                                  );
                                })}
                                <SlotActionsRow
                                  addVariant="week-responsive"
                                  desktopActionClassName={styles.slotDesktopAction}
                                  drag={drag}
                                  writesDisabled={writesDisabled}
                                  onAdd={() =>
                                    onAddMeal(
                                      createEmptyMealForSlot(
                                        day,
                                        type,
                                        mealTypes
                                      )
                                    )
                                  }
                                  onOpenSlotManager={onOpenSlotManager}
                                  overflow={{
                                    isOpen:
                                      slotActionMenu?.slotKey === emptyTargetKey,
                                    onToggle: (event) =>
                                      toggleSlotActionMenu(event, day, type),
                                  }}
                                  slotDate={day}
                                  slotMeals={slotMeals}
                                  slotType={type}
                                />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })
              : null}
          </div>
        </div>
        {AUTO_SCROLL_BANDS.map((band) => {
          const BandIcon = WEEK_SCROLL_BAND_ICON[band];
          const bandDirection =
            band === "left" ? "previous" : band === "right" ? "next" : null;
          const isFlipping =
            bandDirection !== null && edgeHoverDirection === bandDirection;
          const isActive = autoScrollBands[band] || isFlipping;

          return (
            <div
              aria-hidden="true"
              className={`${styles.weekScrollBand} ${WEEK_SCROLL_BAND_CLASS[band]} ${isActive ? styles.weekScrollBandActive : ""} ${isFlipping ? styles.weekScrollBandFlipping : ""}`}
              data-week-scroll-band={band}
              key={band}
            >
              {isActive ? (
                <BandIcon
                  aria-hidden="true"
                  className={styles.weekScrollBandArrow}
                  size={24}
                  weight={isFlipping ? "fill" : "regular"}
                />
              ) : null}
            </div>
          );
        })}
        {AUTO_SCROLL_BANDS.map((band) => {
          const isClipped = scrollState[WEEK_SCROLL_CLIP_KEY[band]];
          const isEngaged = isClipped && autoScrollBands[band];

          return (
            <div
              aria-hidden="true"
              className={`${styles.weekScrollFade} ${WEEK_SCROLL_FADE_CLASS[band]} ${isClipped ? styles.weekScrollFadeVisible : ""} ${isEngaged ? styles.weekScrollFadeIntense : ""}`}
              data-week-scroll-fade={band}
              key={`fade-${band}`}
            />
          );
        })}
        <SlotActionMenu
          menu={slotActionMenu}
          position={slotActionMenuPosition}
          menuRef={menuRef}
          isApplyingDrop={isApplyingDrop}
          onAddMeal={(day, type) => {
            const menuTypes = getMealTypeProfileContext(
              day,
              mealTypeProfiles
            ).mealTypes;
            onAddMeal(createEmptyMealForSlot(day, type, menuTypes));
            closeSlotActionMenu();
          }}
          onManage={(day, type) => {
            onOpenSlotManager(day, type);
            closeSlotActionMenu();
          }}
          event={
            slotActionMenu
              ? (findEventForSlot(
                  events,
                  slotActionMenu.day,
                  slotActionMenu.type
                ) ?? null)
              : null
          }
          onOpenEvent={
            onOpenEvent
              ? (eventId) => {
                  onOpenEvent(eventId);
                  closeSlotActionMenu();
                }
              : undefined
          }
          onPlanEvent={
            onPlanEvent
              ? (day, type) => {
                  const slotMeals =
                    slotsByDay
                      .find((entry) => isSameDay(entry.day, day))
                      ?.slots.find((slot) => slot.type === type)?.meals ?? [];
                  onPlanEvent(day, type, slotMeals);
                  closeSlotActionMenu();
                }
              : undefined
          }
        />
      </div>
    </div>
  );
}
