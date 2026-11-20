import type { CreateMealInput } from "@/lib/api";
import type { EditableMeal, CalendarMeal } from "@/lib/calendar";

export function buildRunItems(meal: EditableMeal, dates: Date[]): CreateMealInput[] {
  return dates.map((date) => ({
    name: meal.name.trim(),
    // Serialize the selected local civil date at UTC noon. The API reads the
    // UTC date components, so using local noon here would shift dates in UTC+13/14.
    date: new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), 12)).toISOString(),
    mealType: meal.type,
    mealTypeDefinitionId: meal.mealTypeDefinitionId,
    mealSubTypeDefinitionId: meal.mealSubTypeDefinitionId ?? null,
    notes: meal.notes || null,
    ingredients: meal.ingredients,
    description: meal.description || null,
    cuisine: meal.cuisine,
    instructions: meal.instructions,
    servings: meal.servings,
    prepTime: meal.prepTime,
    cookTime: meal.cookTime,
    servingsOverride: meal.servingsOverride,
    recipeId: meal.recipeId,
  }));
}

export function snapshotsFromMeals(meals: CalendarMeal[]) {
  return meals.map((meal) => ({
    name: meal.name,
    date: meal.date,
    mealType: meal.mealType,
    mealTypeDefinitionId: meal.mealTypeDefinitionId,
    mealSubTypeDefinitionId: meal.mealSubTypeDefinitionId ?? null,
    sortOrder: meal.sortOrder,
    notes: meal.notes,
    ingredients: meal.ingredients,
    description: meal.description,
    cuisine: meal.cuisine,
    instructions: meal.instructions,
    servings: meal.servings,
    prepTime: meal.prepTime,
    cookTime: meal.cookTime,
    servingsOverride: meal.servingsOverride,
    recipeId: meal.recipeId,
    recurrenceRunId: meal.recurrenceRunId ?? null,
  }));
}
