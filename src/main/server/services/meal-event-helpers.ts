import type { Prisma } from "@prisma/client";
import { normalizeMealDateInput } from "../lib/meal-slot";
import type { MealEvent, MealEventArrow, MealEventDish, MealEventDishView, MealEventGraph, MealEventItem } from "@shared/meal-event-types";

export type Tx = Prisma.TransactionClient;

type EventRow = Prisma.MealEventGetPayload<object>;
export type DishRow = Prisma.MealEventDishGetPayload<object>;
type ItemRow = Prisma.MealEventItemGetPayload<object>;
type ArrowRow = Prisma.MealEventArrowGetPayload<object>;
type MealWithRecipe = Prisma.MealGetPayload<{ include: { recipe: true } }>;

export async function orphanDish(tx: Tx, dish: DishRow, now: Date): Promise<void> {
  await tx.mealEventDish.update({
    where: { id: dish.id },
    data: { mealId: null, formerMealId: dish.mealId, orphanedAt: now },
  });
}

/** A meal slot as stored on Meal: date at UTC noon plus the normalized meal type. */
export type EventSlot = { date: Date; mealType: string };

export class MealEventNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MealEventNotFoundError";
  }
}

export class MealEventConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MealEventConflictError";
  }
}

export const ORPHAN_RETENTION_MS = 24 * 60 * 60 * 1000;
const MAX_ITEM_TEXT = 500;

export function toSlotDate(input: string): Date {
  return normalizeMealDateInput(input, "meal event")!;
}

export function formatDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function parseSteps(instructionsJson: string): string[] {
  try {
    const parsed = JSON.parse(instructionsJson);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((entry): entry is string => typeof entry === "string")
      .map((entry) => entry.trim().slice(0, MAX_ITEM_TEXT))
      .filter((entry) => entry.length > 0);
  } catch {
    return [];
  }
}

export function toEvent(row: EventRow): MealEvent {
  return {
    id: row.id,
    name: row.name,
    date: formatDay(row.date),
    mealType: row.mealType,
    notes: row.notes,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toDish(row: DishRow): MealEventDish {
  return {
    id: row.id,
    eventId: row.eventId,
    mealId: row.mealId,
    formerMealId: row.formerMealId,
    orphanedAt: row.orphanedAt?.toISOString() ?? null,
    posX: row.posX,
    posY: row.posY,
    detailsVisible: row.detailsVisible,
    doneAt: row.doneAt?.toISOString() ?? null,
    sortOrder: row.sortOrder,
    createdAt: row.createdAt.toISOString(),
  };
}

export function toDishView(row: DishRow, meal: MealWithRecipe | undefined): MealEventDishView {
  return {
    ...toDish(row),
    recipeId: meal?.recipe?.id ?? null,
    name: meal?.name ?? null,
    notes: meal?.notes ?? null,
    description: (meal?.description?.trim() ? meal.description : null) ?? meal?.recipe?.description ?? null,
    servings: meal ? (meal.servingsOverride ?? meal.recipe?.servings ?? meal.servings) : null,
    prepTime: meal?.prepTime ?? meal?.recipe?.prepTime ?? null,
    cookTime: meal?.cookTime ?? meal?.recipe?.cookTime ?? null,
  };
}

export function toItem(row: ItemRow): MealEventItem {
  return {
    id: row.id,
    eventId: row.eventId,
    dishId: row.dishId,
    text: row.text,
    sortOrder: row.sortOrder,
    dayOffset: row.dayOffset,
    doneAt: row.doneAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toArrow(row: ArrowRow): MealEventArrow {
  return {
    id: row.id,
    eventId: row.eventId,
    sourceDishId: row.sourceDishId,
    sourceItemId: row.sourceItemId,
    targetDishId: row.targetDishId,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function loadEvent(db: Tx, eventId: string): Promise<EventRow> {
  const event = await db.mealEvent.findUnique({ where: { id: eventId } });
  if (!event) throw new MealEventNotFoundError("Meal event not found.");
  return event;
}

/** Loads a dish that must belong to `eventId`; a dish of another event reads as not found. */
export async function loadDish(db: Tx, dishId: string, eventId?: string): Promise<DishRow> {
  const dish = await db.mealEventDish.findUnique({ where: { id: dishId } });
  if (!dish || (eventId !== undefined && dish.eventId !== eventId)) throw new MealEventNotFoundError("Meal event dish not found.");
  return dish;
}

export async function loadItem(db: Tx, itemId: string, eventId: string): Promise<ItemRow> {
  const item = await db.mealEventItem.findUnique({ where: { id: itemId } });
  if (!item || item.eventId !== eventId) throw new MealEventNotFoundError("Meal event item not found.");
  return item;
}

export async function loadArrow(db: Tx, arrowId: string, eventId: string): Promise<ArrowRow> {
  const arrow = await db.mealEventArrow.findUnique({ where: { id: arrowId } });
  if (!arrow || arrow.eventId !== eventId) throw new MealEventNotFoundError("Meal event arrow not found.");
  return arrow;
}

export function loadSlotMeals(db: Tx, event: Pick<EventRow, "date" | "mealType">) {
  return db.meal.findMany({
    where: { date: event.date, mealType: event.mealType },
    orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
    include: { recipe: true },
  });
}

export async function loadGraph(db: Tx, eventId: string): Promise<MealEventGraph> {
  const event = await loadEvent(db, eventId);
  const [dishRows, itemRows, arrowRows, slotMeals] = await Promise.all([
    db.mealEventDish.findMany({ where: { eventId }, orderBy: [{ sortOrder: "asc" }, { id: "asc" }] }),
    db.mealEventItem.findMany({ where: { eventId }, orderBy: [{ sortOrder: "asc" }, { id: "asc" }] }),
    db.mealEventArrow.findMany({ where: { eventId }, orderBy: { createdAt: "asc" } }),
    loadSlotMeals(db, event),
  ]);

  const linkedIds = dishRows.flatMap((dish) => (dish.mealId ? [dish.mealId] : []));
  const slotMealById = new Map(slotMeals.map((meal) => [meal.id, meal]));
  const missingIds = linkedIds.filter((id) => !slotMealById.has(id));
  const otherMeals = missingIds.length
    ? await db.meal.findMany({ where: { id: { in: missingIds } }, include: { recipe: true } })
    : [];
  const mealById = new Map([...slotMeals, ...otherMeals].map((meal) => [meal.id, meal]));
  const linked = new Set(linkedIds);

  return {
    event: toEvent(event),
    dishes: dishRows.map((dish) => toDishView(dish, dish.mealId ? mealById.get(dish.mealId) : undefined)),
    items: itemRows.map(toItem),
    arrows: arrowRows.map(toArrow),
    availableSlotMeals: slotMeals
      .filter((meal) => !linked.has(meal.id))
      .map((meal) => ({ id: meal.id, name: meal.name })),
  };
}

/** Every dish id must be a live-or-orphaned dish of this event; removes dishes with their items and arrows. */
export async function deleteDishesInTx(db: Tx, dishIds: string[]) {
  if (dishIds.length === 0) return;
  await db.mealEventArrow.deleteMany({
    where: { OR: [{ sourceDishId: { in: dishIds } }, { targetDishId: { in: dishIds } }] },
  });
  await db.mealEventItem.deleteMany({ where: { dishId: { in: dishIds } } });
  await db.mealEventDish.deleteMany({ where: { id: { in: dishIds } } });
}

export async function createItemsFromMeal(
  db: Tx,
  dish: Pick<DishRow, "id" | "eventId">,
  meal: Pick<MealWithRecipe, "instructionsJson" | "recipe">
): Promise<void> {
  let steps = parseSteps(meal.instructionsJson);
  if (steps.length === 0 && meal.recipe?.instructions) {
    steps = parseSteps(meal.recipe.instructions);
  }
  if (steps.length === 0) return;
  await db.mealEventItem.createMany({
    data: steps.map((text, index) => ({
      eventId: dish.eventId,
      dishId: dish.id,
      text,
      sortOrder: index,
      dayOffset: 0,
    })),
  });
}

export async function assertMealsAvailable(db: Tx, event: EventRow, mealIds: string[]): Promise<MealWithRecipe[]> {
  const slotMeals = await loadSlotMeals(db, event);
  const byId = new Map(slotMeals.map((meal) => [meal.id, meal]));
  const meals = mealIds.map((id) => {
    const meal = byId.get(id);
    if (!meal) throw new MealEventConflictError("A meal is not in this event's slot.");
    return meal;
  });
  if (meals.length > 0) {
    const taken = await db.mealEventDish.findFirst({ where: { mealId: { in: mealIds } } });
    if (taken) throw new MealEventConflictError("A meal already belongs to an event.");
  }
  return meals;
}

export async function appendDishes(db: Tx, event: EventRow, meals: MealWithRecipe[]): Promise<MealEventDish[]> {
  const last = await db.mealEventDish.aggregate({
    where: { eventId: event.id },
    _max: { sortOrder: true },
  });
  let sortOrder = (last._max.sortOrder ?? -1) + 1;
  const created: MealEventDish[] = [];
  for (const meal of meals) {
    const dish = await db.mealEventDish.create({
      data: { eventId: event.id, mealId: meal.id, sortOrder },
    });
    sortOrder += 1;
    await createItemsFromMeal(db, dish, meal);
    created.push(toDish(dish));
  }
  return created;
}
