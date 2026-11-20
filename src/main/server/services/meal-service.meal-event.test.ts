import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { mkdir, unlink } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const { holder, emitCommittedChange } = vi.hoisted(() => ({
  holder: { client: null as unknown as PrismaClient },
  emitCommittedChange: vi.fn(),
}));
vi.mock("../lib/prisma", () => ({ prisma: new Proxy({}, { get: (_target, key) => {
  const value = Reflect.get(holder.client, key);
  return typeof value === "function" ? value.bind(holder.client) : value;
} }) }));
vi.mock("../lib/bootstrap", () => ({ bootstrapDatabase: vi.fn() }));
vi.mock("./change-event-bus", () => ({
  reserveCommittedChange: vi.fn(async (_tx: unknown, entity: string, action: string, id?: string) => ({ entity, action, id, revision: 1 })),
  reserveMealEventUpdates: vi.fn(async (_tx: unknown, eventIds: string[]) => eventIds.map((id) => ({ entity: "mealEvent", action: "update", id, revision: 1 }))),
  emitCommittedChange,
  publishCommittedChange: vi.fn(),
}));

import { MEAL_EVENT_SCHEMA_STATEMENTS } from "../lib/schema";
import { MealEventConflictError, MealEventService } from "./meal-event-service";
import { MealService } from "./meal-service";
import { DataManagementService } from "./data-management-service";

const path = resolve("tmp", `meal-service-meal-event-${randomUUID()}.db`);
const eventService = new MealEventService();
const service = new MealService(eventService);
const db = () => holder.client;
const day = (key: string) => new Date(`${key}T12:00:00.000Z`);

async function addMeal(name: string, key = "2026-05-10", mealType = "DINNER") {
  return db().meal.create({
    data: { name, date: day(key), mealType, instructionsJson: "[]" },
  });
}

async function addEvent(key = "2026-05-10", mealIds?: string[]) {
  return eventService.createEvent({ date: key, mealType: "dinner", name: "Feast", mealIds });
}

const batch = (action: "move" | "swap", from: string, to: string) =>
  service.applySlotBatchAction({
    action,
    sourceDate: from,
    sourceMealType: "dinner",
    targetDate: to,
    targetMealType: "dinner",
  });

beforeAll(async () => {
  await mkdir(dirname(path), { recursive: true });
  holder.client = new PrismaClient({ datasourceUrl: `file:${path.replace(/\\/g, "/")}` });
  await db().$executeRawUnsafe(`
    CREATE TABLE "Meal" (
      "id" TEXT NOT NULL PRIMARY KEY, "name" TEXT NOT NULL, "date" DATETIME DEFAULT CURRENT_TIMESTAMP,
      "mealType" TEXT NOT NULL, "mealTypeDefinitionId" TEXT, "mealSubTypeDefinitionId" TEXT,
      "recurrenceRunId" TEXT, "notes" TEXT, "ingredientsJson" TEXT NOT NULL DEFAULT '[]',
      "description" TEXT, "instructionsJson" TEXT NOT NULL DEFAULT '[]',
      "sortOrder" INTEGER NOT NULL DEFAULT 0, "servings" INTEGER NOT NULL DEFAULT 2,
      "prepTime" INTEGER, "cookTime" INTEGER, "cuisine" TEXT, "servingsOverride" INTEGER,
      "recipeId" TEXT, "photoDataUrl" TEXT, "photoPath" TEXT, "photoMimeType" TEXT,
      "photoFileName" TEXT, "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);
  for (const sql of MEAL_EVENT_SCHEMA_STATEMENTS) await db().$executeRawUnsafe(sql);
});

beforeEach(async () => {
  emitCommittedChange.mockClear();
  for (const model of [db().mealEventArrow, db().mealEventItem, db().mealEventDish, db().mealEvent, db().meal]) {
    await (model as { deleteMany: () => Promise<unknown> }).deleteMany();
  }
});

afterAll(async () => {
  await db().$disconnect();
  await unlink(path).catch(() => undefined);
});

describe("MealService with meal events", () => {
  it("carries the event with a slot move", async () => {
    const soup = await addMeal("Soup");
    const graph = await addEvent();

    await batch("move", "2026-05-10", "2026-05-12");

    const event = await db().mealEvent.findUniqueOrThrow({ where: { id: graph.event.id } });
    expect(event.date).toEqual(day("2026-05-12"));
    const dish = await db().mealEventDish.findFirstOrThrow({ where: { eventId: event.id } });
    expect(dish.mealId).toBe(soup.id);
    expect(emitCommittedChange).toHaveBeenCalledWith(expect.objectContaining({ entity: "mealEvent", id: event.id }));
  });

  it("rejects moving onto a slot with an event and changes nothing", async () => {
    await addMeal("Soup");
    await addMeal("Pie", "2026-05-12");
    const source = await addEvent("2026-05-10");
    const target = await addEvent("2026-05-12");
    emitCommittedChange.mockClear();

    await expect(batch("move", "2026-05-10", "2026-05-12")).rejects.toBeInstanceOf(MealEventConflictError);

    const events = await db().mealEvent.findMany({ orderBy: { date: "asc" } });
    expect(events.map((event) => [event.id, event.date.toISOString()])).toEqual([
      [source.event.id, day("2026-05-10").toISOString()],
      [target.event.id, day("2026-05-12").toISOString()],
    ]);
    const meals = await db().meal.findMany({ orderBy: { name: "asc" } });
    expect(meals.map((meal) => [meal.name, meal.date?.toISOString()])).toEqual([
      ["Pie", day("2026-05-12").toISOString()],
      ["Soup", day("2026-05-10").toISOString()],
    ]);
    expect(emitCommittedChange).not.toHaveBeenCalled();
  });

  it("swaps the events of two slots", async () => {
    await addMeal("Soup");
    await addMeal("Pie", "2026-05-12");
    const a = await addEvent("2026-05-10");
    const b = await addEvent("2026-05-12");

    await batch("swap", "2026-05-10", "2026-05-12");

    const eventA = await db().mealEvent.findUniqueOrThrow({ where: { id: a.event.id } });
    const eventB = await db().mealEvent.findUniqueOrThrow({ where: { id: b.event.id } });
    expect(eventA.date).toEqual(day("2026-05-12"));
    expect(eventB.date).toEqual(day("2026-05-10"));
    const pie = await db().meal.findFirstOrThrow({ where: { name: "Pie" } });
    expect(pie.date).toEqual(day("2026-05-10"));
  });

  it("orphans the dish when its meal is deleted", async () => {
    const soup = await addMeal("Soup");
    const graph = await addEvent();

    await service.deleteMeal(soup.id);

    const dish = await db().mealEventDish.findUniqueOrThrow({ where: { id: graph.dishes[0].id } });
    expect(dish.mealId).toBeNull();
    expect(dish.formerMealId).toBe(soup.id);
    expect(dish.orphanedAt).not.toBeNull();
  });

  it("orphans dishes when meals are deleted in a batch", async () => {
    const soup = await addMeal("Soup");
    const graph = await addEvent();

    await service.deleteMealBatch({ ids: [soup.id] });

    const dish = await db().mealEventDish.findUniqueOrThrow({ where: { id: graph.dishes[0].id } });
    expect(dish.mealId).toBeNull();
    expect(dish.formerMealId).toBe(soup.id);
  });

  it("returns event dish references from batch and run deletes", async () => {
    const soup = await addMeal("Soup");
    const graph = await addEvent();
    const plain = await addMeal("Plain", "2026-05-11");

    const result = await service.deleteMealBatch({ ids: [soup.id, plain.id] });

    expect(result.eventDishes).toEqual([
      { mealId: soup.id, dishId: graph.dishes[0].id, eventId: graph.event.id, eventName: "Feast" },
    ]);

    const runMeal = await db().meal.create({
      data: { name: "Stew", date: day("2026-06-01"), mealType: "DINNER", instructionsJson: "[]", recurrenceRunId: "run-1" },
    });
    const runEvent = await eventService.createEvent({ date: "2026-06-01", mealType: "dinner", name: "June", mealIds: [runMeal.id] });
    const second = await db().meal.create({
      data: { name: "Stew", date: day("2026-06-02"), mealType: "DINNER", instructionsJson: "[]", recurrenceRunId: "run-1" },
    });

    const removed = await service.removeRunMeals("run-1", second.id, "all");

    expect(removed.ids).toHaveLength(2);
    expect(removed.eventDishes).toEqual([
      { mealId: runMeal.id, dishId: runEvent.dishes[0].id, eventId: runEvent.event.id, eventName: "June" },
    ]);
  });

  it("orphans then relinks a dish when a single meal moves out and back", async () => {
    const soup = await addMeal("Soup");
    const graph = await addEvent();
    const dishId = graph.dishes[0].id;

    await service.updateMeal(soup.id, { date: "2026-05-11" });
    let dish = await db().mealEventDish.findUniqueOrThrow({ where: { id: dishId } });
    expect(dish.mealId).toBeNull();
    expect(dish.formerMealId).toBe(soup.id);

    await service.updateMeal(soup.id, { date: "2026-05-10" });
    dish = await db().mealEventDish.findUniqueOrThrow({ where: { id: dishId } });
    expect(dish.mealId).toBe(soup.id);
    expect(dish.formerMealId).toBeNull();
    expect(dish.orphanedAt).toBeNull();
  });

  it("leaves no event rows when an archive replace clears content", async () => {
    await addMeal("Soup");
    await addEvent();
    const manager = new DataManagementService({ mealService: service });

    // Tables unrelated to meals do not exist in this temp DB, so their deletes are stubbed.
    await db().$transaction(async (tx) => {
      const real = new Set(["meal", "mealEvent", "mealEventDish", "mealEventItem", "mealEventArrow"]);
      const scoped = new Proxy(tx, {
        get: (target, key) =>
          typeof key === "string" && !real.has(key) && !key.startsWith("$")
            ? { deleteMany: async () => ({ count: 0 }) }
            : Reflect.get(target, key),
      });
      await (manager as unknown as {
        clearContentForReplace: (tx: unknown) => Promise<void>;
      }).clearContentForReplace(scoped);
    });

    expect(await db().mealEvent.count()).toBe(0);
    expect(await db().mealEventDish.count()).toBe(0);
    expect(await db().meal.count()).toBe(0);
  });

  it("returns event meals unchanged from listMealsInRange", async () => {
    const soup = await addMeal("Soup");
    await addEvent();

    const meals = await service.listMealsInRange("2026-05-01T00:00:00.000Z", "2026-05-31T00:00:00.000Z");

    expect(meals).toHaveLength(1);
    expect(meals[0].id).toBe(soup.id);
    expect(Object.keys(meals[0]).some((key) => /event/i.test(key))).toBe(false);
  });
});
