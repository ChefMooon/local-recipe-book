import { VisualIcon } from "@/components/ui/icon";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { MEAL_EVENT_ICON_REGISTRY } from "@/lib/icon-registry";
import type { MealEventSummary } from "@shared/meal-event-types";

import eventStyles from "./slot-event.module.css";

export type SlotEventHeaderProps = {
  event: MealEventSummary;
  onOpen: () => void;
};

export function SlotEventHeader({ event, onOpen }: SlotEventHeaderProps) {
  const hasSteps = event.totalCount > 0;
  const progressScale = hasSteps
    ? Number(
        Math.min(1, Math.max(0, event.doneCount / event.totalCount)).toFixed(4)
      )
    : 0;

  return (
    <button
      aria-label={`Open plan for ${event.name}`}
      className={eventStyles.header}
      data-testid="slot-event-header"
      onClick={onOpen}
      type="button"
    >
      <span className={eventStyles.headerMain}>
        <VisualIcon
          aria-hidden="true"
          className={eventStyles.headerIcon}
          icon={MEAL_EVENT_ICON_REGISTRY.event}
          size={16}
        />
        <span className={eventStyles.headerName} title={event.name}>
          {event.name}
        </span>
      </span>
      <span className={eventStyles.headerMeta}>
        <span className={eventStyles.progress}>
          {hasSteps ? (
            <span
              aria-hidden="true"
              className={eventStyles.progressTrack}
              data-testid="slot-event-progress-track"
            >
              <span
                className={eventStyles.progressFill}
                style={{ transform: `scaleX(${progressScale})` }}
              />
            </span>
          ) : null}
          <span aria-hidden="true" className={eventStyles.progressText}>
            {event.doneCount}/{event.totalCount}
          </span>
          <span className="sr-only">
            {event.doneCount} of {event.totalCount} tasks done
          </span>
        </span>
        <span aria-hidden="true" className={eventStyles.openCue}>
          <span className={eventStyles.openCueLabel}>Open plan</span>
          <VisualIcon
            aria-hidden="true"
            className={eventStyles.openCueIcon}
            icon={MEAL_EVENT_ICON_REGISTRY.open}
            size={14}
          />
        </span>
      </span>
    </button>
  );
}

export type EventReminderMarkerProps = {
  variant: "inline-span" | "button";
  eventName: string;
  count: number;
  /** "event" marks the event day (star); "reminder" marks an earlier prep day (bell). */
  kind?: "event" | "reminder";
  /** Opens the plan (List view); used by the button variant. */
  onOpen?: () => void;
};

function markerText(eventName: string, count: number, kind: "event" | "reminder") {
  if (kind === "event") {
    const tasks = `${count} ${count === 1 ? "task" : "tasks"}`;
    return count > 0
      ? `${eventName}: event day, ${tasks} left`
      : `${eventName}: event day`;
  }
  const steps = `${count} ${count === 1 ? "step" : "steps"}`;
  return `${eventName}: ${steps} to do`;
}

export function EventReminderMarker({
  variant,
  eventName,
  count,
  kind = "reminder",
  onOpen,
}: EventReminderMarkerProps) {
  const text = markerText(eventName, count, kind);
  const icon = (
    <VisualIcon
      aria-hidden="true"
      className={eventStyles.markerIcon}
      icon={MEAL_EVENT_ICON_REGISTRY[kind === "event" ? "event-day" : "reminder"]}
      size={14}
    />
  );
  const shortLabel = (
    <span aria-hidden="true" className={eventStyles.markerLabel}>
      {count > 0 ? count : eventName}
    </span>
  );

  if (variant === "inline-span") {
    return (
      <span className={eventStyles.monthEventMarker}>
        {icon}
        {shortLabel}
        <span className="sr-only">{text}</span>
      </span>
    );
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          aria-label={text}
          className={eventStyles.markerButton}
          onClick={onOpen}
          type="button"
        >
          {icon}
          {shortLabel}
        </button>
      </TooltipTrigger>
      <TooltipContent>{text}</TooltipContent>
    </Tooltip>
  );
}

export type EventReminderRowProps = {
  entries: { eventId: string; eventName: string; count: number; offset: number }[];
  dayKey: string;
  onOpen: (eventId: string, view?: "list", dayKey?: string) => void;
};

export function EventReminderRow({ entries, dayKey, onOpen }: EventReminderRowProps) {
  return (
    <div className={eventStyles.reminderRow}>
      {entries.map((entry) => (
        <EventReminderMarker
          count={entry.count}
          eventName={entry.eventName}
          key={`${entry.eventId}-${entry.offset}`}
          onOpen={() => onOpen(entry.eventId, "list", dayKey)}
          variant="button"
        />
      ))}
    </div>
  );
}
