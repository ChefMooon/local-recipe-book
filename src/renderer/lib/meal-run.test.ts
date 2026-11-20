import { describe, expect, it } from "vitest";

import type { EditableMeal, CalendarMeal } from "@/lib/calendar";
import { buildRunItems, snapshotsFromMeals } from "./meal-run";

const meal: EditableMeal = {
  id: "source", name: " Pasta ", date: new Date(2026, 4, 18), type: "DINNER", sortOrder: 10,
  mealTypeDefinitionId: "dinner", mealTypeDefinition: null, mealSubTypeDefinitionId: null,
  notes: "note", ingredients: [], description: "desc", cuisine: null, instructions: [],
  servings: 2, prepTime: null, cookTime: null, servingsOverride: null, recipeId: null,
  linkedRecipe: null, photoUrl: "/photo", photoDataUrl: "data:image/png;base64,x", photoFileName: "p.png",
};

describe("meal run helpers", () => {
  it("builds normalized copies without copying photos", () => {
    const [copy] = buildRunItems(meal, [new Date(2026, 4, 25)]);
    expect(copy).toMatchObject({ name: "Pasta", mealType: "DINNER", notes: "note" });
    expect(copy.date).toBe("2026-05-25T12:00:00.000Z");
    expect(copy).not.toHaveProperty("photoDataUrl");
    expect(copy).not.toHaveProperty("photoFileName");
  });

  it("serializes the selected civil date safely in UTC+14", () => {
    const previousTz = process.env.TZ;
    try {
      process.env.TZ = "Pacific/Kiritimati";
      const localDate = new Date(2026, 4, 25);
      const [copy] = buildRunItems(meal, [localDate]);
      expect(copy.date).toBe("2026-05-25T12:00:00.000Z");
    } finally {
      if (previousTz === undefined) delete process.env.TZ;
      else process.env.TZ = previousTz;
    }
  });

  it("preserves run membership in deletion snapshots", () => {
    const saved = snapshotsFromMeals([{
      ...meal, id: "copy", name: "Pasta", date: "2026-05-25T04:00:00.000Z", mealType: "DINNER",
      recurrenceRunId: "run-1", notes: "note", linkedRecipe: null,
    } as unknown as CalendarMeal]);
    expect(saved[0]).toMatchObject({ recurrenceRunId: "run-1", date: "2026-05-25T04:00:00.000Z" });
  });
});
