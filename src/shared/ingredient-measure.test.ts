import { describe, expect, it } from "vitest";

import { parseCompoundMeasure } from "./ingredient-measure";

describe("parseCompoundMeasure", () => {
  it.each([
    ["1 cup + 2 Tablespoons (133g) cake flour", { first: { quantity: 1, unit: "cup" }, second: { quantity: 2, unit: "tbsp" }, total: 1.125 }],
    ["1 lb + 2 oz flour", { first: { quantity: 1, unit: "lb" }, second: { quantity: 2, unit: "oz" }, total: 1.125 }],
    ["2 tbsp plus 1 tsp sugar", { first: { quantity: 2, unit: "tbsp" }, second: { quantity: 1, unit: "tsp" }, total: 2.333 }],
  ])("parses %s", (raw, expected) => {
    expect(parseCompoundMeasure(raw)).toEqual(expected);
  });

  it.each([
    "1 cup flour",
    "2 cups plus more for dusting",
    "8 oz + 2 tbsp cream",
    "1 cup + 2 tbsp + 1 tsp flour",
    "1-2 cups + 1 tbsp flour",
    "1 cup + 1-2 tbsp flour",
  ])("rejects %s", (raw) => {
    expect(parseCompoundMeasure(raw)).toBeNull();
  });
});
