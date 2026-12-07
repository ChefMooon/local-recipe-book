import { describe, expect, it } from "vitest";
import { convertIngredient } from "./recipe-units";

describe("shared recipe unit conversion", () => {
  it("preserves original values and package labels in original mode", () => {
    expect(convertIngredient(1, "bag", "marshmallows", "original", { packageSizeLabel: "10 oz" })).toEqual({
      quantity: 1, unit: "bag", packageSizeLabel: "10 oz", approximate: false, source: "original", needsWeightPrompt: false,
    });
  });

  it("estimates exact peanut butter and butter names", () => {
    expect(convertIngredient(0.5, "cup", "peanut butter", "grams")).toMatchObject({
      quantity: 135, unit: "g", approximate: true, source: "density-estimate",
    });
    expect(convertIngredient(0.25, "cup", "butter", "grams")).toMatchObject({
      quantity: 57, unit: "g", approximate: true, source: "density-estimate",
    });
  });

  it("does not apply butter density to butterscotch", () => {
    expect(convertIngredient(1, "cup", "butterscotch chips", "grams")).toMatchObject({
      quantity: 1, unit: "cup", source: "unconverted", approximate: false, needsWeightPrompt: true,
    });
  });

  it("prefers parsed package weight and prompts on pure counts and unknown volumes", () => {
    expect(convertIngredient(1, "package", "butterscotch chips", "grams", { parsedWeightGrams: 283.495 }))
      .toMatchObject({ quantity: 283, unit: "g", source: "parsed-weight" });
    expect(convertIngredient(2, "count", "eggs", "grams")).toMatchObject({ source: "unconverted", needsWeightPrompt: true, approximate: false });
    expect(convertIngredient(1, "cup", "mystery ingredient", "grams")).toMatchObject({ source: "unconverted", needsWeightPrompt: true, approximate: false });
  });

  it("prefers user weight over parsed weight and scales with servings", () => {
    expect(convertIngredient(1, "bag", "marshmallows", "grams", {
      userWeightGrams: 200, parsedWeightGrams: 283.495, scale: 1.5,
    })).toMatchObject({ quantity: 300, unit: "g", source: "user-weight", approximate: false });
  });
});
