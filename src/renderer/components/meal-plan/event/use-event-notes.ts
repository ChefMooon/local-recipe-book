import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { MEAL_EVENT_NOTES_MAX } from "@shared/schemas/meal-event-schemas";
import type { MealEventGraph } from "@shared/meal-event-types";
import type {
  useMealEventGraph,
  useUpdateMealEvent,
} from "@/lib/meal-events-api";
import type { EditStatus } from "./DishChecklist";

type Options = {
  eventId: string;
  graph: MealEventGraph | undefined;
  query: ReturnType<typeof useMealEventGraph>;
  updateEvent: ReturnType<typeof useUpdateMealEvent>;
  mountedRef: RefObject<boolean>;
  graphRef: RefObject<MealEventGraph | undefined>;
  writesDisabledRef: RefObject<boolean>;
  onClose: () => void;
  handleEditStatus: (status: EditStatus) => void;
  requestCloseRef: RefObject<() => void>;
};

export function useEventNotes({
  eventId,
  graph,
  query,
  updateEvent,
  mountedRef,
  graphRef,
  writesDisabledRef,
  onClose,
  handleEditStatus,
  requestCloseRef,
}: Options) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const notesTriggerRef = useRef<HTMLButtonElement | null>(null);
  const notesPanelRef = useRef<HTMLDivElement | null>(null);
  const notesTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [notesOpen, setNotesOpen] = useState(false);
  const [notesPosition, setNotesPosition] = useState<{
    top: number;
    left: number;
    maxHeight: number;
  } | null>(null);
  const [notesDraft, setNotesDraft] = useState("");
  const notesDraftRef = useRef("");
  const confirmedNotesRef = useRef<string | null>(null);
  const notesInitializedRef = useRef(false);
  const notesConfirmedAtRef = useRef(0);
  const notesIgnoreInFlightRefetchRef = useRef(false);
  const notesDataUpdatedAtRef = useRef(0);
  const notesIsFetchingRef = useRef(false);
  const [notesSaving, setNotesSaving] = useState(false);
  const notesSaveRef = useRef<Promise<void> | null>(null);
  const notesRetryRef = useRef(false);
  const [notesSaveFailed, setNotesSaveFailed] = useState(false);
  const notesFailedRef = useRef(false);
  const parentClosePendingRef = useRef(false);
  const notesOpenRef = useRef(false);
  notesOpenRef.current = notesOpen;
  notesDataUpdatedAtRef.current = query.dataUpdatedAt;
  notesIsFetchingRef.current = query.isFetching;
  const updateEventMutateAsync = updateEvent.mutateAsync;

  const setNotes = (value: string) => {
    notesDraftRef.current = value;
    setNotesDraft(value);
    notesFailedRef.current = false;
  };

  const saveNotes = useCallback(() => {
    if (notesSaveRef.current) return notesSaveRef.current;
    const current = notesDraftRef.current.trim() ? notesDraftRef.current : null;
    if (!notesRetryRef.current && current === confirmedNotesRef.current)
      return Promise.resolve();
    if (writesDisabledRef.current) return Promise.resolve();
    const saveStartedAt = query.dataUpdatedAt;
    notesIgnoreInFlightRefetchRef.current =
      notesIgnoreInFlightRefetchRef.current || query.isFetching;
    const saveLoop = async () => {
      while (true) {
        const raw = notesDraftRef.current;
        const next = raw.trim() ? raw : null;
        if (
          (next === confirmedNotesRef.current && !notesRetryRef.current) ||
          (next !== null && next.length > MEAL_EVENT_NOTES_MAX)
        )
          return;
        handleEditStatus("start");
        notesFailedRef.current = false;
        try {
          await updateEventMutateAsync({ eventId, input: { notes: next } });
          confirmedNotesRef.current = next;
          notesConfirmedAtRef.current = Date.now();
          if (
            !notesIsFetchingRef.current ||
            (notesDataUpdatedAtRef.current > saveStartedAt &&
              graphRef.current?.event.notes === next)
          ) {
            notesIgnoreInFlightRefetchRef.current = false;
          }
          notesRetryRef.current = false;
          setNotesSaveFailed(false);
          handleEditStatus("done");
        } catch {
          handleEditStatus("error");
          if (mountedRef.current) setNotesSaveFailed(true);
          notesFailedRef.current = true;
          notesRetryRef.current = true;
          return;
        }
        const latest = notesDraftRef.current.trim()
          ? notesDraftRef.current
          : null;
        if (latest === confirmedNotesRef.current) return;
      }
    };
    if (mountedRef.current) setNotesSaving(true);
    const request = saveLoop().finally(() => {
      notesSaveRef.current = null;
      if (mountedRef.current) setNotesSaving(false);
      const latest = notesDraftRef.current.trim()
        ? notesDraftRef.current
        : null;
      const eligible = latest === null || latest.length <= MEAL_EVENT_NOTES_MAX;
      if (mountedRef.current) setNotesSaving(false);
      if (
        (latest !== confirmedNotesRef.current || notesRetryRef.current) &&
        eligible &&
        !writesDisabledRef.current &&
        !notesFailedRef.current
      )
        void saveNotes();
    });
    notesSaveRef.current = request;
    return request;
  }, [
    eventId,
    handleEditStatus,
    query.dataUpdatedAt,
    query.isFetching,
    updateEventMutateAsync,
  ]);

  const closeNotes = useCallback(
    (restoreFocus = false) => {
      const current = notesDraftRef.current.trim()
        ? notesDraftRef.current
        : null;
      if (writesDisabledRef.current && current !== confirmedNotesRef.current) {
        setNotesSaveFailed(true);
        return;
      }
      setNotesOpen(false);
      setNotesPosition(null);
      void saveNotes();
      if (restoreFocus) notesTriggerRef.current?.focus();
    },
    [saveNotes]
  );

  const requestClose = useCallback(() => {
    if (parentClosePendingRef.current) return;
    const raw = notesDraftRef.current;
    const next = raw.trim() ? raw : null;
    const dirty = next !== confirmedNotesRef.current;
    const hasPendingSave =
      notesSaveRef.current !== null || notesRetryRef.current;
    if (dirty && next !== null && next.length > MEAL_EVENT_NOTES_MAX) {
      const rect = notesTriggerRef.current?.getBoundingClientRect();
      if (rect)
        setNotesPosition({
          top: Math.max(8, rect.bottom + 4),
          left: Math.max(8, rect.left),
          maxHeight: Math.max(120, window.innerHeight - 16),
        });
      setNotesOpen(true);
      notesTextareaRef.current?.focus({ preventScroll: true });
      return;
    }
    if (dirty && writesDisabledRef.current) {
      setNotesSaveFailed(true);
      if (!notesPosition) {
        const rect = notesTriggerRef.current?.getBoundingClientRect();
        if (rect)
          setNotesPosition({
            top: Math.max(8, rect.bottom + 4),
            left: Math.max(8, rect.left),
            maxHeight: Math.max(120, window.innerHeight - 16),
          });
      }
      setNotesOpen(true);
      return;
    }
    if (notesOpenRef.current || dirty) {
      setNotesOpen(false);
      setNotesPosition(null);
    }
    if (dirty || hasPendingSave) {
      parentClosePendingRef.current = true;
      void saveNotes().then(() => {
        parentClosePendingRef.current = false;
        if (!notesFailedRef.current) onCloseRef.current();
      });
      return;
    }
    onCloseRef.current();
  }, [notesPosition, saveNotes]);
  requestCloseRef.current = requestClose;

  useEffect(() => {
    if (!graph) return;
    const serverNotes = graph.event.notes;
    if (!notesInitializedRef.current) {
      notesInitializedRef.current = true;
      confirmedNotesRef.current = serverNotes;
      notesDraftRef.current = serverNotes ?? "";
      setNotesDraft(serverNotes ?? "");
    } else if (query.dataUpdatedAt > notesConfirmedAtRef.current) {
      if (notesIgnoreInFlightRefetchRef.current) {
        notesIgnoreInFlightRefetchRef.current = false;
        return;
      }
      if (notesSaveRef.current || notesOpenRef.current || notesSaveFailed)
        return;
      const wasUnchanged =
        notesDraftRef.current === (confirmedNotesRef.current ?? "");
      if (wasUnchanged) {
        confirmedNotesRef.current = serverNotes;
        notesDraftRef.current = serverNotes ?? "";
        setNotesDraft(serverNotes ?? "");
      }
      notesConfirmedAtRef.current = query.dataUpdatedAt;
    } else if (notesIgnoreInFlightRefetchRef.current) {
      // A refetch with an equal timestamp cannot be proven newer than the save.
      // Consume it so it does not cause the next genuinely newer refresh to be ignored.
      notesIgnoreInFlightRefetchRef.current = false;
    }
  }, [graph, notesSaveFailed, query.dataUpdatedAt]);

  useEffect(() => {
    if (!notesOpen) return;
    const trigger = notesTriggerRef.current;
    const panel = notesPanelRef.current;
    if (!trigger || !panel) return;
    const rect = trigger.getBoundingClientRect();
    const width = Math.min(272, window.innerWidth - 16);
    const left = Math.max(
      8,
      Math.min(rect.left, window.innerWidth - width - 8)
    );
    const maxHeight = Math.max(120, window.innerHeight - 16);
    const measuredHeight = Math.min(panel.scrollHeight, maxHeight);
    let top = rect.bottom + 4;
    if (top + measuredHeight > window.innerHeight - 8) {
      const above = rect.top - measuredHeight - 4;
      top =
        above >= 8
          ? above
          : Math.max(8, window.innerHeight - measuredHeight - 8);
    }
    setNotesPosition({ top, left, maxHeight });
    notesTextareaRef.current?.focus({ preventScroll: true });
  }, [notesOpen]);

  useEffect(() => {
    if (!notesOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      closeNotes(true);
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (
        notesPanelRef.current?.contains(target) ||
        notesTriggerRef.current?.contains(target)
      )
        return;
      closeNotes(false);
    };
    const onResize = () => closeNotes(false);
    window.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("resize", onResize);
    };
  }, [closeNotes, notesOpen]);

  const toggleNotes = (graph: MealEventGraph) => {
    if (notesOpen) closeNotes(true);
    else {
      const retryNotes = notesSaveFailed;
      const current = graph.event.notes ?? "";
      if (!notesInitializedRef.current) {
        notesInitializedRef.current = true;
        confirmedNotesRef.current = graph.event.notes;
        setNotes(current);
      }
      const rect = notesTriggerRef.current?.getBoundingClientRect();
      if (rect) {
        const width = Math.min(272, window.innerWidth - 16);
        setNotesPosition({
          top: Math.max(8, Math.min(rect.bottom + 4, window.innerHeight - 120)),
          left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
          maxHeight: Math.max(120, window.innerHeight - 16),
        });
      }
      setNotesOpen(true);
      if (retryNotes) {
        notesFailedRef.current = false;
        void saveNotes();
      }
    }
  };

  return {
    notesTriggerRef,
    notesPanelRef,
    notesTextareaRef,
    notesOpen,
    notesPosition,
    notesDraft,
    notesSaving,
    notesSaveFailed,
    setNotes,
    closeNotes,
    requestClose,
    toggleNotes,
  };
}
