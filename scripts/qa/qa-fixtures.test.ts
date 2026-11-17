import { describe, expect, it } from "vitest";
import {
  FixtureError,
  anchorFor,
  createFixtures,
  longGroceryListPayload,
  longRecipePayload,
  nextWeekMeals,
  prepListPayload,
  type FetchLike,
} from "./qa-fixtures.mjs";

interface Call {
  method: string;
  path: string;
  auth: string | undefined;
  body: unknown;
}

function stubFetch(options: { failPath?: string; seed?: boolean; failStatus?: number } = {}) {
  const calls: Call[] = [];
  let counter = 0;
  const fetch: FetchLike = async (input, init) => {
    const path = new URL(input).pathname;
    const method = init?.method ?? "GET";
    calls.push({
      method,
      path,
      auth: init?.headers?.["Authorization"],
      body: init?.body ? JSON.parse(init.body) : undefined,
    });
    if (options.failPath === `${method} ${path}`) {
      return { ok: false, status: options.failStatus ?? 400, text: async () => '{"error":"bad"}' };
    }
    if (method === "GET") {
      const seeded = options.seed === false ? [] : [{ id: `seed-${path}` }];
      return { ok: true, status: 200, text: async () => JSON.stringify({ data: seeded }) };
    }
    counter += 1;
    return { ok: true, status: 201, text: async () => JSON.stringify({ data: { id: `new-${counter}` } }) };
  };
  return { fetch, calls };
}

describe("anchorFor", () => {
  it("finds Monday across a year boundary", () => {
    const anchor = anchorFor(new Date("2026-12-31T12:00:00Z"), "UTC");
    expect(anchor.weekStartMonday).toBe("2026-12-28");
    expect(anchor.nextWeekStart).toBe("2027-01-04");
    expect(anchor.tz).toBe("UTC");
  });

  it("returns the same day when today is Monday", () => {
    expect(anchorFor(new Date("2026-11-16T10:00:00Z"), "UTC").weekStartMonday).toBe("2026-11-16");
  });

  it("treats Sunday as the end of the week", () => {
    expect(anchorFor(new Date("2026-11-15T20:00:00Z"), "UTC").weekStartMonday).toBe("2026-11-09");
  });

  it("uses the local calendar date in a non-UTC timezone", () => {
    const instant = new Date("2026-11-15T20:00:00Z");
    expect(anchorFor(instant, "UTC").weekStartMonday).toBe("2026-11-09");
    // Auckland (UTC+13) is already Monday 16 Nov.
    expect(anchorFor(instant, "Pacific/Auckland").weekStartMonday).toBe("2026-11-16");
    // Los Angeles is still Sunday 15 Nov.
    expect(anchorFor(new Date("2026-11-16T03:00:00Z"), "America/Los_Angeles").weekStartMonday).toBe("2026-11-09");
  });
});

describe("builders", () => {
  it("builds a long recipe matching the create schema requirements", () => {
    const recipe = longRecipePayload();
    expect(recipe.title.length).toBeGreaterThanOrEqual(140);
    expect(recipe.ingredients).toHaveLength(12);
    expect(recipe.instructions).toHaveLength(3);
    expect(Math.max(...recipe.ingredients.map((i) => i.name.length))).toBeGreaterThan(60);
  });

  it("builds 28 next-week meals with the long and single-token cases", () => {
    const meals = nextWeekMeals("2026-11-23", "recipe-1");
    expect(meals).toHaveLength(28);
    expect(new Set(meals.map((m) => m.date)).size).toBe(7);
    expect(meals[0]?.date).toBe("2026-11-23T12:00:00.000Z");
    const types = new Set(meals.map((m) => m.mealType));
    expect(types).toEqual(new Set(["BREAKFAST", "LUNCH", "DINNER", "MORNING_SNACK", "AFTERNOON_SNACK"]));

    const wednesdayDinner = meals.find((m) => m.date.startsWith("2026-11-25") && m.mealType === "DINNER");
    expect(wednesdayDinner?.recipeId).toBe("recipe-1");
    expect(wednesdayDinner?.name.length).toBeGreaterThanOrEqual(140);

    const fridayLunch = meals.find((m) => m.date.startsWith("2026-11-27") && m.mealType === "LUNCH");
    expect(fridayLunch?.name).not.toMatch(/\s/);
    expect(fridayLunch?.name.length).toBeGreaterThanOrEqual(70);
  });

  it("builds grocery and prep payloads", () => {
    const grocery = longGroceryListPayload();
    expect(grocery.name.startsWith("QA long names")).toBe(true);
    expect(grocery.items.every((item) => item.name.length > 0)).toBe(true);
    const prep = prepListPayload();
    expect(prep.sourceMode).toBe("manual");
    expect(prep.items).toHaveLength(2);
  });
});

describe("createFixtures", () => {
  const base = { apiUrl: "http://127.0.0.1:1234/", token: "tok", now: new Date("2026-11-17T12:00:00Z"), tz: "UTC" };

  it("makes no network calls in empty mode", async () => {
    const { fetch, calls } = stubFetch();
    const result = await createFixtures({ ...base, fetch, empty: true });
    expect(calls).toHaveLength(0);
    expect(result.ids.longRecipeId).toBe("");
    expect(result.anchor.nextWeekStart).toBe("2026-11-23");
  });

  it("creates fixtures with bearer auth and reuses the seeded prep list", async () => {
    const { fetch, calls } = stubFetch();
    const result = await createFixtures({ ...base, fetch });
    expect(calls.every((c) => c.auth === "Bearer tok")).toBe(true);
    expect(calls.filter((c) => c.method === "POST" && c.path === "/api/meals")).toHaveLength(28);
    expect(calls.some((c) => c.method === "POST" && c.path === "/api/prep-lists")).toBe(false);
    expect(result.ids.prepListId).toBe("seed-/api/prep-lists");
    expect(result.ids.recipeId).toBe("seed-/api/recipes");
    expect(result.ids.groceryListId).toBe("seed-/api/grocery-lists");
    expect(result.ids.longRecipeId).toMatch(/^new-/);
    expect(result.ids.longGroceryListId).toMatch(/^new-/);
    const mealWithRecipe = calls.find((c) => (c.body as { recipeId?: string } | undefined)?.recipeId);
    expect((mealWithRecipe?.body as { recipeId: string }).recipeId).toBe(result.ids.longRecipeId);
  });

  it("creates a prep list when none exists", async () => {
    const { fetch, calls } = stubFetch({ seed: false });
    const result = await createFixtures({ ...base, fetch });
    expect(calls.some((c) => c.method === "POST" && c.path === "/api/prep-lists")).toBe(true);
    expect(result.ids.prepListId).toMatch(/^new-/);
  });

  it("names the failing request in a FixtureError", async () => {
    const { fetch } = stubFetch({ failPath: "POST /api/grocery-lists", failStatus: 422 });
    const error = await createFixtures({ ...base, fetch }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(FixtureError);
    expect((error as Error).message).toBe(
      'POST /api/grocery-lists (long grocery list): 422 {"error":"bad"}'
    );
  });

  it("treats a pantry failure as non-fatal", async () => {
    const { fetch } = stubFetch({ failPath: "POST /api/pantry" });
    const warnings: string[] = [];
    const result = await createFixtures({ ...base, fetch, warn: (m) => warnings.push(m) });
    expect(result.ids.longRecipeId).toMatch(/^new-/);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/POST \/api\/pantry/);
  });
});
