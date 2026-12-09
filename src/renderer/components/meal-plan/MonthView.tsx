import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { X } from "@phosphor-icons/react";

import {
  buildMonthCellAriaLabel,
  createEmptyMealForSlot,
  createMealSlots,
  formatMealTypeProfileRange,
  getMealRenderKey,
  getMealTypeProfileContext,
  hasMultipleProfiles,
  getMealTypeOrder,
  getTypeConfig,
  isProfileMuted,
  isSameDay,
  mealsForDay,
  MONTHS,
  shiftCalendarMonths,
  toDateInputValue,
  type EditableMeal,
} from "@/lib/calendar";
import type { MealTypeProfilePayload } from "@shared/types";
import type { MealEventSummary } from "@shared/meal-event-types";
import { getReminderEntriesForDate } from "@/lib/meal-events-api";

import { PeriodNavigation } from "./PeriodNavigation";
import { EventReminderMarker } from "./SlotEventHeader";
import styles from "./meal-plan.module.css";
import { RunBadge } from "./RunBadge";

type MonthViewProps = {
  date: Date;
  meals: EditableMeal[];
  mealTypeProfiles: MealTypeProfilePayload[];
  highlightedProfileId?: string | null;
  writesDisabled?: boolean;
  setDate: (date: Date) => void;
  onRequestDayView?: () => void;
  onRequestWeekView?: () => void;
  onEdit: (meal: EditableMeal) => void;
  onAddMeal?: (meal: EditableMeal) => void;
  events?: MealEventSummary[];
};

type PopoverState = {
  date: Date;
  anchor: {
    left: number;
    top: number;
    bottom: number;
  };
};

const POPOVER_VIEWPORT_PADDING = 12;
const POPOVER_TRIGGER_SPACING = 8;
const POPOVER_FALLBACK_WIDTH = 240;
const POPOVER_FALLBACK_HEIGHT = 320;

export function MonthView({
  date,
  meals,
  mealTypeProfiles,
  highlightedProfileId,
  writesDisabled = false,
  setDate,
  onRequestDayView,
  onRequestWeekView,
  onEdit,
  onAddMeal = onEdit,
  events,
}: MonthViewProps) {
  const [popover, setPopover] = useState<PopoverState | null>(null);
  const [popoverPosition, setPopoverPosition] = useState<{
    left: number;
    top: number;
  } | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const year = date.getFullYear();
  const month = date.getMonth();
  const firstDay = new Date(year, month, 1);
  const startOffset = (firstDay.getDay() + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7;
  const showProfileMarkers = useMemo(
    () =>
      hasMultipleProfiles(
        Array.from({ length: daysInMonth }, (_, index) =>
          getMealTypeProfileContext(
            new Date(year, month, index + 1),
            mealTypeProfiles
          )
        )
      ),
    [year, month, daysInMonth, mealTypeProfiles]
  );

  const prevMonth = () => setDate(shiftCalendarMonths(date, -1));

  const nextMonth = () => setDate(shiftCalendarMonths(date, 1));

  const handleDayClick = (event: MouseEvent<HTMLButtonElement>, day: Date) => {
    const rect = event.currentTarget.getBoundingClientRect();
    setPopover({
      date: day,
      anchor: {
        left: rect.left,
        top: rect.top,
        bottom: rect.bottom,
      },
    });
  };

  useLayoutEffect(() => {
    if (!popover) {
      setPopoverPosition(null);
      return;
    }

    const reposition = () => {
      const panelRect = popoverRef.current?.getBoundingClientRect();
      const panelWidth =
        panelRect?.width && panelRect.width > 0
          ? panelRect.width
          : POPOVER_FALLBACK_WIDTH;
      const panelHeight =
        panelRect?.height && panelRect.height > 0
          ? panelRect.height
          : POPOVER_FALLBACK_HEIGHT;

      const minLeft = POPOVER_VIEWPORT_PADDING;
      const maxLeft = Math.max(
        minLeft,
        window.innerWidth - panelWidth - POPOVER_VIEWPORT_PADDING
      );
      const minTop = POPOVER_VIEWPORT_PADDING;
      const maxTop = Math.max(
        minTop,
        window.innerHeight - panelHeight - POPOVER_VIEWPORT_PADDING
      );

      const belowTop = popover.anchor.bottom + POPOVER_TRIGGER_SPACING;
      const aboveTop = popover.anchor.top - panelHeight - POPOVER_TRIGGER_SPACING;

      const canFitBelow = belowTop <= maxTop;
      const canFitAbove = aboveTop >= minTop;

      let preferredTop = belowTop;

      if (!canFitBelow && canFitAbove) {
        preferredTop = aboveTop;
      } else if (!canFitBelow && !canFitAbove) {
        const belowOverflow = belowTop - maxTop;
        const aboveOverflow = minTop - aboveTop;
        preferredTop = belowOverflow <= aboveOverflow ? belowTop : aboveTop;
      }

      const nextLeft = Math.min(Math.max(popover.anchor.left, minLeft), maxLeft);
      const nextTop = Math.min(Math.max(preferredTop, minTop), maxTop);

      setPopoverPosition({ left: nextLeft, top: nextTop });
    };

    reposition();
    window.addEventListener("resize", reposition);

    return () => {
      window.removeEventListener("resize", reposition);
    };
  }, [popover]);

  useEffect(() => {
    setPopover(null);
  }, [month, year]);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setPopover(null);
      }
    };

    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  const today = new Date();
  const popoverProfileContext = popover
    ? getMealTypeProfileContext(popover.date, mealTypeProfiles)
    : null;
  const popoverMealTypes = popoverProfileContext?.mealTypes ?? [];
  const popoverSlots = popover
    ? createMealSlots(meals, popover.date, popoverMealTypes)
    : [];

  const openDayViewFromPopover = () => {
    if (!popover) {
      return;
    }

    setDate(new Date(popover.date));
    onRequestDayView?.();
    setPopover(null);
  };

  const openWeekViewFromPopover = () => {
    if (!popover) {
      return;
    }

    setDate(new Date(popover.date));
    onRequestWeekView?.();
    setPopover(null);
  };

  return (
    <div className={styles.monthView}>
      <PeriodNavigation
        accentColor={getMealTypeProfileContext(date, mealTypeProfiles).accentColor}
        className={styles.monthNav}
        nextLabel="Go to next month"
        onNext={nextMonth}
        onPrevious={prevMonth}
        previousLabel="Go to previous month"
      >
        <span className={styles.monthNavLabel}>
          {MONTHS[month]} {year}
        </span>
      </PeriodNavigation>

      <div className={styles.monthGrid}>
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day) => (
          <div className={styles.monthDayHeader} key={day}>
            {day}
          </div>
        ))}

        {Array.from({ length: totalCells }, (_, index) => {
          const dayNum = index - startOffset + 1;

          if (dayNum < 1 || dayNum > daysInMonth) {
            return (
              <div
                className={`${styles.monthCell} ${styles.monthCellEmpty}`}
                key={index}
              />
            );
          }

          const cellDate = new Date(year, month, dayNum);
          const profileContext = getMealTypeProfileContext(cellDate, mealTypeProfiles);
          const mealTypes = profileContext.mealTypes;
          const cellMeals = mealsForDay(meals, cellDate, mealTypes);
          const todayMatch = isSameDay(cellDate, today);
          const cellKey = toDateInputValue(cellDate);
          const cellEvents = (events ?? []).filter((event) => event.date === cellKey);
          const cellReminders = getReminderEntriesForDate(events, cellKey);
          const eventInfo = [
            ...cellEvents.map((event) => ({ kind: "event" as const, name: event.name })),
            ...cellReminders.map((entry) => ({ kind: "reminder" as const, name: entry.eventName })),
          ];
          const selectedMatch = popover != null && isSameDay(cellDate, popover.date);
          const isMuted = isProfileMuted(
            highlightedProfileId,
            profileContext.profile.id
          );

          return (
            <button
              aria-label={buildMonthCellAriaLabel(cellDate, profileContext, cellMeals, eventInfo)}
              aria-pressed={selectedMatch}
              className={`${styles.monthCell} ${todayMatch ? styles.monthCellToday : ""} ${selectedMatch ? styles.monthCellSelected : ""} ${styles.monthCellInteractive} ${cellMeals.length ? styles.monthCellHasMeals : ""} ${profileContext.isProfileStart ? styles.monthCellProfileStart : ""} ${isMuted ? styles.monthProfileMuted : ""}`}
              key={index}
              onClick={(event) => handleDayClick(event, cellDate)}
              style={{ boxShadow: `inset 0 3px 0 ${profileContext.accentColor}` }}
              type="button"
            >
              <span
                className={`${styles.monthCellNum} ${todayMatch ? styles.monthCellNumToday : ""}`}
              >
                {dayNum}
              </span>
              <span
                className={styles.monthProfileMarker}
                style={{ color: profileContext.accentColor }}
              >
                {showProfileMarkers && profileContext.isProfileStart ? profileContext.profile.name : ""}
              </span>
              <div className={styles.monthDots}>
                {getMealTypeOrder(mealTypes).map((type) => {
                  const hasMealType = cellMeals.some(
                    (meal) => meal.type === type
                  );
                  return hasMealType ? (
                    <span
                      className={styles.monthDot}
                      key={type}
                      style={{ background: getTypeConfig(type, mealTypes).dot }}
                    />
                  ) : null;
                })}
              </div>
              {cellEvents.map((event) => (
                <EventReminderMarker
                  count={event.totalCount - event.doneCount}
                  eventName={event.name}
                  key={event.id}
                  kind="event"
                  variant="inline-span"
                />
              ))}
              {cellReminders.map((entry) => (
                <EventReminderMarker
                  count={entry.count}
                  eventName={entry.eventName}
                  key={`${entry.eventId}-${entry.offset}`}
                  variant="inline-span"
                />
              ))}
            </button>
          );
        })}
      </div>

      {popover ? (
        <>
          <div
            className={styles.popoverBackdrop}
            onClick={() => setPopover(null)}
          />
          <div
            className={styles.monthPopover}
            role="dialog"
            aria-modal="false"
            aria-label="Month day meals"
            ref={popoverRef}
            style={{
              top:
                popoverPosition?.top ??
                popover.anchor.bottom + POPOVER_TRIGGER_SPACING,
              left: popoverPosition?.left ?? popover.anchor.left,
            }}
          >
            <div className={styles.popoverHeader}>
              <div className={styles.popoverHeaderTopRow}>
                <div className={styles.popoverHeaderBody}>
                  <span className={styles.popoverDate}>
                    {popover.date.toLocaleDateString("default", {
                      weekday: "long",
                      month: "short",
                      day: "numeric",
                    })}
                  </span>
                  {popoverProfileContext ? (
                    <div className={styles.popoverProfileSummary}>
                      <span
                        className={styles.popoverProfileChip}
                        style={{
                          borderColor: popoverProfileContext.accentColor,
                          color: popoverProfileContext.accentColor,
                        }}
                      >
                        {popoverProfileContext.profile.name}
                      </span>
                      {popoverProfileContext.rangeLabel ? (
                        <span className={styles.popoverProfileRange}>
                          {formatMealTypeProfileRange(popoverProfileContext.profile)}
                        </span>
                      ) : null}
                      {popoverProfileContext.isProfileStart ? (
                        <span className={styles.popoverProfileTransition}>
                          Profile starts on this day
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                </div>
                <button
                  className={styles.popoverClose}
                  aria-label="Close month details"
                  onClick={() => setPopover(null)}
                  type="button"
                >
                  <X aria-hidden="true" size={18} weight="regular" />
                </button>
              </div>
              <div className={styles.popoverHeaderActionsRow}>
                <div className={styles.popoverHeaderActions}>
                  <button
                    className={styles.popoverHeaderActionBtn}
                    aria-label="Open day view"
                    onClick={openDayViewFromPopover}
                    type="button"
                  >
                    Open Day
                  </button>
                  <button
                    className={styles.popoverHeaderActionBtn}
                    aria-label="Open week view"
                    onClick={openWeekViewFromPopover}
                    type="button"
                  >
                    Open Week
                  </button>
                </div>
              </div>
            </div>
            <div className={styles.popoverMeals}>
              {popoverSlots.every((slot) => slot.meals.length === 0) ? (
                <div className={styles.popoverEmptyState}>No meals planned.</div>
              ) : null}
              {popoverSlots.map((slot) => {
                const typeConfig = getTypeConfig(slot.type, popoverMealTypes);

                return (
                  <section className={styles.popoverMealGroup} key={slot.type}>
                    <div className={styles.popoverMealGroupHeader}>
                      <span
                        className={styles.popoverMealTypeChip}
                        style={{ borderColor: typeConfig.dot }}
                      >
                        {typeConfig.label}
                      </span>
                      <button
                        disabled={writesDisabled}
                        className={styles.slotAddMoreBtn}
                        onClick={() => {
                          onAddMeal(
                            createEmptyMealForSlot(
                              popover.date,
                              slot.type,
                              popoverMealTypes
                            )
                          );
                        }}
                        type="button"
                      >
                        + Add {typeConfig.label}
                      </button>
                    </div>
                    {slot.meals.length === 0 ? (
                      <div className={styles.popoverGroupEmpty}>No meal planned.</div>
                    ) : (
                      slot.meals.map((meal) => (
                        <button
                          className={styles.popoverMealRow}
                          key={getMealRenderKey(meal)}
                          onClick={() => {
                            onEdit(meal);
                          }}
                          type="button"
                        >
                          <span
                            className={styles.popoverDot}
                            style={{ background: typeConfig.dot }}
                          />
                          {meal.recurrenceRunId ? <RunBadge /> : null}
                          <div className={styles.popoverMealInfo}>
                            <span className={styles.popoverMealName}>{meal.name}</span>
                            <span
                              className={styles.popoverMealType}
                              style={{ color: typeConfig.text }}
                            >
                              {typeConfig.label}
                            </span>
                            {meal.mealSubTypeDefinition ? (
                              <span
                                className={styles.popoverMealSubType}
                                style={{ color: meal.mealSubTypeDefinition.color }}
                              >
                                {meal.mealSubTypeDefinition.name}
                              </span>
                            ) : null}
                          </div>
                          <span className={styles.popoverEditHint}>Edit</span>
                        </button>
                      ))
                    )}
                  </section>
                );
              })}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
