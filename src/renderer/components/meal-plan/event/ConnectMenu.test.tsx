// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MealEventGraph } from "@shared/meal-event-types";

const mocks = vi.hoisted(() => ({ fetchJson: vi.fn() }));
vi.mock("@/lib/api", () => ({
  fetchJson: mocks.fetchJson,
  ApiError: class extends Error {
    status = 0;
  },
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
    posX: sortOrder * 400,
    posY: 0,
    detailsVisible: false,
    doneAt: null,
    sortOrder,
    createdAt: "",
    name,
    recipeId: null,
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
    sortOrder: number
  ) => ({
    id,
    eventId: "e1",
    dishId,
    text,
    sortOrder,
    dayOffset: 0,
    doneAt: null,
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
    dishes: [
      dish("d1", "Turkey", 0),
      dish("d2", "Gravy", 1),
      dish("d3", "Stuffing", 2),
    ],
    items: [
      item("i1", "d1", "Brine the bird", 0),
      item("i2", "d1", "Roast", 1),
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

type Call = { path: string; method: string; body: unknown };

function writes(): Call[] {
  return mocks.fetchJson.mock.calls
    .map(([path, init]) => ({
      path: String(path),
      method: (init?.method as string | undefined) ?? "GET",
      body: init?.body ? JSON.parse(init.body as string) : undefined,
    }))
    .filter((call) => call.method !== "GET");
}

function renderOverlay(onClose = vi.fn()) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <MealEventPlanOverlay
          eventId="e1"
          onClose={onClose}
          writesDisabled={false}
        />
      </QueryClientProvider>
    </MemoryRouter>
  );
  return onClose;
}

beforeEach(() => {
  mocks.fetchJson.mockImplementation(
    async (_path: string, init?: { method?: string }) => {
      if (init?.method && init.method !== "GET") return { data: {} };
      return { data: makeGraph() };
    }
  );
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  document.body.style.overflow = "";
  mocks.fetchJson.mockReset();
});

describe("ConnectMenu", () => {
  it("connects a step to another dish by keyboard alone", async () => {
    renderOverlay();
    await screen.findByText("Christmas Dinner");

    const port = screen.getByRole("button", {
      name: "Start arrow from step Brine the bird",
    });
    port.focus();
    fireEvent.keyDown(port, { key: "Enter" });

    const panel = await screen.findByRole("dialog", { name: "Connect Turkey" });
    const startFrom = within(panel).getByRole("combobox", {
      name: "Start from",
    }) as HTMLSelectElement;
    expect(startFrom.value).toBe("i1");
    expect(document.activeElement).toBe(startFrom);

    fireEvent.click(within(panel).getByRole("radio", { name: /Stuffing/ }));
    fireEvent.click(within(panel).getByRole("button", { name: "Add arrow" }));

    await waitFor(() =>
      expect(writes()).toEqual([
        {
          path: expect.stringContaining("/arrows"),
          method: "POST",
          body: { sourceDishId: "d1", sourceItemId: "i1", targetDishId: "d3" },
        },
      ])
    );
    expect(screen.queryByRole("dialog", { name: "Connect Turkey" })).toBeNull();
    expect(document.activeElement).toBe(port);
  });

  it("opens from the Connect button and omits the step for a whole-dish arrow", async () => {
    renderOverlay();
    await screen.findByText("Christmas Dinner");

    fireEvent.click(screen.getByRole("button", { name: "Connect Gravy" }));
    const panel = await screen.findByRole("dialog", { name: "Connect Gravy" });
    fireEvent.click(within(panel).getByRole("radio", { name: /Stuffing/ }));
    fireEvent.click(within(panel).getByRole("button", { name: "Add arrow" }));

    await waitFor(() =>
      expect(writes()).toEqual([
        {
          path: expect.stringContaining("/arrows"),
          method: "POST",
          body: { sourceDishId: "d2", targetDishId: "d3" },
        },
      ])
    );
  });

  it("disables a target that would create a loop and says why", async () => {
    renderOverlay();
    await screen.findByText("Christmas Dinner");

    fireEvent.click(screen.getByRole("button", { name: "Connect Gravy" }));
    const panel = await screen.findByRole("dialog", { name: "Connect Gravy" });
    const turkey = within(panel).getByRole("radio", {
      name: /Turkey/,
    }) as HTMLInputElement;
    expect(turkey.disabled).toBe(true);
    expect(within(panel).getByText("Would create a loop")).toBeTruthy();
    expect(
      (
        within(panel).getByRole("radio", {
          name: /Stuffing/,
        }) as HTMLInputElement
      ).disabled
    ).toBe(false);
    expect(
      (
        within(panel).getByRole("button", {
          name: "Add arrow",
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);
  });

  it("shows the error banner when the server rejects the arrow", async () => {
    mocks.fetchJson.mockImplementation(
      async (_path: string, init?: { method?: string }) => {
        if (init?.method === "POST") throw new Error("Conflict");
        if (init?.method && init.method !== "GET") return { data: {} };
        return { data: makeGraph() };
      }
    );
    renderOverlay();
    await screen.findByText("Christmas Dinner");

    fireEvent.click(screen.getByRole("button", { name: "Connect Turkey" }));
    const panel = await screen.findByRole("dialog", { name: "Connect Turkey" });
    fireEvent.click(within(panel).getByRole("radio", { name: /Stuffing/ }));
    fireEvent.click(within(panel).getByRole("button", { name: "Add arrow" }));

    expect((await screen.findByRole("alert")).textContent).toContain(
      "Couldn't save. Try again."
    );
  });

  it("lists existing arrows, changes their anchor and removes them", async () => {
    renderOverlay();
    await screen.findByText("Christmas Dinner");

    fireEvent.click(screen.getByRole("button", { name: "Connect Turkey" }));
    const panel = await screen.findByRole("dialog", { name: "Connect Turkey" });
    const anchor = within(panel).getByRole("combobox", {
      name: "Start from for arrow to Gravy",
    }) as HTMLSelectElement;
    expect(anchor.value).toBe("i2");

    fireEvent.change(anchor, { target: { value: "i1" } });
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          path: expect.stringContaining("/arrows/a1"),
          method: "PATCH",
          body: { sourceItemId: "i1" },
        },
      ])
    );

    fireEvent.click(
      within(panel).getByRole("button", { name: "Remove arrow to Gravy" })
    );
    await waitFor(() =>
      expect(writes().at(-1)).toEqual({
        path: expect.stringContaining("/arrows/a1"),
        method: "DELETE",
        body: undefined,
      })
    );
  });

  it("lists incoming arrows on the target dish", async () => {
    renderOverlay();
    await screen.findByText("Christmas Dinner");

    fireEvent.click(screen.getByRole("button", { name: "Connect Gravy" }));
    const panel = await screen.findByRole("dialog", { name: "Connect Gravy" });
    expect(within(panel).getByText("From Turkey")).toBeTruthy();
    expect(
      within(panel).getByRole("button", { name: "Remove arrow from Turkey" })
    ).toBeTruthy();
  });

  it("closes on Escape without closing the plan, and returns focus to the trigger", async () => {
    const onClose = renderOverlay();
    await screen.findByText("Christmas Dinner");

    const trigger = screen.getByRole("button", { name: "Connect Turkey" });
    fireEvent.click(trigger);
    await screen.findByRole("dialog", { name: "Connect Turkey" });
    fireEvent.keyDown(window, { key: "Escape" });

    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Connect Turkey" })
      ).toBeNull()
    );
    expect(onClose).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(trigger);
  });

  it("clamps width on narrow viewports and flips above the trigger when overflowing the bottom", async () => {
    const origInnerWidth = window.innerWidth;
    const origInnerHeight = window.innerHeight;
    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      value: 320,
    });
    Object.defineProperty(window, "innerHeight", {
      configurable: true,
      value: 600,
    });

    const rectSpy = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(function (this: HTMLElement) {
        if (this.getAttribute("aria-label") === "Connect Turkey" && this.tagName === "BUTTON") {
          return {
            top: 460,
            bottom: 492,
            left: 260,
            right: 292,
            width: 32,
            height: 32,
            x: 260,
            y: 460,
            toJSON: () => ({}),
          } as DOMRect;
        }
        if (this.getAttribute("role") === "dialog" && this.getAttribute("aria-label") === "Connect Turkey") {
          return {
            top: 496,
            bottom: 796,
            left: 8,
            right: 312,
            width: 304,
            height: 300,
            x: 8,
            y: 496,
            toJSON: () => ({}),
          } as DOMRect;
        }
        return {
          top: 0,
          bottom: 0,
          left: 0,
          right: 0,
          width: 0,
          height: 0,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        } as DOMRect;
      });

    try {
      renderOverlay();
      await screen.findByText("Christmas Dinner");

      fireEvent.click(screen.getByRole("button", { name: "Connect Turkey" }));
      const panel = await screen.findByRole("dialog", { name: "Connect Turkey" });

      expect(panel.style.width).toBe("304px");
      expect(panel.style.left).toBe("8px");
      // Trigger top is 460, panel height is 300 -> flips above to 460 - 300 - 4 = 156px
      expect(panel.style.top).toBe("156px");
    } finally {
      rectSpy.mockRestore();
      Object.defineProperty(window, "innerWidth", {
        configurable: true,
        value: origInnerWidth,
      });
      Object.defineProperty(window, "innerHeight", {
        configurable: true,
        value: origInnerHeight,
      });
    }
  });
});
