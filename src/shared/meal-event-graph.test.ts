import { describe, expect, it } from "vitest";
import {
  addDaysToKey,
  autoLayout,
  deriveTaskList,
  getDishStates,
  getEventProgress,
  getReminderOffsets,
  isArrowSatisfied,
  wouldCreateCycle,
} from "./meal-event-graph";
import type {
  MealEventArrow,
  MealEventDishView,
  MealEventItem,
} from "./meal-event-types";

const EVENT = "2026-12-25";
const opts = { eventDateKey: EVENT, todayKey: "2026-12-24" };

function dish(id: string, sortOrder = 0, mealId: string | null = `meal-${id}`): MealEventDishView {
  return {
    id,
    eventId: "e",
    mealId,
    formerMealId: null,
    orphanedAt: mealId === null ? "2026-01-01" : null,
    posX: null,
    posY: null,
    detailsVisible: false,
    sortOrder,
    createdAt: "",
    recipeId: null,
    name: mealId === null ? null : `Dish ${id}`,
    notes: null,
    description: null,
    servings: null,
    prepTime: null,
    cookTime: null,
  };
}

function item(
  id: string,
  dishId: string,
  sortOrder = 0,
  dayOffset = 0,
  done = false,
): MealEventItem {
  return {
    id,
    eventId: "e",
    dishId,
    text: `Step ${id}`,
    sortOrder,
    dayOffset,
    doneAt: done ? "2026-12-01" : null,
    createdAt: "",
    updatedAt: "",
  };
}

function arrow(id: string, sourceDishId: string, targetDishId: string, sourceItemId: string | null = null): MealEventArrow {
  return { id, eventId: "e", sourceDishId, sourceItemId, targetDishId, createdAt: "" };
}

const graph = (
  dishes: MealEventDishView[],
  items: MealEventItem[],
  arrows: MealEventArrow[] = [],
) => ({ dishes, items, arrows });

const flat = (g: ReturnType<typeof graph>, o = opts) =>
  deriveTaskList(g, o).flatMap((d) => d.items.map((i) => [i.itemId, i.status] as const));

describe("addDaysToKey", () => {
  it("handles month and year boundaries", () => {
    expect(addDaysToKey("2026-12-25", -7)).toBe("2026-12-18");
    expect(addDaysToKey("2026-01-02", -3)).toBe("2025-12-30");
    expect(addDaysToKey("2028-02-28", 1)).toBe("2028-02-29");
  });
});

describe("wouldCreateCycle", () => {
  it("rejects self-arrows", () => {
    expect(wouldCreateCycle([], "a", "a")).toBe(true);
  });
  it("rejects a two-node loop", () => {
    expect(wouldCreateCycle([arrow("1", "a", "b")], "b", "a")).toBe(true);
  });
  it("rejects a three-node loop", () => {
    const arrows = [arrow("1", "a", "b"), arrow("2", "b", "c")];
    expect(wouldCreateCycle(arrows, "c", "a")).toBe(true);
  });
  it("allows a valid diamond", () => {
    const arrows = [arrow("1", "a", "b"), arrow("2", "a", "c"), arrow("3", "b", "d")];
    expect(wouldCreateCycle(arrows, "c", "d")).toBe(false);
  });
});

describe("isArrowSatisfied", () => {
  it("uses the anchor step when present", () => {
    const g = graph([dish("a"), dish("b")], [item("i1", "a", 0, 0, true), item("i2", "a", 1)]);
    expect(isArrowSatisfied(arrow("x", "a", "b", "i1"), g)).toBe(true);
    expect(isArrowSatisfied(arrow("x", "a", "b", "i2"), g)).toBe(false);
  });
  it("requires every item for whole-dish arrows", () => {
    const g = graph([dish("a"), dish("b")], [item("i1", "a", 0, 0, true), item("i2", "a", 1)]);
    expect(isArrowSatisfied(arrow("x", "a", "b"), g)).toBe(false);
  });
  it("counts empty, orphaned and missing sources as done", () => {
    const g = graph([dish("a"), dish("o", 1, null), dish("b")], [item("i", "o")]);
    expect(isArrowSatisfied(arrow("x", "a", "b"), g)).toBe(true);
    expect(isArrowSatisfied(arrow("x", "o", "b"), g)).toBe(true);
    expect(isArrowSatisfied(arrow("x", "missing", "b"), g)).toBe(true);
  });
});

describe("getDishStates", () => {
  it("applies the AND rule", () => {
    const g = graph(
      [dish("a"), dish("b"), dish("c", 2)],
      [item("a1", "a"), item("b1", "b", 0, 0, true), item("c1", "c")],
      [arrow("1", "a", "c"), arrow("2", "b", "c")],
    );
    const states = getDishStates(g);
    expect(states.c.locked).toBe(true);
    expect(states.c.blockedBy.map((b) => b.sourceDishId)).toEqual(["a"]);
    expect(states.a.locked).toBe(false);
  });
  it("unlocks only when all arrows are satisfied", () => {
    const g = graph(
      [dish("a"), dish("b"), dish("c", 2)],
      [item("a1", "a", 0, 0, true), item("b1", "b", 0, 0, true), item("c1", "c")],
      [arrow("1", "a", "c"), arrow("2", "b", "c")],
    );
    expect(getDishStates(g).c.locked).toBe(false);
  });
  it("ignores arrows touching orphaned dishes", () => {
    const g = graph(
      [dish("o", 0, null), dish("b", 1)],
      [item("o1", "o"), item("b1", "b")],
      [arrow("1", "o", "b")],
    );
    expect(getDishStates(g).b.locked).toBe(false);
    expect(getDishStates(g).o).toBeUndefined();
  });
  it("ignores arrows that form a cycle", () => {
    const g = graph(
      [dish("a"), dish("b", 1), dish("c", 2)],
      [item("a1", "a"), item("b1", "b"), item("c1", "c")],
      [arrow("1", "a", "b"), arrow("2", "b", "a"), arrow("3", "b", "c")],
    );
    const states = getDishStates(g);
    expect(states.a.locked).toBe(false);
    expect(states.b.locked).toBe(false);
    expect(states.c.locked).toBe(true);
  });
});

describe("getEventProgress", () => {
  it("counts items across live dishes only", () => {
    const g = graph(
      [dish("a"), dish("o", 1, null)],
      [item("1", "a", 0, 0, true), item("2", "a", 1), item("3", "o", 0, 0, true)],
    );
    expect(getEventProgress(g)).toEqual({ doneCount: 1, totalCount: 2, fraction: 0.5 });
    expect(getEventProgress(graph([dish("a")], [])).fraction).toBe(0);
  });
});

describe("deriveTaskList", () => {
  it("marks the first undone item per unlocked dish on the active date as NOW, the rest NEXT", () => {
    const g = graph(
      [dish("a"), dish("b", 1)],
      [item("a1", "a"), item("a2", "a", 1), item("b1", "b")],
    );
    expect(flat(g)).toEqual([
      ["a1", "now"],
      ["b1", "now"],
      ["a2", "next"],
    ]);
  });

  it("puts items due after the active date in LATER", () => {
    const g = graph(
      [dish("a")],
      [item("a1", "a", 0, 2), item("a2", "a", 1, 0)],
    );
    const days = deriveTaskList(g, opts);
    expect(days.map((d) => d.date)).toEqual(["2026-12-23", "2026-12-25"]);
    expect(days[0].items[0]).toMatchObject({ itemId: "a1", status: "now" });
    expect(days[1].items[0]).toMatchObject({ itemId: "a2", status: "later" });
  });

  it("judges NOW by the first undone item of the whole dish, not just the active date", () => {
    const g = graph([dish("a")], [item("a1", "a", 0, 0), item("a2", "a", 1, 3)]);
    expect(flat(g)).toEqual([
      ["a2", "next"],
      ["a1", "later"],
    ]);
  });

  it("sends locked dishes to LATER with blockedBy and releases them when the anchor is ticked", () => {
    const arrows = [arrow("1", "a", "b", "a1")];
    const locked = graph(
      [dish("a"), dish("b", 1)],
      [item("a1", "a", 0), item("a2", "a", 1), item("b1", "b")],
      arrows,
    );
    const day = deriveTaskList(locked, opts)[0];
    const b1 = day.items.find((i) => i.itemId === "b1");
    expect(b1?.status).toBe("later");
    expect(b1?.blockedBy).toMatchObject({
      sourceDishId: "a",
      sourceDishName: "Dish a",
      sourceItemId: "a1",
      sourceItemText: "Step a1",
    });

    const released = graph(
      [dish("a"), dish("b", 1)],
      [item("a1", "a", 0, 0, true), item("a2", "a", 1), item("b1", "b")],
      arrows,
    );
    const statuses = Object.fromEntries(flat(released));
    expect(statuses.b1).toBe("now");
    expect(statuses.a2).toBe("now");
  });

  it("ignores orphaned and missing sources", () => {
    const g = graph(
      [dish("o", 0, null), dish("b", 1)],
      [item("o1", "o"), item("b1", "b")],
      [arrow("1", "o", "b"), arrow("2", "ghost", "b")],
    );
    expect(flat(g)).toEqual([["b1", "now"]]);
  });

  it("treats a dish with no items as a satisfied source", () => {
    const g = graph([dish("a"), dish("b", 1)], [item("b1", "b")], [arrow("1", "a", "b")]);
    expect(flat(g)).toEqual([["b1", "now"]]);
  });

  it("ignores cyclic arrows defensively", () => {
    const g = graph(
      [dish("a"), dish("b", 1)],
      [item("a1", "a"), item("b1", "b")],
      [arrow("1", "a", "b"), arrow("2", "b", "a")],
    );
    expect(flat(g)).toEqual([
      ["a1", "now"],
      ["b1", "now"],
    ]);
  });

  it("flags overdue, today and event day", () => {
    const g = graph([dish("a")], [item("a1", "a", 0, 3), item("a2", "a", 1, 1), item("a3", "a", 2, 0)]);
    const days = deriveTaskList(g, opts);
    expect(days.map((d) => [d.date, d.isOverdue, d.isToday, d.isEventDay])).toEqual([
      ["2026-12-22", true, false, false],
      ["2026-12-24", false, true, false],
      ["2026-12-25", false, false, true],
    ]);
  });

  it("orders by status, then dish sortOrder, then item sortOrder", () => {
    const g = graph(
      [dish("a", 2), dish("b", 1)],
      [
        item("a1", "a", 0),
        item("a2", "a", 1),
        item("b1", "b", 5),
        item("b2", "b", 3),
        item("b3", "b", 4),
      ],
    );
    expect(flat(g)).toEqual([
      ["b2", "now"],
      ["a1", "now"],
      ["b3", "next"],
      ["b1", "next"],
      ["a2", "next"],
    ]);
  });

  it("lists done items separately per day", () => {
    const g = graph([dish("a")], [item("a1", "a", 0, 1, true), item("a2", "a", 1, 0)]);
    const days = deriveTaskList(g, opts);
    expect(days[0].date).toBe("2026-12-24");
    expect(days[0].items).toEqual([]);
    expect(days[0].doneItems.map((i) => i.itemId)).toEqual(["a1"]);
    expect(days[1].items.map((i) => i.itemId)).toEqual(["a2"]);
  });
});

describe("getReminderOffsets", () => {
  it("counts undone items per positive offset on live dishes", () => {
    const g = graph(
      [dish("a"), dish("o", 1, null)],
      [
        item("1", "a", 0, 0),
        item("2", "a", 1, 2),
        item("3", "a", 2, 2),
        item("4", "a", 3, 5, true),
        item("5", "o", 0, 2),
      ],
    );
    expect(getReminderOffsets(g)).toEqual({ 2: 2 });
  });
});

describe("autoLayout", () => {
  it("uses longest-path depth for columns and order for rows", () => {
    const g = graph(
      [dish("a"), dish("b", 1), dish("c", 2), dish("d", 3), dish("o", 4, null)],
      [],
      [arrow("1", "a", "b"), arrow("2", "b", "d"), arrow("3", "a", "d"), arrow("4", "a", "c")],
    );
    const pos = Object.fromEntries(autoLayout(g).map((p) => [p.dishId, [p.posX, p.posY]]));
    expect(pos).toEqual({
      a: [0, 0],
      b: [340, 0],
      c: [340, 280],
      d: [680, 0],
    });
  });

  it("stacks tall cards in the same column without overlap when positive heights are given", () => {
    const g = graph(
      [dish("a"), dish("b", 1), dish("c", 2), dish("d", 3), dish("e", 4)],
      [],
      [
        arrow("1", "a", "b"),
        arrow("2", "a", "c"),
        arrow("3", "a", "d"),
        arrow("4", "b", "e"),
      ],
    );
    const heights = new Map<string, number>([
      ["a", 310],
      ["b", 420.4],
      ["c", 0],
      ["d", 180],
    ]);
    const pos = Object.fromEntries(autoLayout(g, { heights }).map((p) => [p.dishId, [p.posX, p.posY]]));
    // Column 1: b at 0 (420 + 40 = 460), c falls back to 240 (460 + 240 + 40 = 740), d at 740
    expect(pos).toEqual({
      a: [0, 0],
      b: [340, 0],
      c: [340, 460],
      d: [340, 740],
      e: [680, 0],
    });

    // Supports custom gapY
    const customGap = Object.fromEntries(
      autoLayout(g, { heights, gapY: 20 }).map((p) => [p.dishId, [p.posX, p.posY]]),
    );
    expect(customGap.b).toEqual([340, 0]);
    expect(customGap.c).toEqual([340, 440]);
    expect(customGap.d).toEqual([340, 700]);
  });

  it("keeps fixed 280 spacing when heights are omitted, empty, or non-positive", () => {
    const g = graph([dish("a", 0), dish("b", 1), dish("c", 2)], []);
    const expected = { a: [0, 0], b: [0, 280], c: [0, 560] };
    const toMap = (positions: ReturnType<typeof autoLayout>) =>
      Object.fromEntries(positions.map((p) => [p.dishId, [p.posX, p.posY]]));

    expect(toMap(autoLayout(g))).toEqual(expected);
    expect(toMap(autoLayout(g, { heights: new Map() }))).toEqual(expected);
    expect(toMap(autoLayout(g, { heights: new Map([["a", 0], ["b", -50]]) }))).toEqual(expected);
  });

  it("ignores stale non-live height keys and non-finite or negative gapY values", () => {
    const g = graph([dish("a", 0), dish("b", 1), dish("o", 2, null)], []);
    const toMap = (positions: ReturnType<typeof autoLayout>) =>
      Object.fromEntries(positions.map((p) => [p.dishId, [p.posX, p.posY]]));

    // Only orphaned/unknown keys have positive heights -> falls back to fixed 280 spacing
    expect(
      toMap(autoLayout(g, { heights: new Map([["o", 500], ["deleted-dish", 420]]) })),
    ).toEqual({
      a: [0, 0],
      b: [0, 280],
    });

    // Non-finite or negative gapY falls back to default 40px gap; 0 is honored
    const liveHeights = new Map([
      ["a", 300],
      ["b", 200],
    ]);
    expect(toMap(autoLayout(g, { heights: liveHeights, gapY: Number.NaN }))).toEqual({
      a: [0, 0],
      b: [0, 340],
    });
    expect(toMap(autoLayout(g, { heights: liveHeights, gapY: Number.POSITIVE_INFINITY }))).toEqual({
      a: [0, 0],
      b: [0, 340],
    });
    expect(toMap(autoLayout(g, { heights: liveHeights, gapY: -20 }))).toEqual({
      a: [0, 0],
      b: [0, 340],
    });
    expect(toMap(autoLayout(g, { heights: liveHeights, gapY: 0 }))).toEqual({
      a: [0, 0],
      b: [0, 300],
    });
  });
});
