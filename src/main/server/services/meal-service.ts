import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { bootstrapDatabase } from "../lib/bootstrap";
import { classifyCuisine } from "../lib/cuisine-classifier";
import { addDays, formatDayKey, startOfDay, startOfWeek } from "../lib/date";
import {
  deleteMealPhotoFile,
  readMealPhotoFile,
  saveMealPhotoDataUrl,
} from "../lib/meal-photo-storage";
import { prisma } from "../lib/prisma";
import {
  emitCommittedChange,
  publishCommittedChange,
  reserveCommittedChange,
  reserveMealEventUpdates,
  type ChangeEvent,
} from "./change-event-bus";
import { getMealEventService, type MealEventService } from "./meal-event-service";
import { MealTypeService } from "./meal-type-service";
import { normalizeMealDateInput, normalizeMealType } from "../lib/meal-slot";
import { getCuisineLabel } from "@shared/api/constants";
import type {
  MealIngredient,
  MealPayload,
  RecipeMadeHistoryPayload,
  MealSubTypeDefinitionPayload,
  MealTypeDefinitionPayload,
} from "@shared/types";

type LinkedRecipeRow = {
  id: string;
  title: string;
  description: string | null;
  servings: number;
  prepTime: number | null;
  cookTime: number | null;
  cuisine: string | null;
  instructions: string;
  cookNotes: string | null;
  ingredients: Array<{
    name: string;
    quantity: number | null;
    unit: string | null;
    group: string | null;
    notes: string | null;
    order: number;
  }>;
};

type MealIngredientInput = MealIngredient | string;

/** Event dish a deleted meal belonged to; lets clients relink it when the delete is undone. */
type MealEventDishRef = { mealId: string; dishId: string; eventId: string; eventName: string };

type SlotGroupRow = {
  date: Date;
  mealType: string;
  dishCount: number;
};

type PrismaClientLike = Omit<
  typeof prisma,
  "$connect" | "$disconnect" | "$on" | "$transaction" | "$use" | "$extends"
>;

function toMealIngredient(
  ingredient: MealIngredientInput,
  order: number
): MealIngredient {
  if (typeof ingredient === "string") {
    return {
      name: ingredient.trim(),
      quantity: null,
      unit: null,
      group: null,
      notes: null,
      order,
    };
  }

  return {
    name: ingredient.name.trim(),
    quantity: ingredient.quantity ?? null,
    unit: ingredient.unit ?? null,
    group: ingredient.group ?? null,
    notes: ingredient.notes ?? null,
    order: ingredient.order ?? order,
  };
}

function parseMealIngredients(value: string): MealIngredient[] {
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) {
      return [];
    }

    return parsed
      .map((entry, index) => toMealIngredient(entry as MealIngredientInput, index))
      .filter((entry) => entry.name.length > 0)
      .sort((left, right) => left.order - right.order);
  } catch {
    return [];
  }
}

function stringifyMealIngredients(ingredients: MealIngredientInput[] | undefined) {
  return JSON.stringify(
    (ingredients ?? [])
      .map((entry, index) => toMealIngredient(entry, index))
      .filter((entry) => entry.name.length > 0)
  );
}

function parseInstructions(value: string | undefined): string[] {
  try {
    const parsed = JSON.parse(value ?? "[]");
    return Array.isArray(parsed)
      ? parsed.filter((entry): entry is string => typeof entry === "string")
      : [];
  } catch {
    return [];
  }
}

function formatRecipeQuantity(quantity: number | null) {
  if (quantity === null) {
    return null;
  }

  return Number.isInteger(quantity) ? `${quantity}` : `${quantity}`;
}

function getISOWeek(date: Date): number {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7));
  const week1 = new Date(d.getFullYear(), 0, 4);
  return (
    1 +
    Math.round(
      ((d.getTime() - week1.getTime()) / 86400000 -
        3 +
        ((week1.getDay() + 6) % 7)) /
        7
    )
  );
}

function getMonthStarts(weeks: Array<Array<{ date: string }>>) {
  const seen = new Set<string>();
  const monthStarts: Record<string, number> = {};

  weeks.forEach((week, index) => {
    const month = new Date(week[0].date).toLocaleString("default", {
      month: "short",
    });

    if (!seen.has(month)) {
      seen.add(month);
      monthStarts[month] = index;
    }
  });

  return monthStarts;
}

const DEFAULT_MEAL_TYPE_CUTOFF = "23:59";
const CUTOFF_TIME_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

function getLocalDayKey(date: Date) {
  return `${date.getFullYear().toString().padStart(4, "0")}-${(date.getMonth() + 1)
    .toString()
    .padStart(2, "0")}-${date.getDate().toString().padStart(2, "0")}`;
}

function getCutoffMinutes(value: string | null | undefined) {
  const cutoff = value && CUTOFF_TIME_PATTERN.test(value) ? value : DEFAULT_MEAL_TYPE_CUTOFF;
  const [hours, minutes] = cutoff.split(":").map(Number);
  return hours * 60 + minutes;
}

function serializeMealTypeDefinition(definition: {
  id: string;
  profileId: string;
  name: string;
  slug: string;
  color: string;
  enabled: boolean;
  sortOrder: number;
  cutoffTime?: string | null;
  createdAt: Date;
  updatedAt: Date;
} | null | undefined): MealTypeDefinitionPayload | null {
  if (!definition) {
    return null;
  }

  return {
    id: definition.id,
    profileId: definition.profileId,
    name: definition.name,
    slug: definition.slug,
    color: definition.color,
    enabled: definition.enabled,
    sortOrder: definition.sortOrder,
    cutoffTime: definition.cutoffTime ?? "23:59",
    createdAt: definition.createdAt.toISOString(),
    updatedAt: definition.updatedAt.toISOString(),
  };
}

function serializeMealSubTypeDefinition(definition: {
  id: string;
  name: string;
  slug: string;
  color: string;
  enabled: boolean;
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
} | null | undefined): MealSubTypeDefinitionPayload | null {
  if (!definition) {
    return null;
  }

  return {
    id: definition.id,
    name: definition.name,
    slug: definition.slug,
    color: definition.color,
    enabled: definition.enabled,
    sortOrder: definition.sortOrder,
    createdAt: definition.createdAt.toISOString(),
    updatedAt: definition.updatedAt.toISOString(),
  };
}

function countStreak(counts: Map<string, number>, today: Date) {
  let streak = 0;
  let cursor = startOfDay(today);

  while (counts.get(formatDayKey(cursor))) {
    streak += 1;
    cursor = addDays(cursor, -1);
  }

  return streak;
}

function toWeekKey(date: Date) {
  const year = date.getFullYear();
  const weekNum = getISOWeek(date);
  return `${year}-W${String(weekNum).padStart(2, "0")}`;
}

function buildMealPhotoUrl(mealId: string, photoPath: string | null | undefined) {
  if (!photoPath) {
    return null;
  }

  return `/api/meals/${mealId}/photo`;
}

function serializeMeal(meal: {
  id: string;
  name: string;
  date: Date | null;
  mealType: string;
  sortOrder?: number;
  mealTypeDefinitionId?: string | null;
  mealTypeDefinition?: {
    id: string;
    profileId: string;
    name: string;
    slug: string;
    color: string;
    enabled: boolean;
    sortOrder: number;
    createdAt: Date;
    updatedAt: Date;
  } | null;
  mealSubTypeDefinitionId?: string | null;
  recurrenceRunId?: string | null;
  mealSubTypeDefinition?: {
    id: string;
    name: string;
    slug: string;
    color: string;
    enabled: boolean;
    sortOrder: number;
    createdAt: Date;
    updatedAt: Date;
  } | null;
  notes: string | null;
  ingredientsJson: string;
  description?: string | null;
  cuisine?: string | null;
  instructionsJson?: string;
  servings?: number;
  prepTime?: number | null;
  cookTime?: number | null;
  servingsOverride?: number | null;
  recipeId?: string | null;
  photoDataUrl?: string | null;
  photoPath?: string | null;
  photoMimeType?: string | null;
  photoFileName?: string | null;
  recipe?: LinkedRecipeRow | null;
}): MealPayload {
  const serializedDate = meal.date
    ? new Date(
        Date.UTC(
          meal.date.getUTCFullYear(),
          meal.date.getUTCMonth(),
          meal.date.getUTCDate(),
          12,
          0,
          0,
          0
        )
      ).toISOString()
    : null;

  const linkedRecipe = meal.recipe
    ? {
        id: meal.recipe.id,
        title: meal.recipe.title,
        description: meal.recipe.description,
        servings: meal.recipe.servings,
        prepTime: meal.recipe.prepTime,
        cookTime: meal.recipe.cookTime,
        cuisine: meal.recipe.cuisine,
        instructions: (() => {
          try {
            const parsed = JSON.parse(meal.recipe.instructions);
            return Array.isArray(parsed) ? (parsed as string[]) : [];
          } catch {
            return [];
          }
        })(),
        cookNotes: meal.recipe.cookNotes,
        ingredients: meal.recipe.ingredients
          .sort((a, b) => a.order - b.order)
          .map((ingredient) => ({
            name: ingredient.name,
            quantity: formatRecipeQuantity(ingredient.quantity),
            unit: ingredient.unit,
            group: ingredient.group,
            notes: ingredient.notes,
            order: ingredient.order,
          })),
      }
    : null;

  return {
    id: meal.id,
    name: meal.name,
    date: serializedDate,
    mealType: meal.mealType,
    sortOrder: meal.sortOrder ?? 0,
    mealTypeDefinitionId: meal.mealTypeDefinitionId ?? null,
    mealTypeDefinition: serializeMealTypeDefinition(meal.mealTypeDefinition),
    mealSubTypeDefinitionId: meal.mealSubTypeDefinitionId ?? null,
    recurrenceRunId: meal.recurrenceRunId ?? null,
    mealSubTypeDefinition: serializeMealSubTypeDefinition(meal.mealSubTypeDefinition),
    notes: meal.notes,
    ingredients: parseMealIngredients(meal.ingredientsJson),
    description: meal.description ?? null,
    cuisine: meal.cuisine ?? null,
    instructions: parseInstructions(meal.instructionsJson),
    servings: meal.servings ?? 2,
    prepTime: meal.prepTime ?? null,
    cookTime: meal.cookTime ?? null,
    servingsOverride: meal.servingsOverride ?? null,
    recipeId: meal.recipeId ?? null,
    photoUrl:
      buildMealPhotoUrl(meal.id, meal.photoPath) ??
      (meal.photoDataUrl ?? null),
    photoDataUrl: null,
    photoMimeType: meal.photoMimeType ?? null,
    photoFileName: meal.photoFileName ?? null,
    linkedRecipe,
  };
}

export class MealService {
  private mealTypeService = new MealTypeService();

  constructor(private readonly mealEventService: MealEventService = getMealEventService()) {}

  private mealInclude = {
    mealTypeDefinition: true,
    mealSubTypeDefinition: true,
    recipe: {
      include: {
        ingredients: { orderBy: { order: "asc" as const } },
      },
    },
  };

  private async groupBySlot(where?: Parameters<typeof prisma.meal.groupBy>[0]["where"]) {
    const groups = await prisma.meal.groupBy({
      by: ["date", "mealType"],
      where: {
        date: { not: null },
        ...(where ?? {}),
      },
      _count: { id: true },
      orderBy: [{ date: "asc" }, { mealType: "asc" }],
    });

    return groups
      .filter((group): group is typeof group & { date: Date } => group.date !== null)
      .map(
        (group) =>
          ({
            date: group.date,
            mealType: group.mealType,
            dishCount: group._count.id,
          }) satisfies SlotGroupRow
      );
  }

  private async resolveMealTypeInput(input: {
    mealType?: string;
    mealTypeDefinitionId?: string | null;
  }, db: Pick<PrismaClientLike, "mealTypeDefinition"> = prisma) {
    if (input.mealTypeDefinitionId === undefined) {
      return input.mealType === undefined
        ? {}
        : {
            mealType: normalizeMealType(input.mealType),
          };
    }

    if (input.mealTypeDefinitionId === null) {
      if (!input.mealType) {
        return {
          mealTypeDefinitionId: null,
        };
      }

      return {
        mealType: normalizeMealType(input.mealType),
        mealTypeDefinitionId: null,
      };
    }

    const definition = await db.mealTypeDefinition.findUnique({
      where: { id: input.mealTypeDefinitionId },
    });

    if (!definition) {
      throw new Error(`Meal type definition with id "${input.mealTypeDefinitionId}" not found.`);
    }

    return {
      mealType: definition.slug,
      mealTypeDefinitionId: definition.id,
    };
  }

  private async resolveCuisineInput(input: {
    cuisine?: string | null;
    recipeId?: string | null;
  }, db: Pick<PrismaClientLike, "recipe"> = prisma) {
    if (input.cuisine !== undefined) {
      return input.cuisine;
    }

    if (input.recipeId === undefined) {
      return undefined;
    }

    if (input.recipeId === null) {
      return null;
    }

    const recipe = await db.recipe.findUnique({
      where: { id: input.recipeId },
      select: { cuisine: true },
    });

    return recipe?.cuisine ?? null;
  }

  private async resolveMealSubTypeInput(input: {
    mealSubTypeDefinitionId?: string | null;
  }, db: Pick<PrismaClientLike, "mealSubTypeDefinition"> = prisma) {
    if (input.mealSubTypeDefinitionId === undefined) {
      return {};
    }

    if (input.mealSubTypeDefinitionId === null) {
      return { mealSubTypeDefinitionId: null };
    }

    const definition = await db.mealSubTypeDefinition.findUnique({
      where: { id: input.mealSubTypeDefinitionId },
    });

    if (!definition) {
      throw new Error(
        `Meal sub-type definition with id "${input.mealSubTypeDefinitionId}" not found.`
      );
    }

    return { mealSubTypeDefinitionId: definition.id };
  }

  private async getNextSortOrder(
    tx: PrismaClientLike,
    date: Date | null,
    mealType: string
  ) {
    if (!date) {
      return 10;
    }

    const current = await tx.meal.aggregate({
      where: { date, mealType },
      _max: { sortOrder: true },
    });

    return (current._max.sortOrder ?? 0) + 10;
  }

  private async syncRecipeLastMadeAt(tx: PrismaClientLike, recipeId: string) {
    const latestMeal = await tx.meal.aggregate({
      where: {
        recipeId,
        date: { not: null },
      },
      _max: { date: true },
    });

    await tx.recipe.update({
      where: { id: recipeId },
      data: { lastMadeAt: latestMeal._max.date ?? null },
    });
  }

  private async resolvePhotoCreateInput(input: {
    mealId: string;
    photoDataUrl?: string | null;
    photoFileName?: string | null;
  }) {
    if (typeof input.photoDataUrl !== "string" || !input.photoDataUrl.trim()) {
      return {
        photoDataUrl: null as string | null,
        photoPath: null as string | null,
        photoMimeType: null as string | null,
        photoFileName: null as string | null,
      };
    }

    const savedPhoto = await saveMealPhotoDataUrl({
      mealId: input.mealId,
      photoDataUrl: input.photoDataUrl,
      photoFileName: input.photoFileName,
    });

    return {
      photoDataUrl: null as string | null,
      photoPath: savedPhoto.photoPath,
      photoMimeType: savedPhoto.photoMimeType,
      photoFileName: savedPhoto.photoFileName,
    };
  }

  async createMealBatchInTx(
    tx: Prisma.TransactionClient,
    input: { runId: string; meals: Array<Record<string, unknown>> }
  ) {
    const prepared = await Promise.all(input.meals.map(async (item) => {
      const date = normalizeMealDateInput(item.date as string | null | undefined);
      const db = tx as unknown as PrismaClientLike;
      const typeFields = await this.resolveMealTypeInput({
        mealType: item.mealType as string,
        mealTypeDefinitionId: item.mealTypeDefinitionId as string | null | undefined,
      }, db);
      const subtype = await this.resolveMealSubTypeInput({
        mealSubTypeDefinitionId: item.mealSubTypeDefinitionId as string | null | undefined,
      }, db);
      const recipeId = item.recipeId as string | null | undefined;
      const cuisine = await this.resolveCuisineInput({ cuisine: item.cuisine as string | null | undefined, recipeId }, db);
      const mealType = typeFields.mealType ?? normalizeMealType(item.mealType as string);
      return { item, id: randomUUID(), date: date ?? null, typeFields, subtype, recipeId, cuisine, mealType };
    }));
    const sortOrders = new Map<string, number>();
    const rows: Prisma.MealCreateManyInput[] = [];
    for (const { item, id, date, typeFields, subtype, recipeId, cuisine, mealType } of prepared) {
      const slot = `${date?.toISOString() ?? "unscheduled"}:${mealType}`;
      const next = sortOrders.get(slot);
      const sortOrder = typeof item.sortOrder === "number" ? item.sortOrder : next ?? await this.getNextSortOrder(tx as unknown as PrismaClientLike, date, mealType);
      sortOrders.set(slot, Math.max(next ?? sortOrder, sortOrder) + 10);
      rows.push({
        id, name: item.name as string, date, mealType, sortOrder,
        ...typeFields, ...subtype, recurrenceRunId: input.runId,
        notes: (item.notes as string | null | undefined) ?? null,
        ingredientsJson: stringifyMealIngredients(item.ingredients as MealIngredientInput[] | undefined),
        description: (item.description as string | null | undefined) ?? null,
        cuisine: cuisine ?? null, instructionsJson: JSON.stringify(item.instructions ?? []),
        servings: (item.servings as number | undefined) ?? 2,
        prepTime: (item.prepTime as number | null | undefined) ?? null,
        cookTime: (item.cookTime as number | null | undefined) ?? null,
        servingsOverride: (item.servingsOverride as number | null | undefined) ?? null,
        photoDataUrl: null, photoPath: null, photoMimeType: null, photoFileName: null,
        ...(recipeId !== undefined ? { recipeId } : {}),
      });
    }
    await tx.meal.createMany({ data: rows });
    const inserted = await tx.meal.findMany({ where: { id: { in: rows.map((row) => row.id as string) } }, include: this.mealInclude });
    const byId = new Map(inserted.map((row) => [row.id, row]));
    const meals = rows.map((row) => byId.get(row.id as string)).filter((row): row is NonNullable<typeof row> => !!row);
    for (const recipeId of new Set(meals.map((meal) => meal.recipeId).filter((id): id is string => !!id))) {
      await this.syncRecipeLastMadeAt(tx as unknown as PrismaClientLike, recipeId);
    }
    return meals;
  }

  async createMealBatch(input: { runId?: string; meals: Array<Record<string, unknown>>; tagMealId?: string }) {
    await bootstrapDatabase();
    const runId = input.runId ?? randomUUID();
    const result = await prisma.$transaction(async (tx) => {
      let taggedMeal = null;
      let sourceTagChanged = false;
      if (input.tagMealId) {
        const source = await tx.meal.findUnique({ where: { id: input.tagMealId } });
        if (!source) throw new Error(`Meal with id "${input.tagMealId}" not found.`);
        if (!source.recurrenceRunId) {
          taggedMeal = await tx.meal.update({ where: { id: input.tagMealId }, data: { recurrenceRunId: runId }, include: this.mealInclude });
          sourceTagChanged = true;
        } else {
          taggedMeal = await tx.meal.findUnique({ where: { id: input.tagMealId }, include: this.mealInclude });
        }
      }
      const actualRunId = taggedMeal?.recurrenceRunId ?? runId;
      const created = await this.createMealBatchInTx(tx, { runId: actualRunId, meals: input.meals });
      const change = await reserveCommittedChange(tx, "meal", "bulk", actualRunId);
      return { actualRunId, created, taggedMeal, sourceTagChanged, change };
    });
    emitCommittedChange(result.change);
    return { runId: result.actualRunId, meals: result.created.map(serializeMeal), taggedMeal: result.taggedMeal ? serializeMeal(result.taggedMeal) : null, sourceTagChanged: result.sourceTagChanged };
  }

  /**
   * `eventIds`, when given, receives the ids of meal events whose dishes were orphaned;
   * `eventDishes` receives the dish references so clients can relink them on undo.
   */
  async deleteMealsInTx(tx: Prisma.TransactionClient, ids: string[], untagMealId?: string, eventIds?: string[], eventDishes?: MealEventDishRef[]) {
    const meals = await tx.meal.findMany({ where: { id: { in: ids } }, select: { id: true, recipeId: true, photoPath: true } });
    if (eventDishes) {
      const dishes = await tx.mealEventDish.findMany({ where: { mealId: { in: meals.map((meal) => meal.id) } } });
      const events = dishes.length
        ? await tx.mealEvent.findMany({ where: { id: { in: [...new Set(dishes.map((dish) => dish.eventId))] } }, select: { id: true, name: true } })
        : [];
      const nameById = new Map(events.map((event) => [event.id, event.name]));
      for (const dish of dishes) {
        if (dish.mealId) eventDishes.push({ mealId: dish.mealId, dishId: dish.id, eventId: dish.eventId, eventName: nameById.get(dish.eventId) ?? "" });
      }
    }
    const orphaned = await this.mealEventService.orphanDishesForMealsInTx(tx, meals.map((meal) => meal.id));
    eventIds?.push(...orphaned);
    await tx.meal.deleteMany({ where: { id: { in: ids } } });
    if (untagMealId) await tx.meal.update({ where: { id: untagMealId }, data: { recurrenceRunId: null } });
    for (const recipeId of new Set(meals.map((meal) => meal.recipeId).filter((id): id is string => !!id))) await this.syncRecipeLastMadeAt(tx as unknown as PrismaClientLike, recipeId);
    return meals;
  }

  async deleteMealBatch(input: { ids: string[]; untagMealId?: string }) {
    await bootstrapDatabase();
    const result = await prisma.$transaction(async (tx) => {
      const eventIds: string[] = [];
      const eventDishes: MealEventDishRef[] = [];
      const deleted = await this.deleteMealsInTx(tx, input.ids, input.untagMealId, eventIds, eventDishes);
      const change = await reserveCommittedChange(tx, "meal", "bulk");
      const eventChanges = await reserveMealEventUpdates(tx, eventIds);
      return { deleted, change, eventChanges, eventDishes };
    });
    emitCommittedChange(result.change);
    result.eventChanges.forEach(emitCommittedChange);
    for (const meal of result.deleted) await deleteMealPhotoFile(meal.photoPath);
    return { ids: result.deleted.map((meal) => meal.id), deleted: result.deleted.length, eventDishes: result.eventDishes };
  }

  private runScopeWhere(runId: string, anchor: { id: string; date: Date | null }, scope: "all" | "following" | "after") {
    if (scope === "all") return { recurrenceRunId: runId };
    if (!anchor.date) throw new Error("Anchor meal must have a date for this scope.");
    if (scope === "after") return { recurrenceRunId: runId, date: { gt: anchor.date } };
    return { recurrenceRunId: runId, OR: [{ id: anchor.id }, { date: { gt: anchor.date } }] };
  }

  async getRunScopeCounts(runId: string, mealId: string) {
    await bootstrapDatabase();
    const anchor = await prisma.meal.findUnique({ where: { id: mealId } });
    if (!anchor) throw Object.assign(new Error("Meal not found."), { status: 404 });
    if (anchor.recurrenceRunId !== runId) throw new Error("Meal must belong to this run.");
    const all = await prisma.meal.count({ where: { recurrenceRunId: runId } });
    const after = anchor.date ? await prisma.meal.count({ where: { recurrenceRunId: runId, date: { gt: anchor.date } } }) : 0;
    return { all, after, following: anchor.date ? after + 1 : 1 };
  }

  async removeRunMeals(runId: string, mealId: string, scope: "all" | "following" | "after") {
    await bootstrapDatabase();
    const result = await prisma.$transaction(async (tx) => {
      const anchor = await tx.meal.findUnique({ where: { id: mealId } });
      if (!anchor) throw Object.assign(new Error("Meal not found."), { status: 404 });
      if (anchor.recurrenceRunId !== runId) throw new Error("Anchor meal must belong to this run.");
      if (scope === "after" && !anchor.date) throw new Error("Anchor meal must belong to this run and have a date.");
      const snapshots = await tx.meal.findMany({ where: this.runScopeWhere(runId, anchor, scope), include: this.mealInclude, orderBy: { date: "asc" } });
      const eventIds: string[] = [];
      const eventDishes: MealEventDishRef[] = [];
      const deleted = await this.deleteMealsInTx(tx, snapshots.map((meal) => meal.id), undefined, eventIds, eventDishes);
      const change = await reserveCommittedChange(tx, "meal", "bulk", runId);
      const eventChanges = await reserveMealEventUpdates(tx, eventIds);
      return { deleted, snapshots, change, eventChanges, eventDishes };
    });
    emitCommittedChange(result.change);
    result.eventChanges.forEach(emitCommittedChange);
    for (const meal of result.deleted) await deleteMealPhotoFile(meal.photoPath);
    return { meals: result.snapshots.map(serializeMeal), ids: result.deleted.map((meal) => meal.id), deleted: result.deleted.length, eventDishes: result.eventDishes };
  }

  async removeRunMealsAfter(runId: string, mealId: string) {
    return this.removeRunMeals(runId, mealId, "after");
  }

  private async resolvePhotoUpdateInput(meal: {
    id: string;
    photoPath: string | null;
    photoDataUrl: string | null;
  }, input: {
    photoDataUrl?: string | null;
    photoFileName?: string | null;
  }) {
    if (input.photoDataUrl === undefined) {
      return {};
    }

    if (input.photoDataUrl === null) {
      await deleteMealPhotoFile(meal.photoPath);
      return {
        photoDataUrl: null,
        photoPath: null,
        photoMimeType: null,
        photoFileName: null,
      };
    }

    const savedPhoto = await saveMealPhotoDataUrl({
      mealId: meal.id,
      photoDataUrl: input.photoDataUrl,
      photoFileName: input.photoFileName,
    });

    await deleteMealPhotoFile(meal.photoPath);

    return {
      photoDataUrl: null,
      photoPath: savedPhoto.photoPath,
      photoMimeType: savedPhoto.photoMimeType,
      photoFileName: savedPhoto.photoFileName,
    };
  }

  async reorderSlotMeals(slotDate: string, slotMealType: string, orderedIds: string[]) {
    await bootstrapDatabase();

    if (orderedIds.length === 0) {
      throw new Error("At least one meal is required to reorder a slot.");
    }

    const normalizedDate = normalizeMealDateInput(slotDate);
    if (!normalizedDate) {
      throw new Error("Reordering requires a scheduled meal date.");
    }

    const normalizedMealType = normalizeMealType(slotMealType);

    const updatedMeals = await prisma.$transaction(async (tx) => {
      const slotMeals = await tx.meal.findMany({
        where: {
          date: normalizedDate,
          mealType: normalizedMealType,
        },
        orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
        include: this.mealInclude,
      });

      if (slotMeals.length !== orderedIds.length) {
        throw new Error("Reorder payload must include every meal in the slot exactly once.");
      }

      const slotIds = new Set(slotMeals.map((meal) => meal.id));
      const orderedIdSet = new Set(orderedIds);

      if (orderedIdSet.size !== orderedIds.length) {
        throw new Error("Reorder payload contains duplicate meal ids.");
      }

      for (const id of orderedIds) {
        if (!slotIds.has(id)) {
          throw new Error("Reorder payload contains a meal outside the target slot.");
        }
      }

      for (let index = 0; index < orderedIds.length; index += 1) {
        await tx.meal.update({
          where: { id: orderedIds[index] },
          data: { sortOrder: (index + 1) * 10 },
        });
      }

      const updatedMeals = await tx.meal.findMany({
        where: {
          date: normalizedDate,
          mealType: normalizedMealType,
        },
        orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
        include: this.mealInclude,
      });

      return {
        meals: updatedMeals.map(serializeMeal),
        change: await reserveCommittedChange(tx, "meal", "bulk"),
      };
    });

    emitCommittedChange(updatedMeals.change);
    return updatedMeals.meals;
  }

  async listUnscheduledMeals() {
    await bootstrapDatabase();

    const meals = await prisma.meal.findMany({
      where: { date: null },
      orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
      include: this.mealInclude,
    });

    return meals.map(serializeMeal);
  }

  async reorderUnscheduledMeals(orderedIds: string[]) {
    await bootstrapDatabase();

    if (orderedIds.length === 0) {
      throw new Error("At least one meal is required to reorder the meal bank.");
    }

    const updatedMeals = await prisma.$transaction(async (tx) => {
      const bankMeals = await tx.meal.findMany({
        where: { date: null },
        orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
        include: this.mealInclude,
      });

      if (bankMeals.length !== orderedIds.length) {
        throw new Error("Reorder payload must include every meal in the meal bank exactly once.");
      }

      const bankIds = new Set(bankMeals.map((meal) => meal.id));
      const orderedIdSet = new Set(orderedIds);

      if (orderedIdSet.size !== orderedIds.length) {
        throw new Error("Reorder payload contains duplicate meal ids.");
      }

      for (const id of orderedIds) {
        if (!bankIds.has(id)) {
          throw new Error("Reorder payload contains a meal outside the meal bank.");
        }
      }

      for (let index = 0; index < orderedIds.length; index += 1) {
        await tx.meal.update({
          where: { id: orderedIds[index] },
          data: { sortOrder: (index + 1) * 10 },
        });
      }

      const updatedMeals = await tx.meal.findMany({
        where: { date: null },
        orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
        include: this.mealInclude,
      });

      return {
        meals: updatedMeals.map(serializeMeal),
        change: await reserveCommittedChange(tx, "meal", "bulk"),
      };
    });

    emitCommittedChange(updatedMeals.change);
    return updatedMeals.meals;
  }

  async applySlotBatchAction(input: {
    action: "move" | "swap";
    sourceDate: string;
    sourceMealType: string;
    sourceMealTypeDefinitionId?: string | null;
    targetDate: string;
    targetMealType: string;
    targetMealTypeDefinitionId?: string | null;
  }) {
    await bootstrapDatabase();

    const sourceDate = normalizeMealDateInput(input.sourceDate);
    const targetDate = normalizeMealDateInput(input.targetDate);

    if (!sourceDate || !targetDate) {
      throw new Error("Slot batch actions require valid source and target dates.");
    }

    const sourceMealType = normalizeMealType(input.sourceMealType);
    const targetMealType = normalizeMealType(input.targetMealType);

    const sameSlot =
      sourceMealType === targetMealType &&
      sourceDate.getTime() === targetDate.getTime();

    if (sameSlot) {
      return {
        action: input.action,
        sourceMeals: [] as MealPayload[],
        targetMeals: [] as MealPayload[],
        movedCount: 0,
        affectedBefore: [],
        affectedAfter: [],
      };
    }

    const result = await prisma.$transaction(async (tx) => {
      const sourceMeals = await tx.meal.findMany({
        where: {
          date: sourceDate,
          mealType: sourceMealType,
        },
        orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
        include: this.mealInclude,
      });

      if (sourceMeals.length === 0) {
        throw new Error("Source slot has no meals to move.");
      }

      const targetMeals = await tx.meal.findMany({
        where: {
          date: targetDate,
          mealType: targetMealType,
        },
        orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
        include: this.mealInclude,
      });

      const getAffectedState = (meal: (typeof sourceMeals)[number]) => ({
        mealId: meal.id,
        date: meal.date?.toISOString() ?? null,
        mealType: meal.mealType,
        mealTypeDefinitionId: meal.mealTypeDefinitionId ?? null,
        sortOrder: meal.sortOrder,
      });
      const affectedBefore = [...sourceMeals, ...targetMeals].map(getAffectedState);

      // Events travel with their slot; a move onto an occupied event slot throws before any meal changes.
      const movedEventIds = await this.mealEventService.moveEventsForSlotBatchInTx(tx, {
        kind: input.action,
        from: { date: sourceDate, mealType: sourceMealType },
        to: { date: targetDate, mealType: targetMealType },
      });

      if (input.action === "move") {
        for (let index = 0; index < sourceMeals.length; index += 1) {
          await tx.meal.update({
            where: { id: sourceMeals[index].id },
            data: {
              date: targetDate,
              mealType: targetMealType,
              mealTypeDefinitionId: input.targetMealTypeDefinitionId ?? null,
              sortOrder: (targetMeals.length + index + 1) * 10,
            },
          });
        }
      }

      if (input.action === "swap") {
        for (let index = 0; index < sourceMeals.length; index += 1) {
          await tx.meal.update({
            where: { id: sourceMeals[index].id },
            data: {
              date: targetDate,
              mealType: targetMealType,
              mealTypeDefinitionId: input.targetMealTypeDefinitionId ?? null,
              sortOrder: (index + 1) * 10,
            },
          });
        }

        for (let index = 0; index < targetMeals.length; index += 1) {
          await tx.meal.update({
            where: { id: targetMeals[index].id },
            data: {
              date: sourceDate,
              mealType: sourceMealType,
              mealTypeDefinitionId: input.sourceMealTypeDefinitionId ?? null,
              sortOrder: (index + 1) * 10,
            },
          });
        }
      }

      const nextSourceMeals = await tx.meal.findMany({
        where: {
          date: sourceDate,
          mealType: sourceMealType,
        },
        orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
        include: this.mealInclude,
      });

      const nextTargetMeals = await tx.meal.findMany({
        where: {
          date: targetDate,
          mealType: targetMealType,
        },
        orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
        include: this.mealInclude,
      });

      return {
        action: input.action,
        sourceMeals: nextSourceMeals.map(serializeMeal),
        targetMeals: nextTargetMeals.map(serializeMeal),
        movedCount: sourceMeals.length,
        affectedBefore,
        affectedAfter: [...nextSourceMeals, ...nextTargetMeals].map(getAffectedState),
        change: await reserveCommittedChange(tx, "meal", "bulk"),
        eventChanges: await reserveMealEventUpdates(tx, movedEventIds),
      };
    });

    const { change, eventChanges, ...actionResult } = result;
    emitCommittedChange(change);
    eventChanges.forEach(emitCommittedChange);
    return actionResult;
  }

  async getMeal(id: string) {
    await bootstrapDatabase();

    const meal = await prisma.meal.findUnique({
      where: { id },
      include: this.mealInclude,
    });
    return meal ? serializeMeal(meal) : null;
  }

  async getMealPhoto(id: string) {
    await bootstrapDatabase();

    const meal = await prisma.meal.findUnique({
      where: { id },
      select: {
        photoPath: true,
        photoMimeType: true,
      },
    });

    if (!meal?.photoPath) {
      return null;
    }

    const file = await readMealPhotoFile(meal.photoPath);

    return {
      data: file.data,
      contentType: meal.photoMimeType ?? "application/octet-stream",
      updatedAt: file.updatedAt,
    };
  }

  async listMealsInRange(from: string, to: string) {
    await bootstrapDatabase();

    const start = new Date(from);
    const end = new Date(to);

    const meals = await prisma.meal.findMany({
      where: {
        date: {
          gte: start,
          lte: end,
        },
      },
      orderBy: [{ date: "asc" }, { mealType: "asc" }, { sortOrder: "asc" }, { id: "asc" }],
      include: this.mealInclude,
    });

    return meals.map(serializeMeal);
  }

  async listUpcomingMeals(from: string, to: string) {
    await bootstrapDatabase();

    const start = new Date(from);
    const end = new Date(to);
    const now = new Date();
    const todayKey = getLocalDayKey(now);
    const currentMinutes = now.getHours() * 60 + now.getMinutes();
    const profileByDate = new Map<
      string,
      Awaited<ReturnType<MealTypeService["getActiveProfile"]>>
    >();

    const meals = await prisma.meal.findMany({
      where: {
        date: {
          gte: start,
          lte: end,
        },
      },
      orderBy: [{ date: "asc" }, { mealType: "asc" }, { sortOrder: "asc" }, { id: "asc" }],
      include: this.mealInclude,
    });

    const upcomingMeals = [];
    for (const meal of meals) {
      const serialized = serializeMeal(meal);
      if (!meal.date) {
        upcomingMeals.push(serialized);
        continue;
      }

      const dateKey = `${meal.date.getUTCFullYear().toString().padStart(4, "0")}-${(meal.date.getUTCMonth() + 1)
        .toString()
        .padStart(2, "0")}-${meal.date.getUTCDate().toString().padStart(2, "0")}`;
      let cutoffTime = meal.mealTypeDefinition?.cutoffTime;

      if (!meal.mealTypeDefinition) {
        let profile = profileByDate.get(dateKey);
        if (profile === undefined) {
          profile = await this.mealTypeService.getActiveProfile(dateKey);
          profileByDate.set(dateKey, profile);
        }

        const normalizedMealType = normalizeMealType(meal.mealType);
        cutoffTime = profile?.mealTypes.find(
          (definition) =>
            normalizeMealType(definition.slug) === normalizedMealType ||
            normalizeMealType(definition.name) === normalizedMealType
        )?.cutoffTime;
      }

      upcomingMeals.push({
        ...serialized,
        passedCutoff:
          dateKey === todayKey && currentMinutes > getCutoffMinutes(cutoffTime),
      });
    }

    const hasCurrentDayMealRemaining = upcomingMeals.some(
      (meal) => meal.date?.slice(0, 10) === todayKey && !meal.passedCutoff
    );

    return hasCurrentDayMealRemaining
      ? upcomingMeals
      : upcomingMeals.filter((meal) => meal.date?.slice(0, 10) !== todayKey);
  }

  //   Constraints: any new Meal column needs prisma/schema.prisma, the raw-SQL bootstrap in src/main/server/lib/schema.ts (and possibly rebuildMealTable); new fields must be optional or defaulted so MealArchiveRecordSchema (strict) can still import older .lrb archives; publish changes through publishCommittedChange (change-event-bus.ts).
  // FUTURE(meal-event): events are not exported by menu-export.ts or imported by MealArchiveRecordSchema.
  async createMeal(input: {
    id?: string;
    name: string;
    date?: string | null;
    mealType: string;
    sortOrder?: number;
    mealTypeDefinitionId?: string | null;
    mealSubTypeDefinitionId?: string | null;
    recurrenceRunId?: string | null;
    notes?: string | null;
    ingredients?: MealIngredientInput[];
    description?: string | null;
    cuisine?: string | null;
    instructions?: string[];
    servings?: number;
    prepTime?: number | null;
    cookTime?: number | null;
    servingsOverride?: number | null;
    recipeId?: string | null;
    photoDataUrl?: string | null;
    photoFileName?: string | null;
  }) {
    await bootstrapDatabase();

    const mealId = input.id ?? randomUUID();
    const photoInput = await this.resolvePhotoCreateInput({
      mealId,
      photoDataUrl: input.photoDataUrl,
      photoFileName: input.photoFileName,
    });

    const normalizedDate = normalizeMealDateInput(input.date);
    const mealTypeFields = await this.resolveMealTypeInput({
      mealType: input.mealType,
      mealTypeDefinitionId: input.mealTypeDefinitionId,
    });
    const mealSubTypeFields = await this.resolveMealSubTypeInput({
      mealSubTypeDefinitionId: input.mealSubTypeDefinitionId,
    });
    const cuisine = await this.resolveCuisineInput({
      cuisine: input.cuisine,
      recipeId: input.recipeId,
    });

    const mealType = mealTypeFields.mealType ?? normalizeMealType(input.mealType);

    const meal = await prisma.$transaction(async (tx) => {
      const sortOrder =
        input.sortOrder ??
        (await this.getNextSortOrder(tx, normalizedDate === undefined ? null : normalizedDate, mealType));

      const data: Prisma.MealUncheckedCreateInput = {
          id: mealId,
          name: input.name,
          ...(normalizedDate === undefined ? {} : { date: normalizedDate }),
          ...mealTypeFields,
          ...mealSubTypeFields,
          ...(input.recurrenceRunId !== undefined
            ? { recurrenceRunId: input.recurrenceRunId }
            : {}),
          mealType,
          sortOrder,
          notes: input.notes ?? null,
          ingredientsJson: stringifyMealIngredients(input.ingredients),
          description: input.description ?? null,
          cuisine: cuisine ?? null,
          instructionsJson: JSON.stringify(input.instructions ?? []),
          servings: input.servings ?? 2,
          prepTime: input.prepTime ?? null,
          cookTime: input.cookTime ?? null,
          servingsOverride: input.servingsOverride ?? null,
          ...photoInput,
          ...(input.recipeId !== undefined ? { recipeId: input.recipeId } : {}),
      };
      const created = await tx.meal.create({
        data,
        include: this.mealInclude,
      });

      if (created.recipeId) {
        await this.syncRecipeLastMadeAt(tx, created.recipeId);
      }

      return created;
    });

    await publishCommittedChange("meal", "create", meal.id);
    return serializeMeal(meal);
  }

  async updateMeal(
    id: string,
    input: {
      name?: string;
      date?: string | null;
      mealType?: string;
      sortOrder?: number;
      mealTypeDefinitionId?: string | null;
      mealSubTypeDefinitionId?: string | null;
      notes?: string | null;
      ingredients?: MealIngredientInput[];
      description?: string | null;
      cuisine?: string | null;
      instructions?: string[];
      servings?: number;
      prepTime?: number | null;
      cookTime?: number | null;
      servingsOverride?: number | null;
      recipeId?: string | null;
      photoDataUrl?: string | null;
      photoFileName?: string | null;
    }
  ) {
    await bootstrapDatabase();

    const currentMeal = await prisma.meal.findUnique({
      where: { id },
      select: {
        id: true,
        photoPath: true,
        photoDataUrl: true,
        recipeId: true,
        date: true,
        mealType: true,
      },
    });

    if (!currentMeal) {
      throw new Error(`Meal with id "${id}" not found.`);
    }

    const photoUpdate = await this.resolvePhotoUpdateInput(currentMeal, {
      photoDataUrl: input.photoDataUrl,
      photoFileName: input.photoFileName,
    });

    const normalizedDate = normalizeMealDateInput(input.date);
    const mealTypeFields = await this.resolveMealTypeInput({
      mealType: input.mealType,
      mealTypeDefinitionId: input.mealTypeDefinitionId,
    });
    const nextDate =
      normalizedDate !== undefined ? normalizedDate : currentMeal.date;
    const nextType = mealTypeFields.mealType ?? currentMeal.mealType;
    const slotChanged =
      nextDate !== null &&
      (currentMeal.date === null ||
        nextDate.getTime() !== currentMeal.date.getTime() ||
        nextType !== currentMeal.mealType);
    const appendedSortOrder =
      input.sortOrder === undefined && slotChanged
        ? await this.getNextSortOrder(prisma, nextDate, nextType)
        : undefined;
    const mealSubTypeFields = await this.resolveMealSubTypeInput({
      mealSubTypeDefinitionId: input.mealSubTypeDefinitionId,
    });
    const cuisine = await this.resolveCuisineInput({
      cuisine: input.cuisine,
      recipeId: input.recipeId,
    });

    const updateData = {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(normalizedDate !== undefined ? { date: normalizedDate } : {}),
      ...mealTypeFields,
      ...mealSubTypeFields,
      ...(input.sortOrder !== undefined
        ? { sortOrder: input.sortOrder }
        : appendedSortOrder !== undefined
          ? { sortOrder: appendedSortOrder }
          : {}),
      ...(input.notes !== undefined ? { notes: input.notes } : {}),
      ...(input.ingredients !== undefined
        ? { ingredientsJson: stringifyMealIngredients(input.ingredients) }
        : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(cuisine !== undefined ? { cuisine } : {}),
      ...(input.instructions !== undefined
        ? { instructionsJson: JSON.stringify(input.instructions) }
        : {}),
      ...(input.servings !== undefined ? { servings: input.servings } : {}),
      ...(input.prepTime !== undefined ? { prepTime: input.prepTime } : {}),
      ...(input.cookTime !== undefined ? { cookTime: input.cookTime } : {}),
      ...(input.servingsOverride !== undefined
        ? { servingsOverride: input.servingsOverride }
        : {}),
      ...(input.recipeId !== undefined ? { recipeId: input.recipeId } : {}),
      ...photoUpdate,
    };

    // Only a date or meal type change can move the meal in or out of an event's slot.
    const slotMayChange = normalizedDate !== undefined || mealTypeFields.mealType !== undefined;
    let eventChanges: ChangeEvent[] = [];
    const meal = slotMayChange
      ? await prisma.$transaction(async (tx) => {
          const updated = await tx.meal.update({ where: { id }, data: updateData, include: this.mealInclude });
          const eventIds = await this.mealEventService.reconcileMealMembershipInTx(tx, [id]);
          eventChanges = await reserveMealEventUpdates(tx, eventIds);
          return updated;
        })
      : await prisma.meal.update({ where: { id }, data: updateData, include: this.mealInclude });

    const shouldSyncRecipeLastMadeAt =
      input.recipeId !== undefined || normalizedDate !== undefined;
    if (shouldSyncRecipeLastMadeAt) {
      const recipeIdsToSync = new Set<string>();
      if (currentMeal.recipeId) {
        recipeIdsToSync.add(currentMeal.recipeId);
      }
      if (meal.recipeId) {
        recipeIdsToSync.add(meal.recipeId);
      }

      for (const recipeId of recipeIdsToSync) {
        await this.syncRecipeLastMadeAt(prisma, recipeId);
      }
    }

    await publishCommittedChange("meal", "update", meal.id);
    eventChanges.forEach(emitCommittedChange);
    return serializeMeal(meal);
  }

  async deleteMeal(id: string) {
    await bootstrapDatabase();

    const meal = await prisma.meal.findUnique({
      where: { id },
      select: {
        photoPath: true,
      },
    });

    const eventChanges = await prisma.$transaction(async (tx) => {
      const eventIds = await this.mealEventService.orphanDishesForMealsInTx(tx, [id]);
      await tx.meal.delete({ where: { id } });
      return reserveMealEventUpdates(tx, eventIds);
    });
    await deleteMealPhotoFile(meal?.photoPath);
    await publishCommittedChange("meal", "delete", id);
    eventChanges.forEach(emitCommittedChange);
    return { id };
  }

  async getTopIngredients(limit = 15) {
    await bootstrapDatabase();

    const meals = await prisma.meal.findMany({
      select: { ingredientsJson: true },
    });

    const counts = new Map<string, number>();
    for (const meal of meals) {
      const ingredients = parseMealIngredients(meal.ingredientsJson);
      for (const ingredient of ingredients) {
        const normalized = ingredient.name.toLowerCase().trim();
        if (normalized) {
          counts.set(normalized, (counts.get(normalized) ?? 0) + 1);
        }
      }
    }

    return Array.from(counts.entries())
      .map(([ingredient, count]) => ({ ingredient, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, limit);
  }

  async getMealCountInRange(from: string, to: string) {
    await bootstrapDatabase();

    const start = new Date(from);
    const end = new Date(to);

    const slotGroups = await this.groupBySlot({
      date: {
        gte: start,
        lte: end,
      },
    });

    return slotGroups.length;
  }

  async getLiveMealCountInRange(from: string, to: string) {
    await bootstrapDatabase();

    const now = new Date();
    const todayKey = getLocalDayKey(now);
    const currentMinutes = now.getHours() * 60 + now.getMinutes();
    const meals = await prisma.meal.findMany({
      where: {
        date: {
          not: null,
          gte: new Date(from),
          lte: new Date(to),
        },
      },
      select: {
        date: true,
        mealType: true,
        mealTypeDefinition: true,
      },
    });

    const profileByDate = new Map<string, Awaited<ReturnType<MealTypeService["getActiveProfile"]>>>();
    const slots = new Set<string>();

    for (const meal of meals) {
      if (!meal.date) {
        continue;
      }

      const dateKey = `${meal.date.getUTCFullYear().toString().padStart(4, "0")}-${(meal.date.getUTCMonth() + 1)
        .toString()
        .padStart(2, "0")}-${meal.date.getUTCDate().toString().padStart(2, "0")}`;
      if (dateKey < todayKey) {
        continue;
      }

      let cutoffTime = meal.mealTypeDefinition?.cutoffTime;
      if (!meal.mealTypeDefinition) {
        let profile = profileByDate.get(dateKey);
        if (profile === undefined) {
          profile = await this.mealTypeService.getActiveProfile(dateKey);
          profileByDate.set(dateKey, profile);
        }

        const normalizedMealType = normalizeMealType(meal.mealType);
        cutoffTime = profile?.mealTypes.find(
          (definition) =>
            normalizeMealType(definition.slug) === normalizedMealType ||
            normalizeMealType(definition.name) === normalizedMealType
        )?.cutoffTime;
      }

      if (dateKey === todayKey && currentMinutes > getCutoffMinutes(cutoffTime)) {
        continue;
      }

      slots.add(`${dateKey}:${normalizeMealType(meal.mealType)}`);
    }

    return slots.size;
  }

  async listAllMeals() {
    await bootstrapDatabase();

    const meals = await prisma.meal.findMany({
      orderBy: [{ date: "asc" }, { mealType: "asc" }, { sortOrder: "asc" }, { id: "asc" }],
      include: this.mealInclude,
    });

    return meals.map(serializeMeal);
  }

  async getHeatmap(weeks = 13) {
    await bootstrapDatabase();

    const today = startOfDay(new Date());
    const start = startOfWeek(addDays(today, -(weeks * 7) + 1));

    const slotGroups = await this.groupBySlot({
      date: {
        gte: start,
        lte: today,
      },
    });

    const counts = new Map<string, number>();
    slotGroups.forEach((slot) => {
      const key = formatDayKey(slot.date);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    });

    const data = Array.from({ length: weeks }, (_, weekIndex) => {
      return Array.from({ length: 7 }, (_, dayIndex) => {
        const date = addDays(start, weekIndex * 7 + dayIndex);
        const key = formatDayKey(date);
        const isFuture = date > today;

        return {
          date: key,
          meals: isFuture ? -1 : (counts.get(key) ?? 0),
          isFuture,
        };
      });
    });

    const totalSlots = Array.from(counts.values()).reduce(
      (sum, value) => sum + value,
      0
    );
    const totalDishes = slotGroups.reduce((sum, slot) => sum + slot.dishCount, 0);
    const activeDays = Array.from(counts.values()).filter(
      (value) => value > 0
    ).length;

    return {
      weeks: data,
      monthStarts: getMonthStarts(data),
      totalSlots,
      totalDishes,
      activeDays,
      streak: countStreak(counts, today),
    };
  }

  async getMealTypeBreakdown() {
    await bootstrapDatabase();

    const slotGroups = await this.groupBySlot();
    const counts = new Map<string, number>();

    slotGroups.forEach((group) => {
      counts.set(group.mealType, (counts.get(group.mealType) ?? 0) + 1);
    });

    return Array.from(counts.entries())
      .sort((left, right) => right[1] - left[1])
      .map(([mealType, slotCount]) => ({
        mealType: mealType.toLowerCase().replace(/_/g, " "),
        slotCount,
      }));
  }

  async getCuisineBreakdown() {
    await bootstrapDatabase();

    const meals = await prisma.meal.findMany({
      select: {
        name: true,
        cuisine: true,
        recipe: {
          select: {
            cuisine: true,
          },
        },
      },
    });

    const counts = new Map<string, number>();
    for (const meal of meals) {
      const cuisine =
        getCuisineLabel(meal.cuisine) ??
        getCuisineLabel(meal.recipe?.cuisine) ??
        classifyCuisine(meal.name);
      counts.set(cuisine, (counts.get(cuisine) ?? 0) + 1);
    }

    return Array.from(counts.entries())
      .map(([cuisine, count]) => ({ cuisine, count }))
      .sort((a, b) => b.count - a.count);
  }

  async getWeeklyTrend(weeks = 12) {
    await bootstrapDatabase();

    const today = startOfDay(new Date());
    const start = addDays(today, -(weeks * 7));

    const slotGroups = await this.groupBySlot({
      date: { gte: start, lte: today },
    });

    const weekCounts = new Map<string, number>();
    for (const slot of slotGroups) {
      const key = toWeekKey(new Date(slot.date));
      weekCounts.set(key, (weekCounts.get(key) ?? 0) + 1);
    }

    const result: { weekLabel: string; meals: number }[] = [];
    for (let i = 0; i < weeks; i++) {
      const weekStart = startOfWeek(addDays(today, -(weeks - 1 - i) * 7));
      const key = toWeekKey(weekStart);
      const label = weekStart.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
      });
      result.push({ weekLabel: label, meals: weekCounts.get(key) ?? 0 });
    }

    return result;
  }

  async getDayOfWeekBreakdown() {
    await bootstrapDatabase();

    const slotGroups = await this.groupBySlot();

    const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const counts = new Array(7).fill(0) as number[];

    for (const slot of slotGroups) {
      const dayIndex = new Date(slot.date).getDay();
      counts[dayIndex]++;
    }

    const order = [1, 2, 3, 4, 5, 6, 0];
    return order.map((index) => ({ day: DAY_NAMES[index], count: counts[index] }));
  }

  async getPlanningWindowStats(days = 30) {
    await bootstrapDatabase();

    const today = startOfDay(new Date());
    const start = addDays(today, -days);

    const slotGroups = await this.groupBySlot({
      date: { gte: start, lte: today },
    });

    const totalSlots = slotGroups.length;
    const totalDishes = slotGroups.reduce((sum, slot) => sum + slot.dishCount, 0);
    const activeDays = new Set(
      slotGroups.map((slot) => formatDayKey(slot.date))
    ).size;
    const multiCourseSlots = slotGroups.filter((slot) => slot.dishCount > 1).length;

    return {
      totalSlots,
      totalDishes,
      activeDays,
      avgSlotsPerActiveDay:
        activeDays > 0 ? Number((totalSlots / activeDays).toFixed(1)) : 0,
      avgDishesPerSlot:
        totalSlots > 0 ? Number((totalDishes / totalSlots).toFixed(1)) : 0,
      multiCourseRate:
        totalSlots > 0 ? Number((multiCourseSlots / totalSlots).toFixed(2)) : 0,
    };
  }

  async getTopMeals(limit = 10) {
    await bootstrapDatabase();

    const groups = await prisma.meal.groupBy({
      by: ["name"],
      _count: { _all: true },
    });

    return groups
      .sort((a, b) => b._count._all - a._count._all)
      .slice(0, limit)
      .map((group) => ({
        mealName: group.name,
        count: group._count._all,
      }));
  }

  async getRecipeMadeHistory(recipeId: string): Promise<RecipeMadeHistoryPayload | null> {
    await bootstrapDatabase();

    const recipe = await prisma.recipe.findUnique({
      where: { id: recipeId },
      select: { id: true },
    });

    if (!recipe) {
      return null;
    }

    const meals = await prisma.meal.findMany({
      where: {
        recipeId,
        date: { not: null },
      },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      select: {
        id: true,
        name: true,
        date: true,
        mealType: true,
        notes: true,
        photoPath: true,
        photoDataUrl: true,
        photoMimeType: true,
        photoFileName: true,
      },
    });

    const entries = meals
      .filter((meal): meal is typeof meal & { date: Date } => meal.date !== null)
      .map((meal) => ({
        mealId: meal.id,
        mealName: meal.name,
        date: meal.date.toISOString(),
        mealType: meal.mealType,
        notes: meal.notes,
        photoUrl: buildMealPhotoUrl(meal.id, meal.photoPath) ?? meal.photoDataUrl,
        photoDataUrl: null,
        photoMimeType: meal.photoMimeType,
        photoFileName: meal.photoFileName,
      }));

    return {
      recipeId,
      madeCount: entries.length,
      lastMadeAt: entries[0]?.date ?? null,
      entries,
    };
  }
}
