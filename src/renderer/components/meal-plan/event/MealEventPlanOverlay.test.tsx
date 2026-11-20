// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MealEventGraph } from "@shared/meal-event-types";

const mocks = vi.hoisted(() => {
  class MockApiError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  }
  return { fetchJson: vi.fn(), ApiError: MockApiError };
});
vi.mock("@/lib/api", () => ({
  fetchJson: mocks.fetchJson,
  ApiError: mocks.ApiError,
}));
vi.mock("@/lib/use-server-config", () => ({ useServerConfig: () => ({}) }));
vi.mock("@/lib/config", () => ({ isServerConfigReady: () => true }));

import { MealEventPlanOverlay } from "./MealEventPlanOverlay";

function makeGraph(): MealEventGraph {
  const dish = (id: string, name: string, sortOrder: number) => ({
    id,
    eventId: "e1",
    mealId: `meal-${id}`,
    formerMealId: null,
    orphanedAt: null,
    posX: null,
    posY: null,
    detailsVisible: false,
    sortOrder,
    createdAt: "",
    name,
    notes: null,
    description: null,
    servings: null,
    prepTime: null,
    cookTime: null,
  });
  const item = (
    id: string,
    dishId: string,
    text: string,
    dayOffset: number,
    done = false
  ) => ({
    id,
    eventId: "e1",
    dishId,
    text,
    sortOrder: 0,
    dayOffset,
    doneAt: done ? "2026-12-24T10:00:00.000Z" : null,
    createdAt: "",
    updatedAt: "",
  });
  return {
    event: {
      id: "e1",
      name: "Christmas Dinner",
      date: "2026-12-25",
      mealType: "DINNER",
      notes: null,
      createdAt: "",
      updatedAt: "",
    },
    dishes: [dish("d1", "Turkey", 0), dish("d2", "Gravy", 1)],
    items: [
      item("i1", "d1", "Brine the bird", 1),
      item("i2", "d1", "Roast", 0),
      item("i3", "d2", "Whisk", 0),
    ],
    arrows: [
      {
        id: "a1",
        eventId: "e1",
        sourceDishId: "d1",
        sourceItemId: "i2",
        targetDishId: "d2",
        createdAt: "",
      },
    ],
    availableSlotMeals: [],
  };
}

function renderOverlay(
  props: { writesDisabled?: boolean; onClose?: () => void } = {}
) {
  const onClose = props.onClose ?? vi.fn();
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const opener = document.createElement("button");
  opener.textContent = "Open plan";
  document.body.appendChild(opener);
  opener.focus();
  const result = render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <MealEventPlanOverlay
          eventId="e1"
          onClose={onClose}
          writesDisabled={props.writesDisabled ?? false}
        />
      </QueryClientProvider>
    </MemoryRouter>
  );
  return { ...result, onClose, opener };
}

const ticked = new Set<string>();

beforeEach(() => {
  ticked.clear();
  mocks.fetchJson.mockImplementation(
    async (path: string, init?: { method?: string; body?: string }) => {
      if (init?.method === "PATCH") {
        const match = /\/items\/([^/?]+)$/.exec(path);
        if (match) ticked.add(match[1]);
        return { data: {} };
      }
      const graph = makeGraph();
      graph.items = graph.items.map((item) =>
        ticked.has(item.id)
          ? { ...item, doneAt: "2026-12-24T11:00:00.000Z" }
          : item
      );
      return { data: graph };
    }
  );
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  document.body.style.overflow = "";
  mocks.fetchJson.mockReset();
});

describe("MealEventPlanOverlay", () => {
  it("opens with focus on Close and shows header progress", async () => {
    renderOverlay();
    const close = screen.getByRole("button", { name: "Close event plan" });
    expect(document.activeElement).toBe(close);
    expect(document.body.style.overflow).toBe("hidden");
    expect(await screen.findByText("Christmas Dinner")).toBeTruthy();
    expect(screen.getByText("0 of 3 steps done")).toBeTruthy();
    expect(screen.getByText(/^Event plan · .*· Dinner$/)).toBeTruthy();
  });

  it("closes on Escape and restores focus to the opener on unmount", async () => {
    const { onClose, opener, unmount } = renderOverlay();
    await screen.findByText("Christmas Dinner");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    unmount();
    expect(document.activeElement).toBe(opener);
    expect(document.body.style.overflow).toBe("");
  });

  it("wraps Tab at the ends of the overlay", async () => {
    renderOverlay();
    await screen.findByText("Christmas Dinner");
    const close = screen.getByRole("button", { name: "Close event plan" });
    fireEvent.keyDown(window, { key: "Tab", shiftKey: true });
    expect(document.activeElement).not.toBe(close);
    fireEvent.keyDown(window, { key: "Tab" });
    expect(document.activeElement).toBe(close);
  });

  it("ticks a step: sends PATCH done:true and updates the UI optimistically", async () => {
    renderOverlay();
    const checkbox = (await screen.findByRole("checkbox", {
      name: "Brine the bird",
    })) as HTMLInputElement;
    expect(checkbox.checked).toBe(false);
    fireEvent.click(checkbox);
    await waitFor(() =>
      expect(screen.getByText("1 of 3 steps done")).toBeTruthy()
    );
    expect(
      (
        screen.getByRole("checkbox", {
          name: "Brine the bird",
        }) as HTMLInputElement
      ).checked
    ).toBe(true);
    await waitFor(() =>
      expect(mocks.fetchJson).toHaveBeenCalledWith(
        expect.stringContaining("/items/i1"),
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ done: true }),
        })
      )
    );
  });

  it("marks a node waiting on its blocker as locked", async () => {
    renderOverlay();
    const locked = await screen.findByRole("group", {
      name: "Gravy, 0 of 1 steps done, waiting on Turkey",
    });
    expect(locked.textContent).toContain("Waiting on Turkey: Roast");
    expect(
      screen.getByRole("group", { name: "Turkey, 0 of 2 steps done" })
    ).toBeTruthy();
  });

  it("disables checkboxes and explains why when writes are disabled", async () => {
    renderOverlay({ writesDisabled: true });
    const checkbox = (await screen.findByRole("checkbox", {
      name: "Roast",
    })) as HTMLInputElement;
    expect(checkbox.disabled).toBe(true);
    expect(
      screen.getByText("You're offline. Ticking is paused until you reconnect.")
    ).toBeTruthy();
  });

  it("tidy layout sends PATCH /layout with auto layout positions", async () => {
    renderOverlay();
    await screen.findByText("Christmas Dinner");
    fireEvent.click(screen.getByRole("button", { name: "Tidy layout" }));
    await waitFor(() => {
      const call = mocks.fetchJson.mock.calls.find(([path]) =>
        String(path).endsWith("/layout")
      );
      expect(call).toBeTruthy();
      expect(JSON.parse(call?.[1].body)).toEqual({
        positions: [
          { dishId: "d1", posX: 0, posY: 0 },
          { dishId: "d2", posX: 340, posY: 0 },
        ],
      });
    });
  });

  it("shows a message with a Close button when the event no longer exists", async () => {
    mocks.fetchJson.mockRejectedValue(new mocks.ApiError("Not found", 404));
    const { onClose } = renderOverlay();
    expect(await screen.findByText("This event no longer exists")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalled();
  });

  it("offers Retry when the event fails to load", async () => {
    mocks.fetchJson.mockRejectedValueOnce(new Error("boom"));
    renderOverlay();
    fireEvent.click(await screen.findByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Christmas Dinner")).toBeTruthy();
  });

  it("shows an inline error when saving fails", async () => {
    renderOverlay();
    const checkbox = await screen.findByRole("checkbox", { name: "Whisk" });
    mocks.fetchJson.mockImplementation(
      async (_path: string, init?: { method?: string }) => {
        if (init?.method === "PATCH") throw new Error("nope");
        return { data: makeGraph() };
      }
    );
    fireEvent.click(checkbox);
    expect(await screen.findByText("Couldn't save. Try again.")).toBeTruthy();
  });
});
