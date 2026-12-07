import { describe, expect, it } from "vitest";
import { convertIngredient, toBaseUnit } from "./unit-converter";

describe("server convertIngredient", () => {
  it("returns original quantities unchanged in original mode", () => {
    expect(convertIngredient(3.5, "cup", "flour", "original")).toMatchObject({
      quantity: 3.5, unit: "cup", approximate: false, source: "original", needsWeightPrompt: false,
    });
  });

  it("uses exact densities and whole gram rounding", () => {
    expect(convertIngredient(3.5, "cup", "flour", "grams")).toMatchObject({
      quantity: 438, unit: "g", approximate: true, source: "density-estimate",
    });
    expect(convertIngredient(1, "cup", "tomato paste", "grams")).toMatchObject({ quantity: 262, unit: "g" });
  });

  it("does not infer density from a partial ingredient name", () => {
    expect(convertIngredient(1, "cup", "butterscotch chips", "grams")).toMatchObject({
      quantity: 1, unit: "cup", approximate: false, source: "unconverted", needsWeightPrompt: true,
    });
  });

  it("uses user weight before parsed weight and scales stored weights", () => {
    expect(convertIngredient(1, "bag", "chips", "grams", {
      userWeightGrams: 100, parsedWeightGrams: 300, scale: 2,
    })).toMatchObject({ quantity: 200, unit: "g", source: "user-weight" });
  });

  it("uses parsed weight before mass unit and density", () => {
    expect(convertIngredient(1, "oz", "butter", "grams", { parsedWeightGrams: 80 })).toMatchObject({
      quantity: 80, unit: "g", source: "parsed-weight",
    });
    expect(convertIngredient(1, "oz", "butter", "grams")).toMatchObject({
      quantity: 28, unit: "g", source: "parsed-weight", approximate: false,
    });
  });

  it("keeps count and package units in server base-unit conversion", () => {
    expect(toBaseUnit(1, "bag", "butterscotch chips")).toEqual({ quantity: 1, unit: "bag", approximate: false });
    expect(toBaseUnit(1, "can", "tomatoes")).toEqual({ quantity: 1, unit: "can", approximate: false });
    expect(convertIngredient(2, "count", "Eggs", "grams")).toMatchObject({ source: "unconverted", needsWeightPrompt: true });
  });
});
