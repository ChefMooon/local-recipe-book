import type { Dispatch, RefObject, SetStateAction } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { VisualIcon } from "@/components/ui/icon";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { formatMealEventDay } from "@/lib/calendar";
import {
  MEAL_EVENT_ICON_REGISTRY,
  MEAL_EVENT_PLAN_ICON_REGISTRY,
} from "@/lib/icon-registry";
import {
  MEAL_EVENT_NAME_MAX,
  MEAL_EVENT_NOTES_MAX,
} from "@shared/schemas/meal-event-schemas";
import type { MealEventGraph } from "@shared/meal-event-types";
import type { getEventProgress } from "@shared/meal-event-graph";
import type { useEventNotes } from "./use-event-notes";
import { FOCUSABLE_SELECTOR } from "./use-event-focus-trap";
import planStyles from "./event-plan.module.css";

type Notes = ReturnType<typeof useEventNotes>;
type HeaderProps = {
  notes: Pick<
    Notes,
    | "notesOpen"
    | "notesDraft"
    | "closeNotes"
    | "notesSaveFailed"
    | "setNotes"
    | "notesTriggerRef"
    | "notesPosition"
    | "notesPanelRef"
    | "notesTextareaRef"
    | "toggleNotes"
    | "notesSaving"
  >;
  graph: MealEventGraph | undefined;
  notFound: boolean;
  renaming: boolean;
  nameDraft: string;
  setNameDraft: Dispatch<SetStateAction<string>>;
  finishRename: (save: boolean) => void;
  rootRef: RefObject<HTMLDivElement | null>;
  writesDisabled: boolean;
  progress: ReturnType<typeof getEventProgress> | null;
  requestClose: () => void;
};
function formatMealType(mealType: string): string {
  return mealType
    .toLowerCase()
    .split(/[_\s]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

export function EventPlanHeader({
  graph,
  notFound,
  renaming,
  nameDraft,
  setNameDraft,
  finishRename,
  notes,
  rootRef,
  writesDisabled,
  progress,
  requestClose,
}: HeaderProps) {
  const {
    notesOpen,
    notesDraft,
    closeNotes,
    notesSaveFailed,
    setNotes,
    notesTriggerRef,
    notesPosition,
    notesPanelRef,
    notesTextareaRef,
    notesSaving,
    toggleNotes,
  } = notes;
  return (
    <header className={planStyles.header}>
      <span aria-hidden="true" className={planStyles.headerBadge}>
        <VisualIcon
          aria-hidden="true"
          className={planStyles.headerBadgeIcon}
          icon={MEAL_EVENT_ICON_REGISTRY.event}
          size={18}
        />
      </span>
      <div className={planStyles.headerText}>
        <p className={planStyles.eyebrow}>
          {graph
            ? `Event plan · ${formatMealEventDay(graph.event.date)} · ${formatMealType(graph.event.mealType)}`
            : "Event plan"}
        </p>
        {renaming ? (
          <Input
            aria-label="Event name"
            autoFocus
            className={planStyles.renameInput}
            maxLength={MEAL_EVENT_NAME_MAX}
            onBlur={() => finishRename(true)}
            onChange={(event) => setNameDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                finishRename(true);
              } else if (event.key === "Escape") {
                event.preventDefault();
                finishRename(false);
              }
            }}
            value={nameDraft}
          />
        ) : null}
        <h2
          className={planStyles.title}
          hidden={renaming}
          id="event-plan-title"
        >
          {graph?.event.name ?? (notFound ? "Event" : "Loading...")}
        </h2>
      </div>
      {graph ? (
        <div className={planStyles.notesControl}>
          <Button
            aria-controls="event-notes-panel"
            aria-expanded={notesOpen}
            aria-label={notesDraft.trim() ? "Notes, has notes" : "Notes"}
            className={planStyles.notesTrigger}
            onClick={() => toggleNotes(graph)}
            ref={notesTriggerRef}
            type="button"
            variant="outline"
          >
            Notes
            {notesDraft.trim() ? (
              <span aria-hidden="true" className={planStyles.notesDot} />
            ) : null}
          </Button>
          {notesOpen && notesPosition
            ? createPortal(
                <div
                  aria-labelledby="event-notes-label"
                  className={planStyles.notesPanel}
                  id="event-notes-panel"
                  onBlur={(event) => {
                    const next = event.relatedTarget as Node | null;
                    if (
                      next &&
                      (notesPanelRef.current?.contains(next) ||
                        notesTriggerRef.current?.contains(next))
                    )
                      return;
                    closeNotes(false);
                  }}
                  onClick={(event) => event.stopPropagation()}
                  ref={notesPanelRef}
                  role="group"
                  style={{
                    top: notesPosition.top,
                    left: notesPosition.left,
                    width: Math.min(272, window.innerWidth - 16),
                    maxHeight: notesPosition.maxHeight,
                  }}
                >
                  <label
                    className={planStyles.notesLabel}
                    htmlFor="event-notes-textarea"
                    id="event-notes-label"
                  >
                    Notes
                  </label>
                  <Textarea
                    aria-describedby={
                      [
                        notesDraft.length > MEAL_EVENT_NOTES_MAX
                          ? "event-notes-hint"
                          : "",
                        notesSaveFailed ? "event-notes-error" : "",
                      ]
                        .filter(Boolean)
                        .join(" ") || undefined
                    }
                    className={planStyles.notesTextarea}
                    maxLength={MEAL_EVENT_NOTES_MAX}
                    onChange={(event) => setNotes(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key !== "Tab") return;
                      event.preventDefault();
                      const root = rootRef.current;
                      const trigger = notesTriggerRef.current;
                      if (!root || !trigger) return;
                      const focusable = Array.from(
                        root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
                      ).filter(
                        (element) => !notesPanelRef.current?.contains(element)
                      );
                      const triggerIndex = focusable.indexOf(trigger);
                      const nextIndex =
                        triggerIndex + (event.shiftKey ? -1 : 1);
                      const target =
                        focusable[nextIndex] ??
                        focusable[event.shiftKey ? focusable.length - 1 : 0];
                      closeNotes(false);
                      target?.focus();
                    }}
                    readOnly={writesDisabled}
                    ref={notesTextareaRef}
                    value={notesDraft}
                    id="event-notes-textarea"
                  />
                  <span
                    aria-live="polite"
                    className={planStyles.notesStatus}
                    role="status"
                  >
                    {notesSaving ? "Saving..." : ""}
                  </span>
                  {notesDraft.length > MEAL_EVENT_NOTES_MAX ? (
                    <p className={planStyles.notesHint} id="event-notes-hint">
                      Shorten notes to 2,000 characters before saving.
                    </p>
                  ) : null}
                  {notesSaveFailed ? (
                    <p
                      className={planStyles.notesError}
                      id="event-notes-error"
                      role="alert"
                    >
                      {writesDisabled
                        ? "Reconnect to save these notes."
                        : "Couldn't save notes. Close and reopen to retry."}
                    </p>
                  ) : null}
                </div>,
                rootRef.current ?? document.body
              )
            : null}
        </div>
      ) : null}
      {notesSaveFailed && !notesOpen ? (
        <p
          className={`${planStyles.notesError} ${planStyles.notesErrorAlert}`}
          id="event-notes-error"
          role="alert"
        >
          Couldn&apos;t save notes. Close and reopen to retry.
        </p>
      ) : null}
      <div
        aria-live="polite"
        className={`${planStyles.progress} ${
          progress &&
          progress.totalCount > 0 &&
          progress.doneCount === progress.totalCount
            ? planStyles.progressComplete
            : ""
        }`}
      >
        {progress ? (
          <>
            <span className={planStyles.progressLabel}>
              {progress.doneCount} of {progress.totalCount} tasks done
            </span>
            {progress.totalCount > 0 ? (
              <span aria-hidden="true" className={planStyles.progressBar}>
                <span
                  className={planStyles.progressFill}
                  style={{
                    transform: `scaleX(${Number(
                      Math.min(1, Math.max(0, progress.fraction)).toFixed(4)
                    )})`,
                  }}
                />
              </span>
            ) : null}
          </>
        ) : null}
      </div>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            aria-label="Close event plan"
            className={`${planStyles.toolbarButton} ${planStyles.closeButton}`}
            onClick={requestClose}
            size="icon"
            type="button"
            variant="ghost"
          >
            <VisualIcon
              aria-hidden="true"
              icon={MEAL_EVENT_PLAN_ICON_REGISTRY.close}
              size={22}
            />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Close</TooltipContent>
      </Tooltip>
    </header>
  );
}
