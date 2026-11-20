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

function makeGraph(options: { available?: boolean } = {}): MealEventGraph {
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
    notes: "Brine overnight",
    description: "A big bird",
    servings: 8,
    prepTime: 20,
    cookTime: 180,
  });
  const item = (
    id: string,
    dishId: string,
    text: string,
    sortOrder: number,
    dayOffset: number
  ) => ({
    id,
    eventId: "e1",
    dishId,
    text,
    sortOrder,
    dayOffset,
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
    dishes: [dish("d1", "Turkey", 0), dish("d2", "Gravy", 1)],
    items: [
      item("i1", "d1", "Brine the bird", 0, 1),
      item("i2", "d1", "Roast", 1, 0),
      item("i3", "d2", "Whisk", 0, 0),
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
    availableSlotMeals: options.available
      ? [{ id: "m9", name: "Stuffing" }]
      : [],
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

function renderOverlay(
  props: {
    writesDisabled?: boolean;
    onClose?: () => void;
    available?: boolean;
  } = {}
) {
  const onClose = props.onClose ?? vi.fn();
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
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
  return { onClose, available: props.available };
}

function node(name: string) {
  return screen.getByRole("group", { name: new RegExp(`^${name},`) });
}

async function openStepMenu(dishName: string, stepText: string) {
  const row = within(node(dishName))
    .getByText(stepText)
    .closest("li") as HTMLElement;
  fireEvent.click(within(row).getByRole("button", { name: "Step options" }));
  return screen.findByRole("menu", { name: "Step options" });
}

beforeEach(() => {
  mocks.fetchJson.mockImplementation(
    async (_path: string, init?: { method?: string }) => {
      if (init?.method && init.method !== "GET") return { data: {} };
      return { data: makeGraph({ available: true }) };
    }
  );
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  document.body.style.overflow = "";
  mocks.fetchJson.mockReset();
});

describe("DishChecklist editing", () => {
  it("edits step text inline: Enter saves, Escape cancels without closing the plan", async () => {
    const { onClose } = renderOverlay();
    await screen.findByText("Christmas Dinner");

    await openStepMenu("Turkey", "Roast");
    fireEvent.click(screen.getByRole("menuitem", { name: "Edit text" }));
    let input = screen.getByRole("textbox", { name: "Step text" });
    fireEvent.change(input, { target: { value: "Roast it" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByRole("textbox", { name: "Step text" })).toBeNull();
    expect(writes()).toHaveLength(0);

    await openStepMenu("Turkey", "Roast");
    fireEvent.click(screen.getByRole("menuitem", { name: "Edit text" }));
    input = screen.getByRole("textbox", { name: "Step text" });
    fireEvent.change(input, { target: { value: "Roast it" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          path: expect.stringContaining("/items/i2"),
          method: "PATCH",
          body: { text: "Roast it" },
        },
      ])
    );
    expect(onClose).not.toHaveBeenCalled();
  });

  it("adds a step", async () => {
    renderOverlay();
    await screen.findByText("Christmas Dinner");
    const input = within(node("Gravy")).getByRole("textbox", {
      name: "New step",
    });
    fireEvent.change(input, { target: { value: "Strain" } });
    fireEvent.click(
      within(node("Gravy")).getByRole("button", { name: "Add step" })
    );
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          path: expect.stringContaining("/dishes/d2/items"),
          method: "POST",
          body: { text: "Strain" },
        },
      ])
    );
  });

  it("deletes a step without confirmation", async () => {
    renderOverlay();
    await screen.findByText("Christmas Dinner");
    await openStepMenu("Turkey", "Roast");
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete step" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          path: expect.stringContaining("/items/i2"),
          method: "DELETE",
          body: undefined,
        },
      ])
    );
  });

  it("changes the day tag", async () => {
    renderOverlay();
    await screen.findByText("Christmas Dinner");
    await openStepMenu("Turkey", "Roast");
    fireEvent.change(screen.getByRole("combobox", { name: "Day" }), {
      target: { value: "3" },
    });
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          path: expect.stringContaining("/items/i2"),
          method: "PATCH",
          body: { dayOffset: 3 },
        },
      ])
    );
  });

  it("moves a step down through the reorder endpoint", async () => {
    renderOverlay();
    await screen.findByText("Christmas Dinner");
    await openStepMenu("Turkey", "Brine the bird");
    expect(
      (screen.getByRole("menuitem", { name: "Move up" }) as HTMLButtonElement)
        .disabled
    ).toBe(true);
    fireEvent.click(screen.getByRole("menuitem", { name: "Move down" }));
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          path: expect.stringContaining("/dishes/d1/items/reorder"),
          method: "PATCH",
          body: { itemIds: ["i2", "i1"] },
        },
      ])
    );
  });

  it("toggles dish details with a PATCH and shows meal fields", async () => {
    renderOverlay();
    await screen.findByText("Christmas Dinner");
    fireEvent.click(
      within(node("Turkey")).getByRole("button", { name: "Show details" })
    );
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          path: expect.stringContaining("/dishes/d1"),
          method: "PATCH",
          body: { detailsVisible: true },
        },
      ])
    );
  });

  it("shows details when a dish has them visible", async () => {
    mocks.fetchJson.mockImplementation(async () => {
      const graph = makeGraph();
      graph.dishes[0].detailsVisible = true;
      return { data: graph };
    });
    renderOverlay();
    await screen.findByText("Christmas Dinner");
    const details = screen.getByTestId("dish-details-d1");
    expect(details.textContent).toContain("Brine overnight");
    expect(details.textContent).toContain("A big bird");
    expect(details.textContent).toContain("8");
    expect(details.textContent).toContain("20 min");
    expect(details.textContent).toContain("180 min");
    expect(
      within(node("Turkey")).getByRole("button", { name: "Hide details" })
    ).toBeTruthy();
  });

  it("disables every edit control when writes are disabled", async () => {
    renderOverlay({ writesDisabled: true });
    await screen.findByText("Christmas Dinner");
    for (const button of within(node("Turkey")).getAllByRole("button", {
      name: "Step options",
    })) {
      expect((button as HTMLButtonElement).disabled).toBe(true);
    }
    expect(
      (
        within(node("Turkey")).getByRole("textbox", {
          name: "New step",
        }) as HTMLInputElement
      ).disabled
    ).toBe(true);
    expect(
      (
        within(node("Turkey")).getByRole("button", {
          name: "Show details",
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);
    expect(
      (screen.getByRole("button", { name: "Add dish" }) as HTMLButtonElement)
        .disabled
    ).toBe(true);
  });

  it("shows the empty state", async () => {
    mocks.fetchJson.mockImplementation(async () => {
      const graph = makeGraph();
      graph.items = graph.items.filter((item) => item.dishId !== "d2");
      graph.arrows = [];
      return { data: graph };
    });
    renderOverlay();
    await screen.findByText("Christmas Dinner");
    expect(
      within(node("Gravy")).getByText("No steps. Add one below.")
    ).toBeTruthy();
  });

  it("surfaces a failed edit in the inline banner", async () => {
    renderOverlay();
    await screen.findByText("Christmas Dinner");
    mocks.fetchJson.mockImplementation(
      async (_path: string, init?: { method?: string }) => {
        if (init?.method && init.method !== "GET") throw new Error("nope");
        return { data: makeGraph() };
      }
    );
    await openStepMenu("Turkey", "Roast");
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete step" }));
    expect(await screen.findByText("Couldn't save. Try again.")).toBeTruthy();
  });
});

describe("event confirmations and toolbar", () => {
  it("removes a dish only after confirming, with the arrow count in the copy", async () => {
    renderOverlay();
    await screen.findByText("Christmas Dinner");
    fireEvent.click(
      within(node("Turkey")).getByRole("button", { name: "More" })
    );
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "Remove from event" })
    );

    const dialog = await screen.findByRole("alertdialog");
    expect(dialog.textContent).toContain(
      "Remove Turkey from Christmas Dinner? Its event checklist and 1 arrow will be deleted. The meal stays on your calendar."
    );
    expect(document.activeElement).toBe(
      within(dialog).getByRole("button", { name: "Cancel" })
    );
    expect(writes()).toHaveLength(0);

    fireEvent.click(
      within(dialog).getByRole("button", { name: "Remove dish" })
    );
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          path: expect.stringContaining("/dishes/d1"),
          method: "DELETE",
          body: undefined,
        },
      ])
    );
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  });

  it("Escape cancels the confirmation without closing the plan", async () => {
    const { onClose } = renderOverlay();
    await screen.findByText("Christmas Dinner");
    fireEvent.click(
      within(node("Turkey")).getByRole("button", { name: "More" })
    );
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "Reset checklist" })
    );
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog.textContent).toContain(
      "Replace Turkey's checklist with its current steps? Edits and ticks for this dish will be lost."
    );
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    expect(writes()).toHaveLength(0);
  });

  it("resets a dish checklist after confirming", async () => {
    renderOverlay();
    await screen.findByText("Christmas Dinner");
    fireEvent.click(
      within(node("Gravy")).getByRole("button", { name: "More" })
    );
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "Reset checklist" })
    );
    fireEvent.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Reset checklist",
      })
    );
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          path: expect.stringContaining("/dishes/d2/reset-checklist"),
          method: "POST",
          body: undefined,
        },
      ])
    );
  });

  it("deletes the event after confirming and closes the overlay", async () => {
    const { onClose } = renderOverlay();
    await screen.findByText("Christmas Dinner");
    const toolbar = screen.getByRole("toolbar", { name: "Canvas controls" });
    fireEvent.click(within(toolbar).getByRole("button", { name: "More" }));
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "Delete event" })
    );
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog.textContent).toContain(
      "Delete Christmas Dinner? The plan, checklists and arrows will be deleted. The 2 meals stay on your calendar."
    );
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Delete event" })
    );
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(writes()).toEqual([
      {
        path: expect.stringMatching(/\/meal-events\/e1$/),
        method: "DELETE",
        body: undefined,
      },
    ]);
  });

  it("renames the event inline", async () => {
    renderOverlay();
    await screen.findByText("Christmas Dinner");
    const toolbar = screen.getByRole("toolbar", { name: "Canvas controls" });
    fireEvent.click(within(toolbar).getByRole("button", { name: "More" }));
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "Rename event" })
    );
    const input = screen.getByRole("textbox", { name: "Event name" });
    fireEvent.change(input, { target: { value: "Xmas" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          path: expect.stringMatching(/\/meal-events\/e1$/),
          method: "PATCH",
          body: { name: "Xmas" },
        },
      ])
    );
  });

  it("adds a dish from the available slot meals", async () => {
    renderOverlay();
    await screen.findByText("Christmas Dinner");
    fireEvent.click(screen.getByRole("button", { name: "Add dish" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "Add Stuffing" })
    );
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          path: expect.stringContaining("/dishes"),
          method: "POST",
          body: { mealIds: ["m9"] },
        },
      ])
    );
  });

  it("explains an empty Add dish list", async () => {
    mocks.fetchJson.mockImplementation(async () => ({ data: makeGraph() }));
    renderOverlay();
    await screen.findByText("Christmas Dinner");
    fireEvent.click(screen.getByRole("button", { name: "Add dish" }));
    expect(
      await screen.findByText("Add meals to this slot on the calendar first.")
    ).toBeTruthy();
  });

  it("shows or hides all details by PATCHing every dish", async () => {
    renderOverlay();
    await screen.findByText("Christmas Dinner");
    fireEvent.click(screen.getByRole("button", { name: "Show all details" }));
    await waitFor(() => expect(writes()).toHaveLength(2));
    expect(writes().map((call) => call.body)).toEqual([
      { detailsVisible: true },
      { detailsVisible: true },
    ]);
  });

  it("never calls a meals or recipes write endpoint from edit flows", async () => {
    renderOverlay();
    await screen.findByText("Christmas Dinner");
    await openStepMenu("Turkey", "Roast");
    fireEvent.click(
      screen
        .getByRole("menuitem", { name: "Move down" })
        .hasAttribute("disabled")
        ? screen.getByRole("menuitem", { name: "Delete step" })
        : screen.getByRole("menuitem", { name: "Move down" })
    );
    fireEvent.click(
      within(node("Turkey")).getByRole("button", { name: "Show details" })
    );
    await waitFor(() => expect(writes().length).toBeGreaterThan(1));
    for (const call of writes()) {
      expect(call.path).toContain("/meal-events/");
      expect(call.path).not.toMatch(/\/meals(\/|$|\?)/);
      expect(call.path).not.toMatch(/\/recipes(\/|$|\?)/);
    }
  });
});
