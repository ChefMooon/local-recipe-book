import { beforeEach, describe, expect, it, vi } from "vitest";
import { mealBatchCreateSchema, mealBatchDeleteSchema, removeRunMealsAfterSchema } from "@shared/schemas/meal-batch-schemas";

const { prismaMock, deletePhoto } = vi.hoisted(() => ({
  prismaMock: {
    meal: { aggregate: vi.fn(), findUnique: vi.fn(), findMany: vi.fn(), createMany: vi.fn(), update: vi.fn(), deleteMany: vi.fn() },
    mealEventDish: { findMany: vi.fn().mockResolvedValue([]) },
    recipe: { findUnique: vi.fn(), update: vi.fn() },
    mealTypeDefinition: { findUnique: vi.fn() }, mealSubTypeDefinition: { findUnique: vi.fn() },
    syncState: { findUnique: vi.fn().mockResolvedValue(null), upsert: vi.fn().mockImplementation(async ({ create }: { create: unknown }) => create) },
    $transaction: vi.fn(),
  },
  deletePhoto: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("../lib/bootstrap", () => ({ bootstrapDatabase: vi.fn().mockResolvedValue(undefined) }));
vi.mock("../lib/meal-photo-storage", () => ({ deleteMealPhotoFile: deletePhoto, readMealPhotoFile: vi.fn(), saveMealPhotoDataUrl: vi.fn() }));
import { MealService } from "./meal-service";
import { changeEventBus } from "./change-event-bus";

function mealRow(id: string, extra: Record<string, unknown> = {}) {
  return { id, name: id, date: new Date("2026-05-01T12:00:00Z"), mealType: "DINNER", sortOrder: 10, mealTypeDefinitionId: null, mealTypeDefinition: null, mealSubTypeDefinitionId: null, mealSubTypeDefinition: null, recurrenceRunId: "run", notes: null, ingredientsJson: "[]", description: null, cuisine: null, instructionsJson: "[]", servings: 2, prepTime: null, cookTime: null, servingsOverride: null, recipeId: null, recipe: null, photoDataUrl: null, photoPath: null, photoMimeType: null, photoFileName: null, ...extra };
}

describe("meal batch request schemas", () => {
  it("does not cap batch sizes", () => {
    const meals = Array.from({ length: 1200 }, (_, index) => ({ name: `Meal ${index}`, mealType: "DINNER" }));
    expect(mealBatchCreateSchema.parse({ meals }).meals).toHaveLength(1200);
    expect(mealBatchDeleteSchema.parse({ ids: meals.map((_, index) => `${index}`) }).ids).toHaveLength(1200);
  });
  it("validates remove-after requests", () => {
    expect(removeRunMealsAfterSchema.safeParse({ mealId: "anchor" }).success).toBe(true);
    expect(removeRunMealsAfterSchema.safeParse({}).success).toBe(false);
  });
});

describe("MealService batch operations", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.$transaction.mockImplementation(async (callback: (tx: typeof prismaMock) => unknown) => callback(prismaMock));
    prismaMock.meal.aggregate.mockResolvedValue({ _max: { sortOrder: 20, date: new Date("2026-05-01T12:00:00Z") } });
    prismaMock.mealTypeDefinition.findUnique.mockResolvedValue(null);
    prismaMock.mealSubTypeDefinition.findUnique.mockResolvedValue(null);
    prismaMock.meal.findUnique.mockResolvedValue(null);
    prismaMock.recipe.findUnique.mockResolvedValue({ cuisine: null });
    prismaMock.recipe.update.mockResolvedValue({});
    prismaMock.meal.createMany.mockResolvedValue({ count: 2 });
    prismaMock.meal.findMany.mockImplementation(async ({ where }: { where?: { id?: { in: string[] }; recurrenceRunId?: string } }) => {
      if (where?.id?.in) return [...where.id.in].reverse().map((id) => mealRow(id));
      return [];
    });
  });

  it("preserves request order, increments slot order, and tags rows in one transaction", async () => {
    const service = new MealService();
    let committed = false;
    prismaMock.$transaction.mockImplementation(async (callback: (tx: typeof prismaMock) => unknown) => { const value = await callback(prismaMock); committed = true; return value; });
    const events: Array<{ action: string; entity: string }> = [];
    const onChange = (event: { action: string; entity: string }) => { expect(committed).toBe(true); events.push(event); };
    const unsubscribe = changeEventBus.subscribe(onChange as never);
    const result = await service.createMealBatch({ runId: "run-1", meals: [
      { name: "First", mealType: "DINNER", date: "2026-05-01" },
      { name: "Second", mealType: "DINNER", date: "2026-05-01" },
    ] });
    expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
    const rows = prismaMock.meal.createMany.mock.calls[0][0].data;
    expect(rows.map((row: { sortOrder: number }) => row.sortOrder)).toEqual([30, 40]);
    expect(rows.every((row: { recurrenceRunId: string }) => row.recurrenceRunId === "run-1")).toBe(true);
    expect(result.meals.map((meal) => meal.id)).toEqual(rows.map((row: { id: string }) => row.id));
    expect(prismaMock.syncState.upsert).toHaveBeenCalledTimes(1);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ action: "bulk", entity: "meal", id: "run-1" });
    unsubscribe();
  });

  it("preserves explicit sort orders while assigning subsequent new items", async () => {
    await new MealService().createMealBatch({ runId: "run", meals: [
      { name: "Restored A", mealType: "DINNER", date: "2026-05-01", sortOrder: 5 },
      { name: "Restored B", mealType: "DINNER", date: "2026-05-01", sortOrder: 95 },
      { name: "New", mealType: "DINNER", date: "2026-05-01" },
    ] });
    const rows = prismaMock.meal.createMany.mock.calls[0][0].data;
    expect(rows.map((row: { sortOrder: number }) => row.sortOrder)).toEqual([5, 95, 105]);
  });

  it("tags only an untagged source and syncs each recipe once", async () => {
    prismaMock.meal.findUnique.mockResolvedValueOnce({ id: "source", recurrenceRunId: null });
    prismaMock.meal.update.mockResolvedValue(mealRow("source", { recurrenceRunId: "new-run" }));
    prismaMock.meal.findMany.mockImplementation(async ({ where }: { where?: { id?: { in: string[] } } }) => where?.id?.in ? where.id.in.map((id) => mealRow(id, { recipeId: "recipe" })) : []);
    prismaMock.recipe.findUnique.mockResolvedValue({ cuisine: "Italian" });
    prismaMock.meal.aggregate.mockResolvedValue({ _max: { sortOrder: 0, date: null } });
    const result = await new MealService().createMealBatch({ meals: [{ name: "A", mealType: "DINNER", date: "2026-05-01", recipeId: "recipe" }, { name: "B", mealType: "DINNER", date: "2026-05-01", recipeId: "recipe" }], tagMealId: "source" });
    expect(result.sourceTagChanged).toBe(true);
    expect(prismaMock.meal.update).toHaveBeenCalledTimes(1);
    expect(prismaMock.recipe.update).toHaveBeenCalledTimes(1);
  });

  it("keeps an already-tagged source in its original run", async () => {
    prismaMock.meal.findUnique.mockResolvedValueOnce({ id: "source", recurrenceRunId: "original-run" }).mockResolvedValueOnce(mealRow("source", { recurrenceRunId: "original-run" }));
    const result = await new MealService().createMealBatch({ meals: [{ name: "A", mealType: "DINNER" }], tagMealId: "source" });
    expect(result.runId).toBe("original-run");
    expect(result.sourceTagChanged).toBe(false);
    expect(prismaMock.meal.update).not.toHaveBeenCalled();
    expect(prismaMock.meal.createMany.mock.calls[0][0].data[0].recurrenceRunId).toBe("original-run");
  });

  it("deletes photos after the transaction commits and remove-after keeps its anchor", async () => {
    let committed = false;
    prismaMock.$transaction.mockImplementation(async (callback: (tx: typeof prismaMock) => unknown) => { const value = await callback(prismaMock); committed = true; return value; });
    deletePhoto.mockImplementation(async () => { expect(committed).toBe(true); });
    prismaMock.meal.findUnique.mockResolvedValue({ id: "anchor", recurrenceRunId: "run", date: new Date("2026-05-01T12:00:00Z") });
    prismaMock.meal.findMany.mockImplementation(async ({ where }: { where?: { id?: { in: string[] }; recurrenceRunId?: string } }) => {
      if (where?.recurrenceRunId) return [mealRow("later", { photoPath: "later.jpg" })];
      if (where?.id?.in) return [{ id: "later", recipeId: null, photoPath: "later.jpg" }];
      return [];
    });
    await new MealService().removeRunMealsAfter("run", "anchor");
    expect(prismaMock.meal.findMany).toHaveBeenCalledWith({ where: { recurrenceRunId: "run", date: { gt: new Date("2026-05-01T12:00:00Z") } }, include: expect.any(Object), orderBy: { date: "asc" } });
    expect(prismaMock.meal.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["later"] } } });
    expect(deletePhoto).toHaveBeenCalledWith("later.jpg");
    expect(committed).toBe(true);
  });

  it("builds the where clause for each run delete scope", async () => {
    const anchorDate = new Date("2026-05-01T12:00:00Z");
    prismaMock.meal.findUnique.mockResolvedValue({ id: "anchor", recurrenceRunId: "run", date: anchorDate });
    const service = new MealService();
    await service.removeRunMeals("run", "anchor", "all");
    expect(prismaMock.meal.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { recurrenceRunId: "run" } }));
    await service.removeRunMeals("run", "anchor", "following");
    expect(prismaMock.meal.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { recurrenceRunId: "run", OR: [{ id: "anchor" }, { date: { gt: anchorDate } }] } }));
  });

  it("removes an undated anchor only with the all scope and rejects foreign anchors", async () => {
    prismaMock.meal.findUnique.mockResolvedValue({ id: "anchor", recurrenceRunId: "run", date: null });
    await expect(new MealService().removeRunMeals("run", "anchor", "after")).rejects.toThrow(/date/);
    await expect(new MealService().removeRunMeals("run", "anchor", "following")).rejects.toThrow(/date/);
    await expect(new MealService().removeRunMeals("run", "anchor", "all")).resolves.toBeTruthy();
    prismaMock.meal.findUnique.mockResolvedValue({ id: "anchor", recurrenceRunId: "other", date: null });
    await expect(new MealService().removeRunMeals("run", "anchor", "all")).rejects.toThrow(/belong/);
  });

  it("rolls back batch creation when a transactional resolver fails", async () => {
    prismaMock.mealTypeDefinition.findUnique.mockResolvedValue(null);
    await expect(new MealService().createMealBatch({ meals: [{ name: "A", mealType: "DINNER", mealTypeDefinitionId: "missing" }] })).rejects.toThrow(/not found/);
    expect(prismaMock.meal.createMany).not.toHaveBeenCalled();
    expect(prismaMock.syncState.upsert).not.toHaveBeenCalled();
  });
});
