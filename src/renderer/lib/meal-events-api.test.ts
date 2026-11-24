// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MealEventGraph, MealEventSummary } from "@shared/meal-event-types";

const fetchJson = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api", () => ({ fetchJson }));
vi.mock("@/lib/use-server-config", () => ({ useServerConfig: () => ({}) }));
vi.mock("@/lib/config", () => ({ isServerConfigReady: () => true }));

import { ENTITY_TO_QUERY_KEYS, invalidateQueriesForEntity } from "./query-invalidation";
import {
  applyOptimisticDishTick,
  applyOptimisticTick,
  buildMealEventDishIndex,
  findEventForSlot,
  getReminderEntriesForDate,
  mealEventGraphKey,
  updateMealEventItem,
  useTickDish,
  useTickItem,
} from "./meal-events-api";

function graph(): MealEventGraph {
  const base = { eventId: "e1", dishId: "d1", sortOrder: 0, dayOffset: 0, createdAt: "", updatedAt: "" };
  const dishBase = {
    eventId: "e1",
    formerMealId: null,
    orphanedAt: null,
    posX: null,
    posY: null,
    detailsVisible: false,
    createdAt: "",
    recipeId: null,
    notes: null,
    description: null,
    servings: null,
    prepTime: null,
    cookTime: null,
  };
  return {
    event: {
      id: "e1",
      name: "Dinner",
      date: "2026-12-25",
      mealType: "DINNER",
      notes: null,
      createdAt: "",
      updatedAt: "",
    },
    dishes: [
      { ...dishBase, id: "d1", mealId: "m1", name: "Salad", sortOrder: 0, doneAt: null },
      {
        ...dishBase,
        id: "d2",
        mealId: "m2",
        name: "Bread",
        sortOrder: 1,
        doneAt: "2026-12-24T10:00:00.000Z",
      },
    ],
    items: [
      { ...base, id: "i1", text: "chop", doneAt: null },
      { ...base, id: "i2", text: "roast", doneAt: "2026-12-24T10:00:00.000Z" },
    ],
    arrows: [],
    availableSlotMeals: [],
  };
}

function summary(over: Partial<MealEventSummary>): MealEventSummary {
  return {
    id: "e1",
    name: "Christmas",
    date: "2026-12-25",
    mealType: "DINNER",
    dishes: [],
    doneCount: 0,
    totalCount: 0,
    undoneByOffset: {},
    ...over,
  };
}

beforeEach(() => {
  fetchJson.mockReset();
});

describe("optimistic tick", () => {
  it("sets and clears doneAt in the graph cache and returns the snapshot for rollback", async () => {
    const queryClient = new QueryClient();
    const key = mealEventGraphKey("e1");
    queryClient.setQueryData(key, graph());

    const ctx = await applyOptimisticTick(queryClient, { eventId: "e1", itemId: "i1", done: true });
    let items = queryClient.getQueryData<MealEventGraph>(key)!.items;
    expect(items[0].doneAt).not.toBeNull();
    expect(ctx.previous?.items[0].doneAt).toBeNull();

    await applyOptimisticTick(queryClient, { eventId: "e1", itemId: "i2", done: false });
    items = queryClient.getQueryData<MealEventGraph>(key)!.items;
    expect(items[1].doneAt).toBeNull();
  });

  it("does nothing when the graph is not cached", async () => {
    const queryClient = new QueryClient();
    const ctx = await applyOptimisticTick(queryClient, { eventId: "x", itemId: "i1", done: true });
    expect(ctx.previous).toBeUndefined();
    expect(queryClient.getQueryData(mealEventGraphKey("x"))).toBeUndefined();
  });
});

describe("useTickItem", () => {
  function setup() {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    queryClient.setQueryData(mealEventGraphKey("e1"), graph());
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client: queryClient }, children);
    return { queryClient, ...renderHook(() => useTickItem(), { wrapper }) };
  }

  it("applies the tick optimistically", async () => {
    let resolve!: (value: unknown) => void;
    fetchJson.mockReturnValue(new Promise((r) => (resolve = r)));
    const { queryClient, result } = setup();

    act(() => result.current.mutate({ eventId: "e1", itemId: "i1", done: true }));
    await waitFor(() =>
      expect(
        queryClient.getQueryData<MealEventGraph>(mealEventGraphKey("e1"))!.items[0].doneAt
      ).not.toBeNull()
    );
    resolve({ data: {} });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
  });

  it("rolls back when the request fails", async () => {
    fetchJson.mockImplementation(async () => {
      throw new Error("boom");
    });
    const { queryClient, result } = setup();

    act(() => result.current.mutate({ eventId: "e1", itemId: "i1", done: true }));
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(
      queryClient.getQueryData<MealEventGraph>(mealEventGraphKey("e1"))!.items[0].doneAt
    ).toBeNull();
  });
});

describe("optimistic dish tick", () => {
  it("sets and clears dish doneAt in the graph cache and returns the snapshot for rollback", async () => {
    const queryClient = new QueryClient();
    const key = mealEventGraphKey("e1");
    queryClient.setQueryData(key, graph());

    const ctx = await applyOptimisticDishTick(queryClient, {
      eventId: "e1",
      dishId: "d1",
      done: true,
    });
    let dishes = queryClient.getQueryData<MealEventGraph>(key)!.dishes;
    expect(dishes[0].doneAt).not.toBeNull();
    expect(ctx.previous?.dishes[0].doneAt).toBeNull();

    await applyOptimisticDishTick(queryClient, {
      eventId: "e1",
      dishId: "d2",
      done: false,
    });
    dishes = queryClient.getQueryData<MealEventGraph>(key)!.dishes;
    expect(dishes[1].doneAt).toBeNull();
  });

  it("does nothing when the graph is not cached", async () => {
    const queryClient = new QueryClient();
    const ctx = await applyOptimisticDishTick(queryClient, {
      eventId: "x",
      dishId: "d1",
      done: true,
    });
    expect(ctx.previous).toBeUndefined();
    expect(queryClient.getQueryData(mealEventGraphKey("x"))).toBeUndefined();
  });
});

describe("useTickDish", () => {
  function setup() {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    queryClient.setQueryData(mealEventGraphKey("e1"), graph());
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client: queryClient }, children);
    return { queryClient, ...renderHook(() => useTickDish(), { wrapper }) };
  }

  it("applies the dish tick optimistically and PATCHes the dish", async () => {
    let resolve!: (value: unknown) => void;
    fetchJson.mockReturnValue(new Promise((r) => (resolve = r)));
    const { queryClient, result } = setup();

    act(() => result.current.mutate({ eventId: "e1", dishId: "d1", done: true }));
    await waitFor(() =>
      expect(
        queryClient.getQueryData<MealEventGraph>(mealEventGraphKey("e1"))!.dishes[0].doneAt
      ).not.toBeNull()
    );
    expect(fetchJson).toHaveBeenCalledWith("/api/meal-events/e1/dishes/d1", {
      method: "PATCH",
      body: JSON.stringify({ done: true }),
    });
    resolve({ data: {} });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
  });

  it("rolls back when the dish tick request fails", async () => {
    fetchJson.mockImplementation(async () => {
      throw new Error("boom");
    });
    const { queryClient, result } = setup();

    act(() => result.current.mutate({ eventId: "e1", dishId: "d1", done: true }));
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(
      queryClient.getQueryData<MealEventGraph>(mealEventGraphKey("e1"))!.dishes[0].doneAt
    ).toBeNull();
  });
});

describe("tick request", () => {
  it("PATCHes the item with {done} and unwraps data", async () => {
    fetchJson.mockResolvedValue({ data: { id: "i1" } });
    await expect(updateMealEventItem("e1", "i1", { done: true })).resolves.toEqual({ id: "i1" });
    expect(fetchJson).toHaveBeenCalledWith("/api/meal-events/e1/items/i1", {
      method: "PATCH",
      body: JSON.stringify({ done: true }),
    });
  });

  it("propagates errors so the hook can roll back", async () => {
    fetchJson.mockImplementation(async () => {
      throw new Error("conflict");
    });
    await expect(updateMealEventItem("e1", "i1", { done: true })).rejects.toMatchObject({ message: "conflict" });
  });
});

describe("helpers", () => {
  it("findEventForSlot matches by day key and normalized meal type", () => {
    const events = [summary({ id: "a" }), summary({ id: "b", date: "2026-12-26", mealType: "LUNCH" })];
    expect(findEventForSlot(events, "2026-12-25", "dinner")?.id).toBe("a");
    expect(findEventForSlot(events, new Date(2026, 11, 26, 12), "Lunch")?.id).toBe("b");
    expect(findEventForSlot(events, "2026-12-25", "LUNCH")).toBeUndefined();
    expect(findEventForSlot(undefined, "2026-12-25", "DINNER")).toBeUndefined();
  });

  it("getReminderEntriesForDate uses date minus offset, ignoring offset 0 and zero counts", () => {
    const events = [summary({ undoneByOffset: { 0: 4, 1: 2, 3: 0, 7: 5 } })];
    expect(getReminderEntriesForDate(events, "2026-12-24")).toEqual([
      { eventId: "e1", eventName: "Christmas", count: 2, offset: 1 },
    ]);
    expect(getReminderEntriesForDate(events, "2026-12-18")).toHaveLength(1);
    expect(getReminderEntriesForDate(events, "2026-12-25")).toEqual([]);
  });

  it("buildMealEventDishIndex maps linked meals only", () => {
    const index = buildMealEventDishIndex([
      summary({
        dishes: [
          { dishId: "d1", mealId: "m1" },
          { dishId: "d2", mealId: null },
        ],
      }),
    ]);
    expect(index.size).toBe(1);
    expect(index.get("m1")).toEqual({ eventId: "e1", dishId: "d1", eventName: "Christmas" });
  });
});

describe("SSE invalidation", () => {
  it("a mealEvent frame invalidates the event queries", async () => {
    expect(ENTITY_TO_QUERY_KEYS.mealEvent).toEqual(["meal-events"]);
    expect(ENTITY_TO_QUERY_KEYS.meal).toContain("meal-events");

    const queryClient = new QueryClient();
    queryClient.setQueryData(mealEventGraphKey("e1"), graph());
    queryClient.setQueryData(["meal-events", "range", "a", "b"], []);
    await invalidateQueriesForEntity(queryClient, "mealEvent");
    expect(queryClient.getQueryState(mealEventGraphKey("e1"))?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(["meal-events", "range", "a", "b"])?.isInvalidated).toBe(true);
  });
});
