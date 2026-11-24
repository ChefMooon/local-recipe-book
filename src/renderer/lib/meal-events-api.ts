import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { ApiPaths } from "@shared/api/types";
import { addDaysToKey } from "@shared/meal-event-graph";
import type {
  MealEvent,
  MealEventArrow,
  MealEventDish,
  MealEventGraph,
  MealEventItem,
  MealEventSummary,
} from "@shared/meal-event-types";
import type {
  AddMealEventArrowInput,
  AddMealEventItemInput,
  CreateMealEventInput,
  UpdateMealEventDishInput,
  UpdateMealEventInput,
  UpdateMealEventItemInput,
  UpdateMealEventLayoutInput,
} from "@shared/schemas/meal-event-schemas";

import { fetchJson } from "@/lib/api";
import { toDayKey } from "@/lib/calendar";
import { isServerConfigReady } from "@/lib/config";
import { LIST_REFETCH_INTERVAL_MS } from "@/lib/query-intervals";
import { useServerConfig } from "@/lib/use-server-config";

const MEAL_EVENTS_KEY = ["meal-events"] as const;

export const mealEventGraphKey = (eventId: string) =>
  ["meal-events", "graph", eventId] as const;

const mealEventsRangeKey = (from: string, to: string) =>
  ["meal-events", "range", from, to] as const;

type Deleted = { deleted: true };

function send<T>(path: string, method: string, body?: unknown): Promise<T> {
  return fetchJson<{ data: T }>(path, {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }).then((response) => response.data);
}

export async function listMealEventsInRange(from: string, to: string) {
  const params = new URLSearchParams({ from, to });
  const response = await fetchJson<{ data: MealEventSummary[] }>(
    `${ApiPaths.mealEvents}?${params.toString()}`
  );
  return response.data;
}

export async function getMealEventGraph(eventId: string) {
  const response = await fetchJson<{ data: MealEventGraph }>(ApiPaths.mealEvent(eventId));
  return response.data;
}

export const createMealEvent = (input: CreateMealEventInput) =>
  send<MealEventGraph>(ApiPaths.mealEvents, "POST", input);

export const updateMealEvent = (eventId: string, input: UpdateMealEventInput) =>
  send<MealEvent>(ApiPaths.mealEvent(eventId), "PATCH", input);

export const deleteMealEvent = (eventId: string) =>
  send<Deleted>(ApiPaths.mealEvent(eventId), "DELETE");

export const addMealEventDishes = (eventId: string, mealIds: string[]) =>
  send<MealEventDish[]>(ApiPaths.mealEventDishes(eventId), "POST", { mealIds });

export const removeMealEventDish = (eventId: string, dishId: string) =>
  send<Deleted>(ApiPaths.mealEventDish(eventId, dishId), "DELETE");

export const updateMealEventDish = (
  eventId: string,
  dishId: string,
  input: UpdateMealEventDishInput
) => send<MealEventDish>(ApiPaths.mealEventDish(eventId, dishId), "PATCH", input);

export const updateMealEventLayout = (eventId: string, input: UpdateMealEventLayoutInput) =>
  send<{ updated: number }>(ApiPaths.mealEventLayout(eventId), "PATCH", input);

export const resetMealEventDishChecklist = (eventId: string, dishId: string) =>
  send<MealEventItem[]>(ApiPaths.mealEventDishResetChecklist(eventId, dishId), "POST");

export const relinkMealEventDish = (dishId: string, mealId: string) =>
  send<MealEventDish>(ApiPaths.mealEventDishRelink(dishId), "POST", { mealId });

export const addMealEventItem = (
  eventId: string,
  dishId: string,
  input: AddMealEventItemInput
) => send<MealEventItem>(ApiPaths.mealEventDishItems(eventId, dishId), "POST", input);

export const updateMealEventItem = (
  eventId: string,
  itemId: string,
  input: UpdateMealEventItemInput
) => send<MealEventItem>(ApiPaths.mealEventItem(eventId, itemId), "PATCH", input);

export const deleteMealEventItem = (eventId: string, itemId: string) =>
  send<Deleted>(ApiPaths.mealEventItem(eventId, itemId), "DELETE");

export const reorderMealEventItems = (eventId: string, dishId: string, itemIds: string[]) =>
  send<MealEventItem[]>(ApiPaths.mealEventDishItemsReorder(eventId, dishId), "PATCH", {
    itemIds,
  });

export const addMealEventArrow = (eventId: string, input: AddMealEventArrowInput) =>
  send<MealEventArrow>(ApiPaths.mealEventArrows(eventId), "POST", input);

export const updateMealEventArrow = (
  eventId: string,
  arrowId: string,
  sourceItemId: string | null
) => send<MealEventArrow>(ApiPaths.mealEventArrow(eventId, arrowId), "PATCH", { sourceItemId });

export const deleteMealEventArrow = (eventId: string, arrowId: string) =>
  send<Deleted>(ApiPaths.mealEventArrow(eventId, arrowId), "DELETE");

function useApiReady() {
  return isServerConfigReady(useServerConfig());
}

/** Events whose day falls in [from, to]; pass `to` plus 7 days so reminders for later events appear. */
export function useMealEventsInRange(from: string, to: string) {
  const apiReady = useApiReady();
  return useQuery({
    queryKey: mealEventsRangeKey(from, to),
    enabled: apiReady,
    refetchInterval: LIST_REFETCH_INTERVAL_MS,
    queryFn: () => listMealEventsInRange(from, to),
  });
}

export function useMealEventGraph(eventId: string | null | undefined, options: { live?: boolean } = {}) {
  const apiReady = useApiReady();
  return useQuery({
    queryKey: mealEventGraphKey(eventId ?? ""),
    enabled: apiReady && Boolean(eventId),
    refetchInterval: options.live ? LIST_REFETCH_INTERVAL_MS : false,
    queryFn: () => getMealEventGraph(eventId as string),
  });
}

function useEventMutation<TVariables, TResult>(mutationFn: (variables: TVariables) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSettled: () => queryClient.invalidateQueries({ queryKey: MEAL_EVENTS_KEY }),
  });
}

export const useCreateMealEvent = () => useEventMutation(createMealEvent);

export const useUpdateMealEvent = () =>
  useEventMutation((v: { eventId: string; input: UpdateMealEventInput }) =>
    updateMealEvent(v.eventId, v.input)
  );

export const useDeleteMealEvent = () => useEventMutation(deleteMealEvent);

export const useAddMealEventDishes = () =>
  useEventMutation((v: { eventId: string; mealIds: string[] }) =>
    addMealEventDishes(v.eventId, v.mealIds)
  );

export const useRemoveMealEventDish = () =>
  useEventMutation((v: { eventId: string; dishId: string }) =>
    removeMealEventDish(v.eventId, v.dishId)
  );

export const useUpdateMealEventDish = () =>
  useEventMutation((v: { eventId: string; dishId: string; input: UpdateMealEventDishInput }) =>
    updateMealEventDish(v.eventId, v.dishId, v.input)
  );

export function useUpdateMealEventLayout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (v: { eventId: string; input: UpdateMealEventLayoutInput }) =>
      updateMealEventLayout(v.eventId, v.input),
    onSuccess: (_data, v) => {
      const byId = new Map(v.input.positions.map((p) => [p.dishId, p]));
      queryClient.setQueryData<MealEventGraph>(mealEventGraphKey(v.eventId), (previous) =>
        previous
          ? {
              ...previous,
              dishes: previous.dishes.map((dish) => {
                const next = byId.get(dish.id);
                return next ? { ...dish, posX: next.posX, posY: next.posY } : dish;
              }),
            }
          : previous
      );
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: MEAL_EVENTS_KEY }),
  });
}

export function useMarkDishDone() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (v: { eventId: string; itemIds: string[] }) => {
      const results = await Promise.allSettled(
        v.itemIds.map((itemId) => updateMealEventItem(v.eventId, itemId, { done: true }))
      );
      const failed = results.find(
        (result): result is PromiseRejectedResult => result.status === "rejected"
      );
      if (failed) throw failed.reason;
      return results.map((result) => (result as PromiseFulfilledResult<MealEventItem>).value);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: MEAL_EVENTS_KEY }),
  });
}

export const useResetMealEventDishChecklist = () =>
  useEventMutation((v: { eventId: string; dishId: string }) =>
    resetMealEventDishChecklist(v.eventId, v.dishId)
  );

export type OpenMealEventHandler = (eventId: string, view?: "list", dayKey?: string) => void;

export const useAddMealEventItem = () =>
  useEventMutation((v: { eventId: string; dishId: string; input: AddMealEventItemInput }) =>
    addMealEventItem(v.eventId, v.dishId, v.input)
  );

export const useUpdateMealEventItem = () =>
  useEventMutation((v: { eventId: string; itemId: string; input: UpdateMealEventItemInput }) =>
    updateMealEventItem(v.eventId, v.itemId, v.input)
  );

export const useDeleteMealEventItem = () =>
  useEventMutation((v: { eventId: string; itemId: string }) =>
    deleteMealEventItem(v.eventId, v.itemId)
  );

export const useReorderMealEventItems = () =>
  useEventMutation((v: { eventId: string; dishId: string; itemIds: string[] }) =>
    reorderMealEventItems(v.eventId, v.dishId, v.itemIds)
  );

export const useAddMealEventArrow = () =>
  useEventMutation((v: { eventId: string; input: AddMealEventArrowInput }) =>
    addMealEventArrow(v.eventId, v.input)
  );

export const useUpdateMealEventArrow = () =>
  useEventMutation((v: { eventId: string; arrowId: string; sourceItemId: string | null }) =>
    updateMealEventArrow(v.eventId, v.arrowId, v.sourceItemId)
  );

export const useDeleteMealEventArrow = () =>
  useEventMutation((v: { eventId: string; arrowId: string }) =>
    deleteMealEventArrow(v.eventId, v.arrowId)
  );

type TickVariables = { eventId: string; itemId: string; done: boolean };

/** Ticks or unticks a step. The graph cache is updated optimistically and rolled back on error. */
export function useTickItem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (v: TickVariables) => updateMealEventItem(v.eventId, v.itemId, { done: v.done }),
    onMutate: (v) => applyOptimisticTick(queryClient, v),
    onError: (_error, v, context) => {
      if (context?.previous) {
        queryClient.setQueryData(mealEventGraphKey(v.eventId), context.previous);
      }
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: MEAL_EVENTS_KEY }),
  });
}

export async function applyOptimisticTick(queryClient: QueryClient, v: TickVariables) {
  const key = mealEventGraphKey(v.eventId);
  await queryClient.cancelQueries({ queryKey: key });
  const previous = queryClient.getQueryData<MealEventGraph>(key);
  if (previous) {
    const doneAt = v.done ? new Date().toISOString() : null;
    queryClient.setQueryData<MealEventGraph>(key, {
      ...previous,
      items: previous.items.map((item) => (item.id === v.itemId ? { ...item, doneAt } : item)),
    });
  }
  return { previous };
}

type TickDishVariables = { eventId: string; dishId: string; done: boolean };

/** Ticks or unticks a 0-step dish. The graph cache is updated optimistically and rolled back on error. */
export function useTickDish() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (v: TickDishVariables) => updateMealEventDish(v.eventId, v.dishId, { done: v.done }),
    onMutate: (v) => applyOptimisticDishTick(queryClient, v),
    onError: (_error, v, context) => {
      if (context?.previous) {
        queryClient.setQueryData(mealEventGraphKey(v.eventId), context.previous);
      }
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: MEAL_EVENTS_KEY }),
  });
}

export async function applyOptimisticDishTick(queryClient: QueryClient, v: TickDishVariables) {
  const key = mealEventGraphKey(v.eventId);
  await queryClient.cancelQueries({ queryKey: key });
  const previous = queryClient.getQueryData<MealEventGraph>(key);
  if (previous) {
    const doneAt = v.done ? new Date().toISOString() : null;
    queryClient.setQueryData<MealEventGraph>(key, {
      ...previous,
      dishes: previous.dishes.map((dish) => (dish.id === v.dishId ? { ...dish, doneAt } : dish)),
    });
  }
  return { previous };
}

// Meal types are compared the way the server stores them: upper-case with underscores.
function normalizeMealType(value: string): string {
  return value
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toUpperCase();
}

/** The event pinned to a (day, meal type) slot, if any. `date` is a calendar Date or a YYYY-MM-DD key. */
export function findEventForSlot(
  events: readonly MealEventSummary[] | undefined,
  date: Date | string,
  mealType: string
): MealEventSummary | undefined {
  const dateKey = toDayKey(date);
  const type = normalizeMealType(mealType);
  return events?.find(
    (event) => event.date === dateKey && normalizeMealType(event.mealType) === type
  );
}

export type ReminderEntry = {
  eventId: string;
  eventName: string;
  count: number;
  /** Days before the event that the steps are due. */
  offset: number;
};

/** Steps due on `dateKey` ahead of their event day (offset days earlier). */
export function getReminderEntriesForDate(
  events: readonly MealEventSummary[] | undefined,
  dateKey: string
): ReminderEntry[] {
  const entries: ReminderEntry[] = [];
  for (const event of events ?? []) {
    for (const [rawOffset, count] of Object.entries(event.undoneByOffset)) {
      const offset = Number(rawOffset);
      if (offset > 0 && count > 0 && addDaysToKey(event.date, -offset) === dateKey) {
        entries.push({ eventId: event.id, eventName: event.name, count, offset });
      }
    }
  }
  return entries;
}

export type MealEventDishRef = { eventId: string; dishId: string; eventName: string };

/** Maps each linked meal id to the event dish that uses it. */
export function buildMealEventDishIndex(
  events: readonly MealEventSummary[] | undefined
): Map<string, MealEventDishRef> {
  const index = new Map<string, MealEventDishRef>();
  for (const event of events ?? []) {
    for (const dish of event.dishes) {
      if (dish.mealId) {
        index.set(dish.mealId, { eventId: event.id, dishId: dish.dishId, eventName: event.name });
      }
    }
  }
  return index;
}
