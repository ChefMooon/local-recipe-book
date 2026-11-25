import { describe, expect, it } from "vitest";
import {
  AddMealEventArrowSchema,
  AddMealEventDishesSchema,
  AddMealEventItemSchema,
  CreateMealEventSchema,
  RelinkMealEventDishSchema,
  ReorderMealEventItemsSchema,
  UpdateMealEventArrowSchema,
  UpdateMealEventDishSchema,
  UpdateMealEventItemSchema,
  UpdateMealEventLayoutSchema,
  UpdateMealEventSchema,
  MEAL_EVENT_NOTES_MAX,
} from "./meal-event-schemas";

const base = { date: "2026-12-25", mealType: "dinner", name: "Feast" };

describe("meal event schemas", () => {
  it("validates createEvent", () => {
    expect(CreateMealEventSchema.safeParse(base).success).toBe(true);
    expect(CreateMealEventSchema.safeParse({ ...base, mealIds: ["a"] }).success).toBe(true);
    expect(CreateMealEventSchema.safeParse({ ...base, date: "12/25" }).success).toBe(false);
    expect(CreateMealEventSchema.safeParse({ ...base, name: "" }).success).toBe(false);
    expect(CreateMealEventSchema.safeParse({ ...base, name: "x".repeat(81) }).success).toBe(false);
    expect(CreateMealEventSchema.safeParse({ ...base, extra: 1 }).success).toBe(false);
  });

  it("validates updateEvent", () => {
    expect(UpdateMealEventSchema.safeParse({ name: "A", notes: null }).success).toBe(true);
    expect(UpdateMealEventSchema.safeParse({}).success).toBe(true);
    const notes = `  ${"a".repeat(MEAL_EVENT_NOTES_MAX - 4)}\n `;
    expect(notes).toHaveLength(MEAL_EVENT_NOTES_MAX);
    expect(UpdateMealEventSchema.parse({ notes }).notes).toBe(notes);
    expect(UpdateMealEventSchema.safeParse({ notes: `${notes}x` }).success).toBe(false);
    expect(UpdateMealEventSchema.safeParse({ name: "" }).success).toBe(false);
    expect(UpdateMealEventSchema.safeParse({ name: "x".repeat(81) }).success).toBe(false);
    expect(UpdateMealEventSchema.safeParse({ foo: 1 }).success).toBe(false);
  });

  it("validates dish bodies", () => {
    expect(AddMealEventDishesSchema.safeParse({ mealIds: ["a", "b"] }).success).toBe(true);
    expect(AddMealEventDishesSchema.safeParse({ mealIds: [""] }).success).toBe(false);
    expect(UpdateMealEventDishSchema.safeParse({ posX: 1, posY: 2, detailsVisible: true }).success).toBe(true);
    expect(UpdateMealEventDishSchema.safeParse({ done: true }).success).toBe(true);
    expect(UpdateMealEventDishSchema.safeParse({ done: false }).success).toBe(true);
    expect(UpdateMealEventDishSchema.safeParse({ done: "yes" }).success).toBe(false);
    expect(UpdateMealEventDishSchema.safeParse({ posX: "1" }).success).toBe(false);
    expect(
      UpdateMealEventLayoutSchema.safeParse({ positions: [{ dishId: "a", posX: 0, posY: 0 }] }).success,
    ).toBe(true);
    expect(UpdateMealEventLayoutSchema.safeParse({ positions: [{ dishId: "a", posX: 0 }] }).success).toBe(false);
    expect(RelinkMealEventDishSchema.safeParse({ mealId: "m" }).success).toBe(true);
    expect(RelinkMealEventDishSchema.safeParse({}).success).toBe(false);
  });

  it("validates item bodies", () => {
    expect(AddMealEventItemSchema.safeParse({ text: "Chop", dayOffset: 7, afterItemId: "i" }).success).toBe(true);
    expect(AddMealEventItemSchema.safeParse({ text: "Chop", dayOffset: 8 }).success).toBe(false);
    expect(AddMealEventItemSchema.safeParse({ text: "Chop", dayOffset: -1 }).success).toBe(false);
    expect(AddMealEventItemSchema.safeParse({ text: "Chop", dayOffset: 1.5 }).success).toBe(false);
    expect(AddMealEventItemSchema.safeParse({ text: "x".repeat(501) }).success).toBe(false);
    expect(ReorderMealEventItemsSchema.safeParse({ itemIds: ["a"] }).success).toBe(true);
    expect(ReorderMealEventItemsSchema.safeParse({ itemIds: "a" }).success).toBe(false);
    expect(UpdateMealEventItemSchema.safeParse({ text: "a", dayOffset: 0, done: true }).success).toBe(true);
    expect(UpdateMealEventItemSchema.safeParse({ done: "yes" }).success).toBe(false);
  });

  it("validates arrow bodies", () => {
    expect(AddMealEventArrowSchema.safeParse({ sourceDishId: "a", targetDishId: "b" }).success).toBe(true);
    expect(
      AddMealEventArrowSchema.safeParse({ sourceDishId: "a", sourceItemId: "i", targetDishId: "b" }).success,
    ).toBe(true);
    expect(AddMealEventArrowSchema.safeParse({ sourceDishId: "a" }).success).toBe(false);
    expect(UpdateMealEventArrowSchema.safeParse({ sourceItemId: null }).success).toBe(true);
    expect(UpdateMealEventArrowSchema.safeParse({ sourceItemId: "i" }).success).toBe(true);
    expect(UpdateMealEventArrowSchema.safeParse({}).success).toBe(false);
    expect(UpdateMealEventArrowSchema.safeParse({ sourceItemId: "" }).success).toBe(false);
  });
});
