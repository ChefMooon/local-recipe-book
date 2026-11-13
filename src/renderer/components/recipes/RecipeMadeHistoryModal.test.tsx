// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import type { RecipeMadeHistoryPayload } from "@shared/types";
import { RecipeMadeHistoryModal } from "./RecipeMadeHistoryModal";
import { resetOfflineStoreForTests, setOfflineState } from "@/lib/offline/offline-store";

const history: RecipeMadeHistoryPayload = {
  recipeId: "recipe-1",
  madeCount: 3,
  lastMadeAt: "2026-05-20T12:00:00.000Z",
  entries: [
    {
      mealId: "meal-1",
      mealName: "Earlier Meal",
      date: "2026-05-10T12:00:00.000Z",
      mealType: "dinner",
      notes: null,
      photoUrl: null,
      photoDataUrl: null,
      photoMimeType: null,
      photoFileName: null,
    },
    {
      mealId: "meal-2",
      mealName: "Middle Meal",
      date: "2026-05-15T12:00:00.000Z",
      mealType: "lunch",
      notes: null,
      photoUrl: null,
      photoDataUrl: null,
      photoMimeType: null,
      photoFileName: null,
    },
    {
      mealId: "meal-3",
      mealName: "Later Meal",
      date: "2026-05-20T12:00:00.000Z",
      mealType: "dinner",
      notes: null,
      photoUrl: null,
      photoDataUrl: null,
      photoMimeType: null,
      photoFileName: null,
    },
  ],
};

afterEach(() => {
  cleanup();
  resetOfflineStoreForTests();
});

describe("RecipeMadeHistoryModal offline controls", () => {
  it("keeps local date filtering and sorting available offline", () => {
    setOfflineState({ tier: "readonly", reachability: "offline" });

    render(
      <RecipeMadeHistoryModal
        history={history}
        onClose={() => {}}
        open
        recipeTitle="Roast Chicken"
      />
    );

    const from = screen.getByLabelText("From");
    const to = screen.getByLabelText("To");
    const sort = screen.getByLabelText("Sort");

    expect(from).toBeEnabled();
    expect(to).toBeEnabled();
    expect(sort).toBeEnabled();

    fireEvent.change(from, { target: { value: "2026-05-12" } });
    fireEvent.change(to, { target: { value: "2026-05-18" } });
    fireEvent.change(sort, { target: { value: "asc" } });

    let entries = screen.getAllByRole("listitem").map((entry) => entry.textContent);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toContain("Middle Meal");

    fireEvent.change(from, { target: { value: "" } });
    fireEvent.change(to, { target: { value: "" } });
    entries = screen.getAllByRole("listitem").map((entry) => entry.textContent);
    expect(entries[0]).toContain("Earlier Meal");
    expect(entries[2]).toContain("Later Meal");
  });
});
