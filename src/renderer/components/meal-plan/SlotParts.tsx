import { type CSSProperties, type MouseEvent } from "react";
import {
  DotsSixVertical,
  DotsThreeVertical,
  PencilSimple,
  Plus,
} from "@phosphor-icons/react";

import type { CalendarMealType, EditableMeal } from "@/lib/calendar";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

import { useSlotDrag } from "./use-slot-drag";
import styles from "./meal-plan.module.css";

type SlotDrag = ReturnType<typeof useSlotDrag>;

type SlotActionsRowProps = {
  drag: SlotDrag;
  slotMeals: EditableMeal[];
  slotDate: Date;
  slotType: CalendarMealType;
  addVariant: "day-text" | "week-responsive";
  desktopActionClassName?: string;
  writesDisabled?: boolean;
  onAdd: () => void;
  onOpenSlotManager: (date: Date, type: CalendarMealType) => void;
  overflow?: {
    isOpen: boolean;
    onToggle: (event: MouseEvent<HTMLButtonElement>) => void;
  };
};

export function SlotActionsRow({
  drag,
  slotMeals,
  slotDate,
  slotType,
  addVariant,
  desktopActionClassName,
  onAdd,
  onOpenSlotManager,
  overflow,
  writesDisabled = false,
}: SlotActionsRowProps) {
  const hasMultipleMeals = slotMeals.length >= 2;
  const disabled = writesDisabled || Boolean(drag.draggedPayload) || drag.isApplyingDrop;
  const desktopActionClass = desktopActionClassName
    ? ` ${desktopActionClassName}`
    : "";

  return (
    <div className={styles.slotActionsRow}>
      {addVariant === "day-text" ? (
        <button
          className={styles.slotAddMoreBtn}
          disabled={disabled}
          onClick={onAdd}
          type="button"
        >
          + Add
        </button>
      ) : hasMultipleMeals ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              aria-label={`Add ${slotType} meal`}
              className={`${styles.slotAddIconBtn}${desktopActionClass}`}
              disabled={disabled}
              onClick={onAdd}
              type="button"
            >
              <Plus aria-hidden="true" size={18} weight="regular" />
            </button>
          </TooltipTrigger>
          <TooltipContent>Add meal</TooltipContent>
        </Tooltip>
      ) : (
        <button
          aria-label={`Add ${slotType} meal`}
          className={`${styles.slotAddMoreBtn} ${styles.emptySlotButton}`}
          disabled={disabled}
          onClick={onAdd}
          type="button"
        >
          <span className={styles.btnAddSlot}>+ Add</span>
        </button>
      )}
      {hasMultipleMeals ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              aria-label={`Manage ${slotType} meals`}
              className={`${styles.slotManageIconBtn}${desktopActionClass}`}
              disabled={disabled}
              onClick={() => onOpenSlotManager(slotDate, slotType)}
              type="button"
            >
              <PencilSimple
                aria-hidden="true"
                className={styles.slotManageIcon}
                size={18}
                weight="regular"
              />
            </button>
          </TooltipTrigger>
          <TooltipContent>Manage meals</TooltipContent>
        </Tooltip>
      ) : null}
      {overflow && hasMultipleMeals ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              aria-expanded={overflow.isOpen}
              aria-haspopup="menu"
              aria-label={`More actions for ${slotType} meals`}
              className={styles.slotOverflowBtn}
              disabled={disabled}
              onClick={overflow.onToggle}
              type="button"
            >
              <DotsThreeVertical
                aria-hidden="true"
                size={18}
                weight="regular"
              />
            </button>
          </TooltipTrigger>
          <TooltipContent>More slot actions</TooltipContent>
        </Tooltip>
      ) : null}
      {hasMultipleMeals ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              aria-label={`Drag ${slotType} slot`}
              className={styles.slotDragHandleBtn}
              draggable={drag.canStartDrag}
              onDragEnd={drag.scheduleClearDragState}
              onDragStart={(event) =>
                drag.onDragStartSlot(event, slotMeals, slotDate, slotType)
              }
              type="button"
            >
              <DotsSixVertical aria-hidden="true" size={18} weight="regular" />
            </button>
          </TooltipTrigger>
          <TooltipContent>Drag entire slot</TooltipContent>
        </Tooltip>
      ) : null}
    </div>
  );
}

type SlotEmptyProps = {
  drag: SlotDrag;
  targetKey: string;
  slotDate: Date;
  slotType: CalendarMealType;
  className: string;
  onAdd: () => void;
  clearInsertAfterOnLeave?: boolean;
  disabled?: boolean;
};

export function SlotEmpty({
  drag,
  targetKey,
  slotDate,
  slotType,
  className,
  onAdd,
  clearInsertAfterOnLeave = false,
  disabled = false,
}: SlotEmptyProps) {
  const active = drag.dropTargetKey === targetKey;

  if (drag.draggedPayload) {
    return (
      <div
        className={`${className} ${active ? styles.slotDropTarget : ""}`}
        {...drag.getSlotContainerDropProps({
          targetKey,
          slotDate,
          slotType,
          clearInsertAfterOnLeave,
        })}
      >
        <span className={styles.slotDropHint}>Drop here</span>
      </div>
    );
  }

  return (
    <button
      className={`${className} ${styles.emptySlotButton} ${active ? styles.slotDropTarget : ""}`}
      disabled={disabled}
      onClick={onAdd}
      {...drag.getSlotEmptyButtonDropProps({
        targetKey,
        slotDate,
        slotType,
      })}
      type="button"
    >
      <span className={styles.btnAddSlot}>+ Add</span>
    </button>
  );
}

type SlotMealCardProps = {
  drag: SlotDrag;
  meal: EditableMeal;
  targetKey: string;
  typeColor: string;
  className: string;
  nameClassName: string;
  subTypeClassName: string;
  notesClassName: string;
  includeMealIdAttribute: boolean;
  onEdit: (meal: EditableMeal) => void;
};

// FUTURE(meal-event): this card is the plug-in point for a dish node (steps as checkboxes, show/hide details such as notes). Keep drag, aria and data-* attributes stable; they are pinned by WeekViewDragNav.test.tsx and DragPromptPaths.test.tsx.
// FUTURE(recurring-meals): a recurring occurrence would show a badge here and offer "this one" versus "whole series" when edited or dragged.
export function SlotMealCard({
  drag,
  meal,
  targetKey,
  typeColor,
  className,
  nameClassName,
  subTypeClassName,
  notesClassName,
  includeMealIdAttribute,
  onEdit,
}: SlotMealCardProps) {
  return (
    <button
      className={`${className} ${drag.draggedMealId === meal.id ? styles.mealCardDragging : ""} ${drag.draggedSlotMealIds?.has(meal.id ?? "") ? styles.slotMealInDraggedGroup : ""} ${drag.dropTargetKey === targetKey ? styles.slotDropTarget : ""}`}
      data-meal-id={includeMealIdAttribute ? meal.id : undefined}
      data-meal-plan-drag-source="calendar-meal"
      draggable={drag.canStartDrag}
      onClick={() => onEdit(meal)}
      onDragEnd={drag.scheduleClearDragState}
      onDragStart={(event) => drag.onDragStartMeal(event, meal)}
      {...drag.getMealDropProps({ meal, targetKey })}
      style={{ "--meal-type-color": typeColor } as CSSProperties}
      type="button"
    >
      <span className={nameClassName}>{meal.name}</span>
      {meal.mealSubTypeDefinition ? (
        <span
          className={subTypeClassName}
          style={{ color: meal.mealSubTypeDefinition.color }}
        >
          {meal.mealSubTypeDefinition.name}
        </span>
      ) : null}
      {meal.notes ? <span className={notesClassName}>{meal.notes}</span> : null}
    </button>
  );
}
