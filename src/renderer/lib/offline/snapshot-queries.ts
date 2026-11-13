import { fetchJson, getPreferences, listMealSubTypeDefinitions, listMealTypeProfiles, listRecipes, listUnscheduledMeals, type RecipePayload } from "@/lib/api";
import { toBankMeal, toEditableMeal, toRangeByView, type CalendarMeal } from "@/lib/calendar";
import type { GroceryList } from "@/lib/grocery";
import type { PrepList } from "@/lib/prep-lists";

export const fetchGroceryLists = () => fetchJson<{ data: GroceryList[] }>("/api/grocery-lists").then((response) => response.data);
export const fetchGroceryList = (id: string) => fetchJson<{ data: GroceryList }>(`/api/grocery-lists/${id}`).then((response) => response.data);
export const fetchPreferences = () => getPreferences();
export const fetchMealTypeProfiles = () => listMealTypeProfiles();
export const fetchMealSubTypes = () => listMealSubTypeDefinitions();
export const fetchPrepLists = () => fetchJson<{ data: PrepList[] }>("/api/prep-lists").then((response) => response.data);
export const fetchPrepList = (id: string) => fetchJson<{ data: PrepList }>(`/api/prep-lists/${id}`).then((response) => response.data);
export const fetchUnscheduledMeals = async () => (await listUnscheduledMeals()).map(toBankMeal);
export const fetchMealsInRange = async (fromISO: string, toISO: string) => {
  const path = `/api/meals?from=${encodeURIComponent(fromISO)}&to=${encodeURIComponent(toISO)}`;
  const response = await fetchJson<{ data: CalendarMeal[] }>(path);
  return response.data.map(toEditableMeal);
};
export const fetchAllRecipes = () => listRecipes();
export const fetchRecipeDetail = (id: string) => fetchJson<{ data: RecipePayload }>(`/api/recipes/${id}`).then((response) => response.data);
export function mealsRangeKey(view: "day" | "week" | "month", date: Date) {
  const range = toRangeByView(view, date);
  return ["meals", view, range.from.toISOString(), range.to.toISOString()] as const;
}
