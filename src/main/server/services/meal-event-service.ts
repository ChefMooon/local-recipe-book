import type { Prisma } from "@prisma/client";
import { bootstrapDatabase } from "../lib/bootstrap";
import { normalizeMealDateInput, normalizeMealType } from "../lib/meal-slot";
import { prisma } from "../lib/prisma";
import {
  emitCommittedChange,
  reserveCommittedChange,
  type ChangeAction,
} from "./change-event-bus";
import { getEventProgress, getReminderOffsets, wouldCreateCycle } from "@shared/meal-event-graph";
import type {
  MealEvent,
  MealEventArrow,
  MealEventDish,
  MealEventDishView,
  MealEventGraph,
  MealEventItem,
  MealEventSummary,
} from "@shared/meal-event-types";
import type {
  AddMealEventArrowInput,
  AddMealEventItemInput,
  CreateMealEventInput,
  UpdateMealEventArrowInput,
  UpdateMealEventDishInput,
  UpdateMealEventInput,
  UpdateMealEventItemInput,
  UpdateMealEventLayoutInput,
} from "@shared/schemas/meal-event-schemas";

type Tx = Prisma.TransactionClient;

type EventRow = Prisma.MealEventGetPayload<object>;
type DishRow = Prisma.MealEventDishGetPayload<object>;
type ItemRow = Prisma.MealEventItemGetPayload<object>;
type ArrowRow = Prisma.MealEventArrowGetPayload<object>;
type MealWithRecipe = Prisma.MealGetPayload<{ include: { recipe: true } }>;

async function orphanDish(tx: Tx, dish: DishRow, now: Date): Promise<void> {
  await tx.mealEventDish.update({
    where: { id: dish.id },
    data: { mealId: null, formerMealId: dish.mealId, orphanedAt: now },
  });
}

/** A meal slot as stored on Meal: date at UTC noon plus the normalized meal type. */
type EventSlot = { date: Date; mealType: string };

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

const ORPHAN_RETENTION_MS = 24 * 60 * 60 * 1000;
const MAX_ITEM_TEXT = 500;

function toSlotDate(input: string): Date {
  return normalizeMealDateInput(input, "meal event")!;
}

function formatDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function parseSteps(instructionsJson: string): string[] {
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

function toEvent(row: EventRow): MealEvent {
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

function toDish(row: DishRow): MealEventDish {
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

function toDishView(row: DishRow, meal: MealWithRecipe | undefined): MealEventDishView {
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

function toItem(row: ItemRow): MealEventItem {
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

function toArrow(row: ArrowRow): MealEventArrow {
  return {
    id: row.id,
    eventId: row.eventId,
    sourceDishId: row.sourceDishId,
    sourceItemId: row.sourceItemId,
    targetDishId: row.targetDishId,
    createdAt: row.createdAt.toISOString(),
  };
}

async function loadEvent(db: Tx, eventId: string): Promise<EventRow> {
  const event = await db.mealEvent.findUnique({ where: { id: eventId } });
  if (!event) throw new MealEventNotFoundError("Meal event not found.");
  return event;
}

/** Loads a dish that must belong to `eventId`; a dish of another event reads as not found. */
async function loadDish(db: Tx, dishId: string, eventId?: string): Promise<DishRow> {
  const dish = await db.mealEventDish.findUnique({ where: { id: dishId } });
  if (!dish || (eventId !== undefined && dish.eventId !== eventId)) throw new MealEventNotFoundError("Meal event dish not found.");
  return dish;
}

async function loadItem(db: Tx, itemId: string, eventId: string): Promise<ItemRow> {
  const item = await db.mealEventItem.findUnique({ where: { id: itemId } });
  if (!item || item.eventId !== eventId) throw new MealEventNotFoundError("Meal event item not found.");
  return item;
}

async function loadArrow(db: Tx, arrowId: string, eventId: string): Promise<ArrowRow> {
  const arrow = await db.mealEventArrow.findUnique({ where: { id: arrowId } });
  if (!arrow || arrow.eventId !== eventId) throw new MealEventNotFoundError("Meal event arrow not found.");
  return arrow;
}

function loadSlotMeals(db: Tx, event: Pick<EventRow, "date" | "mealType">) {
  return db.meal.findMany({
    where: { date: event.date, mealType: event.mealType },
    orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
    include: { recipe: true },
  });
}

async function loadGraph(db: Tx, eventId: string): Promise<MealEventGraph> {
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
async function deleteDishesInTx(db: Tx, dishIds: string[]) {
  if (dishIds.length === 0) return;
  await db.mealEventArrow.deleteMany({
    where: { OR: [{ sourceDishId: { in: dishIds } }, { targetDishId: { in: dishIds } }] },
  });
  await db.mealEventItem.deleteMany({ where: { dishId: { in: dishIds } } });
  await db.mealEventDish.deleteMany({ where: { id: { in: dishIds } } });
}

async function createItemsFromMeal(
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

async function assertMealsAvailable(db: Tx, event: EventRow, mealIds: string[]): Promise<MealWithRecipe[]> {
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

async function appendDishes(db: Tx, event: EventRow, meals: MealWithRecipe[]): Promise<MealEventDish[]> {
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

export class MealEventService {
  private readonly now: () => Date;

  constructor(options: { now?: () => Date } = {}) {
    this.now = options.now ?? (() => new Date());
  }

  /** Runs one mutation in a transaction, reserving its revision inside and emitting after commit. */
  private async mutate<T>(
    action: ChangeAction,
    run: (tx: Tx) => Promise<{ eventId: string; value: T }>
  ): Promise<T> {
    await bootstrapDatabase();
    const { value, change } = await prisma.$transaction(async (tx) => {
      const result = await run(tx);
      return {
        value: result.value,
        change: await reserveCommittedChange(tx, "mealEvent", action, result.eventId),
      };
    });
    emitCommittedChange(change);
    return value;
  }

  /**
   * Deletes orphaned dishes older than 24 hours. Runs on reads and does not publish a change:
   * the read that triggered it already returns the purged state.
   */
  async purgeStaleOrphans(): Promise<void> {
    await bootstrapDatabase();
    const cutoff = new Date(this.now().getTime() - ORPHAN_RETENTION_MS);
    await prisma.$transaction(async (tx) => {
      const stale = await tx.mealEventDish.findMany({
        where: { mealId: null, orphanedAt: { lt: cutoff } },
        select: { id: true },
      });
      await deleteDishesInTx(tx, stale.map((dish) => dish.id));
    });
  }

  async listEventsInRange(from: string, to: string): Promise<MealEventSummary[]> {
    await this.purgeStaleOrphans();
    const events = await prisma.mealEvent.findMany({
      where: { date: { gte: toSlotDate(from), lte: toSlotDate(to) } },
      orderBy: [{ date: "asc" }, { mealType: "asc" }, { id: "asc" }],
    });
    if (events.length === 0) return [];

    const eventIds = events.map((event) => event.id);
    const [dishes, items] = await Promise.all([
      prisma.mealEventDish.findMany({
        where: { eventId: { in: eventIds } },
        orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
      }),
      prisma.mealEventItem.findMany({ where: { eventId: { in: eventIds } } }),
    ]);

    return events.map((event) => {
      const eventDishes = dishes.filter((dish) => dish.eventId === event.id);
      const graph = {
        dishes: eventDishes.map((dish) => toDishView(dish, undefined)),
        items: items.filter((item) => item.eventId === event.id).map(toItem),
        arrows: [],
      };
      const progress = getEventProgress(graph);
      const undoneByOffset = getReminderOffsets(graph);
      return {
        id: event.id,
        name: event.name,
        date: formatDay(event.date),
        mealType: event.mealType,
        dishes: eventDishes.map((dish) => ({ dishId: dish.id, mealId: dish.mealId })),
        doneCount: progress.doneCount,
        totalCount: progress.totalCount,
        undoneByOffset,
      };
    });
  }

  async getEventGraph(eventId: string): Promise<MealEventGraph> {
    await this.purgeStaleOrphans();
    return loadGraph(prisma, eventId);
  }

  async createEvent(input: CreateMealEventInput): Promise<MealEventGraph> {
    const date = toSlotDate(input.date);
    const mealType = normalizeMealType(input.mealType);
    return this.mutate("create", async (tx) => {
      const existing = await tx.mealEvent.findFirst({ where: { date, mealType } });
      if (existing) throw new MealEventConflictError("That slot already has an event.");

      const event = await tx.mealEvent.create({ data: { name: input.name, date, mealType } });
      const mealIds = input.mealIds
        ? [...new Set(input.mealIds)]
        : (await loadSlotMeals(tx, event)).map((meal) => meal.id);
      const meals = await assertMealsAvailable(tx, event, mealIds);
      await appendDishes(tx, event, meals);
      return { eventId: event.id, value: await loadGraph(tx, event.id) };
    });
  }

  async updateEvent(eventId: string, input: UpdateMealEventInput): Promise<MealEvent> {
    return this.mutate("update", async (tx) => {
      await loadEvent(tx, eventId);
      const row = await tx.mealEvent.update({
        where: { id: eventId },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.notes !== undefined ? { notes: input.notes } : {}),
        },
      });
      return { eventId, value: toEvent(row) };
    });
  }

  /** Deletes the event with its dishes, items and arrows. Meals are untouched. */
  async deleteEvent(eventId: string): Promise<void> {
    await this.mutate("delete", async (tx) => {
      await loadEvent(tx, eventId);
      await tx.mealEventArrow.deleteMany({ where: { eventId } });
      await tx.mealEventItem.deleteMany({ where: { eventId } });
      await tx.mealEventDish.deleteMany({ where: { eventId } });
      await tx.mealEvent.delete({ where: { id: eventId } });
      return { eventId, value: undefined };
    });
  }

  async addDishes(eventId: string, mealIds: string[]): Promise<MealEventDish[]> {
    return this.mutate("update", async (tx) => {
      const event = await loadEvent(tx, eventId);
      const meals = await assertMealsAvailable(tx, event, [...new Set(mealIds)]);
      return { eventId, value: await appendDishes(tx, event, meals) };
    });
  }

  /** Removes a dish with its items and every arrow in or out of it. */
  async removeDish(eventId: string, dishId: string): Promise<void> {
    await this.mutate("update", async (tx) => {
      const dish = await loadDish(tx, dishId, eventId);
      await deleteDishesInTx(tx, [dish.id]);
      return { eventId: dish.eventId, value: undefined };
    });
  }

  /** `done: true` stamps doneAt only when unset (idempotent) on a live, stepless dish; `done: false` clears it. */
  async updateDish(eventId: string, dishId: string, input: UpdateMealEventDishInput): Promise<MealEventDish> {
    return this.mutate("update", async (tx) => {
      const dish = await loadDish(tx, dishId, eventId);
      const data: Prisma.MealEventDishUpdateInput = {};
      if (input.posX !== undefined) data.posX = input.posX;
      if (input.posY !== undefined) data.posY = input.posY;
      if (input.detailsVisible !== undefined) data.detailsVisible = input.detailsVisible;
      if (input.done === true) {
        if (dish.mealId === null) {
          throw new MealEventConflictError("An orphaned dish cannot be marked done.");
        }
        const itemCount = await tx.mealEventItem.count({ where: { dishId } });
        if (itemCount > 0) {
          throw new MealEventConflictError("Only a dish with no steps can be marked done directly.");
        }
        if (dish.doneAt === null) data.doneAt = this.now();
      } else if (input.done === false) {
        data.doneAt = null;
      }
      const row =
        Object.keys(data).length > 0
          ? await tx.mealEventDish.update({ where: { id: dishId }, data })
          : dish;
      return { eventId: dish.eventId, value: toDish(row) };
    });
  }

  async updateLayout(eventId: string, input: UpdateMealEventLayoutInput): Promise<void> {
    await this.mutate("update", async (tx) => {
      await loadEvent(tx, eventId);
      for (const position of input.positions) {
        const result = await tx.mealEventDish.updateMany({
          where: { id: position.dishId, eventId },
          data: { posX: position.posX, posY: position.posY },
        });
        if (result.count === 0) throw new MealEventNotFoundError("Meal event dish not found.");
      }
      return { eventId, value: undefined };
    });
  }

  /**
   * Re-copies the linked meal's current steps into the dish, replacing the checklist.
   * Every arrow anchored on a replaced step falls back to the whole dish.
   */
  async resetDishChecklist(eventId: string, dishId: string): Promise<MealEventItem[]> {
    return this.mutate("update", async (tx) => {
      const dish = await loadDish(tx, dishId, eventId);
      if (!dish.mealId) throw new MealEventConflictError("An orphaned dish has no steps to copy.");
      const meal = await tx.meal.findUnique({ where: { id: dish.mealId }, include: { recipe: true } });
      if (!meal) throw new MealEventNotFoundError("Meal not found.");

      await tx.mealEventArrow.updateMany({
        where: { sourceDishId: dishId, sourceItemId: { not: null } },
        data: { sourceItemId: null },
      });
      await tx.mealEventItem.deleteMany({ where: { dishId } });
      await tx.mealEventDish.update({ where: { id: dishId }, data: { doneAt: null } });
      await createItemsFromMeal(tx, dish, meal);
      const items = await tx.mealEventItem.findMany({
        where: { dishId },
        orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
      });
      return { eventId: dish.eventId, value: items.map(toItem) };
    });
  }

  /** Reattaches an orphaned dish to a meal that is in the event's slot and not in another dish. */
  async relinkDish(dishId: string, mealId: string): Promise<MealEventDish> {
    return this.mutate("update", async (tx) => {
      const dish = await loadDish(tx, dishId);
      if (dish.mealId) throw new MealEventConflictError("Only an orphaned dish can be relinked.");
      const event = await loadEvent(tx, dish.eventId);
      await assertMealsAvailable(tx, event, [mealId]);
      const row = await tx.mealEventDish.update({
        where: { id: dishId },
        data: { mealId, formerMealId: null, orphanedAt: null },
      });
      return { eventId: dish.eventId, value: toDish(row) };
    });
  }

  async addItem(eventId: string, dishId: string, input: AddMealEventItemInput): Promise<MealEventItem> {
    return this.mutate("update", async (tx) => {
      const dish = await loadDish(tx, dishId, eventId);
      let sortOrder: number;
      if (input.afterItemId) {
        const after = await tx.mealEventItem.findFirst({ where: { id: input.afterItemId, dishId, eventId } });
        if (!after) throw new MealEventNotFoundError("Meal event item not found.");
        await tx.mealEventItem.updateMany({
          where: { dishId, sortOrder: { gt: after.sortOrder } },
          data: { sortOrder: { increment: 1 } },
        });
        sortOrder = after.sortOrder + 1;
      } else {
        const last = await tx.mealEventItem.aggregate({ where: { dishId }, _max: { sortOrder: true } });
        sortOrder = (last._max.sortOrder ?? -1) + 1;
      }
      if (dish.doneAt !== null) {
        await tx.mealEventDish.update({ where: { id: dishId }, data: { doneAt: null } });
      }
      const row = await tx.mealEventItem.create({
        data: {
          eventId: dish.eventId,
          dishId,
          text: input.text,
          dayOffset: input.dayOffset ?? 0,
          sortOrder,
        },
      });
      return { eventId: dish.eventId, value: toItem(row) };
    });
  }

  /** `done: true` stamps doneAt only when unset (idempotent); `done: false` clears it. */
  async updateItem(eventId: string, itemId: string, input: UpdateMealEventItemInput): Promise<MealEventItem> {
    return this.mutate("update", async (tx) => {
      const item = await loadItem(tx, itemId, eventId);
      const data: Prisma.MealEventItemUpdateInput = {};
      if (input.text !== undefined) data.text = input.text;
      if (input.dayOffset !== undefined) data.dayOffset = input.dayOffset;
      if (input.done === true && item.doneAt === null) data.doneAt = this.now();
      if (input.done === false) data.doneAt = null;
      const row =
        Object.keys(data).length > 0
          ? await tx.mealEventItem.update({ where: { id: itemId }, data })
          : item;
      return { eventId: item.eventId, value: toItem(row) };
    });
  }

  /** Arrows anchored on the deleted item fall back to the whole dish. */
  async deleteItem(eventId: string, itemId: string): Promise<void> {
    await this.mutate("update", async (tx) => {
      const item = await loadItem(tx, itemId, eventId);
      await tx.mealEventArrow.updateMany({
        where: { sourceItemId: itemId },
        data: { sourceItemId: null },
      });
      await tx.mealEventItem.delete({ where: { id: itemId } });
      return { eventId: item.eventId, value: undefined };
    });
  }

  /** Listed ids come first in the given order; any items not listed keep their order after them. */
  async reorderItems(eventId: string, dishId: string, itemIds: string[]): Promise<MealEventItem[]> {
    return this.mutate("update", async (tx) => {
      const dish = await loadDish(tx, dishId, eventId);
      const items = await tx.mealEventItem.findMany({
        where: { dishId },
        orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
      });
      const known = new Set(items.map((item) => item.id));
      const unknown = itemIds.filter((id) => !known.has(id));
      if (unknown.length > 0) {
        const foreign = await tx.mealEventItem.findFirst({
          where: { id: { in: unknown }, eventId: { not: eventId } },
        });
        if (foreign) throw new MealEventNotFoundError("Meal event item not found.");
        throw new MealEventConflictError("An item does not belong to this dish.");
      }
      const listed = [...new Set(itemIds)];
      const listedSet = new Set(listed);
      const ordered = [...listed, ...items.map((item) => item.id).filter((id) => !listedSet.has(id))];
      for (let index = 0; index < ordered.length; index += 1) {
        await tx.mealEventItem.update({ where: { id: ordered[index] }, data: { sortOrder: index } });
      }
      const next = await tx.mealEventItem.findMany({
        where: { dishId },
        orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
      });
      return { eventId: dish.eventId, value: next.map(toItem) };
    });
  }

  async addArrow(eventId: string, input: AddMealEventArrowInput): Promise<MealEventArrow> {
    return this.mutate("update", async (tx) => {
      await loadEvent(tx, eventId);
      if (input.sourceDishId === input.targetDishId) {
        throw new MealEventConflictError("A dish cannot depend on itself.");
      }
      const dishes = await tx.mealEventDish.findMany({
        where: { eventId, id: { in: [input.sourceDishId, input.targetDishId] } },
      });
      if (dishes.length !== 2) throw new MealEventNotFoundError("Meal event dish not found.");
      if (input.sourceItemId) {
        const anchor = await tx.mealEventItem.findFirst({
          where: { id: input.sourceItemId, dishId: input.sourceDishId, eventId },
        });
        if (!anchor) throw new MealEventNotFoundError("Meal event item not found.");
      }

      const arrows = await tx.mealEventArrow.findMany({ where: { eventId } });
      if (
        arrows.some(
          (arrow) =>
            arrow.sourceDishId === input.sourceDishId && arrow.targetDishId === input.targetDishId
        )
      ) {
        throw new MealEventConflictError("That arrow already exists.");
      }
      // Arrows on orphaned dishes count: they return if the dish is relinked.
      if (wouldCreateCycle(arrows, input.sourceDishId, input.targetDishId)) {
        throw new MealEventConflictError("That arrow would create a cycle.");
      }

      const row = await tx.mealEventArrow.create({
        data: {
          eventId,
          sourceDishId: input.sourceDishId,
          sourceItemId: input.sourceItemId ?? null,
          targetDishId: input.targetDishId,
        },
      });
      return { eventId, value: toArrow(row) };
    });
  }

  async updateArrow(eventId: string, arrowId: string, input: UpdateMealEventArrowInput): Promise<MealEventArrow> {
    return this.mutate("update", async (tx) => {
      const arrow = await loadArrow(tx, arrowId, eventId);
      if (input.sourceItemId) {
        const anchor = await tx.mealEventItem.findFirst({
          where: { id: input.sourceItemId, dishId: arrow.sourceDishId, eventId },
        });
        if (!anchor) throw new MealEventNotFoundError("Meal event item not found.");
      }
      const row = await tx.mealEventArrow.update({
        where: { id: arrowId },
        data: { sourceItemId: input.sourceItemId },
      });
      return { eventId: arrow.eventId, value: toArrow(row) };
    });
  }

  async deleteArrow(eventId: string, arrowId: string): Promise<void> {
    await this.mutate("update", async (tx) => {
      const arrow = await loadArrow(tx, arrowId, eventId);
      await tx.mealEventArrow.delete({ where: { id: arrowId } });
      return { eventId: arrow.eventId, value: undefined };
    });
  }

  // Transaction helpers for meal-service. They never publish; the caller's own change covers them.

  /**
   * Moves the event of the `from` slot with its meals, or swaps the events of both slots.
   * A move onto a slot that already has an event conflicts. Returns the ids of events changed.
   */
  async moveEventsForSlotBatchInTx(
    tx: Tx,
    input: { kind: "move" | "swap"; from: EventSlot; to: EventSlot }
  ): Promise<string[]> {
    const { from, to } = input;
    if (from.date.getTime() === to.date.getTime() && from.mealType === to.mealType) return [];

    const fromEvent = await tx.mealEvent.findFirst({
      where: { date: from.date, mealType: from.mealType },
    });
    const toEvent = await tx.mealEvent.findFirst({ where: { date: to.date, mealType: to.mealType } });

    if (input.kind === "move") {
      if (!fromEvent) return [];
      if (toEvent) {
        throw new MealEventConflictError("That slot already has an event. Swap the slots instead.");
      }
      await tx.mealEvent.update({
        where: { id: fromEvent.id },
        data: { date: to.date, mealType: to.mealType },
      });
      return [fromEvent.id];
    }

    const changed: string[] = [];
    if (fromEvent) {
      await tx.mealEvent.update({
        where: { id: fromEvent.id },
        data: { date: to.date, mealType: to.mealType },
      });
      changed.push(fromEvent.id);
    }
    if (toEvent) {
      await tx.mealEvent.update({
        where: { id: toEvent.id },
        data: { date: from.date, mealType: from.mealType },
      });
      changed.push(toEvent.id);
    }
    return changed;
  }

  /**
   * Moves events from meal type `from` to `to` when their meals are retyped (a meal type rename).
   * `dates` limits the move to those slot dates. If an event already sits at a target slot the
   * move conflicts, so the caller's transaction rolls back. Returns the ids of events changed.
   */
  async renameMealTypeForEventsInTx(
    tx: Tx,
    input: { from: string; to: string; dates?: Date[] }
  ): Promise<string[]> {
    const from = normalizeMealType(input.from);
    const to = normalizeMealType(input.to);
    if (from === to) return [];

    const events = await tx.mealEvent.findMany({
      where: {
        mealType: from,
        ...(input.dates ? { date: { in: input.dates } } : {}),
      },
    });
    if (events.length === 0) return [];

    const occupied = await tx.mealEvent.findFirst({
      where: { mealType: to, date: { in: events.map((event) => event.date) } },
    });
    if (occupied) {
      throw new MealEventConflictError(
        "A slot of the renamed meal type already has an event. Move or delete that event first."
      );
    }

    for (const event of events) {
      await tx.mealEvent.update({ where: { id: event.id }, data: { mealType: to } });
    }
    return events.map((event) => event.id);
  }

  /** Detaches dishes from deleted meals; items and arrows stay. Returns the affected event ids. */
  async orphanDishesForMealsInTx(tx: Tx, mealIds: string[]): Promise<string[]> {
    if (mealIds.length === 0) return [];
    const dishes = await tx.mealEventDish.findMany({ where: { mealId: { in: mealIds } } });
    if (dishes.length === 0) return [];
    const now = this.now();
    for (const dish of dishes) {
      await orphanDish(tx, dish, now);
    }
    return [...new Set(dishes.map((dish) => dish.eventId))];
  }

  /**
   * Orphans dishes whose meal is gone or no longer in the event's slot.
   * An orphan whose former meal returns to the slot within 24 hours is relinked automatically.
   * Returns the affected event ids.
   */
  async reconcileMealMembershipInTx(tx: Tx, mealIds: string[]): Promise<string[]> {
    if (mealIds.length === 0) return [];
    const now = this.now();
    const cutoff = new Date(now.getTime() - ORPHAN_RETENTION_MS);
    const dishes = (await tx.mealEventDish.findMany({ where: { mealId: { in: mealIds } } })) as Array<
      DishRow & { mealId: string }
    >;
    const returning = await tx.mealEventDish.findMany({
      where: { mealId: null, formerMealId: { in: mealIds }, orphanedAt: { gte: cutoff } },
    });
    if (dishes.length === 0 && returning.length === 0) return [];

    const events = await tx.mealEvent.findMany({
      where: { id: { in: [...new Set([...dishes, ...returning].map((dish) => dish.eventId))] } },
    });
    const eventById = new Map(events.map((event) => [event.id, event]));
    const meals = await tx.meal.findMany({ where: { id: { in: mealIds } } });
    const mealById = new Map(meals.map((meal) => [meal.id, meal]));
    const inSlot = (mealId: string, eventId: string) => {
      const event = eventById.get(eventId);
      const meal = mealById.get(mealId);
      return (
        !!event &&
        !!meal &&
        meal.date?.getTime() === event.date.getTime() &&
        meal.mealType === event.mealType
      );
    };

    const affected = new Set<string>();

    const stale = dishes.filter((dish) => !inSlot(dish.mealId, dish.eventId));
    for (const dish of stale) {
      await orphanDish(tx, dish, now);
      affected.add(dish.eventId);
    }

    // An orphan whose former meal is back in its event's slot reattaches, unless another dish has it.
    for (const dish of returning) {
      const mealId = dish.formerMealId;
      if (!mealId || !inSlot(mealId, dish.eventId)) continue;
      const taken = await tx.mealEventDish.findFirst({ where: { mealId } });
      if (taken) continue;
      await tx.mealEventDish.update({
        where: { id: dish.id },
        data: { mealId, formerMealId: null, orphanedAt: null },
      });
      affected.add(dish.eventId);
    }

    return [...affected];
  }

  /** Deletes every meal event row (used when all data is replaced). */
  async purgeAllEventsInTx(tx: Tx): Promise<void> {
    await tx.mealEventArrow.deleteMany({});
    await tx.mealEventItem.deleteMany({});
    await tx.mealEventDish.deleteMany({});
    await tx.mealEvent.deleteMany({});
  }
}
