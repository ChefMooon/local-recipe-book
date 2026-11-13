import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { setOfflineState } from "./offline-store";
import { mealsRangeKey } from "./snapshot-queries";
import { createSnapshotWarmer, warmSnapshot } from "./snapshot-warmer";

const calls = vi.hoisted(() => ({ names: [] as string[], fail: "", recipes: 0, gate: null as Promise<void> | null }));
vi.mock("./snapshot-queries", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./snapshot-queries")>();
  const request = async (name: string, result: unknown) => {
    calls.names.push(name);
    if (calls.gate) await calls.gate;
    if (name === calls.fail) throw new Error("429");
    return result;
  };
  return {
    ...actual,
    fetchGroceryLists: () => request("groceries", [{ id: "g1" }, { id: "g2" }]),
    fetchPreferences: () => request("preferences", {}),
    fetchMealTypeProfiles: () => request("profiles", []),
    fetchMealSubTypes: () => request("subtypes", []),
    fetchPrepLists: () => request("prep", [{ id: "p1" }]),
    fetchPrepList: (id: string) => request(`prep:${id}`, { id }),
    fetchUnscheduledMeals: () => request("unscheduled", []),
    fetchMealsInRange: () => request("range", []),
    fetchAllRecipes: () => request("recipes", Array.from({ length: calls.recipes }, (_, i) => ({ id: `${i}` }))),
    fetchRecipeDetail: (id: string) => request(`recipe:${id}`, { id }),
  };
});

describe("snapshot warmer", () => {
  const date = new Date(2026, 4, 15, 12);
  beforeEach(() => {
    calls.names = []; calls.fail = ""; calls.recipes = 0; calls.gate = null;
    setOfflineState({ tier: "full", reachability: "online" });
  });
  it("warms exact keys in order, seeds missing grocery details and caps recipes", async () => {
    calls.recipes = 501;
    const client = new QueryClient();
    client.setQueryData(["grocery-list", "g1"], { id: "g1", edited: true });
    await warmSnapshot(client, { date, delayMs: 0 });
    expect(client.getQueryData(["grocery-list", "g1"])).toEqual({ id: "g1", edited: true });
    expect(client.getQueryData(["grocery-list", "g2"])).toEqual({ id: "g2" });
    expect(calls.names.slice(0, 7)).toEqual(["groceries", "preferences", "profiles", "subtypes", "prep", "prep:p1", "unscheduled"]);
    for (const [view, start, end] of [["week", -2, 4], ["month", -1, 1], ["day", -1, 7]] as const) {
      for (let offset = start; offset <= end; offset++) {
        const d = new Date(date);
        if (view === "month") { d.setDate(1); d.setMonth(d.getMonth() + offset); }
        else d.setDate(d.getDate() + offset * (view === "week" ? 7 : 1));
        expect(client.getQueryData(mealsRangeKey(view, d))).toEqual([]);
      }
    }
    expect(calls.names.filter((name) => name.startsWith("recipe:"))).toHaveLength(500);
    expect(client.getQueryData(["recipe", "499"])).toEqual({ id: "499" });
    expect(client.getQueryData(["recipe", "500"])).toBeUndefined();
  });
  it.each(["pending", "error"] as const)("preserves an existing %s grocery detail query", async (status) => {
    const client = new QueryClient();
    const key = ["grocery-list", "g1"];
    if (status === "pending") {
      client.getQueryCache().build(client, { queryKey: key });
    } else {
      await client.fetchQuery({ queryKey: key, queryFn: () => Promise.reject(new Error("failed")), retry: false }).catch(() => undefined);
    }
    const state = client.getQueryState(key);
    expect(state?.status).toBe(status);
    expect(state?.data).toBeUndefined();
    await warmSnapshot(client, { date, delayMs: 0 });
    expect(client.getQueryState(key)).toBe(state);
    expect(client.getQueryData(["grocery-list", "g2"])).toEqual({ id: "g2" });
  });
  it("stops offline and on a 429", async () => {
    setOfflineState({ reachability: "offline" });
    await warmSnapshot(new QueryClient(), { date, delayMs: 0 });
    expect(calls.names).toEqual([]);
    setOfflineState({ reachability: "online" });
    calls.fail = "profiles";
    await warmSnapshot(new QueryClient(), { date, delayMs: 0 });
    expect(calls.names).toEqual(["groceries", "preferences", "profiles"]);
  });
  it("refreshes prep details after ten minutes and recipe details after a day", async () => {
    const clock = vi.spyOn(Date, "now");
    const start = Date.now();
    clock.mockReturnValue(start);
    try {
      calls.recipes = 1;
      const client = new QueryClient();
      await warmSnapshot(client, { date, delayMs: 0 });
      clock.mockReturnValue(start + 10 * 60 * 1000 + 1);
      await warmSnapshot(client, { date, delayMs: 0 });
      expect(calls.names.filter((name) => name === "prep:p1")).toHaveLength(2);
      expect(calls.names.filter((name) => name === "recipe:0")).toHaveLength(1);
      clock.mockReturnValue(start + 24 * 60 * 60 * 1000 + 1);
      await warmSnapshot(client, { date, delayMs: 0 });
      expect(calls.names.filter((name) => name === "recipe:0")).toHaveLength(2);
    } finally {
      clock.mockRestore();
    }
  });
  it("resolves when the injected clock throws", async () => {
    const warmer = createSnapshotWarmer(new QueryClient(), { now: () => { throw new Error("clock"); } });
    await expect(warmer.run()).resolves.toBeUndefined();
  });
  it("stops when connectivity changes during a run", async () => {
    let release!: () => void;
    calls.gate = new Promise<void>((resolve) => { release = resolve; });
    const run = warmSnapshot(new QueryClient(), { date, delayMs: 0 });
    setOfflineState({ reachability: "offline" });
    calls.gate = null; release();
    await run;
    expect(calls.names).toEqual(["groceries"]);
  });
  it("delays subsequent requests", async () => {
    vi.useFakeTimers();
    try {
      const run = warmSnapshot(new QueryClient(), { date, delayMs: 400 });
      await vi.advanceTimersByTimeAsync(399);
      expect(calls.names).toEqual(["groceries"]);
      await vi.advanceTimersByTimeAsync(1);
      expect(calls.names.slice(0, 2)).toEqual(["groceries", "preferences"]);
      await vi.runAllTimersAsync();
      await run;
    } finally {
      vi.useRealTimers();
    }
  });
  it("shares an in-flight run", async () => {
    let release!: () => void;
    calls.gate = new Promise<void>((resolve) => { release = resolve; });
    const client = new QueryClient();
    const warmer = createSnapshotWarmer(client, { now: () => date, delayMs: 0 });
    const first = warmer.run();
    const second = warmer.run();
    expect(first).toBe(second);
    calls.gate = null; release();
    await first;
    expect(calls.names.filter((name) => name === "groceries")).toHaveLength(1);
  });
});
