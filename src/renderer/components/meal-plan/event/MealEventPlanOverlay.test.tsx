// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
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
  props: { writesDisabled?: boolean; onClose?: () => void; eventId?: string } = {}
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
          eventId={props.eventId ?? "e1"}
          onClose={onClose}
          writesDisabled={props.writesDisabled ?? false}
        />
      </QueryClientProvider>
    </MemoryRouter>
  );
  return { ...result, onClose, opener, client };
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
  window.localStorage.clear();
  document.body.innerHTML = "";
  document.body.style.overflow = "";
  mocks.fetchJson.mockReset();
});

describe("MealEventPlanOverlay", () => {
  it("opens with focus on the dialog (not Close) and shows header progress", async () => {
    renderOverlay();
    const dialog = screen.getByRole("dialog");
    const close = screen.getByRole("button", { name: "Close event plan" });
    expect(document.activeElement).toBe(dialog);
    expect(document.activeElement).not.toBe(close);
    expect(screen.queryByRole("tooltip")).toBeNull();
    expect(document.body.style.overflow).toBe("hidden");
    expect(await screen.findByText("Christmas Dinner")).toBeTruthy();
    expect(screen.getByText("0 of 3 tasks done")).toBeTruthy();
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
    fireEvent.keyDown(window, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(screen.getAllByRole("textbox", { name: "New step" })[1]);
    fireEvent.keyDown(window, { key: "Tab" });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Notes" }));
  });

  it("ticks a step: sends PATCH done:true and updates the UI optimistically", async () => {
    renderOverlay();
    const checkbox = (await screen.findByRole("checkbox", {
      name: "Brine the bird",
    })) as HTMLInputElement;
    expect(checkbox.checked).toBe(false);
    fireEvent.click(checkbox);
    await waitFor(() =>
      expect(screen.getByText("1 of 3 tasks done")).toBeTruthy()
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

  it("does not fit the viewport or move nodes when Tidy layout PATCH fails", async () => {
    const graphWithPositions = makeGraph();
    graphWithPositions.dishes[0]!.posX = 50;
    graphWithPositions.dishes[0]!.posY = 50;
    graphWithPositions.dishes[1]!.posX = 1200;
    graphWithPositions.dishes[1]!.posY = 900;

    const rectSpy = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(function (this: HTMLElement) {
        if (this.querySelector('[data-testid="event-canvas-surface"]')) {
          return new DOMRect(0, 0, 800, 600);
        }
        return new DOMRect(0, 0, 0, 0);
      });
    const offsetHeightSpy = vi
      .spyOn(HTMLElement.prototype, "offsetHeight", "get")
      .mockImplementation(function (this: HTMLElement) {
        return this.hasAttribute("data-dish-slot") ? 180 : 0;
      });

    try {
      mocks.fetchJson.mockImplementation(
        async (path: string, init?: { method?: string }) => {
          if (init?.method === "PATCH" && path.endsWith("/layout")) {
            throw new Error("layout failed");
          }
          return { data: graphWithPositions };
        }
      );

      renderOverlay();
      await screen.findByText("Christmas Dinner");

      const world = screen
        .getByTestId("event-canvas-surface")
        .querySelector<HTMLElement>("[data-scale]")!;
      const beforeTransform = world.style.transform;
      const beforeLeft = (
        screen.getByRole("group", { name: /^Gravy,/ })
          .parentElement as HTMLElement
      ).style.left;

      fireEvent.click(screen.getByRole("button", { name: "Tidy layout" }));
      expect(await screen.findByText("Couldn't save. Try again.")).toBeTruthy();
      expect(world.style.transform).toBe(beforeTransform);
      expect(
        (
          screen.getByRole("group", { name: /^Gravy,/ })
            .parentElement as HTMLElement
        ).style.left
      ).toBe(beforeLeft);
    } finally {
      rectSpy.mockRestore();
      offsetHeightSpy.mockRestore();
    }
  });

  it("hides canvas-only actions from the compact More menu in List view", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("1023px"),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    try {
      renderOverlay();
      await screen.findByText("Christmas Dinner");
      const toolbar = screen.getByRole("toolbar", { name: "Canvas controls" });

      // In Canvas view, compact More menu contains Tidy layout and Show all details
      fireEvent.click(toolbar.querySelector('button[aria-label="More"]')!);
      expect(
        await screen.findByRole("menuitem", { name: "Tidy layout" })
      ).toBeTruthy();
      expect(
        screen.getByRole("menuitem", { name: "Show all details" })
      ).toBeTruthy();
      expect(
        screen.getByRole("menuitem", { name: "Collapse all" })
      ).toBeTruthy();
      fireEvent.keyDown(window, { key: "Escape" });

      // Switch to List view -> compact More menu hides canvas-only tools
      fireEvent.click(screen.getByRole("button", { name: "List" }));
      fireEvent.click(toolbar.querySelector('button[aria-label="More"]')!);
      expect(
        await screen.findByRole("menuitem", { name: "Rename event" })
      ).toBeTruthy();
      expect(screen.queryByRole("menuitem", { name: "Tidy layout" })).toBeNull();
      expect(
        screen.queryByRole("menuitem", { name: "Show all details" })
      ).toBeNull();
      expect(
        screen.queryByRole("menuitem", { name: "Collapse all" })
      ).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("starts expanded and collapses and expands every stepped live dish without API writes", async () => {
    renderOverlay();
    await screen.findByText("Christmas Dinner");

    expect(screen.getByRole("checkbox", { name: "Roast" })).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "Whisk" })).toBeTruthy();
    const requestsBefore = mocks.fetchJson.mock.calls.length;

    fireEvent.click(screen.getByRole("button", { name: "Collapse all" }));
    expect(await screen.findByRole("button", { name: "Expand all" })).toBeTruthy();
    expect(document.querySelector('[data-dish-id="d1"][data-collapsed="true"]')).toBeTruthy();
    expect(document.querySelector('[data-dish-id="d2"][data-collapsed="true"]')).toBeTruthy();
    expect(screen.queryByRole("checkbox", { name: "Roast" })).toBeNull();
    expect(screen.queryByRole("textbox", { name: "New step" })).toBeNull();
    expect(screen.queryByText("Saving...")).toBeNull();
    expect(mocks.fetchJson).toHaveBeenCalledTimes(requestsBefore);

    fireEvent.click(screen.getByRole("button", { name: "Expand all" }));
    expect(await screen.findByRole("checkbox", { name: "Roast" })).toBeTruthy();
    expect(document.querySelector('[data-dish-id="d1"][data-collapsed="true"]')).toBeNull();
    expect(mocks.fetchJson).toHaveBeenCalledTimes(requestsBefore);
  });

  it("persists collapse state by event id across remounts", async () => {
    const first = renderOverlay();
    await screen.findByText("Christmas Dinner");
    fireEvent.click(screen.getByRole("button", { name: "Collapse all" }));
    expect(await screen.findByRole("button", { name: "Expand all" })).toBeTruthy();
    first.unmount();

    const sameEvent = renderOverlay();
    await screen.findByText("Christmas Dinner");
    expect(screen.getByRole("button", { name: "Expand all" })).toBeTruthy();
    expect(document.querySelector('[data-dish-id="d1"][data-collapsed="true"]')).toBeTruthy();
    sameEvent.unmount();

    renderOverlay({ eventId: "e2" });
    await screen.findByText("Christmas Dinner");
    expect(screen.getByRole("button", { name: "Collapse all" })).toBeTruthy();
    expect(document.querySelector('[data-dish-id="d1"][data-collapsed="true"]')).toBeNull();
  });

  it("keeps card and toolbar collapse controls working offline on desktop", async () => {
    renderOverlay({ writesDisabled: true });
    await screen.findByText("Christmas Dinner");
    const requestsBefore = mocks.fetchJson.mock.calls.length;
    fireEvent.click(
      within(screen.getByRole("group", { name: /^Turkey,/ })).getByRole("button", {
        name: "Collapse steps",
      })
    );
    expect(await screen.findByRole("button", { name: "Expand steps" })).toBeTruthy();
    expect(document.querySelector('[data-dish-id="d1"][data-collapsed="true"]')).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Collapse all" }));
    expect(await screen.findByRole("button", { name: "Expand all" })).toBeTruthy();
    expect(screen.queryByText("Saving...")).toBeNull();
    expect(mocks.fetchJson).toHaveBeenCalledTimes(requestsBefore);
  });

  it("keeps collapse available in the compact offline menu and disables writes", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("1023px"),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    try {
      renderOverlay({ writesDisabled: true });
      await screen.findByText("Christmas Dinner");
      const toolbar = screen.getByRole("toolbar", { name: "Canvas controls" });
      fireEvent.click(toolbar.querySelector('button[aria-label="More"]')!);
      const collapse = await screen.findByRole("menuitem", { name: "Collapse all" });
      expect((collapse as HTMLButtonElement).disabled).toBe(false);
      expect((screen.getByRole("menuitem", { name: "Tidy layout" }) as HTMLButtonElement).disabled).toBe(true);
      expect((screen.getByRole("menuitem", { name: "Rename event" }) as HTMLButtonElement).disabled).toBe(true);
      const requestsBefore = mocks.fetchJson.mock.calls.length;
      fireEvent.click(collapse);
      expect(document.querySelector('[data-dish-id="d1"][data-collapsed="true"]')).toBeTruthy();
      fireEvent.click(toolbar.querySelector('button[aria-label="More"]')!);
      expect(await screen.findByRole("menuitem", { name: "Expand all" })).toBeTruthy();
      expect(mocks.fetchJson).toHaveBeenCalledTimes(requestsBefore);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("supports collapse in phone Map view without collapsing the dish sheet", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("600px"),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    try {
      renderOverlay();
      await screen.findByText("Christmas Dinner");
      expect(screen.queryByRole("button", { name: "Collapse all" })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Map" }));
      const phoneCollapseAll = await screen.findByRole("button", {
        name: "Collapse all",
      });
      fireEvent.click(phoneCollapseAll);
      expect(document.querySelector('[data-dish-id="d1"][data-collapsed="true"]')).toBeTruthy();
      expect(document.querySelector('[data-dish-id="d2"][data-collapsed="true"]')).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Expand all" }));
      fireEvent.click(
        within(screen.getByRole("group", { name: /^Turkey,/ })).getByRole("button", {
          name: "Collapse steps",
        })
      );
      expect(await screen.findByRole("button", { name: "Expand steps" })).toBeTruthy();
      expect(screen.queryByRole("dialog", { name: "Turkey" })).toBeNull();

      fireEvent.click(screen.getByRole("group", { name: /Turkey,/ }));
      const sheet = await screen.findByRole("dialog", { name: "Turkey" });
      expect(within(sheet).getByRole("checkbox", { name: "Roast" })).toBeTruthy();

      fireEvent.click(screen.getByRole("button", { name: "List" }));
      expect(screen.queryByRole("button", { name: "Collapse all" })).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("disables Collapse all when there are no live dishes with steps", async () => {
    mocks.fetchJson.mockImplementation(async () => {
      const graph = makeGraph();
      graph.items = [];
      graph.arrows = [];
      return { data: graph };
    });
    renderOverlay();
    await screen.findByText("Christmas Dinner");
    expect((screen.getByRole("button", { name: "Collapse all" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("packs collapsed heights in Tidy layout", async () => {
    const graph = makeGraph();
    graph.arrows = [];
    const requestsBeforeLayout: number[] = [];
    mocks.fetchJson.mockImplementation(async (path: string, init?: { method?: string; body?: string }) => {
      if (init?.method === "PATCH" && path.endsWith("/layout")) {
        requestsBeforeLayout.push(JSON.parse(init.body ?? "{}").positions[1].posY);
        return { data: {} };
      }
      return { data: graph };
    });
    const collapsedHeightObserved: boolean[] = [];
    const heightSpy = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
      if (!this.hasAttribute("data-dish-slot")) return 0;
      const collapsed = Boolean(this.querySelector('[data-collapsed="true"]'));
      collapsedHeightObserved.push(collapsed);
      return collapsed ? 100 : 200;
    });
    try {
      renderOverlay();
      await screen.findByText("Christmas Dinner");
      fireEvent.click(screen.getByRole("button", { name: "Collapse all" }));
      await screen.findByRole("button", { name: "Expand all" });
      fireEvent.click(screen.getByRole("button", { name: "Tidy layout" }));
      await waitFor(() => expect(requestsBeforeLayout).toHaveLength(1));
      expect(requestsBeforeLayout[0]).toBeLessThan(200);
      expect(requestsBeforeLayout[0]).toBe(140);
      expect(collapsedHeightObserved).toContain(true);
    } finally {
      heightSpy.mockRestore();
    }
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

  it("shows an accessible Notes indicator for existing notes and reads multiline text", async () => {
    mocks.fetchJson.mockImplementation(async (_path: string, init?: { method?: string }) => {
      const graph = makeGraph();
      graph.event.notes = "First line\nSecond line";
      return init?.method === "PATCH" ? { data: {} } : { data: graph };
    });
    renderOverlay();
    await screen.findByText("Christmas Dinner");
    const trigger = screen.getByRole("button", { name: "Notes, has notes" });
    expect(trigger.textContent).toContain("Notes");
    fireEvent.click(trigger);
    const textarea = await screen.findByRole("textbox", { name: "Notes" });
    expect((textarea as HTMLTextAreaElement).value).toBe("First line\nSecond line");
    expect(document.activeElement).toBe(textarea);
  });

  it("saves multiline notes once on blur and does not patch unchanged content", async () => {
    let savedNotes: string | null = null;
    mocks.fetchJson.mockImplementation(async (_path: string, init?: { method?: string; body?: string }) => {
      if (init?.method === "PATCH") {
        savedNotes = JSON.parse(init.body ?? "{}").notes;
        return { data: {} };
      }
      const graph = makeGraph();
      graph.event.notes = savedNotes;
      return { data: graph };
    });
    renderOverlay();
    await screen.findByText("Christmas Dinner");
    fireEvent.click(screen.getByRole("button", { name: "Notes" }));
    const textarea = await screen.findByRole("textbox", { name: "Notes" });
    const patchCount = () => mocks.fetchJson.mock.calls.filter(([, init]) => init?.method === "PATCH").length;
    const before = patchCount();
    fireEvent.change(textarea, { target: { value: "Bring herbs\nKeep chilled " } });
    fireEvent.blur(textarea, { relatedTarget: screen.getByRole("button", { name: "Close event plan" }) });
    await waitFor(() => expect(patchCount()).toBe(before + 1));
    const call = mocks.fetchJson.mock.calls.find(([, init]) => init?.method === "PATCH");
    expect(JSON.parse(call![1]?.body ?? "{}")).toEqual({ notes: "Bring herbs\nKeep chilled " });
    fireEvent.click(screen.getByRole("button", { name: "Notes, has notes" }));
    fireEvent.blur(await screen.findByRole("textbox", { name: "Notes" }));
    await waitFor(() => expect(patchCount()).toBe(before + 1));
  });

  it("normalizes whitespace-only notes to null", async () => {
    mocks.fetchJson.mockImplementation(async (_path: string, init?: { method?: string; body?: string }) => {
      if (init?.method === "PATCH") return { data: {} };
      const graph = makeGraph();
      graph.event.notes = "Keep me";
      return { data: graph };
    });
    renderOverlay();
    await screen.findByText("Christmas Dinner");
    fireEvent.click(screen.getByRole("button", { name: "Notes, has notes" }));
    const textarea = await screen.findByRole("textbox", { name: "Notes" });
    fireEvent.change(textarea, { target: { value: " \n  " } });
    fireEvent.keyDown(textarea, { key: "Escape" });
    await waitFor(() => expect(mocks.fetchJson).toHaveBeenCalledWith(
      expect.any(String), expect.objectContaining({ method: "PATCH", body: JSON.stringify({ notes: null }) })
    ));
  });

  it("closes only the notes popover on Escape and restores trigger focus", async () => {
    const { onClose } = renderOverlay();
    await screen.findByText("Christmas Dinner");
    const trigger = screen.getByRole("button", { name: "Notes" });
    fireEvent.click(trigger);
    await screen.findByRole("textbox", { name: "Notes" });
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("textbox", { name: "Notes" })).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it("keeps outside Tab focus and closes the notes panel", async () => {
    renderOverlay();
    await screen.findByText("Christmas Dinner");
    fireEvent.click(screen.getByRole("button", { name: "Notes" }));
    const textarea = await screen.findByRole("textbox", { name: "Notes" });
    const close = screen.getByRole("button", { name: "Close event plan" });
    fireEvent.keyDown(textarea, { key: "Tab" });
    expect(screen.queryByRole("textbox", { name: "Notes" })).toBeNull();
    expect(document.activeElement).toBe(close);
  });

  it("closes and saves on an outside pointer without moving focus", async () => {
    renderOverlay();
    await screen.findByText("Christmas Dinner");
    fireEvent.click(screen.getByRole("button", { name: "Notes" }));
    const textarea = await screen.findByRole("textbox", { name: "Notes" });
    fireEvent.change(textarea, { target: { value: "Outside save" } });
    const close = screen.getByRole("button", { name: "Close event plan" });
    fireEvent.pointerDown(close);
    expect(screen.queryByRole("textbox", { name: "Notes" })).toBeNull();
    close.focus();
    expect(document.activeElement).toBe(close);
    await waitFor(() => expect(mocks.fetchJson.mock.calls.some(([, init]) => init?.method === "PATCH")).toBe(true));
  });

  it("allows offline reading but prevents notes editing and PATCH", async () => {
    mocks.fetchJson.mockImplementation(async () => {
      const graph = makeGraph();
      graph.event.notes = "Offline notes";
      return { data: graph };
    });
    renderOverlay({ writesDisabled: true });
    await screen.findByText("Christmas Dinner");
    fireEvent.click(screen.getByRole("button", { name: "Notes, has notes" }));
    const textarea = await screen.findByRole("textbox", { name: "Notes" });
    expect((textarea as HTMLTextAreaElement).readOnly).toBe(true);
    expect((textarea as HTMLTextAreaElement).value).toBe("Offline notes");
    expect(mocks.fetchJson.mock.calls.some(([, init]) => init?.method === "PATCH")).toBe(false);
  });

  it("opens the notes panel and focuses the hint when close is requested with over-limit notes", async () => {
    const tooLong = "x".repeat(2001);
    mocks.fetchJson.mockImplementation(async (_path: string, init?: { method?: string }) => {
      const graph = makeGraph();
      graph.event.notes = tooLong;
      return init?.method === "PATCH" ? { data: {} } : { data: graph };
    });
    renderOverlay();
    await screen.findByText("Christmas Dinner");
    fireEvent.click(screen.getByRole("button", { name: "Notes, has notes" }));
    const textarea = await screen.findByRole("textbox", { name: "Notes" }) as HTMLTextAreaElement;
    expect(textarea.value).toBe(tooLong);
    expect(textarea.maxLength).toBe(2000);
    expect(screen.getByText("Shorten notes to 2,000 characters before saving.")).toBeTruthy();
    expect(textarea.getAttribute("aria-describedby")).toContain("event-notes-hint");
    fireEvent.change(textarea, { target: { value: "y".repeat(2200) } });
    fireEvent.keyDown(textarea, { key: "Escape" });
    fireEvent.keyDown(window, { key: "Escape" });
    const focusedEditor = screen.getByRole("textbox", { name: "Notes" });
    expect(document.activeElement).toBe(focusedEditor);
    expect(screen.getByText("Shorten notes to 2,000 characters before saving.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close event plan" }));
    const stillOpenEditor = screen.getByRole("textbox", { name: "Notes" });
    expect(document.activeElement).toBe(stillOpenEditor);
    expect(mocks.fetchJson.mock.calls.some(([, init]) => init?.method === "PATCH")).toBe(false);
  });

  it("announces Saving while a notes PATCH is pending", async () => {
    let resolveSave!: (value: { data: object }) => void;
    mocks.fetchJson.mockImplementation(async (_path: string, init?: { method?: string }) => {
      if (init?.method === "PATCH") return await new Promise((resolve) => { resolveSave = resolve; });
      return { data: makeGraph() };
    });
    renderOverlay();
    await screen.findByText("Christmas Dinner");
    fireEvent.click(screen.getByRole("button", { name: "Notes" }));
    const textarea = await screen.findByRole("textbox", { name: "Notes" });
    fireEvent.change(textarea, { target: { value: "Pending save" } });
    fireEvent.keyDown(textarea, { key: "Escape" });
    expect(await screen.findByRole("status")).toHaveTextContent("Saving...");
    resolveSave({ data: {} });
    await waitFor(() => expect(screen.queryByText("Saving...")).toBeNull());
  });

  it("announces save failure, retains the draft and retries when dismissed again", async () => {
    let failed = false;
    let resolveRetry!: (value: { data: object }) => void;
    mocks.fetchJson.mockImplementation(async (_path: string, init?: { method?: string }) => {
      if (init?.method === "PATCH" && !failed) {
        failed = true;
        throw new Error("offline");
      }
      if (init?.method === "PATCH") return await new Promise((resolve) => { resolveRetry = resolve; });
      return { data: makeGraph() };
    });
    renderOverlay();
    await screen.findByText("Christmas Dinner");
    fireEvent.click(screen.getByRole("button", { name: "Notes" }));
    let textarea = await screen.findByRole("textbox", { name: "Notes" });
    fireEvent.change(textarea, { target: { value: "Retry this" } });
    fireEvent.keyDown(textarea, { key: "Escape" });
    expect(await screen.findByText("Couldn't save notes. Close and reopen to retry.")).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "Notes" })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Notes, has notes" }));
    fireEvent.click(screen.getByRole("button", { name: "Notes, has notes" }));
    textarea = await screen.findByRole("textbox", { name: "Notes" });
    await waitFor(() => expect(mocks.fetchJson.mock.calls.filter(([, init]) => init?.method === "PATCH")).toHaveLength(2));
    expect((textarea as HTMLTextAreaElement).value).toBe("Retry this");
    fireEvent.change(textarea, { target: { value: "x".repeat(2001) } });
    const describedBy = textarea.getAttribute("aria-describedby")?.split(" ") ?? [];
    expect(describedBy).toContain("event-notes-error");
    expect(describedBy).toContain("event-notes-hint");
    resolveRetry({ data: {} });
    await waitFor(() => expect((textarea as HTMLTextAreaElement).value).toBe("x".repeat(2001)));
  });

  it("keeps outside Tab focus when a dismissed notes save fails", async () => {
    mocks.fetchJson.mockImplementation(async (_path: string, init?: { method?: string }) => {
      if (init?.method === "PATCH") throw new Error("offline");
      return { data: makeGraph() };
    });
    renderOverlay();
    await screen.findByText("Christmas Dinner");
    fireEvent.click(screen.getByRole("button", { name: "Notes" }));
    const textarea = await screen.findByRole("textbox", { name: "Notes" });
    fireEvent.change(textarea, { target: { value: "Keep focus" } });
    fireEvent.keyDown(textarea, { key: "Tab" });
    const close = screen.getByRole("button", { name: "Close event plan" });
    expect(document.activeElement).toBe(close);
    expect(await screen.findByText("Couldn't save notes. Close and reopen to retry.")).toBeTruthy();
    expect(document.activeElement).toBe(close);
    expect(screen.queryByRole("textbox", { name: "Notes" })).toBeNull();
  });

  it("starts saving the latest draft before the parent close callback", async () => {
    const { onClose } = renderOverlay();
    await screen.findByText("Christmas Dinner");
    fireEvent.click(screen.getByRole("button", { name: "Notes" }));
    const textarea = await screen.findByRole("textbox", { name: "Notes" });
    fireEvent.change(textarea, { target: { value: "Save on close" } });
    fireEvent.click(screen.getByRole("button", { name: "Close event plan" }));
    await waitFor(() => expect(mocks.fetchJson.mock.calls.some(([, init]) => init?.method === "PATCH")).toBe(true));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it("serializes successive drafts and keeps the newer draft through refetch", async () => {
    let resolveFirst!: (value: { data: object }) => void;
    let resolveSecond!: (value: { data: object }) => void;
    mocks.fetchJson.mockImplementation(async (_path: string, init?: { method?: string; body?: string }) => {
      if (init?.method === "PATCH") {
        const patchCount = mocks.fetchJson.mock.calls.filter(([, callInit]) => callInit?.method === "PATCH").length;
        if (patchCount === 1) return await new Promise((resolve) => { resolveFirst = resolve; });
        return await new Promise((resolve) => { resolveSecond = resolve; });
      }
      return { data: makeGraph() };
    });
    renderOverlay();
    await screen.findByText("Christmas Dinner");
    fireEvent.click(screen.getByRole("button", { name: "Notes" }));
    let textarea = await screen.findByRole("textbox", { name: "Notes" });
    fireEvent.change(textarea, { target: { value: "First draft" } });
    fireEvent.keyDown(textarea, { key: "Escape" });
    await waitFor(() => expect(mocks.fetchJson.mock.calls.filter(([, init]) => init?.method === "PATCH")).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: "Notes, has notes" }));
    textarea = await screen.findByRole("textbox", { name: "Notes" });
    fireEvent.change(textarea, { target: { value: "Newer draft" } });
    fireEvent.keyDown(textarea, { key: "Escape" });
    expect(mocks.fetchJson.mock.calls.filter(([, init]) => init?.method === "PATCH")).toHaveLength(1);
    resolveFirst({ data: {} });
    await waitFor(() => expect(mocks.fetchJson.mock.calls.filter(([, init]) => init?.method === "PATCH")).toHaveLength(2));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Saving..."));
    const bodies = mocks.fetchJson.mock.calls.filter(([, init]) => init?.method === "PATCH").map(([, init]) => JSON.parse(init?.body ?? "{}"));
    expect(bodies).toEqual([{ notes: "First draft" }, { notes: "Newer draft" }]);
    resolveSecond({ data: {} });
    await waitFor(() => expect(screen.queryByText("Saving...")).toBeNull());
  });

  it("awaits the compensating revert before parent close, even when the first save fails", async () => {
    let rejectFirst!: (error: Error) => void;
    mocks.fetchJson.mockImplementation(async (_path: string, init?: { method?: string; body?: string }) => {
      if (init?.method === "PATCH") {
        const patchCount = mocks.fetchJson.mock.calls.filter(([, callInit]) => callInit?.method === "PATCH").length;
        if (patchCount === 1) return await new Promise((_resolve, reject) => { rejectFirst = reject; });
        return { data: {} };
      }
      return { data: makeGraph() };
    });
    const { onClose } = renderOverlay();
    await screen.findByText("Christmas Dinner");
    fireEvent.click(screen.getByRole("button", { name: "Notes" }));
    let textarea = await screen.findByRole("textbox", { name: "Notes" });
    fireEvent.change(textarea, { target: { value: "First attempt" } });
    fireEvent.keyDown(textarea, { key: "Escape" });
    await waitFor(() => expect(mocks.fetchJson.mock.calls.filter(([, init]) => init?.method === "PATCH")).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: "Notes, has notes" }));
    textarea = await screen.findByRole("textbox", { name: "Notes" });
    fireEvent.change(textarea, { target: { value: "" } });
    fireEvent.keyDown(textarea, { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "Close event plan" }));
    expect(onClose).not.toHaveBeenCalled();
    rejectFirst(new Error("offline"));
    expect(await screen.findByText("Couldn't save notes. Close and reopen to retry.")).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Notes" }));
    await screen.findByRole("textbox", { name: "Notes" });
    await waitFor(() => expect(mocks.fetchJson.mock.calls.filter(([, init]) => init?.method === "PATCH")).toHaveLength(2));
    const bodies = mocks.fetchJson.mock.calls.filter(([, init]) => init?.method === "PATCH").map(([, init]) => JSON.parse(init?.body ?? "{}"));
    expect(bodies).toEqual([{ notes: "First attempt" }, { notes: null }]);
    fireEvent.click(screen.getByRole("button", { name: "Close event plan" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("applies a later graph refetch after a confirmed local write", async () => {
    let graphReads = 0;
    mocks.fetchJson.mockImplementation(async (_path: string, init?: { method?: string }) => {
      if (init?.method === "PATCH") return { data: {} };
      const graph = makeGraph();
      graphReads += 1;
      graph.event.notes = graphReads === 1 ? null : "Stale server note";
      return { data: graph };
    });
    const { client } = renderOverlay();
    await screen.findByText("Christmas Dinner");
    fireEvent.click(screen.getByRole("button", { name: "Notes" }));
    const textarea = await screen.findByRole("textbox", { name: "Notes" });
    fireEvent.change(textarea, { target: { value: "Confirmed locally" } });
    fireEvent.keyDown(textarea, { key: "Escape" });
    await waitFor(() => expect(mocks.fetchJson.mock.calls.some(([, init]) => init?.method === "PATCH")).toBe(true));
    await waitFor(() => expect(screen.getByRole("button", { name: "Notes, has notes" })).toBeTruthy());
    await waitFor(() => expect(graphReads).toBeGreaterThan(1));
    await new Promise((resolve) => setTimeout(resolve, 10));
    await client.invalidateQueries({ queryKey: ["meal-events", "graph", "e1"] });
    await new Promise((resolve) => setTimeout(resolve, 10));
    await client.invalidateQueries({ queryKey: ["meal-events", "graph", "e1"] });
    fireEvent.click(screen.getByRole("button", { name: "Notes, has notes" }));
    const reopened = await screen.findByRole("textbox", { name: "Notes" });
    expect((reopened as HTMLTextAreaElement).value).toBe("Stale server note");
  });

  it("does not let a refetch already in flight overwrite a newer saved draft", async () => {
    let resolveOldRefetch!: (value: { data: MealEventGraph }) => void;
    let resolveSave!: (value: { data: object }) => void;
    let graphReads = 0;
    mocks.fetchJson.mockImplementation(async (_path: string, init?: { method?: string }) => {
      if (init?.method === "PATCH") return await new Promise((resolve) => { resolveSave = resolve; });
      graphReads += 1;
      if (graphReads === 2) return await new Promise((resolve) => { resolveOldRefetch = resolve; });
      const graph = makeGraph();
      if (graphReads > 2) graph.event.notes = "Newer saved draft";
      return { data: graph };
    });
    const { client } = renderOverlay();
    await screen.findByText("Christmas Dinner");
    void client.invalidateQueries({ queryKey: ["meal-events", "graph", "e1"] });
    await waitFor(() => expect(graphReads).toBe(2));
    fireEvent.click(screen.getByRole("button", { name: "Notes" }));
    const textarea = await screen.findByRole("textbox", { name: "Notes" });
    fireEvent.change(textarea, { target: { value: "Newer saved draft" } });
    fireEvent.keyDown(textarea, { key: "Escape" });
    await waitFor(() => expect(mocks.fetchJson.mock.calls.some(([, init]) => init?.method === "PATCH")).toBe(true));
    const staleGraph = makeGraph();
    staleGraph.event.notes = "Older refetch";
    resolveSave({ data: {} });
    await waitFor(() => expect(graphReads).toBeGreaterThan(2));
    resolveOldRefetch({ data: staleGraph });
    await waitFor(() => expect(mocks.fetchJson.mock.calls.filter(([, init]) => init?.method === "PATCH")).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: "Notes, has notes" }));
    const reopened = await screen.findByRole("textbox", { name: "Notes" }) as HTMLTextAreaElement;
    expect(reopened.value).toBe("Newer saved draft");
  });
});
