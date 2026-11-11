import { useState, type DragEvent } from "react";

import {
  getMealPlanDragPayload,
  hasMealPlanDragTypes,
  setMealPlanDragPayload,
  type CalendarMealType,
  type EditableMeal,
  type MealPlanDropAnchor,
  type MealPlanDropTarget,
  type MealPlanDragPayload,
} from "@/lib/calendar";
import { isInsertAfterPointer, showMealDragPreview, showSlotDragPreview } from "./dragPreview";

export type UseSlotDragOptions = {
  dragDisabled: boolean;
  onDropPayload: (
    payload: MealPlanDragPayload,
    target: MealPlanDropTarget,
    anchor: MealPlanDropAnchor
  ) => Promise<void>;
  dropPayloadSource: "transfer" | "transfer-then-state";
  showMealDragPreview: boolean;
  trackInsertAfter: boolean;
  onClear?: () => void;
  onBeforeApply?: () => void;
  onSlotDragStart?: () => void;
};

// FUTURE(recurring-meals): dragging a recurring occurrence needs a payload variant for "this occurrence" versus "series"; MealPlanDragPayload is validated field by field in getMealPlanDragPayload (calendar.ts), so extend both together.
// FUTURE(meal-event): dish nodes inside an event would need their own drag payload kind; do not reuse the slot payload.
export function useSlotDrag({
  dragDisabled,
  onDropPayload,
  dropPayloadSource,
  showMealDragPreview: shouldShowMealDragPreview,
  trackInsertAfter,
  onClear,
  onBeforeApply,
  onSlotDragStart,
}: UseSlotDragOptions) {
  const [draggedPayload, setDraggedPayload] =
    useState<MealPlanDragPayload | null>(null);
  const [dropTargetKey, setDropTargetKey] = useState<string | null>(null);
  const [dropInsertAfter, setDropInsertAfter] = useState<boolean | null>(null);
  const [isApplyingDrop, setIsApplyingDrop] = useState(false);

  const clearDragState = () => {
    onClear?.();
    setDraggedPayload(null);
    setDropTargetKey(null);
    setDropInsertAfter(null);
    setIsApplyingDrop(false);
  };

  const scheduleClearDragState = () => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        clearDragState();
      });
    });
  };

  const canHandleDragOver = (
    event: DragEvent<HTMLElement>,
    activePayload: MealPlanDragPayload | null
  ) => {
    if (isApplyingDrop) {
      return false;
    }

    if (activePayload) {
      return true;
    }

    return hasMealPlanDragTypes(event.dataTransfer);
  };

  const getDropPayload = (event: DragEvent<HTMLElement>) => {
    const transferPayload = getMealPlanDragPayload(event.dataTransfer);
    return dropPayloadSource === "transfer"
      ? transferPayload
      : transferPayload ?? draggedPayload;
  };

  const onDragStartMeal = (
    event: DragEvent<HTMLButtonElement>,
    meal: EditableMeal
  ) => {
    if (!meal.id || isApplyingDrop || dragDisabled) {
      event.preventDefault();
      return;
    }

    const payload: MealPlanDragPayload = {
      kind: "meal",
      mealId: meal.id,
    };
    event.dataTransfer.effectAllowed = "move";
    setMealPlanDragPayload(event.dataTransfer, payload);
    setDraggedPayload(payload);

    if (shouldShowMealDragPreview) {
      showMealDragPreview(event.dataTransfer, {
        name: meal.name,
        subTypeName: meal.mealSubTypeDefinition?.name ?? null,
      });
    }
  };

  const onDragStartSlot = (
    event: DragEvent<HTMLButtonElement>,
    slotMeals: EditableMeal[],
    slotDate: Date,
    slotType: CalendarMealType
  ) => {
    if (slotMeals.length < 2 || isApplyingDrop || dragDisabled) {
      event.preventDefault();
      return;
    }

    const mealIds = slotMeals
      .map((meal) => meal.id)
      .filter((mealId): mealId is string => Boolean(mealId));

    if (mealIds.length < 2) {
      event.preventDefault();
      return;
    }

    const payload: MealPlanDragPayload = {
      kind: "slot",
      slotDate: slotDate.toISOString(),
      slotType,
      mealIds,
    };

    event.dataTransfer.effectAllowed = "move";
    onSlotDragStart?.();
    setMealPlanDragPayload(event.dataTransfer, payload);
    setDraggedPayload(payload);

    const suffix = slotMeals.length > 3 ? ` +${slotMeals.length - 3} more` : "";
    showSlotDragPreview(event.dataTransfer, {
      title: `Dragging ${slotMeals.length} ${slotType} meals`,
      namesLine: slotMeals
        .slice(0, 3)
        .map((meal) => meal.name)
        .join(" • "),
      metaLine: `${slotDate.toLocaleDateString()}${suffix}`,
    });
  };

  const applyDropTarget = async (
    payload: MealPlanDragPayload,
    target: MealPlanDropTarget,
    anchor: MealPlanDropAnchor
  ) => {
    if (isApplyingDrop) {
      return;
    }

    onBeforeApply?.();
    setIsApplyingDrop(true);

    try {
      await onDropPayload(payload, target, anchor);
    } finally {
      clearDragState();
    }
  };

  const getSlotContainerDropProps = ({
    targetKey,
    slotDate,
    slotType,
    clearInsertAfterOnLeave,
  }: {
    targetKey: string;
    slotDate: Date;
    slotType: CalendarMealType;
    clearInsertAfterOnLeave: boolean;
  }) => ({
    onDragLeave: () => {
      setDropTargetKey((current) =>
        current === targetKey ? null : current
      );
      if (clearInsertAfterOnLeave) {
        setDropInsertAfter(null);
      }
    },
    onDragOver: (event: DragEvent<HTMLElement>) => {
      const activePayload =
        draggedPayload ?? getMealPlanDragPayload(event.dataTransfer);

      if (!canHandleDragOver(event, activePayload)) {
        return;
      }

      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      setDropTargetKey(targetKey);
      if (activePayload) {
        setDraggedPayload(activePayload);
      }
    },
    onDrop: async (event: DragEvent<HTMLElement>) => {
      event.preventDefault();
      const payload = getDropPayload(event);
      if (!payload) {
        return;
      }

      await applyDropTarget(
        payload,
        {
          kind: "slot",
          slotDate: slotDate.toISOString(),
          slotType,
        },
        { x: event.clientX, y: event.clientY }
      );
    },
  });

  const getSlotEmptyButtonDropProps = ({
    targetKey,
    slotDate,
    slotType,
  }: {
    targetKey: string;
    slotDate: Date;
    slotType: CalendarMealType;
  }) => ({
    onDragOver: (event: DragEvent<HTMLElement>) => {
      const activePayload = getMealPlanDragPayload(event.dataTransfer);
      if (!canHandleDragOver(event, activePayload)) {
        return;
      }

      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      setDropTargetKey(targetKey);
      if (activePayload) {
        setDraggedPayload(activePayload);
      }
    },
    onDrop: async (event: DragEvent<HTMLElement>) => {
      const payload = getDropPayload(event);
      if (!payload) {
        scheduleClearDragState();
        return;
      }

      event.preventDefault();
      await applyDropTarget(
        payload,
        {
          kind: "slot",
          slotDate: slotDate.toISOString(),
          slotType,
        },
        { x: event.clientX, y: event.clientY }
      );
    },
  });

  const getMealDropProps = ({
    meal,
    targetKey,
  }: {
    meal: EditableMeal;
    targetKey: string;
  }) => ({
    onDragLeave: () => {
      setDropTargetKey((current) =>
        current === targetKey ? null : current
      );
      if (trackInsertAfter) {
        setDropInsertAfter(null);
      }
    },
    onDragOver: (event: DragEvent<HTMLButtonElement>) => {
      const activePayload =
        draggedPayload ?? getMealPlanDragPayload(event.dataTransfer);

      if (!canHandleDragOver(event, activePayload)) {
        return;
      }

      if (
        activePayload?.kind === "meal" &&
        activePayload.mealId === meal.id
      ) {
        return;
      }

      const insertAfter = trackInsertAfter
        ? isInsertAfterPointer(
            event.clientY,
            event.currentTarget.getBoundingClientRect()
          )
        : null;

      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = "move";
      setDropTargetKey(targetKey);
      if (trackInsertAfter) {
        setDropInsertAfter(insertAfter);
      }
      if (activePayload) {
        setDraggedPayload(activePayload);
      }
    },
    onDrop: async (event: DragEvent<HTMLButtonElement>) => {
      event.preventDefault();
      event.stopPropagation();
      const insertAfter = isInsertAfterPointer(
        event.clientY,
        event.currentTarget.getBoundingClientRect()
      );
      const payload = getDropPayload(event);
      if (!payload) {
        scheduleClearDragState();
        return;
      }

      await applyDropTarget(
        payload,
        {
          kind: "meal",
          mealId: meal.id,
          insertAfter,
        },
        { x: event.clientX, y: event.clientY }
      );
    },
  });

  return {
    draggedPayload,
    setDraggedPayload,
    dropTargetKey,
    setDropTargetKey,
    dropInsertAfter,
    isApplyingDrop,
    canStartDrag: !isApplyingDrop && !dragDisabled,
    draggedMealId:
      draggedPayload?.kind === "meal" ? draggedPayload.mealId : null,
    draggedSlotMealIds:
      draggedPayload?.kind === "slot"
        ? new Set(draggedPayload.mealIds)
        : null,
    clearDragState,
    scheduleClearDragState,
    canHandleDragOver,
    getDropPayload,
    onDragStartMeal,
    onDragStartSlot,
    applyDropTarget,
    getSlotContainerDropProps,
    getSlotEmptyButtonDropProps,
    getMealDropProps,
  };
}
