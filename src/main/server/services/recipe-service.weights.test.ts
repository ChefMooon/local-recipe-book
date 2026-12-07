import { beforeEach, describe, expect, it, vi } from "vitest";

const { db, recipeIngredient, recipe, publishCommittedChange, emitCommittedChange, reserveCommittedChange } = vi.hoisted(() => {
  const recipeIngredient = { findFirst: vi.fn(), update: vi.fn() };
  const recipe = { findUniqueOrThrow: vi.fn(), findUnique: vi.fn() };
  return {
  db: { $transaction: vi.fn(), recipeIngredient, recipe },
  recipeIngredient,
  recipe,
  publishCommittedChange: vi.fn(),
  emitCommittedChange: vi.fn(),
  reserveCommittedChange: vi.fn(),
};
});

vi.mock("../lib/prisma", () => ({ prisma: db }));
vi.mock("../lib/bootstrap", () => ({ bootstrapDatabase: vi.fn() }));
vi.mock("./change-event-bus", () => ({ publishCommittedChange, emitCommittedChange, reserveCommittedChange }));

import { RecipeService } from "./recipe-service";

const recipeRow = (ingredients: Array<Record<string, unknown>>) => ({
  id: "recipe-1", title: "Test", description: null, servings: 2, prepTime: null, cookTime: null,
  difficulty: null, cuisine: null, instructions: "[]", sourceUrl: null, sourceLabel: null,
  origin: "manual", favourite: false, rating: null, cookNotes: null, lastMadeAt: null,
  createdAt: new Date("2026-01-01"), updatedAt: new Date("2026-01-01"), ingredients,
  tags: [], linkedFrom: [],
});
let savedWeight: number | null = null;

describe("recipe ingredient weights and shopping rollups", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    savedWeight = null;
    db.$transaction.mockImplementation(async (callback: (tx: unknown) => unknown) => callback({ recipeIngredient, recipe }));
    reserveCommittedChange.mockResolvedValue({ entity: "recipe", action: "update", id: "recipe-1", revision: 1 });
    recipeIngredient.findFirst.mockResolvedValue({ id: "ingredient-1" });
    recipeIngredient.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
      savedWeight = data.userWeightGrams as number | null;
      return { id: "ingredient-1", ...data };
    });
    recipe.findUniqueOrThrow.mockImplementation(async () => recipeRow([{
      id: "ingredient-1", name: "Flour", quantity: 2, quantityNumerator: null, quantityDenominator: null,
      unit: "cup", group: null, notes: null, parseConfidence: "high", parseRaw: "2 cups flour",
      packageSizeLabel: null, parsedWeightGrams: null, get userWeightGrams() { return savedWeight; }, order: 0,
    }]));
  });

  it("sets, updates, and clears a weight while retaining the ingredient ID", async () => {
    const service = new RecipeService();
    for (const value of [200, 250, null]) {
      const result = await service.updateIngredientWeight("recipe-1", "ingredient-1", value);
      expect(result.ingredients[0]).toMatchObject({ id: "ingredient-1", userWeightGrams: value });
      expect(recipeIngredient.update).toHaveBeenLastCalledWith({ where: { id: "ingredient-1" }, data: { userWeightGrams: value } });
    }
    expect(emitCommittedChange).toHaveBeenCalledTimes(3);
  });

  it("rejects missing or wrong-recipe ingredient IDs", async () => {
    recipeIngredient.findFirst.mockResolvedValue(null);
    await expect(new RecipeService().updateIngredientWeight("recipe-1", "other", 100))
      .rejects.toThrow("Recipe ingredient not found");
    expect(recipeIngredient.update).not.toHaveBeenCalled();
  });

  it("keeps package rows separate from volume rows while combining matching packages", async () => {
    recipe.findUnique.mockResolvedValue({
      ingredients: [
        { name: "Chips", quantity: 1, unit: "bag", notes: null },
        { name: "Chips", quantity: 2, unit: "cup", notes: null },
        { name: "Chips", quantity: 1, unit: "bag", notes: null },
      ],
      linkedFrom: [],
    });
    const result = await new RecipeService().getRolledUpIngredients("recipe-1");
    expect(result).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: "Chips", quantity: 2, unit: "bag" }),
      expect.objectContaining({ name: "Chips", quantity: 1, unit: "pt" }),
    ]));
    expect(result).toHaveLength(2);
  });

  it("keeps uniform original weight units and existing volume quantities", async () => {
    recipe.findUnique.mockResolvedValue({
      ingredients: [
        { name: "Salt", quantity: 1, unit: "lb", notes: null },
        { name: "Salt", quantity: 1, unit: "lb", notes: null },
        { name: "Water", quantity: 1, unit: "cup", notes: null },
      ],
      linkedFrom: [],
    });
    const result = await new RecipeService().getRolledUpIngredients("recipe-1", "original");
    expect(result).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: "Salt", quantity: 2, unit: "lb" }),
      expect.objectContaining({ name: "Water", quantity: 1, unit: "cup" }),
    ]));
  });
});
