export type TaskStatus = "now" | "next" | "later";

export interface MealEvent {
  id: string;
  name: string;
  /** YYYY-MM-DD */
  date: string;
  mealType: string;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MealEventDish {
  id: string;
  eventId: string;
  mealId: string | null;
  /** The meal this dish had before it was orphaned; used to relink if that meal returns. */
  formerMealId: string | null;
  orphanedAt: string | null;
  posX: number | null;
  posY: number | null;
  detailsVisible: boolean;
  doneAt: string | null;
  sortOrder: number;
  createdAt: string;
}

/** A dish plus the live fields of its linked meal (null when orphaned). */
export interface MealEventDishView extends MealEventDish {
  recipeId: string | null;
  name: string | null;
  notes: string | null;
  description: string | null;
  servings: number | null;
  prepTime: number | null;
  cookTime: number | null;
}

export interface MealEventItem {
  id: string;
  eventId: string;
  dishId: string;
  text: string;
  sortOrder: number;
  /** Days before the event day the step is due (0-7). */
  dayOffset: number;
  doneAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MealEventArrow {
  id: string;
  eventId: string;
  sourceDishId: string;
  sourceItemId: string | null;
  targetDishId: string;
  createdAt: string;
}

export interface MealEventGraph {
  event: MealEvent;
  dishes: MealEventDishView[];
  items: MealEventItem[];
  arrows: MealEventArrow[];
  availableSlotMeals: { id: string; name: string }[];
}

export interface MealEventSummary {
  id: string;
  name: string;
  date: string;
  mealType: string;
  dishes: { dishId: string; mealId: string | null }[];
  doneCount: number;
  totalCount: number;
  undoneByOffset: Record<number, number>;
}
