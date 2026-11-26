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

  it("suspends the parent modal and traps/restores focus in the fullscreen photo viewer", () => {
    const historyWithPhoto: RecipeMadeHistoryPayload = {
      ...history,
      entries: [
        {
          ...history.entries[0],
          photoDataUrl: "data:image/png;base64,iVBORw0KGgo=",
          photoFileName: "roast.png",
        },
      ],
    };

    render(
      <RecipeMadeHistoryModal
        history={historyWithPhoto}
        onClose={() => {}}
        open
        recipeTitle="Roast Chicken"
      />
    );

    const openPhotoButton = screen.getByRole("button", { name: "Open full photo" });
    openPhotoButton.focus();
    fireEvent.click(openPhotoButton);

    const viewer = screen.getByRole("dialog", { name: "Cooking history photo viewer" });
    expect(viewer).toBeInTheDocument();
    expect(viewer.contains(document.activeElement)).toBe(true);

    const zoomOut = screen.getByRole("button", { name: "Zoom out" });
    const closeViewer = screen.getByRole("button", { name: "Close viewer" });
    expect(document.activeElement).toBe(zoomOut);

    // Tab backwards from first focusable wraps to last focusable
    fireEvent.keyDown(window, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(closeViewer);

    // Tab forwards from last focusable wraps to first focusable
    fireEvent.keyDown(window, { key: "Tab" });
    expect(document.activeElement).toBe(zoomOut);

    // Escape closes the photo viewer and restores focus to the trigger
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Cooking history photo viewer" })).not.toBeInTheDocument();
    expect(document.activeElement).toBe(openPhotoButton);
  });
});
