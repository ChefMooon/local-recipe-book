import { describe, expect, it } from "vitest";

import {
  createEmptyMealForSlot,
  createMealSlots,
  compareSlotMeals,
  applySlotOrder,
  formatMealTypeProfileRange,
  filterSlotMeals,
  getDefaultMealTypeProfile,
  getMealRenderKey,
  getNextSlotSortOrder,
  getSortedSlotMeals,
  getMealTypeProfileContexts,
  hasMultipleProfiles,
  hasMealPlanDragTypes,
  insertMealIdRelative,
  isMealInSlot,
  isProfileMuted,
  isSameSlot,
  mealsForDay,
  MEAL_PLAN_DRAG_MIME_TYPE,
  resolveDropTargetSlot,
  resolveMealTypeProfileForDate,
  shiftCalendarDays,
  shiftCalendarMonths,
} from "./calendar";
import type { EditableMeal } from "./calendar";
import type {
  MealTypeDefinitionPayload,
  MealTypeProfilePayload,
} from "@shared/types";

const defaultProfile = getDefaultMealTypeProfile();

const rangedProfile: MealTypeProfilePayload = {
  ...defaultProfile,
  id: "range-profile",
  name: "Range Profile",
  isDefault: false,
  priority: 10,
  startDate: "2026-04-15T00:00:00.000Z",
  endDate: "2026-04-22T00:00:00.000Z",
};

function makeEditableMeal(overrides: Partial<EditableMeal> = {}): EditableMeal {
  return {
    id: "meal-id",
    name: "Meal name",
    date: new Date(2026, 3, 22, 12),
    type: "dinner",
    sortOrder: 0,
    mealTypeDefinitionId: null,
    mealTypeDefinition: null,
    mealSubTypeDefinitionId: null,
    mealSubTypeDefinition: null,
    notes: "",
    ingredients: [],
    description: "",
    cuisine: null,
    instructions: [],
    servings: 2,
    prepTime: null,
    cookTime: null,
    servingsOverride: null,
    recipeId: null,
    photoUrl: null,
    linkedRecipe: null,
    photoDataUrl: null,
    photoMimeType: null,
    photoFileName: null,
    ...overrides,
  };
}

describe("calendar helpers", () => {
  it("reports whether calendar contexts span multiple profiles", () => {
    expect(hasMultipleProfiles([])).toBe(false);

    expect(
      hasMultipleProfiles(
        getMealTypeProfileContexts(
          [new Date(2026, 3, 1), new Date(2026, 3, 10)],
          [defaultProfile]
        )
      )
    ).toBe(false);

    expect(
      hasMultipleProfiles(
        getMealTypeProfileContexts(
          [new Date(2026, 3, 10), new Date(2026, 3, 16)],
          [defaultProfile, rangedProfile]
        )
      )
    ).toBe(true);
  });

  it("exports the meal-plan drag MIME type and recognizes supported drag types", () => {
    expect(MEAL_PLAN_DRAG_MIME_TYPE).toBe(
      "application/x-local-recipe-book-meal-plan-drag"
    );

    const dataTransfer = (types: string[] | undefined) =>
      ({ types } as unknown as DataTransfer);

    expect(
      hasMealPlanDragTypes(dataTransfer([MEAL_PLAN_DRAG_MIME_TYPE]))
    ).toBe(true);
    expect(hasMealPlanDragTypes(dataTransfer(["text/plain"]))).toBe(true);
    expect(hasMealPlanDragTypes(dataTransfer(["text/uri-list"]))).toBe(false);
    expect(hasMealPlanDragTypes(dataTransfer(undefined))).toBe(false);
  });

  it("creates an empty meal using a matching meal type definition", () => {
    const day = new Date(2026, 3, 22, 8, 30);
    const definition: MealTypeDefinitionPayload = {
      id: "definition-dinner",
      profileId: "profile",
      name: "Dinner",
      slug: "dinner",
      color: "#3B5E45",
      enabled: true,
      sortOrder: 30,
      createdAt: "",
      updatedAt: "",
    };

    const meal = createEmptyMealForSlot(day, "dinner", [definition]);

    expect(meal.type).toBe("dinner");
    expect(meal.mealTypeDefinition).toBe(definition);
    expect(meal.mealTypeDefinitionId).toBe(definition.id);
    expect(meal.recurrenceRunId).toBeNull();
    expect(meal.date).toEqual(new Date(2026, 3, 22, 12));
    expect(meal.date).not.toBe(day);
    expect(day).toEqual(new Date(2026, 3, 22, 8, 30));
  });

  it("creates an empty meal without a definition when the type is not configured", () => {
    const meal = createEmptyMealForSlot(
      new Date(2026, 3, 22),
      "snack",
      []
    );

    expect(meal.mealTypeDefinition).toBeNull();
    expect(meal.mealTypeDefinitionId).toBeNull();
  });

  it("mutes only profiles other than a non-null highlighted profile", () => {
    expect(isProfileMuted("highlighted", "other")).toBe(true);
    expect(isProfileMuted("highlighted", "highlighted")).toBe(false);
    expect(isProfileMuted(null, "other")).toBe(false);
    expect(isProfileMuted(undefined, "other")).toBe(false);
  });

  it("uses a meal ID as the render key and falls back to its type, date, and name", () => {
    expect(getMealRenderKey(makeEditableMeal({ id: "persisted-id" }))).toBe(
      "persisted-id"
    );
    expect(
      getMealRenderKey(
        makeEditableMeal({
          id: "",
          type: "dinner",
          date: new Date(2026, 3, 22, 12),
          name: "Soup",
        })
      )
    ).toBe(`dinner-${new Date(2026, 3, 22, 12).toISOString()}-Soup`);
  });

  it("shifts calendar days on a copy", () => {
    const date = new Date(2026, 0, 31, 9, 15);
    const shifted = shiftCalendarDays(date, 1);

    expect(shifted).toEqual(new Date(2026, 1, 1, 9, 15));
    expect(shifted).not.toBe(date);
    expect(date).toEqual(new Date(2026, 0, 31, 9, 15));
  });

  it("shifts calendar months from the first day on a copy", () => {
    const date = new Date(2026, 2, 31, 9, 15);
    const shifted = shiftCalendarMonths(date, -1);

    expect(shifted).toEqual(new Date(2026, 1, 1, 9, 15));
    expect(shifted).not.toBe(date);
    expect(date).toEqual(new Date(2026, 2, 31, 9, 15));
  });
});

describe("meal type profile dates", () => {
  it("formats profile ranges using the stored calendar date", () => {
    expect(formatMealTypeProfileRange(rangedProfile)).toBe("Apr 15 - Apr 22");
  });

  it("resolves profile start and end dates without timezone drift", () => {
    expect(
      resolveMealTypeProfileForDate(new Date(2026, 3, 14, 12), [defaultProfile, rangedProfile]).id
    ).toBe(defaultProfile.id);

    expect(
      resolveMealTypeProfileForDate(new Date(2026, 3, 15, 12), [defaultProfile, rangedProfile]).id
    ).toBe(rangedProfile.id);

    expect(
      resolveMealTypeProfileForDate(new Date(2026, 3, 22, 12), [defaultProfile, rangedProfile]).id
    ).toBe(rangedProfile.id);

    expect(
      resolveMealTypeProfileForDate(new Date(2026, 3, 23, 12), [defaultProfile, rangedProfile]).id
    ).toBe(defaultProfile.id);
  });
});

describe("slot ordering", () => {
  const date = new Date("2026-04-22T12:00:00");
  const otherDate = new Date("2026-04-23T12:00:00");
  const definitions: MealTypeDefinitionPayload[] = [
    {
      id: "definition-dinner",
      profileId: "profile",
      name: "Dinner",
      slug: "dinner",
      color: "#3B5E45",
      enabled: true,
      sortOrder: 30,
      createdAt: "",
      updatedAt: "",
    },
    {
      id: "definition-breakfast",
      profileId: "profile",
      name: "Breakfast",
      slug: "breakfast",
      color: "#E8885A",
      enabled: true,
      sortOrder: 10,
      createdAt: "",
      updatedAt: "",
    },
    {
      id: "definition-lunch",
      profileId: "profile",
      name: "Lunch",
      slug: "lunch",
      color: "#5A7D63",
      enabled: true,
      sortOrder: 20,
      createdAt: "",
      updatedAt: "",
    },
    {
      id: "definition-snack",
      profileId: "profile",
      name: "Snack",
      slug: "snack",
      color: "#6A7C91",
      enabled: false,
      sortOrder: 40,
      createdAt: "",
      updatedAt: "",
    },
  ];

  function makeMeal(
    id: string,
    type: string,
    mealDate: Date,
    sortOrder: number
  ): EditableMeal {
    return {
      id,
      name: id,
      date: mealDate,
      type,
      sortOrder,
      mealTypeDefinitionId: null,
      mealTypeDefinition: null,
      notes: "",
      ingredients: [],
      description: "",
      cuisine: null,
      instructions: [],
      servings: 1,
      prepTime: null,
      cookTime: null,
      servingsOverride: null,
      recipeId: null,
      linkedRecipe: null,
    };
  }

  it("orders by meal-type order, sortOrder, then ascending id", () => {
    const meals = [
      makeMeal("dinner1", "dinner", date, 1),
      makeMeal("meal-2", "breakfast", date, 10),
      makeMeal("breakfast2", "breakfast", date, 20),
      makeMeal("meal-1", "breakfast", date, 10),
      makeMeal("lunch1", "lunch", date, 1),
    ];

    expect(
      mealsForDay(meals, date, definitions).map((meal) => meal.id)
    ).toEqual(["meal-1", "meal-2", "breakfast2", "lunch1", "dinner1"]);
  });

  it("does not mutate the input meal array", () => {
    const meals = [
      makeMeal("dinner1", "dinner", date, 1),
      makeMeal("breakfast1", "breakfast", date, 1),
    ];
    const originalOrder = meals.slice();

    mealsForDay(meals, date, definitions);

    expect(meals).toEqual(originalOrder);
  });

  it("creates ordered slots, includes used disabled types, and excludes other dates", () => {
    const meals = [
      makeMeal("dinner1", "dinner", date, 10),
      makeMeal("breakfast2", "breakfast", date, 20),
      makeMeal("breakfast1", "breakfast", date, 10),
      makeMeal("unknown1", "dessert", date, 10),
      makeMeal("otherday1", "breakfast", otherDate, 1),
    ];

    const slots = createMealSlots(meals, date, definitions);

    expect(slots.map((slot) => slot.type)).toEqual([
      "breakfast",
      "lunch",
      "dinner",
      "dessert",
    ]);
    expect(slots.map((slot) => slot.meals.map((meal) => meal.id))).toEqual([
      ["breakfast1", "breakfast2"],
      [],
      ["dinner1"],
      ["unknown1"],
    ]);
    expect(slots.flatMap((slot) => slot.meals).map((meal) => meal.id)).not.toContain(
      "otherday1"
    );

    const withDisabledType = createMealSlots(
      [...meals, makeMeal("snack1", "snack", date, 5)],
      date,
      definitions
    );

    expect(withDisabledType.map((slot) => slot.type)).toEqual([
      "breakfast",
      "lunch",
      "dinner",
      "snack",
      "dessert",
    ]);
    expect(withDisabledType.find((slot) => slot.type === "snack")?.meals).toEqual([
      expect.objectContaining({ id: "snack1" }),
    ]);
  });
});

describe("slot helpers", () => {
  const date = new Date(2026, 4, 18, 12);
  const otherDate = new Date(2026, 4, 19, 12);

  it("compares slot meals by sortOrder and then plain-string id order", () => {
    const upperId = makeEditableMeal({ id: "B-meal", sortOrder: 10 });
    const lowerId = makeEditableMeal({ id: "a-meal", sortOrder: 10 });
    const later = makeEditableMeal({ id: "first", sortOrder: 20 });

    expect([lowerId, later, upperId].sort(compareSlotMeals)).toEqual([
      upperId,
      lowerId,
      later,
    ]);
  });

  it("compares slot identity by type and calendar day, ignoring time", () => {
    const early = new Date(2026, 4, 18, 1);
    const late = new Date(2026, 4, 18, 23);

    expect(isSameSlot(early, "breakfast", late, "breakfast")).toBe(true);
    expect(isSameSlot(early, "breakfast", late, "dinner")).toBe(false);
    expect(isSameSlot(early, "breakfast", otherDate, "breakfast")).toBe(false);
  });

  it("checks whether a meal belongs to a slot", () => {
    const meal = makeEditableMeal({
      date: new Date(2026, 4, 18, 1),
      type: "breakfast",
    });

    expect(isMealInSlot(meal, date, "breakfast")).toBe(true);
    expect(isMealInSlot(meal, date, "dinner")).toBe(false);
    expect(isMealInSlot(meal, otherDate, "breakfast")).toBe(false);
  });

  it("filters slot meals without changing their input order", () => {
    const meals = [
      makeEditableMeal({ id: "dinner", date, type: "dinner" }),
      makeEditableMeal({ id: "breakfast-late", date, type: "breakfast", sortOrder: 20 }),
      makeEditableMeal({ id: "other-day", date: otherDate, type: "breakfast" }),
      makeEditableMeal({ id: "breakfast-early", date, type: "breakfast", sortOrder: 10 }),
    ];

    expect(
      filterSlotMeals(meals, date, "breakfast").map((meal) => meal.id)
    ).toEqual(["breakfast-late", "breakfast-early"]);
  });

  it("returns sorted slot meals without mutating the source array", () => {
    const meals = [
      makeEditableMeal({ id: "later", date, type: "breakfast", sortOrder: 20 }),
      makeEditableMeal({ id: "earlier", date, type: "breakfast", sortOrder: 10 }),
      makeEditableMeal({ id: "dinner", date, type: "dinner", sortOrder: 1 }),
    ];

    expect(getSortedSlotMeals(meals, date, "breakfast").map((meal) => meal.id)).toEqual([
      "earlier",
      "later",
    ]);
    expect(meals.map((meal) => meal.id)).toEqual(["later", "earlier", "dinner"]);
  });

  it("gets the next sortOrder for a slot or the initial value for an empty slot", () => {
    const meals = [
      makeEditableMeal({ id: "breakfast-first", date, type: "breakfast", sortOrder: 20 }),
      makeEditableMeal({ id: "breakfast-last", date, type: "breakfast", sortOrder: 40 }),
      makeEditableMeal({ id: "other-type", date, type: "dinner", sortOrder: 90 }),
      makeEditableMeal({
        id: "other-day",
        date: otherDate,
        type: "breakfast",
        sortOrder: 100,
      }),
    ];

    expect(getNextSlotSortOrder(meals, date, "breakfast")).toBe(50);
    expect(getNextSlotSortOrder(meals, date, "lunch")).toBe(10);
  });

  it("applies slot order while leaving meals in other slots untouched", () => {
    const slotFirst = makeEditableMeal({
      id: "slot-first",
      date,
      type: "breakfast",
      sortOrder: 50,
    });
    const otherSlot = makeEditableMeal({
      id: "other-slot",
      date,
      type: "dinner",
      sortOrder: 70,
    });
    const slotSecond = makeEditableMeal({
      id: "slot-second",
      date,
      type: "breakfast",
      sortOrder: 90,
    });
    const meals = [slotFirst, otherSlot, slotSecond];
    const reordered = applySlotOrder(meals, date, "breakfast", [
      "slot-second",
      "slot-first",
    ]);

    expect(reordered.map((meal) => meal.id)).toEqual([
      "slot-second",
      "other-slot",
      "slot-first",
    ]);
    expect(reordered.map((meal) => meal.sortOrder)).toEqual([10, 70, 20]);
    expect(reordered[1]).toBe(otherSlot);
  });

  it("resolves normalized slots from slot and meal drop targets", () => {
    const targetDate = new Date(2026, 4, 18, 23);
    const targetMeal = makeEditableMeal({
      id: "target-meal",
      date: targetDate,
      type: "lunch",
    });
    const meals = [targetMeal];

    expect(
      resolveDropTargetSlot(
        {
          kind: "slot",
          slotDate: targetDate.toISOString(),
          slotType: "dinner",
        },
        meals
      )
    ).toEqual({ date: new Date(2026, 4, 18, 12), type: "dinner" });
    expect(
      resolveDropTargetSlot(
        { kind: "meal", mealId: "target-meal", insertAfter: false },
        meals
      )
    ).toEqual({ date: new Date(2026, 4, 18, 12), type: "lunch" });
    expect(
      resolveDropTargetSlot(
        { kind: "meal", mealId: "missing", insertAfter: false },
        meals
      )
    ).toBeNull();
  });

  it("inserts a dragged meal ID before or after a target and returns null if missing", () => {
    const orderedIds = ["meal-a", "meal-b", "meal-c"];

    expect(insertMealIdRelative(orderedIds, "meal-c", "meal-a", false)).toEqual([
      "meal-c",
      "meal-a",
      "meal-b",
    ]);
    expect(insertMealIdRelative(orderedIds, "meal-a", "meal-b", true)).toEqual([
      "meal-b",
      "meal-a",
      "meal-c",
    ]);
    expect(insertMealIdRelative(orderedIds, "meal-a", "missing", false)).toBeNull();
    expect(orderedIds).toEqual(["meal-a", "meal-b", "meal-c"]);
  });
});
