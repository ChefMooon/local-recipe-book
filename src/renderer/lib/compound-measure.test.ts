import { describe, expect, it } from "vitest";

import { getCompoundAmountLabel } from "./compound-measure";

describe("getCompoundAmountLabel", () => {
  it.each([
    [{ quantity: 1.125, unit: "cup", parseRaw: "1 cup + 2 tbsp cake flour" }, "1 cup + 2 tbsp"],
    [{ quantity: 1.125, unit: "lb", parseRaw: "1 lb + 2 oz flour" }, "1 lb + 2 oz"],
    [{ quantity: 1.042, unit: "cup", parseRaw: "1 cup + 2 tsp flour" }, "1 cup + 2 tsp"],
    [{ quantity: 1.04, unit: "cup", parseRaw: "1 cup + 2 tsp flour" }, "1 cup + 2 tsp"],
  ])("formats a matching compound amount: %j", (ingredient, expected) => {
    expect(getCompoundAmountLabel(ingredient)).toBe(expected);
  });

  it.each([
    { quantity: 2, unit: "cup", parseRaw: "1 cup + 2 tbsp flour" },
    { quantity: 1.125, unit: "lb", parseRaw: "1 cup + 2 tbsp flour" },
    { quantity: 1, unit: "lb", parseRaw: "1 lb + 2 oz flour" },
    { quantity: null, unit: "cup", parseRaw: "1 cup + 2 tbsp flour" },
    { quantity: 1.125, unit: "cup", parseRaw: "" },
    { quantity: 1.125, unit: "cup", parseRaw: null },
    { quantity: 1.125, unit: "cup", parseRaw: "1 lb + 2 oz flour" },
  ])("rejects a non-matching stored ingredient: %j", (ingredient) => {
    expect(getCompoundAmountLabel(ingredient)).toBeNull();
  });

  it("does not depend on the ingredient name", () => {
    expect(getCompoundAmountLabel({ quantity: 1.125, unit: "cup", parseRaw: "1 cup + 2 tbsp renamed ingredient" })).toBe("1 cup + 2 tbsp");
  });
});
