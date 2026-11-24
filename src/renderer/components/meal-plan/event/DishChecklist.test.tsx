// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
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

import { TooltipProvider } from "@/components/ui/tooltip";

import { DishChecklist } from "./DishChecklist";
import { DishNode } from "./DishNode";
import planStyles from "./event-plan.module.css";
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
    doneAt: null,
    sortOrder,
    createdAt: "",
    name,
    recipeId: null as string | null,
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

function LocationSpy() {
  const location = useLocation();
  return <output data-testid="router-location">{location.pathname}</output>;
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
      <LocationSpy />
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
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
  document.body.style.overflow = "";
  mocks.fetchJson.mockReset();
});

describe("DishChecklist editing", () => {
  const checklistItem = (text: string) => ({
    id: "step-1",
    eventId: "e1",
    dishId: "d1",
    text,
    sortOrder: 0,
    dayOffset: 0,
    doneAt: null,
    createdAt: "",
    updatedAt: "",
  });

  function installResizeObserverMock() {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        private callback: ResizeObserverCallback;
        constructor(callback: ResizeObserverCallback) {
          this.callback = callback;
          resizeCallback = () => this.callback([], this as unknown as ResizeObserver);
        }
        observe() {}
        disconnect() {}
      }
    );
  }

  function renderChecklist(props: {
    clampSteps?: boolean;
    onLayoutChange?: () => void;
    onTick?: (id: string, done: boolean) => void;
    readOnly?: boolean;
    writesDisabled?: boolean;
    text?: string;
  } = {}) {
    installResizeObserverMock();
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const onTick = props.onTick ?? vi.fn();
    const result = render(
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <DishChecklist
            dishId="d1"
            eventId="e1"
            items={[checklistItem(props.text ?? "A long step")]}
            onTick={onTick}
            clampSteps={props.clampSteps}
            onLayoutChange={props.onLayoutChange}
            readOnly={props.readOnly}
            writesDisabled={props.writesDisabled}
          />
        </TooltipProvider>
      </QueryClientProvider>
    );
    return { ...result, onTick };
  }

  let resizeCallback: (() => void) | undefined;

  function setTextOverflow(scrollHeight: number, clientHeight: number, text = "A long step") {
    const element = screen.getByText(text);
    Object.defineProperties(element, {
      scrollHeight: { configurable: true, value: scrollHeight },
      clientHeight: { configurable: true, value: clientHeight },
    });
    act(() => resizeCallback?.());
  }

  it("leaves steps unclamped by default, including the DishSheet checklist contract", () => {
    renderChecklist();
    setTextOverflow(80, 20);
    expect(screen.getByText("A long step").classList.contains(planStyles.rowTextClamped)).toBe(false);
    expect(screen.queryByRole("button", { name: /^More —/ })).toBeNull();
  });

  it.each([
    [20, 20, "fits"],
    [21, 20, "one pixel of rounding jitter"],
  ])("does not show More when clamped text %s/%s (%s)", (scrollHeight, clientHeight) => {
    renderChecklist({ clampSteps: true });
    setTextOverflow(scrollHeight, clientHeight);
    expect(screen.getByText("A long step").classList.contains(planStyles.rowTextClamped)).toBe(true);
    expect(screen.queryByRole("button", { name: /^More —/ })).toBeNull();
  });

  it("expands overflowing text without ticking, and collapses it again", () => {
    const onLayoutChange = vi.fn();
    const onTick = vi.fn();
    renderChecklist({ clampSteps: true, onLayoutChange, onTick });
    setTextOverflow(42, 20);
    const more = screen.getByRole("button", { name: "More — A long step" });
    expect(more.getAttribute("aria-expanded")).toBe("false");
    expect(more.getAttribute("aria-controls")).toBe("event-item-step-1-text");
    fireEvent.click(more);
    const less = screen.getByRole("button", { name: "Less — A long step" });
    expect(less.textContent).toBe("Less");
    expect(less.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("A long step").classList.contains(planStyles.rowTextClamped)).toBe(false);
    expect(onLayoutChange).toHaveBeenCalledTimes(1);
    expect(onTick).not.toHaveBeenCalled();
    fireEvent.click(less);
    expect(screen.getByRole("button", { name: "More — A long step" }).getAttribute("aria-expanded")).toBe("false");
    expect(onLayoutChange).toHaveBeenCalledTimes(2);
  });

  it.each([{ readOnly: true }, { writesDisabled: true }])("keeps the clamp toggle enabled in restricted mode %o", (mode) => {
    renderChecklist({ clampSteps: true, ...mode });
    setTextOverflow(42, 20);
    expect((screen.getByRole("button", { name: "More — A long step" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("resets expanded state when a step's text changes and remeasures it", () => {
    installResizeObserverMock();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const renderItem = (text: string) => (
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <DishChecklist dishId="d1" eventId="e1" items={[checklistItem(text)]} onTick={vi.fn()} clampSteps />
        </TooltipProvider>
      </QueryClientProvider>
    );
    const { rerender } = render(renderItem("A long step"));
    setTextOverflow(42, 20);
    fireEvent.click(screen.getByRole("button", { name: "More — A long step" }));
    expect(screen.getByText("A long step").classList.contains(planStyles.rowTextClamped)).toBe(false);
    rerender(renderItem("Edited step"));
    expect(screen.getByText("Edited step").classList.contains(planStyles.rowTextClamped)).toBe(true);
    setTextOverflow(42, 20, "Edited step");
    expect(screen.getByRole("button", { name: "More — Edited step" })).toBeTruthy();
  });

  it("keeps clicking the step label connected to its checkbox", () => {
    const onTick = vi.fn();
    renderChecklist({ clampSteps: true, onTick });
    fireEvent.click(screen.getByText("A long step"));
    expect(onTick).toHaveBeenCalledWith("step-1", true);
  });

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

  it("shows a Mark done row with 0/1 chip and progress track for a live 0-step dish", async () => {
    mocks.fetchJson.mockImplementation(async () => {
      const graph = makeGraph();
      graph.items = graph.items.filter((item) => item.dishId !== "d2");
      graph.arrows = [];
      return { data: graph };
    });
    renderOverlay();
    await screen.findByText("Christmas Dinner");
    const gravy = screen.getByRole("group", { name: "Gravy, not done" });
    expect(within(gravy).getByText("0/1")).toBeTruthy();
    const track = screen.getByTestId("dish-progress-track-d2");
    expect((track.firstElementChild as HTMLElement).style.transform).toBe(
      "scaleX(0)"
    );
    const checkbox = within(gravy).getByRole("checkbox", {
      name: "Mark done",
    }) as HTMLInputElement;
    expect(checkbox.checked).toBe(false);
    expect(within(gravy).queryByText("No steps. Add one below.")).toBeNull();
    expect(within(gravy).getByRole("textbox", { name: "New step" })).toBeTruthy();
    // Stepped dish does not render the 0-step Mark done row.
    expect(
      within(node("Turkey")).queryByRole("checkbox", { name: "Mark done" })
    ).toBeNull();
  });

  it("checks and unchecks a 0-step dish with optimistic UI, pending state, and inline Done badge", async () => {
    let resolvePatch!: (value: { data: object }) => void;
    let doneAt: string | null = null;
    mocks.fetchJson.mockImplementation(
      async (_path: string, init?: { method?: string; body?: string }) => {
        if (init?.method === "PATCH") {
          const body = init.body ? JSON.parse(init.body) : {};
          doneAt = body.done ? "2026-12-25T12:00:00.000Z" : null;
          return new Promise<{ data: object }>((resolve) => {
            resolvePatch = resolve;
          });
        }
        const graph = makeGraph();
        graph.items = graph.items.filter((item) => item.dishId !== "d2");
        graph.arrows = [];
        graph.dishes[1]!.doneAt = doneAt;
        return { data: graph };
      }
    );
    renderOverlay();
    await screen.findByText("Christmas Dinner");

    const gravy = screen.getByRole("group", { name: "Gravy, not done" });
    expect(screen.getByTestId("dish-progress-track-d2")).toBeTruthy();
    const checkbox = within(gravy).getByRole("checkbox", {
      name: "Mark done",
    }) as HTMLInputElement;
    fireEvent.click(checkbox);

    await waitFor(() =>
      expect(
        screen.getByRole("group", { name: "Gravy, done" })
      ).toBeTruthy()
    );
    const doneGravy = screen.getByRole("group", { name: "Gravy, done" });
    const pendingCheckbox = within(doneGravy).getByRole("checkbox", {
      name: "Mark done",
    }) as HTMLInputElement;
    const row = pendingCheckbox.closest("li") as HTMLElement;
    expect(pendingCheckbox.checked).toBe(true);
    expect(pendingCheckbox.disabled).toBe(true);
    expect(row).toHaveAttribute("aria-busy", "true");
    expect(row.className).toContain(planStyles.rowPending);
    expect(row.className).toContain(planStyles.rowDone);
    const chip = within(doneGravy).getByText("1/1");
    const doneBadge = within(doneGravy).getByText("Done");
    expect(doneBadge.className).toContain(planStyles.nodeDoneBadge);
    expect(doneBadge.parentElement).toBe(chip.parentElement);
    expect(doneBadge.parentElement?.className).toContain(planStyles.nodeProgress);
    expect(screen.queryByTestId("dish-progress-track-d2")).toBeNull();
    expect(doneGravy.querySelector(`.${planStyles.nodeStatus}`)).toBeNull();
    const overlayProgressLabel = screen.getByText("1 of 3 tasks done");
    expect(overlayProgressLabel).toBeTruthy();
    const overlayProgressFill = overlayProgressLabel.parentElement?.querySelector(
      `.${planStyles.progressFill}`
    ) as HTMLElement;
    expect(overlayProgressFill.style.transform).toBe("scaleX(0.3333)");

    resolvePatch({ data: {} });
    await waitFor(() => expect(pendingCheckbox.disabled).toBe(false));
    expect(row).not.toHaveAttribute("aria-busy");
    expect(writes()).toEqual([
      {
        path: expect.stringContaining("/dishes/d2"),
        method: "PATCH",
        body: { done: true },
      },
    ]);

    // Unchecking PATCHes { done: false } and restores the progress track
    fireEvent.click(pendingCheckbox);
    await waitFor(() => expect(writes()).toHaveLength(2));
    expect(writes()[1]).toEqual({
      path: expect.stringContaining("/dishes/d2"),
      method: "PATCH",
      body: { done: false },
    });
    resolvePatch({ data: {} });
    await waitFor(() =>
      expect(
        screen.getByRole("group", { name: "Gravy, not done" })
      ).toBeTruthy()
    );
    const uncheckedGravy = screen.getByRole("group", {
      name: "Gravy, not done",
    });
    expect(within(uncheckedGravy).queryByText("Done")).toBeNull();
    expect(screen.getByTestId("dish-progress-track-d2")).toBeTruthy();
    expect(
      (
        screen
          .getByText("0 of 3 tasks done")
          .parentElement?.querySelector(`.${planStyles.progressFill}`) as HTMLElement
      ).style.transform
    ).toBe("scaleX(0)");
  });

  it("shows Done inline in the header for a completed stepped dish and restores the progress track when unchecked", () => {
    const client = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });
    const graph = makeGraph();
    const dish = graph.dishes[0]!;
    const doneItems = graph.items
      .filter((item) => item.dishId === dish.id)
      .map((item) => ({ ...item, doneAt: "2026-12-25T12:00:00.000Z" }));

    const { rerender } = render(
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <DishNode
            dish={dish}
            items={doneItems}
            onSelect={vi.fn()}
            onTick={vi.fn()}
            onTickDish={vi.fn()}
            readOnly={false}
            selected={false}
            state={{
              locked: false,
              blockedBy: [],
              doneCount: doneItems.length,
              totalCount: doneItems.length,
            }}
          />
        </TooltipProvider>
      </QueryClientProvider>
    );

    const doneNode = screen.getByRole("group", {
      name: "Turkey, 2 of 2 steps done",
    });
    const chip = within(doneNode).getByText("2/2");
    const doneBadge = within(doneNode).getByText("Done");
    expect(doneBadge.className).toContain(planStyles.nodeDoneBadge);
    expect(doneBadge.parentElement).toBe(chip.parentElement);
    expect(doneBadge.parentElement?.className).toContain(planStyles.nodeProgress);
    expect(screen.queryByTestId("dish-progress-track-d1")).toBeNull();
    expect(doneNode.querySelector(`.${planStyles.nodeStatus}`)).toBeNull();

    // Unchecked restores the progress track and removes the inline Done badge
    rerender(
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <DishNode
            dish={dish}
            items={doneItems.map((item, idx) =>
              idx === 0 ? { ...item, doneAt: null } : item
            )}
            onSelect={vi.fn()}
            onTick={vi.fn()}
            onTickDish={vi.fn()}
            readOnly={false}
            selected={false}
            state={{
              locked: false,
              blockedBy: [],
              doneCount: 1,
              totalCount: doneItems.length,
            }}
          />
        </TooltipProvider>
      </QueryClientProvider>
    );

    expect(within(doneNode).queryByText("Done")).toBeNull();
    const restoredTrack = screen.getByTestId("dish-progress-track-d1");
    expect((restoredTrack.firstElementChild as HTMLElement).style.transform).toBe(
      "scaleX(0.5)"
    );
  });

  it("keeps a locked 0-step dish checkable while showing its waiting banner", async () => {
    let doneAt: string | null = null;
    mocks.fetchJson.mockImplementation(
      async (_path: string, init?: { method?: string; body?: string }) => {
        if (init?.method === "PATCH") {
          const body = init.body ? JSON.parse(init.body) : {};
          doneAt = body.done ? "2026-12-25T12:00:00.000Z" : null;
          return { data: {} };
        }
        const graph = makeGraph();
        graph.items = graph.items.filter((item) => item.dishId !== "d2");
        graph.dishes[1]!.doneAt = doneAt;
        return { data: graph };
      }
    );
    renderOverlay();
    await screen.findByText("Christmas Dinner");

    const lockedGravy = screen.getByRole("group", {
      name: "Gravy, not done, waiting on Turkey",
    });
    expect(lockedGravy.textContent).toContain("Waiting on Turkey: Roast");
    const checkbox = within(lockedGravy).getByRole("checkbox", {
      name: "Mark done",
    }) as HTMLInputElement;
    expect(checkbox.disabled).toBe(false);

    fireEvent.click(checkbox);
    await waitFor(() =>
      expect(
        screen.getByRole("group", { name: "Gravy, done, waiting on Turkey" })
      ).toBeTruthy()
    );
    const checkedLocked = screen.getByRole("group", {
      name: "Gravy, done, waiting on Turkey",
    });
    expect(within(checkedLocked).getByText("1/1")).toBeTruthy();
    expect(checkedLocked.textContent).toContain("Waiting on Turkey: Roast");
    expect(within(checkedLocked).queryByText("Done")).toBeNull();
    expect(screen.getByTestId("dish-progress-track-d2")).toBeTruthy();
  });

  it("disables the 0-step Mark done checkbox when writes are disabled", async () => {
    mocks.fetchJson.mockImplementation(async () => {
      const graph = makeGraph();
      graph.items = graph.items.filter((item) => item.dishId !== "d2");
      graph.arrows = [];
      return { data: graph };
    });
    renderOverlay({ writesDisabled: true });
    await screen.findByText("Christmas Dinner");

    const gravy = screen.getByRole("group", { name: "Gravy, not done" });
    const checkbox = within(gravy).getByRole("checkbox", {
      name: "Mark done",
    }) as HTMLInputElement;
    expect(checkbox.disabled).toBe(true);
    expect(checkbox.closest("li")?.className).toContain(planStyles.rowDisabled);
  });

  it("shows Mark done in phone DishSheet without the add-step form and ticks the dish", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("600px"),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    let doneAt: string | null = null;
    mocks.fetchJson.mockImplementation(
      async (_path: string, init?: { method?: string; body?: string }) => {
        if (init?.method === "PATCH") {
          const body = init.body ? JSON.parse(init.body) : {};
          doneAt = body.done ? "2026-12-25T12:00:00.000Z" : null;
          return { data: {} };
        }
        const graph = makeGraph();
        graph.items = graph.items.filter((item) => item.dishId !== "d2");
        graph.arrows = [];
        graph.dishes[1]!.doneAt = doneAt;
        return { data: graph };
      }
    );
    try {
      renderOverlay();
      await screen.findByText("Christmas Dinner");
      // Phone opens on List; switch to Map (canvas) and tap Gravy to open DishSheet.
      fireEvent.click(screen.getByRole("button", { name: "Map" }));
      fireEvent.click(screen.getByRole("group", { name: "Gravy, not done" }));

      const sheet = await screen.findByRole("dialog", { name: "Gravy" });
      expect(
        within(sheet).queryByRole("textbox", { name: "New step" })
      ).toBeNull();
      const checkbox = within(sheet).getByRole("checkbox", {
        name: "Mark done",
      }) as HTMLInputElement;
      expect(checkbox.disabled).toBe(false);
      fireEvent.click(checkbox);

      await waitFor(() =>
        expect(writes()).toEqual([
          {
            path: expect.stringContaining("/dishes/d2"),
            method: "PATCH",
            body: { done: true },
          },
        ])
      );
      await waitFor(() => expect(checkbox.checked).toBe(true));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("falls back to the empty-state text when DishChecklist has no onTickDish handler", () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const { rerender } = render(
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <DishChecklist
            dishId="d2"
            eventId="e1"
            items={[]}
            onTick={vi.fn()}
          />
        </TooltipProvider>
      </QueryClientProvider>
    );
    expect(screen.getByText("No steps. Add one below.")).toBeTruthy();
    rerender(
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <DishChecklist
            dishId="d2"
            eventId="e1"
            items={[]}
            onTick={vi.fn()}
            readOnly
          />
        </TooltipProvider>
      </QueryClientProvider>
    );
    expect(screen.getByText("No steps yet")).toBeTruthy();
  });

  it("keeps the 0 of 0 steps done aria-label on DishNode for an orphaned 0-step dish", () => {
    const client = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });
    const orphanDish = {
      ...makeGraph().dishes[0]!,
      id: "d-orphan",
      mealId: null,
      formerMealId: "meal-old",
      orphanedAt: "2026-12-20T00:00:00.000Z",
      name: "Removed dish",
      doneAt: null,
    };
    render(
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <DishNode
            dish={orphanDish}
            items={[]}
            onSelect={vi.fn()}
            onTick={vi.fn()}
            onTickDish={vi.fn()}
            readOnly={false}
            selected={false}
            state={{ locked: false, blockedBy: [], doneCount: 0, totalCount: 0 }}
          />
        </TooltipProvider>
      </QueryClientProvider>
    );
    expect(
      screen.getByRole("group", { name: "Removed dish, 0 of 0 steps done" })
    ).toBeTruthy();
    expect(screen.queryByRole("checkbox", { name: "Mark done" })).toBeNull();
  });

  it("hides the Event day chip for dayOffset 0 while showing Day before for dayOffset 1", async () => {
    renderOverlay();
    await screen.findByText("Christmas Dinner");
    const turkey = node("Turkey");
    expect(within(turkey).getByText("Day before")).toBeTruthy();
    expect(within(turkey).queryByText("Event day")).toBeNull();
    expect(within(node("Gravy")).queryByText("Event day")).toBeNull();

    // Still selectable from the step menu's Day selector
    const menu = await openStepMenu("Turkey", "Roast");
    const daySelect = within(menu).getByRole("combobox", {
      name: "Day",
    }) as HTMLSelectElement;
    expect(daySelect.value).toBe("0");
    expect(within(daySelect).getByRole("option", { name: "Event day" })).toBeTruthy();
  });

  it("flips a popover menu above its trigger when it would clip the bottom of the viewport", async () => {
    const originalInnerHeight = window.innerHeight;
    Object.defineProperty(window, "innerHeight", {
      configurable: true,
      value: 600,
    });
    const rectSpy = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(function (this: HTMLElement) {
        if (this.getAttribute("role") === "menu") {
          return new DOMRect(0, 0, 272, 200);
        }
        if (this.getAttribute("aria-label") === "Step options") {
          return new DOMRect(100, 540, 32, 32);
        }
        return new DOMRect(0, 0, 0, 0);
      });
    try {
      renderOverlay();
      await screen.findByText("Christmas Dinner");
      const menu = await openStepMenu("Turkey", "Roast");
      // Trigger top is 540, panel height is 200 -> flipped above at 540 - 200 - 4 = 336
      expect(menu.style.top).toBe("336px");
    } finally {
      rectSpy.mockRestore();
      Object.defineProperty(window, "innerHeight", {
        configurable: true,
        value: originalInnerHeight,
      });
    }
  });

  it("clamps a popover menu to the top edge when the trigger is above or near a short viewport", async () => {
    const originalInnerHeight = window.innerHeight;
    Object.defineProperty(window, "innerHeight", {
      configurable: true,
      value: 150,
    });
    const rectSpy = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(function (this: HTMLElement) {
        if (this.getAttribute("role") === "menu") {
          return new DOMRect(0, 0, 272, 200);
        }
        if (this.getAttribute("aria-label") === "Step options") {
          return new DOMRect(100, -40, 32, 32);
        }
        return new DOMRect(0, 0, 0, 0);
      });
    try {
      renderOverlay();
      await screen.findByText("Christmas Dinner");
      const menu = await openStepMenu("Turkey", "Roast");
      expect(menu.style.top).toBe("8px");
    } finally {
      rectSpy.mockRestore();
      Object.defineProperty(window, "innerHeight", {
        configurable: true,
        value: originalInnerHeight,
      });
    }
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

  it("marks only undone steps done via Mark all done and disables it when already done", async () => {
    mocks.fetchJson.mockImplementation(
      async (_path: string, init?: { method?: string }) => {
        if (init?.method && init.method !== "GET") return { data: {} };
        const graph = makeGraph();
        graph.items[0]!.doneAt = "2026-12-24T10:00:00.000Z";
        graph.items[2]!.doneAt = "2026-12-24T10:00:00.000Z";
        return { data: graph };
      }
    );
    renderOverlay();
    await screen.findByText("Christmas Dinner");

    // Gravy has all steps done -> Mark all done is disabled
    fireEvent.click(within(node("Gravy")).getByRole("button", { name: "More" }));
    const disabledMarkAll = (await screen.findByRole("menuitem", {
      name: "Mark all done",
    })) as HTMLButtonElement;
    expect(disabledMarkAll.disabled).toBe(true);
    fireEvent.keyDown(window, { key: "Escape" });

    // Turkey has i1 done and i2 undone -> PATCHes only i2
    fireEvent.click(
      within(node("Turkey")).getByRole("button", { name: "More" })
    );
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "Mark all done" })
    );
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          path: expect.stringContaining("/items/i2"),
          method: "PATCH",
          body: { done: true },
        },
      ])
    );
  });

  it("enables Mark all done for an unchecked 0-step dish and disables it once checked", async () => {
    let doneAt: string | null = null;
    mocks.fetchJson.mockImplementation(
      async (_path: string, init?: { method?: string; body?: string }) => {
        if (init?.method === "PATCH") {
          const body = init.body ? JSON.parse(init.body) : {};
          doneAt = body.done ? "2026-12-25T12:00:00.000Z" : null;
          return { data: {} };
        }
        const graph = makeGraph();
        graph.items = graph.items.filter((item) => item.dishId !== "d2");
        graph.arrows = [];
        graph.dishes[1]!.doneAt = doneAt;
        return { data: graph };
      }
    );
    renderOverlay();
    await screen.findByText("Christmas Dinner");

    fireEvent.click(
      within(node("Gravy")).getByRole("button", { name: "More" })
    );
    const markAll = (await screen.findByRole("menuitem", {
      name: "Mark all done",
    })) as HTMLButtonElement;
    expect(markAll.disabled).toBe(false);
    fireEvent.click(markAll);

    await waitFor(() =>
      expect(writes()).toEqual([
        {
          path: expect.stringContaining("/dishes/d2"),
          method: "PATCH",
          body: { done: true },
        },
      ])
    );
    await waitFor(() =>
      expect(screen.getByRole("group", { name: "Gravy, done" })).toBeTruthy()
    );

    // Once checked, Mark all done is disabled
    fireEvent.click(
      within(node("Gravy")).getByRole("button", { name: "More" })
    );
    const disabledMarkAll = (await screen.findByRole("menuitem", {
      name: "Mark all done",
    })) as HTMLButtonElement;
    expect(disabledMarkAll.disabled).toBe(true);
  });

  it("waits for all Mark all done requests to settle on partial failure, refetches once, and shows error banner", async () => {
    let resolveSecond!: (value: { data: object }) => void;
    const secondCall = new Promise<{ data: object }>((resolve) => {
      resolveSecond = resolve;
    });
    let getCount = 0;

    mocks.fetchJson.mockImplementation(
      async (path: string, init?: { method?: string }) => {
        if (init?.method === "PATCH") {
          if (path.includes("/items/i1")) {
            throw new Error("i1 failed");
          }
          if (path.includes("/items/i2")) {
            return secondCall;
          }
          return { data: {} };
        }
        getCount += 1;
        return { data: makeGraph() };
      }
    );

    renderOverlay();
    await screen.findByText("Christmas Dinner");
    expect(getCount).toBe(1);

    fireEvent.click(
      within(node("Turkey")).getByRole("button", { name: "More" })
    );
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "Mark all done" })
    );

    // Wait for both PATCH requests to be fired while i2 is still pending.
    await waitFor(() => expect(writes()).toHaveLength(2));
    // Must not settle/show error before i2 completes.
    expect(screen.queryByText("Couldn't save. Try again.")).toBeNull();
    expect(getCount).toBe(1);

    resolveSecond({ data: {} });
    expect(await screen.findByText("Couldn't save. Try again.")).toBeTruthy();
    await waitFor(() => expect(getCount).toBe(2));
  });

  it("opens the linked recipe from the dish menu and details panel without calling onClose", async () => {
    mocks.fetchJson.mockImplementation(async () => {
      const graph = makeGraph();
      graph.dishes[0]!.recipeId = "rec-42";
      graph.dishes[0]!.detailsVisible = true;
      return { data: graph };
    });
    const { onClose } = renderOverlay();
    await screen.findByText("Christmas Dinner");

    // Details panel button navigates without calling onClose (preserving Back history)
    const details = screen.getByTestId("dish-details-d1");
    fireEvent.click(within(details).getByRole("button", { name: "Open recipe" }));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByTestId("router-location").textContent).toBe(
      "/recipes/rec-42"
    );

    // Dish More menu also offers Open recipe for recipe-linked dish, and hides it when recipeId is null
    fireEvent.click(within(node("Gravy")).getByRole("button", { name: "More" }));
    await screen.findByRole("menuitem", { name: "Reset checklist" });
    expect(screen.queryByRole("menuitem", { name: "Open recipe" })).toBeNull();
    fireEvent.keyDown(window, { key: "Escape" });

    fireEvent.click(
      within(node("Turkey")).getByRole("button", { name: "More" })
    );
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "Open recipe" })
    );
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByTestId("router-location").textContent).toBe(
      "/recipes/rec-42"
    );
  });

  it("keeps Open recipe available in readOnly mode while disabling write actions in the dish menu", async () => {
    mocks.fetchJson.mockImplementation(async () => {
      const graph = makeGraph();
      graph.dishes[0]!.recipeId = "rec-42";
      return { data: graph };
    });
    const { onClose } = renderOverlay({ writesDisabled: true });
    await screen.findByText("Christmas Dinner");

    // Dish without recipeId keeps More disabled in readOnly mode
    expect(
      (
        within(node("Gravy")).getByRole("button", {
          name: "More",
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);

    // Dish with recipeId keeps More enabled, with only Open recipe enabled
    const turkeyMore = within(node("Turkey")).getByRole("button", {
      name: "More",
    }) as HTMLButtonElement;
    expect(turkeyMore.disabled).toBe(false);
    fireEvent.click(turkeyMore);

    const openRecipe = (await screen.findByRole("menuitem", {
      name: "Open recipe",
    })) as HTMLButtonElement;
    expect(openRecipe.disabled).toBe(false);
    expect(
      (
        screen.getByRole("menuitem", {
          name: "Mark all done",
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);
    expect(
      (
        screen.getByRole("menuitem", {
          name: "Reset checklist",
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);
    expect(
      (
        screen.getByRole("menuitem", {
          name: "Remove from event",
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);

    fireEvent.click(openRecipe);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByTestId("router-location").textContent).toBe(
      "/recipes/rec-42"
    );
  });

  it("ignores orphaned dishes for Show all details and Hide all details", async () => {
    mocks.fetchJson.mockImplementation(
      async (_path: string, init?: { method?: string }) => {
        if (init?.method && init.method !== "GET") return { data: {} };
        const graph = makeGraph();
        graph.dishes.push({
          ...graph.dishes[0]!,
          id: "d-orphan",
          mealId: null,
          formerMealId: "meal-old",
          orphanedAt: "2026-12-20T00:00:00.000Z",
          detailsVisible: false,
          sortOrder: 2,
          name: null,
          recipeId: null,
        });
        return { data: graph };
      }
    );
    renderOverlay();
    await screen.findByText("Christmas Dinner");
    fireEvent.click(screen.getByRole("button", { name: "Show all details" }));
    await waitFor(() => expect(writes()).toHaveLength(2));
    expect(writes().map((call) => call.path)).toEqual([
      expect.stringContaining("/dishes/d1"),
      expect.stringContaining("/dishes/d2"),
    ]);
  });

  it("shows Hide all details when all live dishes have details visible even if an orphan does not", async () => {
    mocks.fetchJson.mockImplementation(async () => {
      const graph = makeGraph();
      graph.dishes[0]!.detailsVisible = true;
      graph.dishes[1]!.detailsVisible = true;
      graph.dishes.push({
        ...graph.dishes[0]!,
        id: "d-orphan",
        mealId: null,
        formerMealId: "meal-old",
        orphanedAt: "2026-12-20T00:00:00.000Z",
        detailsVisible: false,
        sortOrder: 2,
        name: null,
        recipeId: null,
      });
      return { data: graph };
    });
    renderOverlay();
    await screen.findByText("Christmas Dinner");
    expect(
      screen.getByRole("button", { name: "Hide all details" })
    ).toBeTruthy();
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
