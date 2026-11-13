import type { QueryClient, QueryKey } from "@tanstack/react-query";
import { getOfflineState } from "./offline-store";
import { fetchAllRecipes, fetchGroceryLists, fetchMealSubTypes, fetchMealTypeProfiles, fetchMealsInRange, fetchPreferences, fetchPrepList, fetchPrepLists, fetchRecipeDetail, fetchUnscheduledMeals, mealsRangeKey } from "./snapshot-queries";

const flights = new WeakMap<QueryClient, Promise<void>>();
const TEN_MINUTES = 10 * 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;

export function warmSnapshot(queryClient: QueryClient, options: { date?: Date; delayMs?: number } = {}): Promise<void> {
  const existing = flights.get(queryClient);
  if (existing) return existing;
  const run = async () => {
    let hasRequested = false;
    const online = () => {
      const state = getOfflineState();
      return state.tier === "full" && state.reachability === "online";
    };
    const fetch = async <T>(queryKey: QueryKey, queryFn: () => Promise<T>, staleTime = TEN_MINUTES) => {
      if (!online()) throw new Error("Offline");
      return queryClient.fetchQuery({ queryKey, staleTime, retry: false, queryFn: async () => {
        if (hasRequested && (options.delayMs ?? 400) > 0) await new Promise((resolve) => setTimeout(resolve, options.delayMs ?? 400));
        if (!online()) throw new Error("Offline");
        hasRequested = true;
        return queryFn();
      } });
    };
    try {
      if (!online()) return;
      const groceryLists = await fetch(["grocery-lists"], fetchGroceryLists);
      for (const list of groceryLists) {
        const key = ["grocery-list", list.id];
        if (queryClient.getQueryState(key) === undefined) queryClient.setQueryData(key, list);
      }
      await fetch(["preferences"], fetchPreferences);
      await fetch(["meal-types", "profiles"], fetchMealTypeProfiles);
      await fetch(["meal-sub-types"], fetchMealSubTypes);
      const prepLists = await fetch(["prep-lists"], fetchPrepLists);
      for (const list of prepLists) await fetch(["prep-list", list.id], () => fetchPrepList(list.id));
      await fetch(["meals", "unscheduled"], fetchUnscheduledMeals);
      const today = options.date ?? new Date();
      for (const [view, start, end] of [["week", -2, 4], ["month", -1, 1], ["day", -1, 7]] as const) {
        for (let offset = start; offset <= end; offset++) {
          const date = new Date(today);
          if (view === "month") { date.setDate(1); date.setMonth(date.getMonth() + offset); }
          else date.setDate(date.getDate() + offset * (view === "week" ? 7 : 1));
          const key = mealsRangeKey(view, date);
          await fetch(key, () => fetchMealsInRange(key[2], key[3]));
        }
      }
      const recipes = await fetch(["recipes", "all"], fetchAllRecipes);
      for (const recipe of recipes.slice(0, 500)) await fetch(["recipe", recipe.id], () => fetchRecipeDetail(recipe.id), DAY);
    } catch {
      // Warming is opportunistic; retry on a later run.
    }
  };
  const promise = run().finally(() => flights.delete(queryClient));
  flights.set(queryClient, promise);
  return promise;
}

export function createSnapshotWarmer(
  queryClient: QueryClient,
  options: { delayMs?: number; now?: () => Date } = {},
) {
  return {
    run: () => {
      try {
        return warmSnapshot(queryClient, { date: (options.now ?? (() => new Date()))(), delayMs: options.delayMs });
      } catch {
        // Warming is opportunistic; retry on a later run.
        return Promise.resolve();
      }
    },
  };
}
