import { useEffect, useMemo, useRef, useState } from "react";

import {
  deriveTaskList,
  type TaskDay,
  type TaskEntry,
} from "@shared/meal-event-graph";
import type { MealEventGraph, TaskStatus } from "@shared/meal-event-types";
import { formatMealEventDay, toDateInputValue } from "@/lib/calendar";

import planStyles from "./event-plan.module.css";

export interface EventNowListProps {
  graph: MealEventGraph;
  onTickItem: (itemId: string, done: boolean) => void;
  pendingItemId?: string | null;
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

function dayHeading(day: TaskDay): string {
  const date = formatMealEventDay(day.date);
  if (day.isOverdue) return `Overdue · ${date}`;
  if (day.isToday) return `Today · ${date}`;
  if (day.isEventDay) return `Event day · ${date}`;
  return date;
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
  itemId,
  text,
  dishName,
  waiting,
  done,
  disabled,
  onTick,
}: {
  itemId: string;
  text: string;
  dishName: string | null;
  waiting?: string | null;
  done: boolean;
  disabled: boolean;
  onTick: (itemId: string, done: boolean) => void;
}) {
  const textId = `now-item-${itemId}-text`;
  return (
    <li
      className={`${planStyles.nowRow} ${done ? planStyles.rowDone : ""} ${
        disabled ? planStyles.rowDisabled : ""
      }`}
    >
      <label className={planStyles.nowRowLabel}>
        <input
          aria-labelledby={textId}
          checked={done}
          className={planStyles.nowCheckbox}
          disabled={disabled}
          onChange={(event) => onTick(itemId, event.target.checked)}
          type="checkbox"
        />
        <span className={planStyles.nowRowBody}>
          <span className={planStyles.rowText} id={textId}>
            {text}
          </span>
          <span className={planStyles.nowRowMeta}>
            {dishName ?? "Untitled dish"}
          </span>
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
  pendingItemId = null,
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

  if (days.length === 0) {
    return (
      <div className={planStyles.nowList}>
        <p className={planStyles.emptyRows}>No steps yet</p>
      </div>
    );
  }

  return (
    <div className={planStyles.nowList} data-testid="event-now-list">
      {days.map((day) => {
        const headingId = `now-day-${day.date}`;
        const doneId = `now-done-${day.date}`;
        const open = doneOpen.has(day.date);
        return (
          <section
            aria-labelledby={headingId}
            className={planStyles.nowDay}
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
              {dayHeading(day)}
            </h3>
            {SECTIONS.map(({ status, label }) => {
              const entries = day.items.filter(
                (entry) => entry.status === status
              );
              if (entries.length === 0) return null;
              return (
                <div className={planStyles.nowGroup} key={status}>
                  <h4 className={planStyles.nowGroupHeading}>{label}</h4>
                  <ul className={planStyles.rows}>
                    {entries.map((entry) => (
                      <TaskRow
                        dishName={entry.dishName}
                        disabled={
                          writesDisabled || pendingItemId === entry.itemId
                        }
                        done={false}
                        itemId={entry.itemId}
                        key={entry.itemId}
                        onTick={onTickItem}
                        text={entry.text}
                        waiting={blockedText(entry)}
                      />
                    ))}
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
                  Done ({day.doneItems.length})
                </button>
                {open ? (
                  <ul className={planStyles.rows} id={doneId}>
                    {day.doneItems.map((entry) => (
                      <TaskRow
                        dishName={entry.dishName}
                        disabled={
                          writesDisabled || pendingItemId === entry.itemId
                        }
                        done
                        itemId={entry.itemId}
                        key={entry.itemId}
                        onTick={onTickItem}
                        text={entry.text}
                      />
                    ))}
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
