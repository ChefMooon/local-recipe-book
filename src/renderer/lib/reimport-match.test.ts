import { describe, expect, it } from "vitest";
import type { RecipeIngredientPayload, RecipePayload } from "@shared/types";
import type { ReimportPreviewPayload } from "@shared/schemas/recipe-schemas";
import { formatIngredientText, formatIngredientWeight, ingredientsMatchSource, instructionsMatchSource, normalizeComparisonText } from "./reimport-match";

const savedBase: RecipeIngredientPayload = {
  id: "saved-1", name: "flour", quantity: 1.5, quantityNumerator: 3, quantityDenominator: 2, unit: "cup",
  group: null, notes: null, parseConfidence: "high", parseRaw: "1 1/2 cup flour", packageSizeLabel: null,
  parsedWeightGrams: 180, userWeightGrams: null, order: 0,
};
const previewBase: ReimportPreviewPayload["ingredients"][number] = {
  name: "flour", quantity: 1.5, unit: "cup", packageSizeLabel: null, parsedWeightGrams: 180,
  userWeightGrams: null, group: null, notes: null, parseRaw: "1 1/2 cup flour", parseConfidence: "high",
  carriedUserWeight: false, order: 0,
};
const saved = (...items: RecipeIngredientPayload[]) => items as RecipePayload["ingredients"];
const preview = (...items: ReimportPreviewPayload["ingredients"]) => items;

describe("reimport visible content matching", () => {
  it("retains the modal's ingredient and weight formatting", () => {
    expect(formatIngredientText(savedBase)).toBe("1½ cup flour");
    expect(formatIngredientWeight(1000)).toBe("1 kg");
  });

  it("normalizes surrounding and repeated whitespace only", () => {
    expect(normalizeComparisonText("  1½   cup flour \n")).toBe("1½ cup flour");
    expect(ingredientsMatchSource(saved(savedBase), preview({ ...previewBase, name: "\tflour\n" }))).toBe(true);
    expect(instructionsMatchSource(["\tMix\nwell "], ["Mix  well"])).toBe(true);
  });

  it("compares ingredients and instructions in order and requires equal nonempty lengths", () => {
    expect(ingredientsMatchSource(saved(savedBase), preview({ ...previewBase, name: "Flour" }))).toBe(false);
    expect(ingredientsMatchSource(saved(savedBase), preview({ ...previewBase, name: "flour." }))).toBe(false);
    expect(ingredientsMatchSource(saved(savedBase), preview({ ...previewBase, quantity: 2 }))).toBe(false);
    expect(ingredientsMatchSource(saved(savedBase), preview({ ...previewBase, unit: "tbsp" }))).toBe(false);
    expect(ingredientsMatchSource(saved({ ...savedBase, packageSizeLabel: "500 g" }), preview(previewBase))).toBe(false);
    expect(ingredientsMatchSource(saved(savedBase, { ...savedBase, id: "saved-2", name: "sugar", order: 1 }), preview({ ...previewBase, name: "sugar", order: 0 }, previewBase))).toBe(false);
    expect(ingredientsMatchSource(saved(savedBase), preview())).toBe(false);
    expect(ingredientsMatchSource(saved(), preview(previewBase))).toBe(false);
    expect(ingredientsMatchSource(saved(), preview())).toBe(false);
    expect(ingredientsMatchSource(saved(savedBase, { ...savedBase, id: "saved-2" }), preview(previewBase))).toBe(false);
    expect(instructionsMatchSource(["Mix", "Bake"], ["Bake", "Mix"])).toBe(false);
    expect(instructionsMatchSource(["Mix"], ["mix"])).toBe(false);
    expect(instructionsMatchSource(["Mix!"], ["Mix"])).toBe(false);
    expect(instructionsMatchSource([], [])).toBe(false);
    expect(instructionsMatchSource(["Mix"], [])).toBe(false);
    expect(instructionsMatchSource(["Mix", "Bake"], ["Mix"])).toBe(false);
  });

  it("compares the displayed weight while ignoring which source supplied it", () => {
    expect(ingredientsMatchSource(saved({ ...savedBase, userWeightGrams: 1000 }), preview({ ...previewBase, carriedUserWeight: true, userWeightGrams: 1000 }))).toBe(true);
    expect(ingredientsMatchSource(saved({ ...savedBase, userWeightGrams: 1000 }), preview({ ...previewBase, parsedWeightGrams: 1000 }))).toBe(true);
    expect(ingredientsMatchSource(saved({ ...savedBase, parsedWeightGrams: 1000 }), preview({ ...previewBase, parsedWeightGrams: 1000 }))).toBe(true);
    expect(ingredientsMatchSource(saved({ ...savedBase, parsedWeightGrams: 1000 }), preview({ ...previewBase, parsedWeightGrams: 1000, userWeightGrams: 2000, carriedUserWeight: false }))).toBe(true);
    expect(ingredientsMatchSource(saved({ ...savedBase, userWeightGrams: 1001 }), preview({ ...previewBase, parsedWeightGrams: 1002 }))).toBe(true);
    expect(ingredientsMatchSource(saved({ ...savedBase, parsedWeightGrams: 1001 }), preview({ ...previewBase, carriedUserWeight: true, userWeightGrams: 1002, parsedWeightGrams: 2000 }))).toBe(true);
    expect(ingredientsMatchSource(saved({ ...savedBase, userWeightGrams: 1000 }), preview({ ...previewBase, carriedUserWeight: true, userWeightGrams: 999 }))).toBe(false);
    expect(ingredientsMatchSource(saved({ ...savedBase, parsedWeightGrams: null }), preview({ ...previewBase, parsedWeightGrams: null }))).toBe(true);
    expect(ingredientsMatchSource(saved({ ...savedBase, parsedWeightGrams: 180 }), preview({ ...previewBase, parsedWeightGrams: null }))).toBe(false);
    expect(ingredientsMatchSource(saved({ ...savedBase, parsedWeightGrams: null }), preview({ ...previewBase, parsedWeightGrams: 180 }))).toBe(false);
  });

  it("ignores ingredient fields that are not shown", () => {
    expect(ingredientsMatchSource(saved(savedBase), preview({ ...previewBase, group: "Dough", notes: "sifted", parseRaw: "different", parseConfidence: "low", order: 42 }))).toBe(true);
  });
});
