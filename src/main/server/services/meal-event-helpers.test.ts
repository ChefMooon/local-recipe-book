import { describe, expect, it } from "vitest";
import {
  formatDay,
  parseSteps,
  toArrow,
  toDish,
  toDishView,
  toEvent,
  toItem,
  toSlotDate,
} from "./meal-event-helpers";

const date = new Date("2026-12-25T12:00:00.000Z");
const dish: Parameters<typeof toDish>[0] = {
  id: "d",
  eventId: "e",
  mealId: "m",
  formerMealId: null,
  orphanedAt: null,
  posX: 5,
  posY: 6,
  detailsVisible: true,
  doneAt: date,
  sortOrder: 1,
  createdAt: date,
};

describe("meal event mapping helpers", () => {
  it("parses step arrays and rejects invalid input", () => {
    expect(parseSteps("{")).toEqual([]);
    expect(parseSteps("{}")).toEqual([]);
    expect(
      parseSteps(JSON.stringify(["  roast  ", "  ", 4, "x".repeat(510)]))
    ).toEqual(["roast", "x".repeat(500)]);
  });

  it("maps dates, event, dish, item and arrow rows", () => {
    const iso = date.toISOString();
    expect(formatDay(date)).toBe("2026-12-25");
    expect(formatDay(toSlotDate("2026-12-25"))).toBe("2026-12-25");
    expect(
      toEvent({
        id: "e",
        name: "Dinner",
        date,
        mealType: "DINNER",
        notes: null,
        createdAt: date,
        updatedAt: date,
      })
    ).toEqual({
      id: "e",
      name: "Dinner",
      date: "2026-12-25",
      mealType: "DINNER",
      notes: null,
      createdAt: iso,
      updatedAt: iso,
    });
    expect(toDish(dish)).toEqual({ ...dish, doneAt: iso, createdAt: iso });
    expect(
      toItem({
        id: "i",
        eventId: "e",
        dishId: "d",
        text: "Cook",
        sortOrder: 0,
        dayOffset: 1,
        doneAt: null,
        createdAt: date,
        updatedAt: date,
      })
    ).toEqual({
      id: "i",
      eventId: "e",
      dishId: "d",
      text: "Cook",
      sortOrder: 0,
      dayOffset: 1,
      doneAt: null,
      createdAt: iso,
      updatedAt: iso,
    });
    expect(
      toArrow({
        id: "a",
        eventId: "e",
        sourceDishId: "d",
        sourceItemId: null,
        targetDishId: "d2",
        createdAt: date,
      })
    ).toEqual({
      id: "a",
      eventId: "e",
      sourceDishId: "d",
      sourceItemId: null,
      targetDishId: "d2",
      createdAt: iso,
    });
  });

  it("uses meal overrides, recipe fallbacks and nulls for a missing meal", () => {
    const meal = {
      name: "Soup",
      notes: "note",
      description: "  ",
      servingsOverride: null,
      servings: 3,
      prepTime: null,
      cookTime: 20,
      recipe: {
        id: "r",
        description: "Recipe",
        servings: 4,
        prepTime: 10,
        cookTime: 30,
      },
    } as Parameters<typeof toDishView>[1];
    expect(toDishView(dish, meal)).toMatchObject({
      recipeId: "r",
      description: "Recipe",
      servings: 4,
      prepTime: 10,
      cookTime: 20,
    });
    expect(
      toDishView(dish, {
        ...meal!,
        description: "Meal",
        servingsOverride: 2,
        prepTime: 5,
      })
    ).toMatchObject({ description: "Meal", servings: 2, prepTime: 5 });
    expect(toDishView(dish, undefined)).toMatchObject({
      name: null,
      recipeId: null,
      description: null,
      servings: null,
      prepTime: null,
      cookTime: null,
    });
  });
});
