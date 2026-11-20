import { describe, expect, it } from "vitest";

import { pickMealContentFields, toMealSnapshot } from "./meal-payload";

describe("pickMealContentFields", () => {
  it("copies meal content fields and normalizes a missing subtype id", () => {
    const ingredients = [
      {
        name: "Rice",
        quantity: "1",
        unit: "cup",
        group: null,
        notes: null,
        order: 0,
      },
    ];
    const instructions = ["Cook the rice."];
    const fields = pickMealContentFields({
      name: "Rice bowl",
      mealSubTypeDefinitionId: undefined,
      ingredients,
      cuisine: "Japanese",
      instructions,
      servings: 2,
      prepTime: 10,
      cookTime: 20,
      servingsOverride: null,
      recipeId: "recipe-1",
    });

    expect(fields).toStrictEqual({
      name: "Rice bowl",
      mealSubTypeDefinitionId: null,
      ingredients,
      cuisine: "Japanese",
      instructions,
      servings: 2,
      prepTime: 10,
      cookTime: 20,
      servingsOverride: null,
      recipeId: "recipe-1",
    });
    expect(fields.ingredients).toBe(ingredients);
    expect(fields.instructions).toBe(instructions);
  });
});

describe("toMealSnapshot", () => {
  it("copies present snapshot fields, retains undefined values, and omits photos", () => {
    const ingredients = [
      {
        name: "Rice",
        quantity: "1",
        unit: "cup",
        group: null,
        notes: null,
        order: 0,
      },
    ];
    const draft = {
      name: "Rice bowl",
      date: null,
      mealType: "bank",
      mealTypeDefinitionId: undefined,
      sortOrder: undefined,
      notes: null,
      ingredients,
      description: undefined,
      cuisine: undefined,
      instructions: undefined,
      servings: undefined,
      prepTime: undefined,
      cookTime: undefined,
      servingsOverride: undefined,
      recipeId: undefined,
      photoDataUrl: "data:image/png;base64,abc",
      photoFileName: "meal.png",
      photoUrl: "/api/meals/meal-1/photo",
    };

    const snapshot = toMealSnapshot(draft);

    expect(snapshot).toStrictEqual({
      name: "Rice bowl",
      date: null,
      mealType: "bank",
      mealTypeDefinitionId: undefined,
      sortOrder: undefined,
      notes: null,
      ingredients,
      description: undefined,
      cuisine: undefined,
      instructions: undefined,
      servings: undefined,
      prepTime: undefined,
      cookTime: undefined,
      servingsOverride: undefined,
      recipeId: undefined,
    });
    expect(Object.keys(snapshot)).toEqual([
      "name",
      "date",
      "mealType",
      "mealTypeDefinitionId",
      "sortOrder",
      "notes",
      "ingredients",
      "description",
      "cuisine",
      "instructions",
      "servings",
      "prepTime",
      "cookTime",
      "servingsOverride",
      "recipeId",
    ]);
    expect(Object.hasOwn(snapshot, "mealTypeDefinitionId")).toBe(true);
    expect(Object.hasOwn(snapshot, "photoDataUrl")).toBe(false);
    expect(Object.hasOwn(snapshot, "photoFileName")).toBe(false);
    expect(Object.hasOwn(snapshot, "photoUrl")).toBe(false);
    expect(snapshot.ingredients).toBe(ingredients);
  });

  it("keeps an absent meal-type definition id absent", () => {
    const snapshot = toMealSnapshot({
      name: "Calendar meal",
      date: "2026-05-18T12:00:00.000Z",
      mealType: "breakfast",
      notes: null,
      ingredients: [],
    });

    expect(Object.hasOwn(snapshot, "mealTypeDefinitionId")).toBe(false);
  });

  it("snapshots recurrence membership without including it in plain meal content", () => {
    const snapshot = toMealSnapshot({
      name: "Recurring meal",
      date: "2026-05-18T12:00:00.000Z",
      mealType: "breakfast",
      notes: null,
      ingredients: [],
      recurrenceRunId: "run-1",
    });
    expect(snapshot.recurrenceRunId).toBe("run-1");
    expect(pickMealContentFields({
      name: "Recurring meal",
      mealSubTypeDefinitionId: null,
      ingredients: [],
      cuisine: null,
      instructions: [],
      servings: 2,
      prepTime: null,
      cookTime: null,
      servingsOverride: null,
      recipeId: null,
    })).not.toHaveProperty("recurrenceRunId");
  });
});
