import type { MealSnapshot } from "@/components/meal-plan/use-meal-undo-redo";
import type { EditableMeal } from "@/lib/calendar";

type MealContentSource = Pick<
  EditableMeal,
  | "name"
  | "mealSubTypeDefinitionId"
  | "ingredients"
  | "cuisine"
  | "instructions"
  | "servings"
  | "prepTime"
  | "cookTime"
  | "servingsOverride"
  | "recipeId"
>;

type SnapshotWithoutPhoto = Omit<
  MealSnapshot,
  "photoDataUrl" | "photoFileName"
>;

export function pickMealContentFields(meal: MealContentSource) {
  return {
    name: meal.name,
    mealSubTypeDefinitionId: meal.mealSubTypeDefinitionId ?? null,
    ingredients: meal.ingredients,
    cuisine: meal.cuisine,
    instructions: meal.instructions,
    servings: meal.servings,
    prepTime: meal.prepTime,
    cookTime: meal.cookTime,
    servingsOverride: meal.servingsOverride,
    recipeId: meal.recipeId,
  };
}

export function toMealSnapshot(
  draft: MealSnapshot
): SnapshotWithoutPhoto {
  const hasField = (field: keyof SnapshotWithoutPhoto) =>
    Object.prototype.hasOwnProperty.call(draft, field);

  return {
    name: draft.name,
    date: draft.date,
    mealType: draft.mealType,
    ...(hasField("mealTypeDefinitionId")
      ? { mealTypeDefinitionId: draft.mealTypeDefinitionId }
      : {}),
    ...(hasField("mealSubTypeDefinitionId")
      ? { mealSubTypeDefinitionId: draft.mealSubTypeDefinitionId }
      : {}),
    ...(hasField("sortOrder") ? { sortOrder: draft.sortOrder } : {}),
    notes: draft.notes,
    ingredients: draft.ingredients,
    ...(hasField("description") ? { description: draft.description } : {}),
    ...(hasField("cuisine") ? { cuisine: draft.cuisine } : {}),
    ...(hasField("instructions") ? { instructions: draft.instructions } : {}),
    ...(hasField("servings") ? { servings: draft.servings } : {}),
    ...(hasField("prepTime") ? { prepTime: draft.prepTime } : {}),
    ...(hasField("cookTime") ? { cookTime: draft.cookTime } : {}),
    ...(hasField("servingsOverride")
      ? { servingsOverride: draft.servingsOverride }
      : {}),
    ...(hasField("recipeId") ? { recipeId: draft.recipeId } : {}),
    ...(hasField("recurrenceRunId") ? { recurrenceRunId: draft.recurrenceRunId } : {}),
  };
}
