/**
 * API-created fixtures for the page QA harness (`npm run qa:pages`).
 *
 * Adds long-name / next-week data relative to "today" on top of the seed so
 * pages can be screenshot against realistic overflow cases. Payloads mirror
 * the real zod schemas under src/main/server/routes and src/shared/schemas.
 */

export interface Anchor {
  /** Local calendar date (YYYY-MM-DD) of this week's Monday in `tz`. */
  weekStartMonday: string;
  /** Local calendar date (YYYY-MM-DD) of next week's Monday in `tz`. */
  nextWeekStart: string;
  capturedAt: string;
  tz: string;
}

export interface FixtureIds {
  recipeId: string;
  groceryListId: string;
  longGroceryListId: string;
  prepListId: string;
  longRecipeId: string;
}

export interface FixtureResult {
  ids: FixtureIds;
  anchor: Anchor;
}

export type FetchLike = (
  input: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string }
) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

export class FixtureError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FixtureError";
  }
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function formatYmd(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function addDays(ymd: string, days: number): string {
  const [y, m, d] = ymd.split("-").map(Number) as [number, number, number];
  return formatYmd(Date.UTC(y, m - 1, d + days));
}

/** Local calendar date and weekday of `now` in `tz`, week anchored on Monday. */
export function anchorFor(now: Date, tz: string): Anchor {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
  }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  const localYmd = `${get("year")}-${get("month")}-${get("day")}`;
  const weekday = WEEKDAYS.indexOf(get("weekday"));
  if (weekday < 0 || !/^\d{4}-\d{2}-\d{2}$/.test(localYmd)) {
    throw new Error(`Unable to resolve local date for timezone ${tz}`);
  }
  const sinceMonday = (weekday + 6) % 7;
  const weekStartMonday = addDays(localYmd, -sinceMonday);
  return {
    weekStartMonday,
    nextWeekStart: addDays(weekStartMonday, 7),
    capturedAt: now.toISOString(),
    tz,
  };
}

export const LONG_RECIPE_TITLE =
  "QA Extraordinarily Long Slow-Braised Heritage Pork Shoulder with Roasted Garlic, Smoked Paprika, " +
  "Caramelised Onions and a Very Long Winded Title That Keeps Going";

export const LONG_INGREDIENT_NAME =
  "extra-virgin cold-pressed single-estate organic olive oil from the hills above a very small village";

export const SINGLE_TOKEN_MEAL_NAME = "Supercalifragilisticexpialidocious".padEnd(70, "x");

export function longRecipePayload() {
  const names: Array<[string, number, string]> = [
    ["flour", 2, "cup"],
    ["sugar", 1, "cup"],
    ["salt", 1, "tsp"],
    ["butter", 100, "g"],
    ["eggs", 3, "piece"],
    ["milk", 250, "ml"],
    ["garlic", 4, "clove"],
    ["onion", 2, "piece"],
    ["smoked paprika", 1, "tbsp"],
    ["black pepper", 1, "tsp"],
    ["pork shoulder", 1, "kg"],
  ];
  return {
    title: LONG_RECIPE_TITLE,
    description: "QA fixture recipe with deliberately long text for overflow checks.",
    servings: 4,
    prepTime: 20,
    cookTime: 180,
    ingredients: [
      ...names.map(([name, quantity, unit], order) => ({ name, quantity, unit, order })),
      { name: LONG_INGREDIENT_NAME, quantity: 3, unit: "tbsp", order: names.length },
    ],
    instructions: [
      "Season the pork generously and rest it at room temperature for thirty minutes.",
      "Sear on all sides, add aromatics, cover and braise low and slow until fork tender.",
      "Rest, shred, and serve with the reduced braising liquid spooned over the top.",
    ],
    tags: ["qa-fixture"],
  };
}

function mealDate(ymd: string): string {
  return `${ymd}T12:00:00.000Z`;
}

export function nextWeekMeals(nextWeekStart: string, longRecipeId: string) {
  const meals: Array<{
    name: string;
    date: string;
    mealType: string;
    recipeId?: string;
  }> = [];
  for (let day = 0; day < 7; day += 1) {
    const date = mealDate(addDays(nextWeekStart, day));
    const dayName = WEEKDAYS[(day + 1) % 7];
    meals.push({ name: `QA ${dayName} Breakfast`, date, mealType: "BREAKFAST" });
    meals.push({
      name: `QA ${dayName} ${day % 2 === 0 ? "Morning" : "Afternoon"} Snack`,
      date,
      mealType: day % 2 === 0 ? "MORNING_SNACK" : "AFTERNOON_SNACK",
    });
    meals.push(
      day === 4
        ? { name: SINGLE_TOKEN_MEAL_NAME, date, mealType: "LUNCH" }
        : { name: `QA ${dayName} Lunch`, date, mealType: "LUNCH" }
    );
    meals.push(
      day === 2
        ? { name: LONG_RECIPE_TITLE, date, mealType: "DINNER", recipeId: longRecipeId }
        : { name: `QA ${dayName} Dinner`, date, mealType: "DINNER" }
    );
  }
  return meals;
}

export function longGroceryListPayload() {
  const long = (n: number) =>
    `QA long grocery item ${n} with an exceptionally verbose name that should wrap or truncate cleanly on narrow screens`;
  return {
    name: "QA long names for the grocery list page overflow and wrapping checks",
    items: [
      { name: long(1), qty: "2", unit: "kg", category: "Produce", notes: "A long note ".repeat(8).trim() },
      { name: long(2), qty: "1", unit: "l", category: "Dairy" },
      { name: SINGLE_TOKEN_MEAL_NAME, qty: "3", category: "Pantry" },
      { name: long(3), qty: "500", unit: "g", category: "Meat", meal: LONG_RECIPE_TITLE },
      { name: "Salt", qty: "1", category: "Pantry" },
    ],
  };
}

export function prepListPayload() {
  return {
    name: "QA prep list",
    sourceMode: "manual" as const,
    items: [
      { kind: "ingredient" as const, name: "Dice onions", qty: "2", unit: "piece" },
      { kind: "task" as const, name: "Marinate the pork overnight" },
    ],
  };
}

export function pantryPayload() {
  return {
    name: "QA long pantry item with a very long descriptive name",
    category: "Pantry",
    stockMode: "track-quantity" as const,
    locations: [{ location: "Pantry", quantity: 2, unit: "kg" }],
  };
}

export interface CreateFixturesOptions {
  fetch: FetchLike;
  apiUrl: string;
  token: string;
  empty?: boolean;
  now?: Date;
  tz?: string;
  /** Called with non-fatal warnings (best-effort pantry failure). */
  warn?: (message: string) => void;
}

export async function createFixtures(options: CreateFixturesOptions): Promise<FixtureResult> {
  const tz = options.tz ?? process.env["TZ"] ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const anchor = anchorFor(options.now ?? new Date(), tz);

  if (options.empty) {
    return {
      ids: { recipeId: "", groceryListId: "", longGroceryListId: "", prepListId: "", longRecipeId: "" },
      anchor,
    };
  }

  const base = options.apiUrl.replace(/\/+$/, "");
  const headers = {
    Authorization: `Bearer ${options.token}`,
    "Content-Type": "application/json",
  };

  async function call(method: "GET" | "POST", path: string, label: string, body?: unknown) {
    let response;
    try {
      response = await options.fetch(`${base}${path}`, {
        method,
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new FixtureError(`${method} ${path} (${label}): request failed ${message}`);
    }
    const text = await response.text();
    if (!response.ok) {
      throw new FixtureError(`${method} ${path} (${label}): ${response.status} ${text.slice(0, 500)}`);
    }
    try {
      return (JSON.parse(text) as { data?: unknown }).data;
    } catch {
      throw new FixtureError(`${method} ${path} (${label}): ${response.status} non-JSON body ${text.slice(0, 200)}`);
    }
  }

  const firstId = (data: unknown): string => {
    const first = Array.isArray(data) ? (data[0] as { id?: unknown } | undefined) : undefined;
    return typeof first?.id === "string" ? first.id : "";
  };
  const idOf = (data: unknown, label: string): string => {
    const id = (data as { id?: unknown } | undefined)?.id;
    if (typeof id !== "string" || !id) {
      throw new FixtureError(`${label}: response had no id`);
    }
    return id;
  };

  const recipeId = firstId(await call("GET", "/api/recipes", "seed recipes"));
  const groceryListId = firstId(await call("GET", "/api/grocery-lists", "seed grocery lists"));
  let prepListId = firstId(await call("GET", "/api/prep-lists", "seed prep lists"));

  const longRecipeId = idOf(
    await call("POST", "/api/recipes", "long recipe", longRecipePayload()),
    "long recipe"
  );

  for (const meal of nextWeekMeals(anchor.nextWeekStart, longRecipeId)) {
    await call("POST", "/api/meals", `next-week meal ${meal.name.slice(0, 30)}`, meal);
  }

  const longGroceryListId = idOf(
    await call("POST", "/api/grocery-lists", "long grocery list", longGroceryListPayload()),
    "long grocery list"
  );

  if (!prepListId) {
    prepListId = idOf(await call("POST", "/api/prep-lists", "prep list", prepListPayload()), "prep list");
  }

  try {
    await call("POST", "/api/pantry", "pantry item", pantryPayload());
  } catch (error) {
    (options.warn ?? ((message: string) => console.warn(message)))(
      `[qa-fixtures] pantry fixture skipped: ${error instanceof Error ? error.message : String(error)}`
    );
  }

  return { ids: { recipeId, groceryListId, longGroceryListId, prepListId, longRecipeId }, anchor };
}
