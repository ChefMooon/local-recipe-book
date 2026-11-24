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
  emitCommittedChange,
  publishCommittedChange: vi.fn(),
}));

import { ensureDatabaseSchema, MEAL_EVENT_SCHEMA_STATEMENTS } from "../lib/schema";
import {
  MealEventConflictError,
  MealEventNotFoundError,
  MealEventService,
} from "./meal-event-service";

const path = resolve("tmp", `meal-event-service-${randomUUID()}.db`);
const HOUR = 60 * 60 * 1000;
const T0 = Date.UTC(2026, 4, 1, 8, 0, 0);
let nowMs = T0;
const service = new MealEventService({ now: () => new Date(nowMs) });

const day = (key: string) => new Date(`${key}T12:00:00.000Z`);
const slot = (key: string, mealType = "DINNER"): { date: Date; mealType: string } => ({ date: day(key), mealType });
const db = () => holder.client;

async function addRecipe(
  title: string,
  options: {
    steps?: string[];
    description?: string | null;
    servings?: number;
    prepTime?: number | null;
    cookTime?: number | null;
  } = {}
) {
  return db().recipe.create({
    data: {
      title,
      instructions: JSON.stringify(options.steps ?? []),
      description: options.description ?? null,
      servings: options.servings ?? 2,
      prepTime: options.prepTime ?? null,
      cookTime: options.cookTime ?? null,
    },
  });
}

async function addMeal(
  name: string,
  options: {
    key?: string;
    mealType?: string;
    steps?: string[];
    recipeId?: string | null;
    description?: string | null;
    servings?: number;
    servingsOverride?: number | null;
    prepTime?: number | null;
    cookTime?: number | null;
  } = {}
) {
  return db().meal.create({
    data: {
      name,
      date: day(options.key ?? "2026-05-10"),
      mealType: options.mealType ?? "DINNER",
      instructionsJson: JSON.stringify(options.steps ?? []),
      recipeId: options.recipeId ?? null,
      description: options.description ?? null,
      ...(options.servings !== undefined ? { servings: options.servings } : {}),
      servingsOverride: options.servingsOverride ?? null,
      prepTime: options.prepTime ?? null,
      cookTime: options.cookTime ?? null,
    },
  });
}

async function createEvent(mealIds?: string[], key = "2026-05-10") {
  return service.createEvent({ date: key, mealType: "dinner", name: "Feast", mealIds });
}

beforeAll(async () => {
  await mkdir(dirname(path), { recursive: true });
  holder.client = new PrismaClient({ datasourceUrl: `file:${path.replace(/\\/g, "/")}` });
  await db().$executeRawUnsafe(`
    CREATE TABLE "Recipe" (
      "id" TEXT NOT NULL PRIMARY KEY, "title" TEXT NOT NULL, "normalizedTitle" TEXT,
      "description" TEXT, "servings" INTEGER NOT NULL DEFAULT 2, "prepTime" INTEGER,
      "cookTime" INTEGER, "difficulty" TEXT, "cuisine" TEXT, "instructions" TEXT NOT NULL,
      "sourceUrl" TEXT, "normalizedSourceUrl" TEXT, "sourceLabel" TEXT,
      "origin" TEXT NOT NULL DEFAULT 'manual', "favourite" BOOLEAN NOT NULL DEFAULT false,
      "rating" INTEGER, "cookNotes" TEXT, "lastMadeAt" DATETIME, "sourceRecipeId" TEXT,
      "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);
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
  nowMs = T0;
  emitCommittedChange.mockClear();
  for (const model of [db().mealEventArrow, db().mealEventItem, db().mealEventDish, db().mealEvent, db().meal, db().recipe]) {
    await (model as { deleteMany: () => Promise<unknown> }).deleteMany();
  }
});

afterAll(async () => {
  await db().$disconnect();
  await unlink(path).catch(() => undefined);
});

describe("schema statements", () => {
  it("are idempotent on an existing database", async () => {
    for (const sql of MEAL_EVENT_SCHEMA_STATEMENTS) await db().$executeRawUnsafe(sql);
    const tables = await db().$queryRawUnsafe<Array<{ name: string }>>(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'MealEvent%' ORDER BY name`
    );
    expect(tables.map((row) => row.name)).toEqual(["MealEvent", "MealEventArrow", "MealEventDish", "MealEventItem"]);
  });

  it("enforces one dish per meal but allows many orphaned dishes", async () => {
    const meal = await addMeal("Soup");
    await db().mealEventDish.create({ data: { eventId: "e", mealId: meal.id } });
    await expect(db().mealEventDish.create({ data: { eventId: "e", mealId: meal.id } })).rejects.toThrow();
    await db().mealEventDish.create({ data: { eventId: "e", mealId: null } });
    await db().mealEventDish.create({ data: { eventId: "e", mealId: null } });
  });

  it("adds doneAt to an existing MealEventDish table via ensureDatabaseSchema and reads existing rows as null", async () => {
    const legacyPath = resolve("tmp", `meal-event-legacy-${randomUUID()}.db`);
    const legacyClient = new PrismaClient({ datasourceUrl: `file:${legacyPath.replace(/\\/g, "/")}` });
    const previousClient = holder.client;
    try {
      await legacyClient.$executeRawUnsafe(`
        CREATE TABLE "MealEvent" (
          "id" TEXT NOT NULL PRIMARY KEY,
          "name" TEXT NOT NULL,
          "date" DATETIME NOT NULL,
          "mealType" TEXT NOT NULL,
          "notes" TEXT,
          "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
      `);
      await legacyClient.$executeRawUnsafe(`
        CREATE TABLE "MealEventDish" (
          "id" TEXT NOT NULL PRIMARY KEY,
          "eventId" TEXT NOT NULL,
          "mealId" TEXT,
          "formerMealId" TEXT,
          "orphanedAt" DATETIME,
          "posX" REAL,
          "posY" REAL,
          "detailsVisible" INTEGER NOT NULL DEFAULT 0,
          "sortOrder" INTEGER NOT NULL DEFAULT 0,
          "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
      `);
      await legacyClient.$executeRawUnsafe(`
        INSERT INTO "MealEvent" ("id", "name", "date", "mealType")
        VALUES ('legacy-event', 'Legacy Feast', '2026-05-10T12:00:00.000Z', 'DINNER')
      `);
      await legacyClient.$executeRawUnsafe(`
        INSERT INTO "MealEventDish" ("id", "eventId", "mealId", "detailsVisible", "sortOrder")
        VALUES ('legacy-dish', 'legacy-event', 'legacy-meal', 0, 0)
      `);

      holder.client = legacyClient;
      await ensureDatabaseSchema();

      const columns = await legacyClient.$queryRawUnsafe<Array<{ name: string }>>(
        `PRAGMA table_info("MealEventDish")`
      );
      expect(columns.map((column) => column.name)).toContain("doneAt");

      const graph = await service.getEventGraph("legacy-event");
      expect(graph.dishes).toHaveLength(1);
      expect(graph.dishes[0]).toMatchObject({ id: "legacy-dish", doneAt: null });
    } finally {
      holder.client = previousClient;
      await legacyClient.$disconnect();
      await unlink(legacyPath).catch(() => undefined);
    }
  });
});

describe("createEvent", () => {
  it("wraps every meal in the slot and copies steps into items", async () => {
    const soup = await addMeal("Soup", { steps: ["Chop", "  ", "Simmer", ""] });
    const pie = await addMeal("Pie", { steps: ["Bake"] });
    await addMeal("Elsewhere", { key: "2026-05-11" });

    const graph = await createEvent();

    expect(graph.event).toMatchObject({ name: "Feast", date: "2026-05-10", mealType: "DINNER" });
    expect(graph.dishes.map((dish) => dish.mealId).sort()).toEqual([pie.id, soup.id].sort());
    const soupDish = graph.dishes.find((dish) => dish.mealId === soup.id)!;
    const soupItems = graph.items.filter((item) => item.dishId === soupDish.id);
    expect(soupItems.map((item) => [item.text, item.sortOrder, item.dayOffset, item.doneAt])).toEqual([
      ["Chop", 0, 0, null],
      ["Simmer", 1, 0, null],
    ]);
    expect(graph.availableSlotMeals).toEqual([]);
    expect(emitCommittedChange).toHaveBeenCalledWith(expect.objectContaining({ entity: "mealEvent", action: "create", id: graph.event.id }));
  });

  it("wraps only the requested meals and lists the rest as available", async () => {
    const soup = await addMeal("Soup");
    const pie = await addMeal("Pie");
    const graph = await createEvent([soup.id]);
    expect(graph.dishes.map((dish) => dish.mealId)).toEqual([soup.id]);
    expect(graph.availableSlotMeals).toEqual([{ id: pie.id, name: "Pie" }]);
  });

  it("rejects a second event for the slot and meals outside the slot", async () => {
    const soup = await addMeal("Soup");
    const other = await addMeal("Other", { key: "2026-05-11" });
    await expect(createEvent([other.id])).rejects.toBeInstanceOf(MealEventConflictError);
    await createEvent([soup.id]);
    await expect(createEvent()).rejects.toBeInstanceOf(MealEventConflictError);
    expect(await db().mealEvent.count()).toBe(1);
  });

  it("leaves the meal's instructions unchanged when an item is edited", async () => {
    const meal = await addMeal("Soup", { steps: ["Chop"] });
    const graph = await createEvent();
    await service.updateItem(graph.event.id, graph.items[0].id, { text: "Chop finely", done: true });
    const after = await db().meal.findUniqueOrThrow({ where: { id: meal.id } });
    expect(JSON.parse(after.instructionsJson)).toEqual(["Chop"]);
  });
});

describe("events", () => {
  it("lists summaries in a range, updates and deletes with cascades", async () => {
    const soup = await addMeal("Soup", { steps: ["Chop", "Simmer"] });
    const graph = await createEvent();
    await service.updateItem(graph.event.id, graph.items[0].id, { done: true });
    await service.updateItem(graph.event.id, graph.items[1].id, { dayOffset: 2 });

    const summaries = await service.listEventsInRange("2026-05-01", "2026-05-31");
    expect(summaries).toEqual([
      {
        id: graph.event.id,
        name: "Feast",
        date: "2026-05-10",
        mealType: "DINNER",
        dishes: [{ dishId: graph.dishes[0].id, mealId: soup.id }],
        doneCount: 1,
        totalCount: 2,
        undoneByOffset: { 2: 1 },
      },
    ]);
    expect(await service.listEventsInRange("2026-06-01", "2026-06-30")).toEqual([]);

    const updated = await service.updateEvent(graph.event.id, { name: "Party", notes: "Bring wine" });
    expect(updated).toMatchObject({ name: "Party", notes: "Bring wine" });

    await service.deleteEvent(graph.event.id);
    expect(await db().mealEvent.count()).toBe(0);
    expect(await db().mealEventDish.count()).toBe(0);
    expect(await db().mealEventItem.count()).toBe(0);
    expect(await db().meal.count()).toBe(1);
    await expect(service.getEventGraph(graph.event.id)).rejects.toBeInstanceOf(MealEventNotFoundError);
  });

  it("adds dishes from the slot only, once", async () => {
    const soup = await addMeal("Soup");
    const pie = await addMeal("Pie", { steps: ["Bake"] });
    const graph = await createEvent([soup.id]);
    const added = await service.addDishes(graph.event.id, [pie.id]);
    expect(added).toHaveLength(1);
    expect(added[0].sortOrder).toBe(1);
    await expect(service.addDishes(graph.event.id, [pie.id])).rejects.toBeInstanceOf(MealEventConflictError);
    expect((await service.getEventGraph(graph.event.id)).items.map((item) => item.text)).toEqual(["Bake"]);
  });

  it("updates dish details and layout", async () => {
    const soup = await addMeal("Soup");
    const graph = await createEvent();
    const dishId = graph.dishes[0].id;
    expect(await service.updateDish(graph.event.id, dishId, { posX: 5, detailsVisible: true })).toMatchObject({ posX: 5, posY: null, detailsVisible: true, doneAt: null });
    await service.updateLayout(graph.event.id, { positions: [{ dishId, posX: 340, posY: 280 }] });
    expect((await service.getEventGraph(graph.event.id)).dishes[0]).toMatchObject({ posX: 340, posY: 280, name: soup.name, doneAt: null });
    await expect(service.updateLayout(graph.event.id, { positions: [{ dishId: "nope", posX: 0, posY: 0 }] })).rejects.toBeInstanceOf(MealEventNotFoundError);
  });

  it("ticks a 0-step dish idempotently, clears it, and rejects stepped or orphaned dishes", async () => {
    const salad = await addMeal("Salad");
    const soup = await addMeal("Soup", { steps: ["Chop"] });
    const graph = await createEvent();
    const saladDish = graph.dishes.find((dish) => dish.mealId === salad.id)!;
    const soupDish = graph.dishes.find((dish) => dish.mealId === soup.id)!;

    const first = await service.updateDish(graph.event.id, saladDish.id, { done: true });
    expect(first.doneAt).toBe(new Date(T0).toISOString());

    nowMs = T0 + HOUR;
    const second = await service.updateDish(graph.event.id, saladDish.id, { done: true });
    expect(second.doneAt).toBe(first.doneAt);

    const cleared = await service.updateDish(graph.event.id, saladDish.id, { done: false });
    expect(cleared.doneAt).toBeNull();

    await expect(service.updateDish(graph.event.id, soupDish.id, { done: true })).rejects.toThrow(
      MealEventConflictError
    );
    await expect(service.updateDish(graph.event.id, soupDish.id, { done: true })).rejects.toThrow(
      "Only a dish with no steps can be marked done directly."
    );
    expect((await service.updateDish(graph.event.id, soupDish.id, { done: false })).doneAt).toBeNull();

    await db().$transaction((tx) => service.orphanDishesForMealsInTx(tx, [salad.id]));
    await expect(service.updateDish(graph.event.id, saladDish.id, { done: true })).rejects.toThrow(
      MealEventConflictError
    );
    expect((await service.updateDish(graph.event.id, saladDish.id, { done: false })).doneAt).toBeNull();
  });

  it("clears dish doneAt on step addition, keeps it null after step deletion, and clears it on reset", async () => {
    const salad = await addMeal("Salad");
    const soup = await addMeal("Soup", { steps: ["Chop"] });
    const graph = await createEvent();
    const saladDish = graph.dishes.find((dish) => dish.mealId === salad.id)!;
    const soupDish = graph.dishes.find((dish) => dish.mealId === soup.id)!;

    // Adding a step clears doneAt and deleting that step does not resurrect it
    await service.updateDish(graph.event.id, saladDish.id, { done: true });
    const addedItem = await service.addItem(graph.event.id, saladDish.id, { text: "Toss greens" });
    expect(
      (await service.getEventGraph(graph.event.id)).dishes.find((dish) => dish.id === saladDish.id)!.doneAt
    ).toBeNull();

    await service.deleteItem(graph.event.id, addedItem.id);
    expect(
      (await service.getEventGraph(graph.event.id)).dishes.find((dish) => dish.id === saladDish.id)!.doneAt
    ).toBeNull();

    // Deleting the last step of a completed stepped dish leaves doneAt null
    await service.updateItem(graph.event.id, graph.items[0].id, { done: true });
    await service.deleteItem(graph.event.id, graph.items[0].id);
    expect(
      (await service.getEventGraph(graph.event.id)).dishes.find((dish) => dish.id === soupDish.id)!.doneAt
    ).toBeNull();

    // resetDishChecklist clears doneAt even when the meal still has 0 steps
    await service.updateDish(graph.event.id, saladDish.id, { done: true });
    const resetItems = await service.resetDishChecklist(graph.event.id, saladDish.id);
    expect(resetItems).toEqual([]);
    expect(
      (await service.getEventGraph(graph.event.id)).dishes.find((dish) => dish.id === saladDish.id)!.doneAt
    ).toBeNull();
  });

  it("counts checked and unchecked 0-step dishes in listEventsInRange summary without affecting undoneByOffset", async () => {
    await addMeal("Soup", { steps: ["Chop", "Simmer"] });
    const salad = await addMeal("Salad");
    const graph = await createEvent();
    const saladDish = graph.dishes.find((dish) => dish.mealId === salad.id)!;
    const soupItems = graph.items.filter((item) => item.dishId !== saladDish.id);
    await service.updateItem(graph.event.id, soupItems[0].id, { done: true });
    await service.updateItem(graph.event.id, soupItems[1].id, { dayOffset: 2 });

    const [before] = await service.listEventsInRange("2026-05-01", "2026-05-31");
    expect(before).toMatchObject({
      doneCount: 1,
      totalCount: 3,
      undoneByOffset: { 2: 1 },
    });

    await service.updateDish(graph.event.id, saladDish.id, { done: true });
    const [checked] = await service.listEventsInRange("2026-05-01", "2026-05-31");
    expect(checked).toMatchObject({
      doneCount: 2,
      totalCount: 3,
      undoneByOffset: { 2: 1 },
    });

    await service.updateDish(graph.event.id, saladDish.id, { done: false });
    const [unchecked] = await service.listEventsInRange("2026-05-01", "2026-05-31");
    expect(unchecked).toMatchObject({
      doneCount: 1,
      totalCount: 3,
      undoneByOffset: { 2: 1 },
    });
  });
});

describe("items", () => {
  it("positions, reorders, ticks idempotently and clears", async () => {
    await addMeal("Soup", { steps: ["A", "C"] });
    const graph = await createEvent();
    const dishId = graph.dishes[0].id;
    const [a, c] = graph.items;

    const b = await service.addItem(graph.event.id, dishId, { text: "B", afterItemId: a.id, dayOffset: 3 });
    const d = await service.addItem(graph.event.id, dishId, { text: "D" });
    const ordered = async () => (await service.getEventGraph(graph.event.id)).items.map((item) => item.text);
    expect(await ordered()).toEqual(["A", "B", "C", "D"]);
    expect(b.dayOffset).toBe(3);

    await service.reorderItems(graph.event.id, dishId, [d.id, c.id]);
    expect(await ordered()).toEqual(["D", "C", "A", "B"]);
    await expect(service.reorderItems(graph.event.id, dishId, ["nope"])).rejects.toBeInstanceOf(MealEventConflictError);

    const first = await service.updateItem(graph.event.id, a.id, { done: true });
    expect(first.doneAt).toBe(new Date(T0).toISOString());
    nowMs = T0 + HOUR;
    const second = await service.updateItem(graph.event.id, a.id, { done: true });
    expect(second.doneAt).toBe(first.doneAt);
    expect((await service.updateItem(graph.event.id, a.id, { done: false })).doneAt).toBeNull();
  });

  it("switches arrows anchored on a deleted item to the whole dish", async () => {
    await addMeal("Soup", { steps: ["Chop"] });
    const pie = await addMeal("Pie");
    const graph = await createEvent();
    const soupDish = graph.dishes.find((dish) => dish.mealId !== pie.id)!;
    const pieDish = graph.dishes.find((dish) => dish.mealId === pie.id)!;
    const arrow = await service.addArrow(graph.event.id, {
      sourceDishId: soupDish.id,
      sourceItemId: graph.items[0].id,
      targetDishId: pieDish.id,
    });
    expect(arrow.sourceItemId).toBe(graph.items[0].id);

    await service.deleteItem(graph.event.id, graph.items[0].id);
    expect((await service.getEventGraph(graph.event.id)).arrows[0]).toMatchObject({ id: arrow.id, sourceItemId: null });
  });

  it("reset re-copies current steps and un-anchors arrows", async () => {
    const soup = await addMeal("Soup", { steps: ["Chop"] });
    const pie = await addMeal("Pie");
    const graph = await createEvent();
    const soupDish = graph.dishes.find((dish) => dish.mealId === soup.id)!;
    const pieDish = graph.dishes.find((dish) => dish.mealId === pie.id)!;
    await service.addArrow(graph.event.id, { sourceDishId: soupDish.id, sourceItemId: graph.items[0].id, targetDishId: pieDish.id });
    await service.updateItem(graph.event.id, graph.items[0].id, { text: "Edited", done: true });
    await db().meal.update({ where: { id: soup.id }, data: { instructionsJson: JSON.stringify(["Peel", "Boil"]) } });

    const items = await service.resetDishChecklist(graph.event.id, soupDish.id);

    expect(items.map((item) => [item.text, item.doneAt])).toEqual([["Peel", null], ["Boil", null]]);
    const after = await service.getEventGraph(graph.event.id);
    expect(after.items.map((item) => item.text)).toEqual(["Peel", "Boil"]);
    expect(after.arrows[0].sourceItemId).toBeNull();
    await expect(service.resetDishChecklist(graph.event.id, "nope")).rejects.toBeInstanceOf(MealEventNotFoundError);
  });
});

describe("arrows", () => {
  async function threeDishes() {
    const a = await addMeal("A", { steps: ["a1"] });
    const b = await addMeal("B", { steps: ["b1"] });
    const c = await addMeal("C");
    const graph = await createEvent();
    const dishOf = (id: string) => graph.dishes.find((dish) => dish.mealId === id)!.id;
    return { graph, a: dishOf(a.id), b: dishOf(b.id), c: dishOf(c.id), eventId: graph.event.id };
  }

  it("rejects self, duplicate and cyclic arrows", async () => {
    const { eventId, a, b, c } = await threeDishes();
    await service.addArrow(eventId, { sourceDishId: a, targetDishId: b });
    await service.addArrow(eventId, { sourceDishId: b, targetDishId: c });

    await expect(service.addArrow(eventId, { sourceDishId: a, targetDishId: a })).rejects.toBeInstanceOf(MealEventConflictError);
    await expect(service.addArrow(eventId, { sourceDishId: a, targetDishId: b })).rejects.toBeInstanceOf(MealEventConflictError);
    await expect(service.addArrow(eventId, { sourceDishId: c, targetDishId: a })).rejects.toBeInstanceOf(MealEventConflictError);
    await expect(service.addArrow(eventId, { sourceDishId: a, targetDishId: "nope" })).rejects.toBeInstanceOf(MealEventNotFoundError);
    expect(await db().mealEventArrow.count()).toBe(2);
  });

  it("counts arrows on orphaned dishes when checking cycles", async () => {
    const { eventId, graph, a, b, c } = await threeDishes();
    await service.addArrow(eventId, { sourceDishId: a, targetDishId: b });
    await service.addArrow(eventId, { sourceDishId: b, targetDishId: c });
    await db().$transaction((tx) => service.orphanDishesForMealsInTx(tx, [graph.dishes.find((dish) => dish.id === b)!.mealId!]));
    await expect(service.addArrow(eventId, { sourceDishId: c, targetDishId: a })).rejects.toBeInstanceOf(MealEventConflictError);
  });

  it("updates anchors, validates them and deletes arrows", async () => {
    const { graph, eventId, a, b } = await threeDishes();
    const arrow = await service.addArrow(eventId, { sourceDishId: a, targetDishId: b });
    const anchor = graph.items.find((item) => item.dishId === a)!;
    const foreign = graph.items.find((item) => item.dishId === b)!;

    expect((await service.updateArrow(eventId, arrow.id, { sourceItemId: anchor.id })).sourceItemId).toBe(anchor.id);
    await expect(service.updateArrow(eventId, arrow.id, { sourceItemId: foreign.id })).rejects.toBeInstanceOf(MealEventNotFoundError);
    expect((await service.updateArrow(eventId, arrow.id, { sourceItemId: null })).sourceItemId).toBeNull();
    await service.deleteArrow(eventId, arrow.id);
    expect(await db().mealEventArrow.count()).toBe(0);
  });

  it("removing a dish deletes its items and every arrow in or out", async () => {
    const { eventId, a, b, c } = await threeDishes();
    await service.addArrow(eventId, { sourceDishId: a, targetDishId: b });
    await service.addArrow(eventId, { sourceDishId: b, targetDishId: c });
    await service.addArrow(eventId, { sourceDishId: a, targetDishId: c });

    await service.removeDish(eventId, b);

    const after = await service.getEventGraph(eventId);
    expect(after.dishes.map((dish) => dish.id).sort()).toEqual([a, c].sort());
    expect(after.arrows.map((arrow) => [arrow.sourceDishId, arrow.targetDishId])).toEqual([[a, c]]);
    expect(after.items.every((item) => item.dishId !== b)).toBe(true);
  });
});

describe("cross-event ownership", () => {
  async function twoEvents() {
    const aSoup = await addMeal("ASoup", { key: "2026-05-10", steps: ["a1", "a2"] });
    const aPie = await addMeal("APie", { key: "2026-05-10", steps: ["p1"] });
    const bSoup = await addMeal("BSoup", { key: "2026-05-11", steps: ["b1", "b2"] });
    const bPie = await addMeal("BPie", { key: "2026-05-11", steps: ["q1"] });
    const a = await createEvent(undefined, "2026-05-10");
    const b = await createEvent(undefined, "2026-05-11");
    const dishOf = (graph: typeof a, mealId: string) => graph.dishes.find((dish) => dish.mealId === mealId)!;
    const aDish = dishOf(a, aSoup.id);
    const aDish2 = dishOf(a, aPie.id);
    const bDish = dishOf(b, bSoup.id);
    const bDish2 = dishOf(b, bPie.id);
    const bItem = b.items.find((item) => item.dishId === bDish.id)!;
    const bItem2 = b.items.find((item) => item.dishId === bDish.id && item.id !== bItem.id)!;
    const bArrow = await service.addArrow(b.event.id, { sourceDishId: bDish.id, targetDishId: bDish2.id });
    const aArrow = await service.addArrow(a.event.id, { sourceDishId: aDish.id, targetDishId: aDish2.id });
    const snapshot = async () => ({
      dishes: await db().mealEventDish.findMany({ orderBy: { id: "asc" } }),
      items: await db().mealEventItem.findMany({ orderBy: { id: "asc" } }),
      arrows: await db().mealEventArrow.findMany({ orderBy: { id: "asc" } }),
    });
    return { a, b, aDish, aDish2, bDish, bDish2, bItem, bItem2, aArrow, bArrow, snapshot };
  }

  it("rejects every mutation that names another event's child and changes nothing", async () => {
    const t = await twoEvents();
    const aId = t.a.event.id;
    const before = await t.snapshot();
    emitCommittedChange.mockClear();
    const notFound = (promise: Promise<unknown>) => expect(promise).rejects.toBeInstanceOf(MealEventNotFoundError);

    await notFound(service.updateDish(aId, t.bDish.id, { posX: 99 }));
    await notFound(service.removeDish(aId, t.bDish.id));
    await notFound(service.resetDishChecklist(aId, t.bDish.id));
    await notFound(service.addItem(aId, t.bDish.id, { text: "x" }));
    await notFound(service.addItem(aId, t.aDish.id, { text: "x", afterItemId: t.bItem.id }));
    await notFound(service.updateItem(aId, t.bItem.id, { done: true }));
    await notFound(service.deleteItem(aId, t.bItem.id));
    await notFound(service.reorderItems(aId, t.bDish.id, [t.bItem2.id, t.bItem.id]));
    await notFound(service.reorderItems(aId, t.aDish.id, [t.bItem.id]));
    await notFound(service.addArrow(aId, { sourceDishId: t.bDish.id, targetDishId: t.bDish2.id }));
    await notFound(service.addArrow(aId, { sourceDishId: t.aDish.id, targetDishId: t.bDish2.id }));
    await notFound(service.addArrow(aId, { sourceDishId: t.bDish.id, targetDishId: t.aDish2.id }));
    await notFound(service.addArrow(aId, { sourceDishId: t.aDish.id, sourceItemId: t.bItem.id, targetDishId: t.aDish2.id }));
    await notFound(service.updateArrow(aId, t.bArrow.id, { sourceItemId: null }));
    await notFound(service.updateArrow(aId, t.aArrow.id, { sourceItemId: t.bItem.id }));
    await notFound(service.deleteArrow(aId, t.bArrow.id));
    await notFound(service.updateLayout(aId, { positions: [{ dishId: t.bDish.id, posX: 1, posY: 2 }] }));
    await notFound(service.updateLayout(aId, { positions: [{ dishId: t.aDish.id, posX: 7, posY: 8 }, { dishId: t.bDish.id, posX: 1, posY: 2 }] }));
    await notFound(service.updateDish("missing-event", t.aDish.id, { posX: 1 }));

    expect(await t.snapshot()).toEqual(before);
    expect(emitCommittedChange).not.toHaveBeenCalled();
  });

  it("still allows the owning event to mutate its own children", async () => {
    const t = await twoEvents();
    expect((await service.updateDish(t.b.event.id, t.bDish.id, { posX: 3 })).posX).toBe(3);
    await service.deleteArrow(t.b.event.id, t.bArrow.id);
    expect(await db().mealEventArrow.count()).toBe(1);
  });
});

describe("orphans", () => {
  it("orphans keep items and arrows, relink only into the slot, and purge after 24 hours", async () => {
    const soup = await addMeal("Soup", { steps: ["Chop"] });
    const pie = await addMeal("Pie");
    const graph = await createEvent();
    const soupDish = graph.dishes.find((dish) => dish.mealId === soup.id)!;
    const pieDish = graph.dishes.find((dish) => dish.mealId === pie.id)!;
    await service.addArrow(graph.event.id, { sourceDishId: soupDish.id, targetDishId: pieDish.id });

    const affected = await db().$transaction((tx) => service.orphanDishesForMealsInTx(tx, [soup.id]));
    expect(affected).toEqual([graph.event.id]);
    await db().meal.delete({ where: { id: soup.id } });

    const orphaned = await service.getEventGraph(graph.event.id);
    const dish = orphaned.dishes.find((entry) => entry.id === soupDish.id)!;
    expect(dish).toMatchObject({
      mealId: null,
      formerMealId: soup.id,
      orphanedAt: new Date(T0).toISOString(),
      name: null,
    });
    expect(orphaned.items).toHaveLength(1);
    expect(orphaned.arrows).toHaveLength(1);

    const outside = await addMeal("Outside", { key: "2026-05-11" });
    const taken = pie;
    await expect(service.relinkDish(soupDish.id, outside.id)).rejects.toBeInstanceOf(MealEventConflictError);
    await expect(service.relinkDish(soupDish.id, taken.id)).rejects.toBeInstanceOf(MealEventConflictError);
    await expect(service.relinkDish(pieDish.id, taken.id)).rejects.toBeInstanceOf(MealEventConflictError);

    const replacement = await addMeal("Replacement");
    expect((await service.getEventGraph(graph.event.id)).availableSlotMeals).toEqual([{ id: replacement.id, name: "Replacement" }]);
    const relinked = await service.relinkDish(soupDish.id, replacement.id);
    expect(relinked).toMatchObject({ mealId: replacement.id, formerMealId: null, orphanedAt: null });
    expect(await db().mealEventItem.count({ where: { dishId: soupDish.id } })).toBe(1);

    await db().$transaction((tx) => service.orphanDishesForMealsInTx(tx, [replacement.id]));
    nowMs = T0 + 24 * HOUR;
    expect((await service.getEventGraph(graph.event.id)).dishes).toHaveLength(2);
    nowMs = T0 + 24 * HOUR + 1;
    const purged = await service.getEventGraph(graph.event.id);
    expect(purged.dishes.map((entry) => entry.id)).toEqual([pieDish.id]);
    expect(purged.items).toEqual([]);
    expect(purged.arrows).toEqual([]);
  });

  it("purges stale orphans when listing", async () => {
    await addMeal("Soup", { steps: ["Chop"] });
    const graph = await createEvent();
    await db().$transaction((tx) => service.orphanDishesForMealsInTx(tx, [graph.dishes[0].mealId!]));
    nowMs = T0 + 25 * HOUR;
    const [summary] = await service.listEventsInRange("2026-05-01", "2026-05-31");
    expect(summary.dishes).toEqual([]);
    expect(await db().mealEventItem.count()).toBe(0);
  });

  it("reconcile orphans dishes whose meal left the slot or vanished", async () => {
    const soup = await addMeal("Soup");
    const pie = await addMeal("Pie");
    const stew = await addMeal("Stew");
    const graph = await createEvent();
    await db().meal.update({ where: { id: soup.id }, data: { date: day("2026-05-12") } });
    await db().meal.delete({ where: { id: pie.id } });

    const affected = await db().$transaction((tx) => service.reconcileMealMembershipInTx(tx, [soup.id, pie.id, stew.id]));

    expect(affected).toEqual([graph.event.id]);
    const after = await service.getEventGraph(graph.event.id);
    expect(after.dishes.filter((dish) => dish.mealId === null)).toHaveLength(2);
    expect(after.dishes.find((dish) => dish.mealId === stew.id)).toBeDefined();
    expect(after.dishes.filter((dish) => dish.mealId === null).map((dish) => dish.formerMealId).sort()).toEqual(
      [soup.id, pie.id].sort()
    );
  });

  it("reconcile relinks an orphan whose former meal returns to the slot within 24 hours", async () => {
    const soup = await addMeal("Soup");
    const graph = await createEvent();
    const soupDish = graph.dishes[0];
    await db().meal.update({ where: { id: soup.id }, data: { date: day("2026-05-12") } });
    await db().$transaction((tx) => service.reconcileMealMembershipInTx(tx, [soup.id]));
    expect((await service.getEventGraph(graph.event.id)).dishes[0]).toMatchObject({ mealId: null, formerMealId: soup.id });

    nowMs = T0 + 23 * HOUR;
    await db().meal.update({ where: { id: soup.id }, data: { date: day("2026-05-10") } });
    const affected = await db().$transaction((tx) => service.reconcileMealMembershipInTx(tx, [soup.id]));

    expect(affected).toEqual([graph.event.id]);
    expect((await service.getEventGraph(graph.event.id)).dishes[0]).toMatchObject({
      id: soupDish.id,
      mealId: soup.id,
      formerMealId: null,
      orphanedAt: null,
    });
  });

  it("reconcile does not relink an orphan after 24 hours", async () => {
    const soup = await addMeal("Soup");
    const graph = await createEvent();
    await db().$transaction((tx) => service.orphanDishesForMealsInTx(tx, [soup.id]));

    nowMs = T0 + 24 * HOUR + 1;
    const affected = await db().$transaction((tx) => service.reconcileMealMembershipInTx(tx, [soup.id]));

    expect(affected).toEqual([]);
    const dish = await db().mealEventDish.findFirst({ where: { eventId: graph.event.id } });
    expect(dish).toMatchObject({ mealId: null, formerMealId: soup.id });
  });
});

describe("slot batch helpers", () => {
  it("moves an event with its slot and conflicts on an occupied target", async () => {
    await addMeal("Soup");
    const graph = await createEvent();
    const moved = await db().$transaction((tx) =>
      service.moveEventsForSlotBatchInTx(tx, { kind: "move", from: slot("2026-05-10"), to: slot("2026-05-12", "LUNCH") })
    );
    expect(moved).toEqual([graph.event.id]);
    expect(await db().mealEvent.findUniqueOrThrow({ where: { id: graph.event.id } })).toMatchObject({ date: day("2026-05-12"), mealType: "LUNCH" });

    const other = await addMeal("Other", { key: "2026-05-13" });
    await service.createEvent({ date: "2026-05-13", mealType: "dinner", name: "Second", mealIds: [other.id] });
    await expect(
      db().$transaction((tx) =>
        service.moveEventsForSlotBatchInTx(tx, { kind: "move", from: slot("2026-05-12", "LUNCH"), to: slot("2026-05-13") })
      )
    ).rejects.toThrow("That slot already has an event. Swap the slots instead.");
  });

  it("swaps events between two slots, and moves nothing when the source has no event", async () => {
    await addMeal("Soup");
    const first = await createEvent();
    const other = await addMeal("Other", { key: "2026-05-13" });
    const second = await service.createEvent({ date: "2026-05-13", mealType: "dinner", name: "Second", mealIds: [other.id] });

    const swapped = await db().$transaction((tx) =>
      service.moveEventsForSlotBatchInTx(tx, { kind: "swap", from: slot("2026-05-10"), to: slot("2026-05-13") })
    );
    expect(swapped.sort()).toEqual([first.event.id, second.event.id].sort());
    expect((await db().mealEvent.findUniqueOrThrow({ where: { id: first.event.id } })).date).toEqual(day("2026-05-13"));
    expect((await db().mealEvent.findUniqueOrThrow({ where: { id: second.event.id } })).date).toEqual(day("2026-05-10"));

    const none = await db().$transaction((tx) =>
      service.moveEventsForSlotBatchInTx(tx, { kind: "move", from: slot("2026-05-20"), to: slot("2026-05-21") })
    );
    expect(none).toEqual([]);
  });

  it("purgeAllEventsInTx clears every event table but keeps meals", async () => {
    await addMeal("Soup", { steps: ["Chop"] });
    const graph = await createEvent();
    const pie = await addMeal("Pie");
    const [pieDish] = await service.addDishes(graph.event.id, [pie.id]);
    await service.addArrow(graph.event.id, { sourceDishId: graph.dishes[0].id, targetDishId: pieDish.id });
    expect(await db().mealEventArrow.count()).toBe(1);
    await db().$transaction((tx) => service.purgeAllEventsInTx(tx));
    expect(await db().mealEvent.count()).toBe(0);
    expect(await db().mealEventDish.count()).toBe(0);
    expect(await db().mealEventItem.count()).toBe(0);
    expect(await db().mealEventArrow.count()).toBe(0);
    expect(await db().meal.count()).toBe(2);
  });
});

describe("recipe-linked meals", () => {
  it("falls back to recipe.instructions when creating an event, adding a dish, and resetting a checklist", async () => {
    const soupRecipe = await addRecipe("Soup", { steps: ["Dice onions", "Simmer broth"] });
    const pieRecipe = await addRecipe("Pie", { steps: ["Roll dough", "Bake crust"] });
    const soup = await addMeal("Soup", { recipeId: soupRecipe.id, steps: [] });
    const pie = await addMeal("Pie", { recipeId: pieRecipe.id, steps: [] });

    // Create event with only soup first
    const created = await createEvent([soup.id]);
    const soupDish = created.dishes.find((dish) => dish.mealId === soup.id)!;
    expect(created.items.filter((item) => item.dishId === soupDish.id).map((item) => item.text)).toEqual([
      "Dice onions",
      "Simmer broth",
    ]);

    // Add pie dish to event
    const [pieDish] = await service.addDishes(created.event.id, [pie.id]);
    const afterAdd = await service.getEventGraph(created.event.id);
    expect(afterAdd.items.filter((item) => item.dishId === pieDish.id).map((item) => item.text)).toEqual([
      "Roll dough",
      "Bake crust",
    ]);

    // Update recipe instructions and reset checklist on soup
    await db().recipe.update({
      where: { id: soupRecipe.id },
      data: { instructions: JSON.stringify(["Roast veggies", "Blend smooth"]) },
    });
    const resetItems = await service.resetDishChecklist(created.event.id, soupDish.id);
    expect(resetItems.map((item) => item.text)).toEqual(["Roast veggies", "Blend smooth"]);
  });

  it("prefers explicit meal.instructionsJson over recipe.instructions when non-empty", async () => {
    const recipe = await addRecipe("Soup", { steps: ["Recipe step 1", "Recipe step 2"] });
    const meal = await addMeal("Soup", { recipeId: recipe.id, steps: ["Meal override step"] });

    const created = await createEvent([meal.id]);
    const dishId = created.dishes[0].id;
    expect(created.items.map((item) => item.text)).toEqual(["Meal override step"]);

    await service.updateItem(created.event.id, created.items[0].id, { text: "Edited locally" });
    const resetItems = await service.resetDishChecklist(created.event.id, dishId);
    expect(resetItems.map((item) => item.text)).toEqual(["Meal override step"]);
  });

  it("populates recipeId, description, prepTime, cookTime, and servings fallback from the linked recipe", async () => {
    const recipe = await addRecipe("Roast Chicken", {
      description: "Herb-roasted chicken",
      servings: 6,
      prepTime: 20,
      cookTime: 75,
    });
    const fallbackMeal = await addMeal("Fallback Chicken", {
      recipeId: recipe.id,
      servings: 2,
    });
    const overrideMeal = await addMeal("Override Chicken", {
      recipeId: recipe.id,
      description: "Custom description",
      servings: 2,
      servingsOverride: 8,
      prepTime: 10,
      cookTime: 60,
    });

    const created = await createEvent([fallbackMeal.id, overrideMeal.id]);
    const graph = await service.getEventGraph(created.event.id);

    const fallbackDish = graph.dishes.find((dish) => dish.mealId === fallbackMeal.id)!;
    expect(fallbackDish).toMatchObject({
      recipeId: recipe.id,
      description: "Herb-roasted chicken",
      servings: 6,
      prepTime: 20,
      cookTime: 75,
    });

    const overrideDish = graph.dishes.find((dish) => dish.mealId === overrideMeal.id)!;
    expect(overrideDish).toMatchObject({
      recipeId: recipe.id,
      description: "Custom description",
      servings: 8,
      prepTime: 10,
      cookTime: 60,
    });
  });

  it("falls back to recipe.description when meal.description is empty or whitespace and clears dangling recipeId", async () => {
    const recipe = await addRecipe("Braised Short Ribs", {
      description: "Rich wine-braised ribs",
    });
    const emptyDescMeal = await addMeal("Short Ribs", {
      recipeId: recipe.id,
      description: "",
    });
    const blankDescMeal = await addMeal("Blank Ribs", {
      recipeId: recipe.id,
      description: "   ",
    });
    const danglingMeal = await addMeal("Orphan Recipe Meal", {
      recipeId: "missing-recipe-id",
      description: "Kept meal description",
    });

    const created = await createEvent([emptyDescMeal.id, blankDescMeal.id, danglingMeal.id]);
    const graph = await service.getEventGraph(created.event.id);

    expect(graph.dishes.find((dish) => dish.mealId === emptyDescMeal.id)).toMatchObject({
      recipeId: recipe.id,
      description: "Rich wine-braised ribs",
    });
    expect(graph.dishes.find((dish) => dish.mealId === blankDescMeal.id)).toMatchObject({
      recipeId: recipe.id,
      description: "Rich wine-braised ribs",
    });
    expect(graph.dishes.find((dish) => dish.mealId === danglingMeal.id)).toMatchObject({
      recipeId: null,
      description: "Kept meal description",
    });
  });
});
