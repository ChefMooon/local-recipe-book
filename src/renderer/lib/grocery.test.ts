import { describe, expect, it } from "vitest";

import {
  QUICK_FILTERS,
  ONGOING_LABEL,
  formatListDate,
  isToday,
  isUpcoming,
  sortGroceryLists,
  upsertGroceryList,
  updateGroceryListInCollection,
  type GroceryList,
} from "./grocery";

function createList(input: {
  id: string;
  date: string | null;
  createdAt: string;
}): GroceryList {
  return {
    id: input.id,
    name: `List ${input.id}`,
    date: input.date,
    favourite: false,
    createdAt: input.createdAt,
    updatedAt: input.createdAt,
    checkedCount: 0,
    totalItems: 0,
    completionPercentage: 0,
    items: [],
  };
}

describe("renderer grocery helpers", () => {
  it("includes dedicated ongoing quick filter", () => {
    expect(QUICK_FILTERS.map((filter) => filter.id)).toContain("ongoing");
  });

  it("renders ongoing label for null dates", () => {
    expect(formatListDate(null)).toBe(ONGOING_LABEL);
  });

  it("treats null dates as neither today nor upcoming", () => {
    expect(isToday(null)).toBe(false);
    expect(isUpcoming(null, 7)).toBe(false);
  });

  it("sorts empty lists by createdAt regardless of scheduled date", () => {
    const lists = [
      createList({
        id: "dated-later",
        date: "2026-06-10T12:00:00.000Z",
        createdAt: "2026-05-01T12:00:00.000Z",
      }),
      createList({
        id: "ongoing-older",
        date: null,
        createdAt: "2026-05-01T12:00:00.000Z",
      }),
      createList({
        id: "dated-earlier",
        date: "2026-05-28T12:00:00.000Z",
        createdAt: "2026-05-02T12:00:00.000Z",
      }),
      createList({
        id: "ongoing-newer",
        date: null,
        createdAt: "2026-05-03T12:00:00.000Z",
      }),
    ];

    const result = sortGroceryLists(lists);

    expect(result.map((list) => list.id)).toEqual([
      "ongoing-newer",
      "dated-earlier",
      "dated-later",
      "ongoing-older",
    ]);
  });

  it("sorts incomplete lists first, newest first within each group, stably for equal dates", () => {
    const olderIncomplete = createList({
      id: "older-incomplete",
      date: "2026-09-01T00:00:00.000Z",
      createdAt: "2026-10-01T00:00:00.000Z",
    });
    const newerIncomplete = createList({
      id: "newer-incomplete",
      date: null,
      createdAt: "2026-10-03T00:00:00.000Z",
    });
    const sameAgeIncomplete = createList({
      id: "same-age-incomplete",
      date: null,
      createdAt: "2026-10-03T00:00:00.000Z",
    });
    const completed = createList({
      id: "completed",
      date: "2026-08-01T00:00:00.000Z",
      createdAt: "2026-10-04T00:00:00.000Z",
    });
    const olderCompleted = createList({
      id: "older-completed",
      date: "2026-07-01T00:00:00.000Z",
      createdAt: "2026-09-30T00:00:00.000Z",
    });
    newerIncomplete.items = [
      {
        id: "a",
        name: "A",
        qty: null,
        unit: null,
        category: "Other",
        notes: null,
        meal: null,
        checked: false,
        sortOrder: 0,
      },
    ];
    sameAgeIncomplete.items = [{ ...newerIncomplete.items[0], id: "b" }];
    completed.items = [{ ...newerIncomplete.items[0], id: "c", checked: true }];
    olderCompleted.items = [
      { ...newerIncomplete.items[0], id: "d", checked: true },
    ];

    expect(
      sortGroceryLists([
        completed,
        olderIncomplete,
        sameAgeIncomplete,
        newerIncomplete,
        olderCompleted,
      ]).map((list) => list.id)
    ).toEqual([
      "same-age-incomplete",
      "newer-incomplete",
      "older-incomplete",
      "completed",
      "older-completed",
    ]);
  });

  it("keeps empty lists incomplete even though their displayed progress is zero", () => {
    const empty = createList({
      id: "empty",
      date: null,
      createdAt: "2026-10-02T00:00:00.000Z",
    });
    const partiallyChecked = createList({
      id: "partial",
      date: null,
      createdAt: "2026-10-01T00:00:00.000Z",
    });
    const completed = createList({
      id: "completed",
      date: null,
      createdAt: "2026-10-03T00:00:00.000Z",
    });
    partiallyChecked.items = Array.from({ length: 200 }, (_, index) => ({
      id: String(index),
      name: `Item ${index}`,
      qty: null,
      unit: null,
      category: "Other",
      notes: null,
      meal: null,
      checked: index < 199,
      sortOrder: index,
    }));
    partiallyChecked.completionPercentage = 100;
    completed.items = [
      {
        id: "done",
        name: "Done",
        qty: null,
        unit: null,
        category: "Other",
        notes: null,
        meal: null,
        checked: true,
        sortOrder: 0,
      },
    ];

    expect(
      sortGroceryLists([partiallyChecked, completed, empty]).map((list) => list.id)
    ).toEqual(["empty", "partial", "completed"]);
  });

  it("sorts a newly created incomplete list into the collection", () => {
    const older = createList({
      id: "older",
      date: null,
      createdAt: "2026-10-01T00:00:00.000Z",
    });
    const created = createList({
      id: "created",
      date: null,
      createdAt: "2026-10-02T00:00:00.000Z",
    });

    expect(upsertGroceryList([older], created).map((list) => list.id)).toEqual([
      "created",
      "older",
    ]);
  });

  it("moves a list between incomplete and complete groups when items are checked or reopened", () => {
    const list = createList({
      id: "changing",
      date: null,
      createdAt: "2026-10-02T00:00:00.000Z",
    });
    list.items = [
      {
        id: "item",
        name: "Item",
        qty: null,
        unit: null,
        category: "Other",
        notes: null,
        meal: null,
        checked: false,
        sortOrder: 0,
      },
    ];
    const otherIncomplete = createList({
      id: "other-incomplete",
      date: null,
      createdAt: "2026-10-01T00:00:00.000Z",
    });

    const completed = updateGroceryListInCollection(
      [list, otherIncomplete],
      "changing",
      (current) => ({
        ...current,
        items: current.items.map((item) => ({ ...item, checked: true })),
      })
    );
    expect(completed.map((entry) => entry.id)).toEqual([
      "other-incomplete",
      "changing",
    ]);
    expect(completed[1].checkedCount).toBe(1);
    expect(completed[1].completionPercentage).toBe(100);

    const reopened = updateGroceryListInCollection(
      completed,
      "changing",
      (current) => ({
        ...current,
        items: current.items.map((item) => ({ ...item, checked: false })),
      })
    );
    expect(reopened.map((entry) => entry.id)).toEqual([
      "changing",
      "other-incomplete",
    ]);
    expect(reopened[0].checkedCount).toBe(0);
    expect(reopened[0].completionPercentage).toBe(0);
  });
});
