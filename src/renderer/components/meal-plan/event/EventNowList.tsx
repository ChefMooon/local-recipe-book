import { useEffect, useMemo, useRef, useState } from "react";

import {
  deriveTaskList,
  type TaskDay,
  type TaskEntry,
} from "@shared/meal-event-graph";
import type { MealEventGraph, TaskStatus } from "@shared/meal-event-types";
import { VisualIcon } from "@/components/ui/icon";
import { formatMealEventDay, toDateInputValue } from "@/lib/calendar";
import { MEAL_EVENT_PLAN_ICON_REGISTRY } from "@/lib/icon-registry";

import planStyles from "./event-plan.module.css";

export interface EventNowListProps {
  graph: MealEventGraph;
  onTickItem: (itemId: string, done: boolean) => void;
  onTickDish: (dishId: string, done: boolean) => void;
  pendingItemId?: string | null;
  pendingDishId?: string | null;
  writesDisabled?: boolean;
  /** Scrolls this day's section into view once, when the list first shows. */
  scrollToDayKey?: string;
  /** Today's YYYY-MM-DD key; defaults to the local date. */
  todayKey?: string;
}

const SECTIONS: { status: TaskStatus; label: string }[] = [
  { status: "now", label: "Now" },
  { status: "next", label: "Next" },
  { status: "later", label: "Later" },
];

function dayBadge(day: TaskDay): {
  label: string;
  badgeClass: string;
  cardClass: string;
} | null {
  if (day.isOverdue) {
    return {
      label: "Overdue",
      badgeClass: planStyles.nowDayBadgeOverdue,
      cardClass: planStyles.nowDayOverdueCard,
    };
  }
  if (day.isToday) {
    return {
      label: "Today",
      badgeClass: planStyles.nowDayBadgeToday,
      cardClass: planStyles.nowDayTodayCard,
    };
  }
  if (day.isEventDay) {
    return {
      label: "Event day",
      badgeClass: planStyles.nowDayBadgeEvent,
      cardClass: planStyles.nowDayEventCard,
    };
  }
  return null;
}

/**
 * The day to land on when the list opens from a reminder: the earliest day that is today or
 * later and still has open steps. Falls back to the earliest day with open steps (everything
 * overdue), then to undefined.
 */
export function pickFocusDayKey(
  graph: MealEventGraph,
  todayKey: string
): string | undefined {
  const open = deriveTaskList(graph, {
    eventDateKey: graph.event.date,
    todayKey,
  }).filter((day) => day.items.length > 0);
  return (open.find((day) => !day.isOverdue) ?? open[0])?.date;
}

const DAY_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The day to land on: the requested day (e.g. the reminder chip that was clicked) when it is a
 * well-formed YYYY-MM-DD key with a section in the list, otherwise `pickFocusDayKey`.
 */
export function resolveFocusDayKey(
  graph: MealEventGraph,
  todayKey: string,
  requestedDayKey?: string | null
): string | undefined {
  if (requestedDayKey && DAY_KEY_PATTERN.test(requestedDayKey)) {
    const hasSection = deriveTaskList(graph, {
      eventDateKey: graph.event.date,
      todayKey,
    }).some((day) => day.date === requestedDayKey);
    if (hasSection) return requestedDayKey;
  }
  return pickFocusDayKey(graph, todayKey);
}

function blockedText(entry: TaskEntry): string | null {
  if (!entry.blockedBy) return null;
  const dish = entry.blockedBy.sourceDishName ?? "another dish";
  return entry.blockedBy.sourceItemText
    ? `Waiting on ${dish}: ${entry.blockedBy.sourceItemText}`
    : `Waiting on ${dish}`;
}

function TaskRow({
  taskKey,
  kind,
  text,
  dishName,
  waiting,
  done,
  pending,
  disabled,
  onToggle,
}: {
  taskKey: string;
  kind: TaskEntry["kind"];
  text: string;
  dishName: string | null;
  waiting?: string | null;
  done: boolean;
  pending: boolean;
  disabled: boolean;
  onToggle: (done: boolean) => void;
}) {
  const textId = `now-task-${taskKey}-text`;
  const rowClasses = [
    planStyles.nowRow,
    done ? planStyles.rowDone : "",
    pending ? planStyles.rowPending : "",
    disabled ? planStyles.rowDisabled : "",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <li aria-busy={pending || undefined} className={rowClasses}>
      <label className={planStyles.nowRowLabel}>
        <input
          aria-labelledby={textId}
          checked={done}
          className={planStyles.nowCheckbox}
          disabled={disabled}
          onChange={(event) => onToggle(event.target.checked)}
          type="checkbox"
        />
        <span className={planStyles.nowRowBody}>
          <span className={planStyles.rowText} id={textId}>
            {text}
          </span>
          {kind === "step" ? (
            <span className={planStyles.nowRowMeta}>
              {dishName ?? "Untitled dish"}
            </span>
          ) : null}
          {waiting ? (
            <span className={planStyles.nowRowWaiting}>{waiting}</span>
          ) : null}
        </span>
      </label>
    </li>
  );
}

export function EventNowList({
  graph,
  onTickItem,
  onTickDish,
  pendingItemId = null,
  pendingDishId = null,
  writesDisabled = false,
  scrollToDayKey,
  todayKey,
}: EventNowListProps) {
  const today = todayKey ?? toDateInputValue(new Date());
  const days = useMemo(
    () =>
      deriveTaskList(graph, {
        eventDateKey: graph.event.date,
        todayKey: today,
      }),
    [graph, today]
  );
  const [doneOpen, setDoneOpen] = useState<ReadonlySet<string>>(new Set());
  const sectionRefs = useRef(new Map<string, HTMLElement>());
  const scrolled = useRef(false);

  useEffect(() => {
    if (scrolled.current || !scrollToDayKey) return;
    const element = sectionRefs.current.get(scrollToDayKey);
    if (!element) return;
    scrolled.current = true;
    element.scrollIntoView?.({ block: "start" });
  }, [days, scrollToDayKey]);

  const toggleDone = (date: string) =>
    setDoneOpen((current) => {
      const next = new Set(current);
      if (!next.delete(date)) next.add(date);
      return next;
    });

  const isPending = (entry: Pick<TaskEntry, "kind" | "dishId" | "itemId">) =>
    entry.kind === "dish"
      ? pendingDishId === entry.dishId
      : entry.itemId !== null && pendingItemId === entry.itemId;

  const handleToggle = (
    entry: Pick<TaskEntry, "kind" | "dishId" | "itemId">,
    done: boolean
  ) => {
    if (entry.kind === "dish") {
      onTickDish(entry.dishId, done);
    } else if (entry.itemId !== null) {
      onTickItem(entry.itemId, done);
    }
  };

  if (days.length === 0) {
    return (
      <div className={planStyles.nowList}>
        <p className={planStyles.emptyRows}>No tasks yet</p>
      </div>
    );
  }

  return (
    <div className={planStyles.nowList} data-testid="event-now-list">
      {days.map((day) => {
        const headingId = `now-day-${day.date}`;
        const doneId = `now-done-${day.date}`;
        const open = doneOpen.has(day.date);
        const badge = dayBadge(day);
        const dateLabel = formatMealEventDay(day.date);
        return (
          <section
            aria-labelledby={headingId}
            className={`${planStyles.nowDay} ${badge?.cardClass ?? ""}`}
            data-day-key={day.date}
            key={day.date}
            ref={(element) => {
              if (element) sectionRefs.current.set(day.date, element);
              else sectionRefs.current.delete(day.date);
            }}
          >
            <h3
              className={`${planStyles.nowDayHeading} ${
                day.isOverdue ? planStyles.nowDayOverdue : ""
              }`}
              id={headingId}
            >
              {badge ? (
                <>
                  <span
                    className={`${planStyles.nowDayBadge} ${badge.badgeClass}`}
                  >
                    {badge.label}
                  </span>
                  {" "}
                  <span aria-hidden="true" className={planStyles.nowDaySep}>
                    ·
                  </span>
                  {" "}
                </>
              ) : null}
              <span className={planStyles.nowDayDate}>{dateLabel}</span>
            </h3>
            {SECTIONS.map(({ status, label }) => {
              const entries = day.items.filter(
                (entry) => entry.status === status
              );
              if (entries.length === 0) return null;
              return (
                <div className={planStyles.nowGroup} key={status}>
                  <h4
                    className={`${planStyles.nowGroupHeading} ${
                      status === "now" ? planStyles.nowGroupHeadingNow : ""
                    }`}
                  >
                    {label}
                  </h4>
                  <ul className={planStyles.rows}>
                    {entries.map((entry) => {
                      const pending = isPending(entry);
                      return (
                        <TaskRow
                          disabled={writesDisabled || pending}
                          dishName={entry.dishName}
                          done={false}
                          key={entry.key}
                          kind={entry.kind}
                          onToggle={(done) => handleToggle(entry, done)}
                          pending={pending}
                          taskKey={entry.key}
                          text={entry.text}
                          waiting={blockedText(entry)}
                        />
                      );
                    })}
                  </ul>
                </div>
              );
            })}
            {day.doneItems.length > 0 ? (
              <div className={planStyles.nowGroup}>
                <button
                  aria-controls={doneId}
                  aria-expanded={open}
                  className={planStyles.nowDoneToggle}
                  onClick={() => toggleDone(day.date)}
                  type="button"
                >
                  <VisualIcon
                    aria-hidden="true"
                    className={planStyles.nowDoneToggleIcon}
                    icon={
                      open
                        ? MEAL_EVENT_PLAN_ICON_REGISTRY.up
                        : MEAL_EVENT_PLAN_ICON_REGISTRY.down
                    }
                    size={14}
                  />
                  Done ({day.doneItems.length})
                </button>
                {open ? (
                  <ul className={planStyles.rows} id={doneId}>
                    {day.doneItems.map((entry) => {
                      const pending = isPending(entry);
                      return (
                        <TaskRow
                          disabled={writesDisabled || pending}
                          dishName={entry.dishName}
                          done
                          key={entry.key}
                          kind={entry.kind}
                          onToggle={(done) => handleToggle(entry, done)}
                          pending={pending}
                          taskKey={entry.key}
                          text={entry.text}
                        />
                      );
                    })}
                  </ul>
                ) : null}
              </div>
            ) : null}
          </section>
        );
      })}
    </div>
  );
}
