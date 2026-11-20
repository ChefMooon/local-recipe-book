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
import { MealEventService } from "./meal-event-service";
import { MealTypeService } from "./meal-type-service";

const path = resolve("tmp", `meal-type-meal-event-${randomUUID()}.db`);
const eventService = new MealEventService();
const service = new MealTypeService();
const db = () => holder.client;
const day = (key: string) => new Date(`${key}T12:00:00.000Z`);

async function addMeal(name: string, mealType: string, key = "2026-05-10") {
  return db().meal.create({
    data: { name, date: day(key), mealType, mealTypeDefinitionId: "def-1", instructionsJson: "[]" },
  });
}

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
  await db().$executeRawUnsafe(`
    CREATE TABLE "MealTypeProfile" (
      "id" TEXT NOT NULL PRIMARY KEY, "name" TEXT NOT NULL, "color" TEXT NOT NULL DEFAULT '#3B5E45',
      "description" TEXT, "isDefault" INTEGER NOT NULL DEFAULT 0, "priority" INTEGER NOT NULL DEFAULT 0,
      "startDate" DATETIME, "endDate" DATETIME,
      "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);
  await db().$executeRawUnsafe(`
    CREATE TABLE "MealTypeDefinition" (
      "id" TEXT NOT NULL PRIMARY KEY, "profileId" TEXT NOT NULL, "name" TEXT NOT NULL,
      "slug" TEXT NOT NULL, "color" TEXT NOT NULL, "enabled" INTEGER NOT NULL DEFAULT 1,
      "sortOrder" INTEGER NOT NULL DEFAULT 0, "cutoffTime" TEXT,
      "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);
  for (const sql of MEAL_EVENT_SCHEMA_STATEMENTS) await db().$executeRawUnsafe(sql);
});

beforeEach(async () => {
  emitCommittedChange.mockClear();
  for (const table of ["MealEventDish", "MealEvent", "Meal", "MealTypeDefinition", "MealTypeProfile"]) {
    await db().$executeRawUnsafe(`DELETE FROM "${table}"`);
  }
  await db().mealTypeProfile.create({ data: { id: "profile-1", name: "Default" } });
  await db().mealTypeDefinition.create({
    data: { id: "def-1", profileId: "profile-1", name: "Dinner", slug: "DINNER", color: "#112233", sortOrder: 0 },
  });
});

afterAll(async () => {
  await db().$disconnect();
  await unlink(path).catch(() => undefined);
});

describe("renaming a meal type with meal events", () => {
  it("moves the event with its meals and publishes the change", async () => {
    const meal = await addMeal("Roast", "DINNER");
    const lunch = await db().meal.create({
      data: { name: "Soup", date: day("2026-05-10"), mealType: "LUNCH", instructionsJson: "[]" },
    });
    const event = await eventService.createEvent({ date: "2026-05-10", mealType: "dinner", name: "Feast", mealIds: [meal.id] });
    const other = await eventService.createEvent({ date: "2026-05-10", mealType: "lunch", name: "Lunch", mealIds: [lunch.id] });

    emitCommittedChange.mockClear();
    await service.updateDefinition("profile-1", "def-1", { name: "Supper" });

    expect((await db().meal.findUniqueOrThrow({ where: { id: meal.id } })).mealType).toBe("SUPPER");
    expect((await db().mealEvent.findUniqueOrThrow({ where: { id: event.event.id } })).mealType).toBe("SUPPER");
    expect((await db().mealEvent.findUniqueOrThrow({ where: { id: other.event.id } })).mealType).toBe("LUNCH");
    const dish = await db().mealEventDish.findFirstOrThrow({ where: { eventId: event.event.id } });
    expect(dish.mealId).toBe(meal.id);
    expect(emitCommittedChange).toHaveBeenCalledWith(
      expect.objectContaining({ entity: "mealEvent", id: event.event.id })
    );
    expect(emitCommittedChange).not.toHaveBeenCalledWith(expect.objectContaining({ id: other.event.id }));
  });

  it("rejects a collision and changes nothing", async () => {
    const meal = await addMeal("Roast", "DINNER");
    const clash = await db().meal.create({
      data: { name: "Late", date: day("2026-05-10"), mealType: "SUPPER", instructionsJson: "[]" },
    });
    const event = await eventService.createEvent({ date: "2026-05-10", mealType: "dinner", name: "Feast", mealIds: [meal.id] });
    await eventService.createEvent({ date: "2026-05-10", mealType: "supper", name: "Other", mealIds: [clash.id] });

    emitCommittedChange.mockClear();
    await expect(service.updateDefinition("profile-1", "def-1", { name: "Supper" })).rejects.toMatchObject({
      name: "MealEventConflictError",
    });

    expect((await db().meal.findUniqueOrThrow({ where: { id: meal.id } })).mealType).toBe("DINNER");
    expect((await db().mealEvent.findUniqueOrThrow({ where: { id: event.event.id } })).mealType).toBe("DINNER");
    expect((await db().mealTypeDefinition.findUniqueOrThrow({ where: { id: "def-1" } })).slug).toBe("DINNER");
    expect(emitCommittedChange).not.toHaveBeenCalled();
  });

  it("leaves events alone when the slug does not change", async () => {
    const meal = await addMeal("Roast", "DINNER");
    const event = await eventService.createEvent({ date: "2026-05-10", mealType: "dinner", name: "Feast", mealIds: [meal.id] });

    emitCommittedChange.mockClear();
    await service.updateDefinition("profile-1", "def-1", { color: "#445566" });

    expect((await db().mealEvent.findUniqueOrThrow({ where: { id: event.event.id } })).mealType).toBe("DINNER");
    expect(emitCommittedChange).not.toHaveBeenCalled();
  });

  it("orphans dishes of another definition's meals that share the old slug", async () => {
    await db().mealTypeDefinition.create({
      data: { id: "def-2", profileId: "profile-1", name: "Dinner Two", slug: "DINNER_2", color: "#112233", sortOrder: 1 },
    });
    const mine = await addMeal("Roast", "DINNER");
    // A meal of another definition that happens to share the old slug.
    const foreign = await db().meal.create({
      data: { name: "Stew", date: day("2026-05-10"), mealType: "DINNER", mealTypeDefinitionId: "def-2", instructionsJson: "[]" },
    });
    const event = await eventService.createEvent({
      date: "2026-05-10", mealType: "dinner", name: "Feast", mealIds: [mine.id, foreign.id],
    });

    await service.updateDefinition("profile-1", "def-1", { name: "Supper" });

    const moved = await db().mealEvent.findUniqueOrThrow({ where: { id: event.event.id } });
    expect(moved.mealType).toBe("SUPPER");
    const dishes = await db().mealEventDish.findMany({ where: { eventId: event.event.id } });
    expect(dishes).toHaveLength(2);
    expect(dishes.find((dish) => dish.mealId === mine.id)).toBeTruthy();
    const orphan = dishes.find((dish) => dish.mealId === null);
    expect(orphan?.formerMealId).toBe(foreign.id);
    expect(orphan?.orphanedAt).toBeTruthy();
    // No dish stays linked to a meal outside the event's slot.
    for (const dish of dishes.filter((entry) => entry.mealId)) {
      const meal = await db().meal.findUniqueOrThrow({ where: { id: dish.mealId! } });
      expect(meal.mealType).toBe(moved.mealType);
    }
  });
});

describe("legacy meal backfill with meal events", () => {
  async function setup() {
    await db().mealTypeProfile.update({ where: { id: "profile-1" }, data: { isDefault: true } });
    await db().mealTypeDefinition.create({
      data: { id: "def-tea", profileId: "profile-1", name: "Tea", slug: "TEATIME", color: "#112233", sortOrder: 5 },
    });
  }
  const legacy = (name: string) =>
    db().meal.create({
      data: { name, date: day("2026-05-10"), mealType: "TEA", mealTypeDefinitionId: null, instructionsJson: "[]" },
    });

  it("moves the slot's event once and keeps every dish linked", async () => {
    await setup();
    const meals = [await legacy("A"), await legacy("B"), await legacy("C")];
    const event = await eventService.createEvent({
      date: "2026-05-10", mealType: "tea", name: "Tea party", mealIds: meals.map((meal) => meal.id),
    });

    await service.migrateExistingMeals();

    expect((await db().mealEvent.findUniqueOrThrow({ where: { id: event.event.id } })).mealType).toBe("TEATIME");
    const dishes = await db().mealEventDish.findMany({ where: { eventId: event.event.id } });
    expect(dishes).toHaveLength(3);
    expect(dishes.every((dish) => dish.mealId && !dish.orphanedAt)).toBe(true);
    for (const meal of meals) {
      expect((await db().meal.findUniqueOrThrow({ where: { id: meal.id } })).mealType).toBe("TEATIME");
    }
  });

  it("skips a conflicting slot group entirely", async () => {
    await setup();
    const meals = [await legacy("A"), await legacy("B")];
    const clash = await db().meal.create({
      data: { name: "Other", date: day("2026-05-10"), mealType: "TEATIME", mealTypeDefinitionId: "def-tea", instructionsJson: "[]" },
    });
    const event = await eventService.createEvent({
      date: "2026-05-10", mealType: "tea", name: "Tea party", mealIds: meals.map((meal) => meal.id),
    });
    await eventService.createEvent({ date: "2026-05-10", mealType: "teatime", name: "Taken", mealIds: [clash.id] });

    await service.migrateExistingMeals();

    expect((await db().mealEvent.findUniqueOrThrow({ where: { id: event.event.id } })).mealType).toBe("TEA");
    for (const meal of meals) {
      const row = await db().meal.findUniqueOrThrow({ where: { id: meal.id } });
      expect(row.mealType).toBe("TEA");
      expect(row.mealTypeDefinitionId).toBeNull();
    }
    const dishes = await db().mealEventDish.findMany({ where: { eventId: event.event.id } });
    expect(dishes.every((dish) => dish.mealId && !dish.orphanedAt)).toBe(true);
  });
});
