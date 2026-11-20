import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { fetchJson } from "@/lib/api";
import type { CalendarMeal } from "@/lib/calendar";
import { useToast } from "@/components/providers/toast-provider";
import { relinkMealEventDish } from "@/lib/meal-events-api";
import type { MealIngredient } from "@shared/types";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type SlotMealState = {
  mealId: string;
  date: string | null;
  mealType: string;
  mealTypeDefinitionId: string | null;
  sortOrder: number;
};

// FUTURE(recurring-meals): any series or event fields added to a meal must be added here as OPTIONAL fields so existing undo/redo stack entries stay valid; rebindMealId must also remap any new meal-id references.
// FUTURE(repeat-for-duration): creating or deleting N copies must be a single undo step (composite action).
// FUTURE(meal-event): dish nodes, their step checkbox state and arrows are not in MealSnapshot; deleting and restoring an event meal would lose them unless they are snapshotted here.
export type MealSnapshot = {
  name: string;
  date: string | null;
  mealType: string;
  mealTypeDefinitionId?: string | null;
  mealSubTypeDefinitionId?: string | null;
  sortOrder?: number;
  notes: string | null;
  ingredients: MealIngredient[];
  description?: string | null;
  cuisine?: string | null;
  instructions?: string[];
  servings?: number;
  prepTime?: number | null;
  cookTime?: number | null;
  servingsOverride?: number | null;
  recipeId?: string | null;
  recurrenceRunId?: string | null;
  photoDataUrl?: string | null;
  photoFileName?: string | null;
  /** Event dish this meal was linked to when deleted; relinked on undo. */
  eventDishId?: string;
  eventName?: string;
};

type AddAction = {
  type: "add";
  mealId: string;
  snapshot: MealSnapshot;
  summary: string;
};

type DeleteAction = {
  type: "delete";
  mealId: string;
  snapshot: MealSnapshot;
  summary: string;
  onRestored?: () => void;
};

type BatchAddAction = {
  type: "batch-add";
  mealIds: string[];
  snapshots: MealSnapshot[];
  runId: string;
  untagMealId?: string | null;
  summary: string;
};

type BatchDeleteAction = {
  type: "batch-delete";
  mealIds: string[];
  snapshots: MealSnapshot[];
  runId: string;
  summary: string;
};

type MoveAction = {
  type: "move";
  mealId: string;
  fromDate: string;
  fromType: string;
  fromMealTypeDefinitionId?: string | null;
  fromSortOrder?: number;
  toDate: string;
  toType: string;
  toMealTypeDefinitionId?: string | null;
  toSortOrder?: number;
  summary: string;
};

type SwapAction = {
  type: "swap";
  meal1Id: string;
  meal1Date: string;
  meal1Type: string;
  meal1MealTypeDefinitionId?: string | null;
  meal1SortOrder?: number;
  meal2Id: string;
  meal2Date: string;
  meal2Type: string;
  meal2MealTypeDefinitionId?: string | null;
  meal2SortOrder?: number;
  summary: string;
};

type ReorderAction = {
  type: "reorder";
  slotDate: string;
  slotMealType: string;
  previousOrderedIds: string[];
  nextOrderedIds: string[];
  summary: string;
};

type BankTransferEndpoint = {
  date: string | null;
  mealType: string;
  mealTypeDefinitionId?: string | null;
  mealSubTypeDefinitionId?: string | null;
};

type BankTransferAction = {
  type: "bank-transfer";
  mealId: string;
  from: BankTransferEndpoint;
  to: BankTransferEndpoint;
  summary: string;
};

type SlotBatchAction = {
  type: "slot-batch";
  before: SlotMealState[];
  after: SlotMealState[];
  summary: string;
};

type ReversibleMemberAction =
  | MoveAction
  | SwapAction
  | ReorderAction
  | BankTransferAction
  | SlotBatchAction;

type CompositeAction = {
  type: "composite";
  actions: ReversibleMemberAction[];
  summary: string;
};

export type MealUndoAction =
  | AddAction
  | DeleteAction
  | BatchAddAction
  | BatchDeleteAction
  | ReversibleMemberAction
  | CompositeAction;

// ---------------------------------------------------------------------------
// Pure helpers (exported for testing)
// ---------------------------------------------------------------------------

export const MAX_STACK_SIZE = 50;

/** Fills event-dish links into delete snapshots from the refs the server returned for the deleted meals. */
export function withEventDishRefs<T extends MealSnapshot>(
  mealIds: string[],
  snapshots: T[],
  refs: Array<{ mealId: string; dishId: string; eventName: string }> | undefined,
): T[] {
  if (!refs?.length) return snapshots;
  const byMeal = new Map(refs.map((ref) => [ref.mealId, ref]));
  return snapshots.map((snapshot, i) => {
    const ref = byMeal.get(mealIds[i]);
    return ref ? { ...snapshot, eventDishId: ref.dishId, eventName: ref.eventName } : snapshot;
  });
}

/**
 * Scan every action in `stack` and replace references to `oldId` with `newId`.
 * Mutates in place.
 */
export function rebindMealId(
  stack: MealUndoAction[],
  oldId: string,
  newId: string,
): void {
  for (const action of stack) {
    switch (action.type) {
      case "add":
      case "delete":
        if (action.mealId === oldId) action.mealId = newId;
        break;
      case "batch-add":
      case "batch-delete":
        action.mealIds = action.mealIds.map((id) => id === oldId ? newId : id);
        if (action.type === "batch-add" && action.untagMealId === oldId) {
          action.untagMealId = newId;
        }
        break;
      case "move":
      case "bank-transfer":
        if (action.mealId === oldId) action.mealId = newId;
        break;
      case "swap":
        if (action.meal1Id === oldId) action.meal1Id = newId;
        if (action.meal2Id === oldId) action.meal2Id = newId;
        break;
      case "reorder":
        action.previousOrderedIds = action.previousOrderedIds.map((id) =>
          id === oldId ? newId : id,
        );
        action.nextOrderedIds = action.nextOrderedIds.map((id) =>
          id === oldId ? newId : id,
        );
        break;
      case "slot-batch":
        action.before = action.before.map((state) => ({
          ...state,
          mealId: state.mealId === oldId ? newId : state.mealId,
        }));
        action.after = action.after.map((state) => ({
          ...state,
          mealId: state.mealId === oldId ? newId : state.mealId,
        }));
        break;
      case "composite":
        rebindMealId(action.actions, oldId, newId);
        break;
      default: {
        const exhaustive: never = action;
        return exhaustive;
      }
    }
  }
}

/**
 * Remove the most-recent action whose `.type` matches `type`.
 * Returns `true` if an action was removed, `false` otherwise.
 * Mutates in place.
 */
export function discardLastOfType(
  stack: MealUndoAction[],
  type: MealUndoAction["type"],
): boolean {
  for (let i = stack.length - 1; i >= 0; i--) {
    if (stack[i].type === type) {
      stack.splice(i, 1);
      return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// Module-level API helpers
// ---------------------------------------------------------------------------

function createMealApi(snapshot: MealSnapshot) {
  return fetchJson<{ data: CalendarMeal }>("/api/meals", {
    method: "POST",
    body: JSON.stringify({
      name: snapshot.name,
      date: snapshot.date,
      mealType: snapshot.mealType,
      mealTypeDefinitionId: snapshot.mealTypeDefinitionId ?? null,
      mealSubTypeDefinitionId: snapshot.mealSubTypeDefinitionId ?? null,
      // The server appends bank restores using its current maximum sort order.
      sortOrder: snapshot.date === null ? undefined : snapshot.sortOrder,
      notes: snapshot.notes,
      ingredients: snapshot.ingredients,
      description: snapshot.description,
      cuisine: snapshot.cuisine,
      instructions: snapshot.instructions,
      servings: snapshot.servings,
      prepTime: snapshot.prepTime,
      cookTime: snapshot.cookTime,
      servingsOverride: snapshot.servingsOverride,
      recipeId: snapshot.recipeId,
      recurrenceRunId: snapshot.recurrenceRunId,
      photoDataUrl: snapshot.photoDataUrl,
      photoFileName: snapshot.photoFileName,
    }),
  });
}

function deleteMealApi(mealId: string) {
  return fetchJson(`/api/meals/${mealId}`, { method: "DELETE" });
}

function createMealBatchApi(input: { runId: string; meals: MealSnapshot[] }) {
  return fetchJson<{ data: { meals: Array<{ id: string }>; sourceTagChanged: boolean } }>("/api/meals/batch", {
    method: "POST",
    body: JSON.stringify({
      ...input,
      // Event link fields are client-only; the server schema doesn't know them.
      meals: input.meals.map(({ eventDishId: _dish, eventName: _name, ...meal }) => meal),
    }),
  });
}

function deleteMealBatchApi(input: { ids: string[]; untagMealId?: string }) {
  return fetchJson("/api/meals/batch-delete", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

function patchMealApi(
  mealId: string,
  body: {
    date?: string | null;
    mealType?: string;
    mealTypeDefinitionId?: string | null;
    mealSubTypeDefinitionId?: string | null;
    sortOrder?: number;
  },
) {
  return fetchJson(`/api/meals/${mealId}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

function reorderSlotMealsApi(
  date: string,
  mealType: string,
  orderedIds: string[],
) {
  return fetchJson("/api/meals/reorder", {
    method: "PATCH",
    body: JSON.stringify({ date, mealType, orderedIds }),
  });
}

type ReversibleAction = ReversibleMemberAction | CompositeAction;

export async function undoReversibleAction(action: ReversibleAction) {
  switch (action.type) {
    case "move":
      await patchMealApi(action.mealId, {
        date: action.fromDate,
        mealType: action.fromType,
        mealTypeDefinitionId: action.fromMealTypeDefinitionId,
        sortOrder: action.fromSortOrder,
      });
      break;
    case "swap":
      await Promise.all([
        patchMealApi(action.meal1Id, {
          date: action.meal1Date,
          mealType: action.meal1Type,
          mealTypeDefinitionId: action.meal1MealTypeDefinitionId,
          sortOrder: action.meal1SortOrder,
        }),
        patchMealApi(action.meal2Id, {
          date: action.meal2Date,
          mealType: action.meal2Type,
          mealTypeDefinitionId: action.meal2MealTypeDefinitionId,
          sortOrder: action.meal2SortOrder,
        }),
      ]);
      break;
    case "reorder":
      await reorderSlotMealsApi(
        action.slotDate,
        action.slotMealType,
        action.previousOrderedIds,
      );
      break;
    case "bank-transfer":
      await patchMealApi(action.mealId, {
        date: action.from.date,
        mealType: action.from.mealType,
        mealTypeDefinitionId: action.from.mealTypeDefinitionId ?? null,
        mealSubTypeDefinitionId: action.from.mealSubTypeDefinitionId ?? null,
      });
      break;
    case "slot-batch":
      for (const state of action.before) {
        await patchMealApi(state.mealId, {
          date: state.date,
          mealType: state.mealType,
          mealTypeDefinitionId: state.mealTypeDefinitionId,
          sortOrder: state.sortOrder,
        });
      }
      break;
    case "composite":
      for (let index = action.actions.length - 1; index >= 0; index--) {
        await undoReversibleAction(action.actions[index]);
      }
      break;
  }
}

export async function redoReversibleAction(action: ReversibleAction) {
  switch (action.type) {
    case "move":
      await patchMealApi(action.mealId, {
        date: action.toDate,
        mealType: action.toType,
        mealTypeDefinitionId: action.toMealTypeDefinitionId,
        sortOrder: action.toSortOrder,
      });
      break;
    case "swap":
      await Promise.all([
        patchMealApi(action.meal1Id, {
          date: action.meal2Date,
          mealType: action.meal2Type,
          mealTypeDefinitionId: action.meal2MealTypeDefinitionId,
          sortOrder: action.meal2SortOrder,
        }),
        patchMealApi(action.meal2Id, {
          date: action.meal1Date,
          mealType: action.meal1Type,
          mealTypeDefinitionId: action.meal1MealTypeDefinitionId,
          sortOrder: action.meal1SortOrder,
        }),
      ]);
      break;
    case "reorder":
      await reorderSlotMealsApi(
        action.slotDate,
        action.slotMealType,
        action.nextOrderedIds,
      );
      break;
    case "bank-transfer":
      await patchMealApi(action.mealId, {
        date: action.to.date,
        mealType: action.to.mealType,
        mealTypeDefinitionId: action.to.mealTypeDefinitionId ?? null,
        mealSubTypeDefinitionId: action.to.mealSubTypeDefinitionId ?? null,
      });
      break;
    case "slot-batch":
      for (const state of action.after) {
        await patchMealApi(state.mealId, {
          date: state.date,
          mealType: state.mealType,
          mealTypeDefinitionId: state.mealTypeDefinitionId,
          sortOrder: state.sortOrder,
        });
      }
      break;
    case "composite":
      for (const member of action.actions) {
        await redoReversibleAction(member);
      }
      break;
  }
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

export function useMealUndoRedo(locked = false) {
  const undoStackRef = useRef<MealUndoAction[]>([]);
  const redoStackRef = useRef<MealUndoAction[]>([]);
  const isProcessingRef = useRef(false);
  const activeOperationRef = useRef<Promise<void>>(Promise.resolve());
  const finishOperationRef = useRef<(() => void) | null>(null);
  const beginOperation = () => {
    activeOperationRef.current = new Promise<void>((resolve) => { finishOperationRef.current = resolve; });
  };
  const finishOperation = () => { finishOperationRef.current?.(); finishOperationRef.current = null; };
  const [, setRevision] = useState(0);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const queryClient = useQueryClient();
  const { toast } = useToast();

  const bump = useCallback(() => { if (mountedRef.current) setRevision((r) => r + 1); }, []);

  const invalidateMeals = useCallback(
    () => queryClient.invalidateQueries({ queryKey: ["meals"], exact: false }),
    [queryClient],
  );

  /** Rejoin restored meals to their event dishes; failures only toast. */
  const relinkEventDishes = useCallback(
    async (snapshots: MealSnapshot[], newIds: string[]) => {
      let attempted = false;
      for (let i = 0; i < snapshots.length; i++) {
        const { eventDishId, eventName } = snapshots[i];
        const mealId = newIds[i];
        if (!eventDishId || !mealId) continue;
        attempted = true;
        try {
          await relinkMealEventDish(eventDishId, mealId);
        } catch {
          toast({
            title: `Meal restored, but it couldn't rejoin ${eventName ?? "its event"}.`,
            variant: "error",
          });
        }
      }
      if (attempted) await queryClient.invalidateQueries({ queryKey: ["meal-events"] });
    },
    [queryClient, toast],
  );

  /** Push `action` onto the undo stack and clear the redo stack. */
  const recordAction = useCallback(
    (action: MealUndoAction) => {
      if (locked) return action;
      undoStackRef.current.push(action);
      if (undoStackRef.current.length > MAX_STACK_SIZE) {
        undoStackRef.current.splice(
          0,
          undoStackRef.current.length - MAX_STACK_SIZE,
        );
      }
      redoStackRef.current.length = 0;
      bump();
      return action;
    },
    [bump, locked],
  );

  /**
   * Discard the most-recent undo-stack entry whose `.type` matches `type`.
   * Used to prevent double-undo when the toast "Undo" button is clicked.
   */
  const discardLast = useCallback(
    (type: MealUndoAction["type"]) => {
      if (discardLastOfType(undoStackRef.current, type)) {
        bump();
      }
    },
    [bump],
  );

  // Claim the exact action before awaiting so Ctrl+Z and toast Undo cannot race.
  const restoreQueueRef = useRef<Promise<void>>(Promise.resolve());
  const restoreDelete = useCallback((action: DeleteAction, restore: () => Promise<string>) => {
    const run = async () => {
    if (locked) return false;
    while (isProcessingRef.current) await activeOperationRef.current;
    const index = undoStackRef.current.indexOf(action);
    if (index < 0) return false;
    undoStackRef.current.splice(index, 1);
    isProcessingRef.current = true;
    beginOperation();
    bump();
    try {
      const newId = await restore();
      const oldId = action.mealId;
      action.mealId = newId;
      rebindMealId(redoStackRef.current, oldId, newId);
      rebindMealId(undoStackRef.current, oldId, newId);
      action.onRestored?.();
      await relinkEventDishes([action.snapshot], [newId]);
      return true;
    } catch (error) {
      undoStackRef.current.splice(Math.min(index, undoStackRef.current.length), 0, action);
      throw error;
    } finally {
      isProcessingRef.current = false;
      finishOperation();
      bump();
    }
    };
    const queued = restoreQueueRef.current.then(run, run);
    restoreQueueRef.current = queued.then(() => undefined, () => undefined);
    return queued;
  }, [bump, locked, relinkEventDishes]);

  const restoreBatchDelete = useCallback((action: BatchDeleteAction) => {
    const run = async () => {
      if (locked) return false;
      while (isProcessingRef.current) await activeOperationRef.current;
      const index = undoStackRef.current.indexOf(action);
      if (index < 0) return false;
      undoStackRef.current.splice(index, 1);
      isProcessingRef.current = true;
      beginOperation();
      bump();
      try {
        const result = (await createMealBatchApi({ runId: action.runId, meals: action.snapshots })).data;
        const newIds = result.meals.map((meal) => meal.id);
        const oldIds = action.mealIds;
        action.mealIds = newIds;
        for (let i = 0; i < oldIds.length; i++) {
          rebindMealId(redoStackRef.current, oldIds[i], newIds[i]);
          rebindMealId(undoStackRef.current, oldIds[i], newIds[i]);
        }
        await relinkEventDishes(action.snapshots, newIds);
        return true;
      } catch (error) {
        undoStackRef.current.splice(Math.min(index, undoStackRef.current.length), 0, action);
        throw error;
      } finally {
        isProcessingRef.current = false;
        finishOperation();
        bump();
      }
    };
    const queued = restoreQueueRef.current.then(run, run);
    restoreQueueRef.current = queued.then(() => undefined, () => undefined);
    return queued;
  }, [bump, locked, relinkEventDishes]);

  // -------------------------------------------------------------------------
  // Undo
  // -------------------------------------------------------------------------

  const undo = useCallback(async () => {
    if (locked || isProcessingRef.current) return;
    const action = undoStackRef.current.pop();
    if (!action) return;

    isProcessingRef.current = true;
    beginOperation();
    bump();

    try {
      switch (action.type) {
        case "add": {
          await deleteMealApi(action.mealId);
          redoStackRef.current.push(action);
          break;
        }
        case "delete": {
          const res = await createMealApi(action.snapshot);
          action.onRestored?.();
          const oldId = action.mealId;
          const newId = res.data.id;
          action.mealId = newId;
          rebindMealId(redoStackRef.current, oldId, newId);
          redoStackRef.current.push(action);
          rebindMealId(undoStackRef.current, oldId, newId);
          await relinkEventDishes([action.snapshot], [newId]);
          break;
        }
        case "batch-add": {
          await deleteMealBatchApi({ ids: action.mealIds, ...(action.untagMealId ? { untagMealId: action.untagMealId } : {}) });
          redoStackRef.current.push(action);
          break;
        }
        case "batch-delete": {
          const result = (await createMealBatchApi({ runId: action.runId, meals: action.snapshots })).data;
          const oldIds = action.mealIds;
          const newIds = result.meals.map((meal) => meal.id);
          action.mealIds = newIds;
          for (let i = 0; i < oldIds.length; i++) {
            rebindMealId(redoStackRef.current, oldIds[i], newIds[i]);
            rebindMealId(undoStackRef.current, oldIds[i], newIds[i]);
          }
          redoStackRef.current.push(action);
          await relinkEventDishes(action.snapshots, newIds);
          break;
        }
        case "move":
        case "swap":
        case "reorder":
        case "bank-transfer":
        case "slot-batch":
        case "composite": {
          await undoReversibleAction(action);
          redoStackRef.current.push(action);
          break;
        }
      }

      await invalidateMeals();
      toast({ title: `Undid: ${action.summary}`, duration: 3_000 });
    } catch {
      // Restore action to undo stack on failure so the user can retry.
      undoStackRef.current.push(action);
      toast({
        title: "Undo failed",
        description: "Please try again.",
        variant: "error",
      });
    } finally {
      isProcessingRef.current = false;
      finishOperation();
      bump();
    }
  }, [bump, invalidateMeals, locked, relinkEventDishes, toast]);

  // -------------------------------------------------------------------------
  // Redo
  // -------------------------------------------------------------------------

  const redo = useCallback(async () => {
    if (locked || isProcessingRef.current) return;
    const action = redoStackRef.current.pop();
    if (!action) return;

    isProcessingRef.current = true;
    beginOperation();
    bump();

    try {
      switch (action.type) {
        case "add": {
          const res = await createMealApi(action.snapshot);
          const oldId = action.mealId;
          const newId = res.data.id;
          action.mealId = newId;
          rebindMealId(undoStackRef.current, oldId, newId);
          undoStackRef.current.push(action);
          rebindMealId(redoStackRef.current, oldId, newId);
          break;
        }
        case "delete": {
          await deleteMealApi(action.mealId);
          undoStackRef.current.push(action);
          break;
        }
        case "batch-add": {
          const result = (await createMealBatchApi({
            runId: action.runId,
            meals: action.snapshots,
            ...(action.untagMealId ? { tagMealId: action.untagMealId } : {}),
          })).data;
          // Only undo the source tag when this redo actually applied it.
          action.untagMealId = result.sourceTagChanged ? action.untagMealId : undefined;
          const oldIds = action.mealIds;
          const newIds = result.meals.map((meal) => meal.id);
          action.mealIds = newIds;
          for (let i = 0; i < oldIds.length; i++) {
            rebindMealId(undoStackRef.current, oldIds[i], newIds[i]);
            rebindMealId(redoStackRef.current, oldIds[i], newIds[i]);
          }
          undoStackRef.current.push(action);
          break;
        }
        case "batch-delete": {
          await deleteMealBatchApi({ ids: action.mealIds });
          undoStackRef.current.push(action);
          break;
        }
        case "move":
        case "swap":
        case "reorder":
        case "bank-transfer":
        case "slot-batch":
        case "composite": {
          await redoReversibleAction(action);
          undoStackRef.current.push(action);
          break;
        }
      }

      await invalidateMeals();
      toast({ title: `Redid: ${action.summary}`, duration: 3_000 });
    } catch {
      // Restore action to redo stack on failure so the user can retry.
      redoStackRef.current.push(action);
      toast({
        title: "Redo failed",
        description: "Please try again.",
        variant: "error",
      });
    } finally {
      isProcessingRef.current = false;
      finishOperation();
      bump();
    }
  }, [bump, invalidateMeals, locked, toast]);

  return {
    recordAction,
    discardLast,
    restoreDelete,
    restoreBatchDelete,
    undo: locked ? async () => {} : undo,
    redo: locked ? async () => {} : redo,
    canUndo: !locked && undoStackRef.current.length > 0 && !isProcessingRef.current,
    canRedo: !locked && redoStackRef.current.length > 0 && !isProcessingRef.current,
  };
}
