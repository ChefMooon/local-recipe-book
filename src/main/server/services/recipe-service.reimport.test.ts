import { beforeEach, describe, expect, it, vi } from "vitest";

const { db, recipe, recipeIngredient, meal, reserveCommittedChange, emitCommittedChange, execFile } = vi.hoisted(() => {
  const recipe = { findUnique: vi.fn(), findUniqueOrThrow: vi.fn(), update: vi.fn() };
  const recipeIngredient = { deleteMany: vi.fn(), createMany: vi.fn() };
  const meal = { update: vi.fn(), deleteMany: vi.fn() };
  return {
    recipe,
    recipeIngredient,
    meal,
    db: { $transaction: vi.fn(), recipe, recipeIngredient, meal },
    reserveCommittedChange: vi.fn(),
    emitCommittedChange: vi.fn(),
    execFile: vi.fn(),
  };
});

vi.mock("node:child_process", () => ({ execFile }));
vi.mock("../lib/prisma", () => ({ prisma: db }));
vi.mock("../lib/bootstrap", () => ({ bootstrapDatabase: vi.fn() }));
vi.mock("./change-event-bus", () => ({
  publishCommittedChange: vi.fn(),
  emitCommittedChange,
  reserveCommittedChange,
}));

import { planRecipeReimport, RecipeService } from "./recipe-service";
import type { ReimportApplyInput } from "../schemas/recipe-schemas";

const makeRecipe = (ingredients: Array<Record<string, unknown>>) => ({
  id: "recipe-1", title: "Soup", description: null, servings: 2, prepTime: null,
  cookTime: null, difficulty: null, cuisine: null, instructions: '["Simmer"]',
  sourceUrl: "https://example.test/soup", sourceLabel: "example.test", origin: "imported",
  favourite: true, rating: 5, cookNotes: "More salt", lastMadeAt: new Date("2026-01-02"),
  createdAt: new Date("2026-01-01"), updatedAt: new Date("2026-01-01"),
  ingredients, tags: [{ tag: "source:example.test" }], linkedFrom: [],
});

describe("recipe re-import", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.$transaction.mockImplementation(async (callback: (tx: unknown) => unknown) => callback({ recipe, recipeIngredient, meal }));
    reserveCommittedChange.mockResolvedValue({ entity: "recipe", action: "update", id: "recipe-1", revision: 1 });
    recipeIngredient.deleteMany.mockResolvedValue({ count: 1 });
    recipeIngredient.createMany.mockResolvedValue({ count: 1 });
    recipe.update.mockResolvedValue({ id: "recipe-1" });
    recipe.findUniqueOrThrow.mockImplementation(async () => makeRecipe([{
      id: "new-line", name: "Beans", quantity: 2, quantityNumerator: 2,
      quantityDenominator: 1, unit: "can", group: null, notes: null,
      parseConfidence: "high", parseRaw: "2 cans beans", packageSizeLabel: "15 oz",
      parsedWeightGrams: 850, userWeightGrams: 400, order: 0,
    }]));
  });

  it("matches exact names first, then singular forms one-to-one and reports dropped weights", () => {
    const incoming: NonNullable<ReimportApplyInput["ingredients"]> = [
      { name: "red onions", quantity: 1, unit: "count", group: null, notes: null, order: 0 },
      { name: "beans", quantity: 1, unit: "can", group: null, notes: null, order: 1 },
      { name: "beans", quantity: 2, unit: "can", group: null, notes: null, order: 2 },
    ];
    const result = planRecipeReimport([
      { name: "Red onion", userWeightGrams: 90, order: 0 },
      { name: "Beans", userWeightGrams: 300, order: 1 },
      { name: "Beans", userWeightGrams: 320, order: 2 },
      { name: "Lost item", userWeightGrams: 12, order: 3 },
    ], incoming);
    expect(result.ingredients.map((ingredient) => ingredient.userWeightGrams)).toEqual([90, 300, 320]);
    expect(result.ingredients.map((ingredient) => ingredient.carriedUserWeight)).toEqual([true, true, true]);
    expect(result.preservedWeights).toEqual([
      { name: "Red onion", userWeightGrams: 90, order: 0 },
      { name: "Beans", userWeightGrams: 300, order: 1 },
      { name: "Beans", userWeightGrams: 320, order: 2 },
    ]);
    expect(result.droppedWeights).toEqual([{ name: "Lost item", userWeightGrams: 12, order: 3 }]);

    const exactPriority = planRecipeReimport(
      [{ name: "tomato", userWeightGrams: 50, order: 0 }],
      [
        { name: "tomatoes", quantity: 1, unit: "count", group: null, notes: null, order: 0 },
        { name: "tomato", quantity: 1, unit: "count", group: null, notes: null, order: 1 },
      ]
    );
    expect(exactPriority.ingredients.map((ingredient) => ingredient.userWeightGrams)).toEqual([null, 50]);
    expect(exactPriority.ingredients.map((ingredient) => ingredient.carriedUserWeight)).toEqual([false, true]);
  });

  it("previews a source recipe without writing and rejects absent or invalid source URLs", async () => {
    const service = new RecipeService();
    const aborted = new AbortController();
    aborted.abort();
    await expect(service.previewReimportFromUrl("recipe-1", { signal: aborted.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(recipe.findUnique).not.toHaveBeenCalled();
    recipe.findUnique.mockResolvedValueOnce(makeRecipe([{
      id: "line-1", name: "Beans", quantity: 1, unit: "can", group: null,
      notes: null, parseConfidence: "high", parseRaw: "1 can beans", order: 0,
      packageSizeLabel: null, parsedWeightGrams: null, userWeightGrams: 400,
    }]));
    execFile.mockImplementation((_command: string, _args: string[], _options: unknown, callback: (error: null, result: { stdout: string; stderr: string }) => void) => callback(null, { stdout: JSON.stringify({ title: "Soup", content: "## Ingredients\n2 cans beans\n\n## Instructions\nSimmer" }), stderr: "" }));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, text: async () => "" }));
    const preview = await service.previewReimportFromUrl("recipe-1");
    expect(preview.ingredients[0]).toMatchObject({ name: "beans", userWeightGrams: 400, carriedUserWeight: true });
    expect(preview.instructions).toEqual(["Simmer"]);
    expect(preview.warnings).toContain("No HTML ingredient list found; using markdown section as fallback.");
    expect(preview.preservedWeights).toEqual([{ name: "Beans", userWeightGrams: 400, order: 0 }]);
    expect(recipeIngredient.deleteMany).not.toHaveBeenCalled();
    expect(recipeIngredient.createMany).not.toHaveBeenCalled();

    recipe.findUnique.mockResolvedValueOnce(makeRecipe([]));
    execFile.mockImplementationOnce((_command: string, _args: string[], _options: unknown, callback: (error: null, result: { stdout: string; stderr: string }) => void) => callback(null, { stdout: JSON.stringify({ title: "Soup", content: "## Ingredients\n1 can beans" }), stderr: "" }));
    const withoutSteps = await service.previewReimportFromUrl("recipe-1");
    expect(withoutSteps.instructions).toEqual([]);
    expect(withoutSteps.ingredients).toHaveLength(1);

    recipe.findUnique.mockResolvedValueOnce({ ...makeRecipe([]), sourceUrl: null });
    await expect(service.previewReimportFromUrl("recipe-1")).rejects.toThrow("valid HTTP source URL");
    recipe.findUnique.mockResolvedValueOnce({ ...makeRecipe([]), sourceUrl: "ftp://example.test/soup" });
    await expect(service.previewReimportFromUrl("recipe-1")).rejects.toThrow("valid HTTP source URL");
    recipe.findUnique.mockResolvedValueOnce({ ...makeRecipe([]), sourceUrl: "http://[" });
    await expect(service.previewReimportFromUrl("recipe-1")).rejects.toThrow("valid HTTP source URL");

    recipe.findUnique.mockResolvedValueOnce({ ...makeRecipe([]), sourceUrl: "example.test/soup" });
    execFile.mockImplementationOnce((_command: string, _args: string[], _options: unknown, callback: (error: null, result: { stdout: string; stderr: string }) => void) => callback(null, { stdout: JSON.stringify({ title: "Soup", content: "## Ingredients\n1 can beans\n\n## Instructions\nSimmer" }), stderr: "" }));
    await expect(service.previewReimportFromUrl("recipe-1")).resolves.toMatchObject({ ingredients: [expect.objectContaining({ name: "beans" })] });
  });

  it("replaces only ingredients and preserves recipe metadata and meal links", async () => {
    const service = new RecipeService();
    await expect(service.applyReimport("recipe-1", { ingredients: [] })).rejects.toThrow();
    expect(db.$transaction).not.toHaveBeenCalled();
    recipe.findUnique.mockResolvedValue(makeRecipe([]));
    const result = await service.applyReimport("recipe-1", { ingredients: [{
      name: "Beans", quantity: 1.5, unit: "can", group: null, notes: null,
      order: 0, packageSizeLabel: "15 oz", parsedWeightGrams: 850,
      userWeightGrams: 400, parseRaw: "2 cans beans", parseConfidence: "high",
    }] });
    expect(recipeIngredient.deleteMany).toHaveBeenCalledWith({ where: { recipeId: "recipe-1" } });
    expect(recipeIngredient.createMany).toHaveBeenCalledWith({ data: [expect.objectContaining({
      recipeId: "recipe-1", name: "Beans", userWeightGrams: 400, packageSizeLabel: "15 oz",
      quantity: 1.5, quantityNumerator: 3, quantityDenominator: 2,
    })] });
    expect(recipe.update).toHaveBeenCalledWith({
      where: { id: "recipe-1" },
      data: { updatedAt: expect.any(Date) },
    });
    expect(result).toMatchObject({ favourite: true, rating: 5, cookNotes: "More salt", lastMadeAt: "2026-01-02T00:00:00.000Z", tags: ["source:example.test"], instructions: ["Simmer"] });
    expect(meal.update).not.toHaveBeenCalled();
    expect(meal.deleteMany).not.toHaveBeenCalled();
    expect(emitCommittedChange).toHaveBeenCalledTimes(1);
    expect(recipe.update.mock.calls[0][0].data).not.toHaveProperty("instructions");
  });

  it("replaces instructions only, without touching ingredients or meals", async () => {
    const service = new RecipeService();
    recipe.findUnique.mockResolvedValue(makeRecipe([]));
    await service.applyReimport("recipe-1", { instructions: ["Whisk", "Bake"] });
    expect(recipeIngredient.deleteMany).not.toHaveBeenCalled();
    expect(recipeIngredient.createMany).not.toHaveBeenCalled();
    expect(recipe.update).toHaveBeenCalledWith({ where: { id: "recipe-1" }, data: { instructions: '["Whisk","Bake"]', updatedAt: expect.any(Date) } });
    expect(meal.update).not.toHaveBeenCalled();
    expect(meal.deleteMany).not.toHaveBeenCalled();
  });

  it("replaces ingredients and instructions together", async () => {
    const service = new RecipeService();
    recipe.findUnique.mockResolvedValue(makeRecipe([]));
    await service.applyReimport("recipe-1", { ingredients: [{ name: "Beans", quantity: null, unit: null, group: null, notes: null, order: 0 }], instructions: ["Simmer"] });
    expect(recipeIngredient.deleteMany).toHaveBeenCalledTimes(1);
    expect(recipeIngredient.createMany).toHaveBeenCalledTimes(1);
    expect(recipe.update.mock.calls[0][0].data).toMatchObject({ instructions: '["Simmer"]' });
    expect(meal.update).not.toHaveBeenCalled();
    expect(meal.deleteMany).not.toHaveBeenCalled();
  });

  it("preserves structured unitless names and explicit null weight metadata", async () => {
    const service = new RecipeService();
    recipe.findUniqueOrThrow.mockResolvedValue(makeRecipe([]));
    await service.updateRecipe("recipe-1", {
      ingredients: ["leaf lettuce", "head cabbage", "bar dark chocolate", "roll dough"].map((name, order) => ({
        name, quantity: null, unit: null, packageSizeLabel: null, parsedWeightGrams: null, order,
      })),
    });
    const createData = recipeIngredient.createMany.mock.calls.at(-1)?.[0].data;
    expect(createData).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: "leaf lettuce", unit: null, packageSizeLabel: null, parsedWeightGrams: null }),
      expect.objectContaining({ name: "head cabbage", unit: null, packageSizeLabel: null, parsedWeightGrams: null }),
      expect.objectContaining({ name: "bar dark chocolate", unit: null, packageSizeLabel: null, parsedWeightGrams: null }),
      expect.objectContaining({ name: "roll dough", unit: null, packageSizeLabel: null, parsedWeightGrams: null }),
    ]));
  });

  it("includes package size labels in Telegram ingredient lines", async () => {
    const service = new RecipeService();
    recipe.findUnique.mockResolvedValue(makeRecipe([{
      id: "line-1", name: "beans", quantity: 1, unit: "can", packageSizeLabel: "15 oz",
      parsedWeightGrams: 425, userWeightGrams: null, notes: null, order: 0,
    }]));
    await expect(service.formatForTelegram("recipe-1", "Basic", "original"))
      .resolves.toContain("- 1 can (15 oz) beans");
  });
});
