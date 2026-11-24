import { useEffect, useRef } from "react";

import { Button } from "@/components/ui/button";
import { VisualIcon } from "@/components/ui/icon";
import {
  MEAL_EVENT_ICON_REGISTRY,
  MEAL_EVENT_PLAN_ICON_REGISTRY,
} from "@/lib/icon-registry";
import { getDishFacts, isLiveDish } from "@shared/meal-event-graph";
import type {
  MealEventDishView,
  MealEventItem,
} from "@shared/meal-event-types";

import { DishChecklist } from "./DishChecklist";
import planStyles from "./event-plan.module.css";

const FOCUSABLE_SELECTOR = "button:not([disabled]), input:not([disabled])";

export interface DishSheetProps {
  dish: MealEventDishView;
  items: readonly MealEventItem[];
  writesDisabled: boolean;
  pendingItemId?: string | null;
  pendingDish?: boolean;
  onTick: (itemId: string, done: boolean) => void;
  onTickDish: (dishId: string, done: boolean) => void;
  onOpenRecipe?: (recipeId: string) => void;
  onClose: () => void;
}

/** Bottom sheet inside the plan overlay: one dish's tickable steps plus its read-only details. */
export function DishSheet({
  dish,
  items,
  writesDisabled,
  pendingItemId = null,
  pendingDish = false,
  onTick,
  onTickDish,
  onOpenRecipe,
  onClose,
}: DishSheetProps) {
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const previous =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    closeRef.current?.focus();
    return () => {
      if (previous?.isConnected) previous.focus();
    };
  }, []);

  // Capture phase so Escape is claimed before the overlay's own listener closes the plan.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const sheet = sheetRef.current;
      if (!sheet) return;
      const focusable = Array.from(
        sheet.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
      );
      if (focusable.length === 0) {
        event.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (!sheet.contains(active)) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  const name = dish.name ?? "Untitled dish";
  const facts = getDishFacts(dish);
  const titleId = `dish-sheet-title-${dish.id}`;

  return (
    <div className={planStyles.sheetBackdrop} onClick={onClose}>
      <div
        aria-labelledby={titleId}
        aria-modal="true"
        className={planStyles.sheet}
        onClick={(event) => event.stopPropagation()}
        ref={sheetRef}
        role="dialog"
      >
        <div className={planStyles.sheetHeader}>
          <h3 className={planStyles.sheetTitle} id={titleId}>
            {name}
          </h3>
          <Button
            aria-label="Close dish"
            className={planStyles.toolbarButton}
            onClick={onClose}
            ref={closeRef}
            size="icon"
            title="Close"
            type="button"
            variant="ghost"
          >
            <VisualIcon
              aria-hidden="true"
              icon={MEAL_EVENT_PLAN_ICON_REGISTRY.close}
              size={22}
            />
          </Button>
        </div>
        <div className={planStyles.sheetBody}>
          <DishChecklist
            dishDoneAt={dish.doneAt}
            dishId={dish.id}
            dishPending={pendingDish}
            eventId={dish.eventId}
            items={items}
            onTick={onTick}
            onTickDish={
              isLiveDish(dish)
                ? (done) => onTickDish(dish.id, done)
                : undefined
            }
            pendingItemId={pendingItemId}
            readOnly
            writesDisabled={writesDisabled}
          />
          {facts.length > 0 ? (
            <dl className={planStyles.sheetFacts}>
              {facts.map(([label, value]) => (
                <div className={planStyles.sheetFact} key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          ) : null}
          {dish.description ? (
            <p className={planStyles.sheetText}>{dish.description}</p>
          ) : null}
          {dish.notes ? (
            <section>
              <h4 className={planStyles.sheetSubheading}>Notes</h4>
              <p className={planStyles.sheetText}>{dish.notes}</p>
            </section>
          ) : null}
          {dish.recipeId && onOpenRecipe ? (
            <button
              className={planStyles.openRecipeButton}
              onClick={() => onOpenRecipe(dish.recipeId as string)}
              type="button"
            >
              Open recipe
              <VisualIcon
                aria-hidden="true"
                icon={MEAL_EVENT_ICON_REGISTRY.open}
                size={15}
              />
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
