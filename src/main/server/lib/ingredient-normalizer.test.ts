import { describe, expect, it } from "vitest";

import { normalizeIngredient } from "./ingredient-normalizer";

describe("normalizeIngredient", () => {
  it("promotes leading count units from parsed ingredient names", () => {
    expect(normalizeIngredient("1 count Hot Dog")).toMatchObject({ name: "Hot Dog", quantity: 1, unit: "count", confidence: "high" });
  });

  it("promotes item aliases to count units", () => {
    expect(normalizeIngredient("2 items apples")).toMatchObject({ name: "apples", quantity: 2, unit: "count", confidence: "high" });
  });

  it("preserves Butterscotch Confetti Squares quantities and non-weight notes", () => {
    expect(normalizeIngredient("1/2 cup peanut butter (smooth)")).toMatchObject({ name: "peanut butter", raw: "1/2 cup peanut butter (smooth)", quantity: 0.5, unit: "cup", notes: "(smooth)", packageSizeLabel: null, parsedWeightGrams: null, confidence: "high" });
    expect(normalizeIngredient("1/4 cup butter")).toMatchObject({ name: "butter", quantity: 0.25, unit: "cup", confidence: "high" });
    expect(normalizeIngredient("1 package (10 oz) butterscotch chips")).toMatchObject({ name: "butterscotch chips", quantity: 1, unit: "package", packageSizeLabel: "10 oz", parsedWeightGrams: 283.495, notes: null, confidence: "high" });
    expect(normalizeIngredient("1 bag (10 oz size) miniature marshmallows (colored variety)")).toMatchObject({ name: "miniature marshmallows", quantity: 1, unit: "bag", packageSizeLabel: "10 oz", parsedWeightGrams: 283.495, notes: "(colored variety)", confidence: "high" });
  });

  it.each([
    ["1 (10 oz) bag butterscotch chips", "bag", "butterscotch chips", 1, "10 oz", 283.495],
    ["1 (200 g) package cream cheese", "package", "cream cheese", 1, "200 g", 200],
    ["2 (14.5 oz) cans crushed tomatoes", "can", "crushed tomatoes", 2, "14.5 oz", 822.1355],
    ["1 10-oz bag chips", "bag", "chips", 1, "10 oz", 283.495],
    ["1 (16 oz) jar salsa", "jar", "salsa", 1, "16 oz", 453.592],
  ])("extracts package weights from %s", (raw, unit, name, quantity, packageSizeLabel, parsedWeightGrams) => {
    expect(normalizeIngredient(raw)).toMatchObject({ name, quantity, unit, packageSizeLabel, parsedWeightGrams, confidence: "high" });
  });

  it("does not confuse a volume parenthetical with a package weight", () => {
    expect(normalizeIngredient("1 stick (1/2 cup) butter")).toMatchObject({ name: "butter", quantity: 1, unit: "stick", packageSizeLabel: null, parsedWeightGrams: null, notes: "(1/2 cup)", confidence: "high" });
  });

  it("uses an inline mass as the total weight of a volume ingredient line", () => {
    expect(normalizeIngredient("1 1/4 cup (250 g) brown sugar")).toMatchObject({ name: "brown sugar", quantity: 1.25, unit: "cup", packageSizeLabel: null, parsedWeightGrams: 250, notes: null, confidence: "high" });
  });

  it("leaves plain counts without a weight", () => {
    expect(normalizeIngredient("2 eggs")).toMatchObject({ name: "eggs", quantity: 2, unit: null, parsedWeightGrams: null, packageSizeLabel: null, confidence: "high" });
  });

  it("does not add extracted package weights to notes", () => {
    const normalized = normalizeIngredient("1 bag (10 oz size) miniature marshmallows (colored variety)");
    expect(normalized.notes).not.toContain("10 oz");
    expect(normalized.notes).toContain("(colored variety)");
  });

  it.each(["1 package (1/0 oz) chocolate", "1 package (4000 oz) chocolate", "1 package (0 oz) chocolate"])(
    "ignores invalid or out-of-range extracted weights in %s",
    (line) => {
      expect(normalizeIngredient(line)).toMatchObject({ packageSizeLabel: null, parsedWeightGrams: null });
    }
  );
});
