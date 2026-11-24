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
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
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

import { DishNodeActionsContext } from "./DishNode";
import { EventCanvas } from "./EventCanvas";
import planStyles from "./event-plan.module.css";

function makeGraph(): MealEventGraph {
  const dish = (id: string, name: string, sortOrder: number) => ({
    id,
    eventId: "e1",
    mealId: `meal-${id}`,
    formerMealId: null,
    orphanedAt: null,
    posX: 100 + sortOrder * 400,
    posY: 100,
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
  const item = (id: string, dishId: string, text: string) => ({
    id,
    eventId: "e1",
    dishId,
    text,
    sortOrder: 0,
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
    items: [item("i1", "d1", "Roast"), item("i2", "d2", "Whisk")],
    arrows: [
      {
        id: "a1",
        eventId: "e1",
        sourceDishId: "d1",
        sourceItemId: "i1",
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

const onEditStatus = vi.fn();

function renderCanvas(
  readOnly = false,
  onTickDish = vi.fn(),
  graph = makeGraph(),
  onSelect = vi.fn()
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return {
    onTickDish,
    onSelect,
    ...render(
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <DishNodeActionsContext.Provider value={{ onEditStatus }}>
            <EventCanvas
              graph={graph}
              onSelect={onSelect}
              onTickDish={onTickDish}
              onTickItem={vi.fn()}
              readOnly={readOnly}
              selectedDishId={null}
            />
          </DishNodeActionsContext.Provider>
        </TooltipProvider>
      </QueryClientProvider>
    ),
  };
}

function nodeElement(name: string): HTMLElement {
  return screen.getByRole("group", { name: new RegExp(`^${name},`) });
}

function installCanvasLayoutMock() {
  const isExpanded = () =>
    document.querySelector('button[aria-label^="Less —"]') !== null;
  vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(
    function (this: HTMLElement) {
      if (this.hasAttribute("data-dish-header-anchor")) return 8;
      if (this.dataset.itemId === "i1") return 90;
      if (this.dataset.itemId === "i1b") return isExpanded() ? 162 : 126;
      if (this.dataset.itemId === "i2") return 90;
      return 0;
    }
  );
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(
    function (this: HTMLElement) {
      if (this.hasAttribute("data-dish-header-anchor")) return 40;
      if (this.dataset.itemId === "i1") return isExpanded() ? 72 : 36;
      if (this.dataset.itemId === "i1b" || this.dataset.itemId === "i2")
        return 30;
      if (this.hasAttribute("data-dish-slot"))
        return this.querySelector('[data-collapsed="true"]') ? 100 : 260;
      return 0;
    }
  );
}

function arrowSourcePath(container: HTMLElement): SVGPathElement {
  return container.querySelector("svg g > path") as SVGPathElement;
}

beforeEach(() => {
  mocks.fetchJson.mockImplementation(async () => ({ data: {} }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
  mocks.fetchJson.mockReset();
  onEditStatus.mockReset();
  // @ts-expect-error restoring jsdom's missing hit-testing
  delete document.elementFromPoint;
});

describe("EventCanvas moving nodes", () => {
  it("keeps the dish header actions on row two after the title", () => {
    const graph = makeGraph();
    graph.dishes[0]!.name = "Chicken Burgers with a very long preparation name";
    const client = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });
    render(
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <DishNodeActionsContext.Provider value={{ onEditStatus }}>
            <EventCanvas
              graph={graph}
              onSelect={vi.fn()}
              onTickDish={vi.fn()}
              onTickItem={vi.fn()}
              readOnly={false}
              selectedDishId={null}
            />
          </DishNodeActionsContext.Provider>
        </TooltipProvider>
      </QueryClientProvider>
    );

    const node = nodeElement(graph.dishes[0]!.name!);
    const heading = within(node).getByRole("heading", {
      name: graph.dishes[0]!.name!,
    });
    expect(heading).toHaveAttribute("title", graph.dishes[0]!.name);
    const header = heading.parentElement?.parentElement;
    expect(header?.children).toHaveLength(2);
    expect(header?.children[0]).toContainElement(heading);
    expect(header?.children[1]).toContainElement(
      within(node).getByText("0/1", { selector: "span" })
    );
    expect(
      within(node)
        .getAllByRole("button")
        .map((button) => button.getAttribute("aria-label"))
        .slice(0, 5)
    ).toEqual([
      `Move ${graph.dishes[0]!.name}`,
      "Collapse steps",
      "Show details",
      `Connect ${graph.dishes[0]!.name}`,
      "More",
    ]);
  });

  it("renders a slim progress track for stepped dishes and 0-step live dishes", () => {
    const graph = makeGraph();
    graph.items.push({
      id: "i1b",
      eventId: "e1",
      dishId: "d1",
      text: "Carve",
      sortOrder: 1,
      dayOffset: 0,
      doneAt: "2026-12-25T12:00:00.000Z",
      createdAt: "",
      updatedAt: "",
    });
    const onTickDish = vi.fn();
    const client = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });
    render(
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <DishNodeActionsContext.Provider value={{ onEditStatus }}>
            <EventCanvas
              graph={graph}
              onSelect={vi.fn()}
              onTickDish={onTickDish}
              onTickItem={vi.fn()}
              readOnly={false}
              selectedDishId={null}
            />
          </DishNodeActionsContext.Provider>
        </TooltipProvider>
      </QueryClientProvider>
    );

    const turkeyTrack = screen.getByTestId("dish-progress-track-d1");
    expect(turkeyTrack).toHaveAttribute("aria-hidden", "true");
    expect((turkeyTrack.firstElementChild as HTMLElement).style.transform).toBe(
      "scaleX(0.5)"
    );

    const stuffing = screen.getByRole("group", { name: "Stuffing, not done" });
    expect(within(stuffing).getByText("0/1")).toBeTruthy();
    const stuffingTrack = screen.getByTestId("dish-progress-track-d3");
    expect(stuffingTrack).toHaveAttribute("aria-hidden", "true");
    expect(
      (stuffingTrack.firstElementChild as HTMLElement).style.transform
    ).toBe("scaleX(0)");
    const markDone = within(stuffing).getByRole("checkbox", {
      name: "Mark done",
    });
    fireEvent.click(markDone);
    expect(onTickDish).toHaveBeenCalledWith("d3", true);
  });

  it("offers per-card collapse only for dishes with steps", () => {
    renderCanvas();

    for (const name of ["Turkey", "Gravy"]) {
      const button = within(nodeElement(name)).getByRole("button", {
        name: "Collapse steps",
      });
      expect(button).toHaveAttribute("aria-expanded", "true");
    }
    expect(
      within(nodeElement("Stuffing")).queryByRole("button", {
        name: "Collapse steps",
      })
    ).toBeNull();
  });

  it("collapses in read-only mode without selecting the card and keeps details and lock notice", () => {
    const graph = makeGraph();
    graph.dishes[0] = {
      ...graph.dishes[0]!,
      detailsVisible: true,
      description: "Roast turkey details",
    };
    graph.arrows.push({
      id: "a2",
      eventId: "e1",
      sourceDishId: "d3",
      sourceItemId: null,
      targetDishId: "d1",
      createdAt: "",
    });
    const onSelect = vi.fn();
    renderCanvas(true, vi.fn(), graph, onSelect);

    const turkey = nodeElement("Turkey");
    expect(within(turkey).getByText("Roast turkey details")).toBeTruthy();
    expect(within(turkey).getByText("Waiting on Stuffing")).toBeTruthy();
    expect(
      within(turkey).getByPlaceholderText("Add a step")
    ).toBeTruthy();

    fireEvent.click(
      within(turkey).getByRole("button", { name: "Collapse steps" })
    );

    expect(turkey).toHaveAttribute("data-collapsed", "true");
    expect(
      within(turkey).getByRole("button", { name: "Expand steps" })
    ).toHaveAttribute("aria-expanded", "false");
    expect(within(turkey).queryByText("Roast")).toBeNull();
    expect(within(turkey).queryByPlaceholderText("Add a step")).toBeNull();
    expect(within(turkey).getByText("Roast turkey details")).toBeTruthy();
    expect(within(turkey).getByText("Waiting on Stuffing")).toBeTruthy();
    expect(onSelect).not.toHaveBeenCalled();
    expect(writes()).toHaveLength(0);
  });

  it("saves a keyboard move once, 16px per arrow key and 64px with Shift", async () => {
    renderCanvas();
    const handle = screen.getByRole("button", { name: "Move Turkey" });
    fireEvent.keyDown(handle, { key: "ArrowRight" });
    fireEvent.keyDown(handle, { key: "ArrowRight" });
    fireEvent.keyDown(handle, { key: "ArrowDown", shiftKey: true });

    expect(writes()).toHaveLength(0);
    expect(nodeElement("Turkey").parentElement?.style.left).toBe("132px");

    await waitFor(() => expect(writes()).toHaveLength(1), { timeout: 2000 });
    expect(writes()[0]).toEqual({
      path: expect.stringContaining("/dishes/d1"),
      method: "PATCH",
      body: { posX: 132, posY: 164 },
    });
  });

  it("drags by the handle in world units and saves on release", async () => {
    renderCanvas();
    const handle = screen.getByRole("button", { name: "Move Turkey" });
    fireEvent.pointerDown(handle, {
      pointerId: 1,
      button: 0,
      clientX: 10,
      clientY: 10,
    });
    fireEvent.pointerMove(handle, { pointerId: 1, clientX: 60, clientY: 30 });
    expect(nodeElement("Turkey").parentElement?.style.left).toBe("150px");
    fireEvent.pointerUp(handle, { pointerId: 1, clientX: 60, clientY: 30 });

    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toMatchObject({
      method: "PATCH",
      body: { posX: 150, posY: 120 },
    });
  });

  it("hides the Move handle and ports when read-only", () => {
    const { container } = renderCanvas(true);
    expect(screen.queryByRole("button", { name: "Move Turkey" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: /Start arrow from/ })
    ).toBeNull();
    expect(container.querySelector("[data-port]")).toBeNull();
    expect(
      (
        screen.getByRole("button", {
          name: "Connect Turkey",
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);
  });

  it("ignores a secondary-button press on the handle", () => {
    renderCanvas();
    const handle = screen.getByRole("button", { name: "Move Turkey" });
    fireEvent.pointerDown(handle, {
      pointerId: 1,
      button: 2,
      clientX: 0,
      clientY: 0,
    });
    fireEvent.pointerMove(handle, { pointerId: 1, clientX: 50, clientY: 50 });
    fireEvent.pointerUp(handle, { pointerId: 1 });
    expect(writes()).toHaveLength(0);
  });
});

describe("EventCanvas arrows", () => {
  function stubHit(element: Element | null) {
    document.elementFromPoint = (() =>
      element) as typeof document.elementFromPoint;
  }

  it("rolls collapsed step arrows and status onto the header port, then restores the step port", () => {
    installCanvasLayoutMock();
    const graph = makeGraph();
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const onSelect = vi.fn();
    const ui = (currentGraph: MealEventGraph) => (
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <DishNodeActionsContext.Provider value={{ onEditStatus }}>
            <EventCanvas
              graph={currentGraph}
              onSelect={onSelect}
              onTickDish={vi.fn()}
              onTickItem={vi.fn()}
              readOnly={false}
              selectedDishId={null}
            />
          </DishNodeActionsContext.Provider>
        </TooltipProvider>
      </QueryClientProvider>
    );
    const { container, rerender } = render(ui(graph));
    const arrow = arrowSourcePath(container);
    const turkeyHeaderPort = screen.getByRole("button", {
      name: "Start arrow from Turkey",
    });
    const turkeyStepPort = screen.getByRole("button", {
      name: "Start arrow from step Roast",
    });
    expect(arrow.getAttribute("d")).toMatch(/^M 380 208 /);
    expect(arrow.className.baseVal).toContain(planStyles.arrowPending);
    expect(turkeyHeaderPort).toHaveAttribute("data-port-status", "idle");
    expect(turkeyStepPort).toHaveAttribute("data-port-status", "pending");

    fireEvent.click(
      within(nodeElement("Turkey")).getByRole("button", {
        name: "Collapse steps",
      })
    );
    expect(
      screen.queryByRole("button", { name: "Start arrow from step Roast" })
    ).toBeNull();
    expect(arrow.getAttribute("d")).toMatch(/^M 380 128 /);
    expect(arrow.className.baseVal).toContain(planStyles.arrowPending);
    expect(turkeyHeaderPort).toHaveAttribute("data-port-status", "pending");

    const doneGraph: MealEventGraph = {
      ...graph,
      items: graph.items.map((item) =>
        item.id === "i1" ? { ...item, doneAt: "2026-12-25T12:00:00.000Z" } : item
      ),
    };
    rerender(ui(doneGraph));
    expect(turkeyHeaderPort).toHaveAttribute("data-port-status", "satisfied");
    expect(arrow.className.baseVal).toContain(planStyles.arrowSatisfied);

    fireEvent.click(
      within(nodeElement("Turkey")).getByRole("button", {
        name: "Expand steps",
      })
    );
    expect(arrow.getAttribute("d")).toMatch(/^M 380 208 /);
    expect(turkeyHeaderPort).toHaveAttribute("data-port-status", "idle");
    expect(
      screen.getByRole("button", { name: "Start arrow from step Roast" })
    ).toHaveAttribute("data-port-status", "satisfied");
  });

  it("clears a hovered step port when its dish collapses", () => {
    renderCanvas();
    const stepPort = screen.getByRole("button", {
      name: "Start arrow from step Whisk",
    });
    fireEvent.pointerEnter(stepPort);
    expect(screen.getByText("Whisk").closest("li")).toHaveAttribute(
      "data-port-highlighted",
      "true"
    );

    fireEvent.click(
      within(nodeElement("Gravy")).getByRole("button", {
        name: "Collapse steps",
      })
    );
    fireEvent.click(
      within(nodeElement("Gravy")).getByRole("button", {
        name: "Expand steps",
      })
    );

    expect(screen.getByText("Whisk").closest("li")).not.toHaveAttribute(
      "data-port-highlighted"
    );
  });

  it("moves an active step connection to the header while collapsed and cancels cleanly", () => {
    installCanvasLayoutMock();
    renderCanvas();
    fireEvent.pointerDown(
      screen.getByRole("button", { name: "Start arrow from step Roast" }),
      { pointerId: 1, button: 0, clientX: 0, clientY: 0 }
    );
    const provisionalArrow = screen.getByTestId("provisional-arrow");
    const provisionalPath = provisionalArrow.querySelector("path");
    expect(provisionalPath?.getAttribute("d")).toMatch(/^M 380 208 /);

    fireEvent.click(
      within(nodeElement("Turkey")).getByRole("button", {
        name: "Collapse steps",
      })
    );
    expect(provisionalPath?.getAttribute("d")).toMatch(/^M 380 128 /);

    fireEvent.pointerCancel(window, { pointerId: 1 });
    expect(screen.queryByTestId("provisional-arrow")).toBeNull();
    expect(writes()).toHaveLength(0);
  });

  it("remeasures step ports and arrow paths synchronously when a clamped step expands and collapses", () => {
    installCanvasLayoutMock();
    const resizeObservers: Array<{ target: Element; notify: () => void }> = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        private readonly callback: ResizeObserverCallback;
        constructor(callback: ResizeObserverCallback) {
          this.callback = callback;
        }
        observe(target: Element) {
          resizeObservers.push({
            target,
            notify: () => this.callback([], this as unknown as ResizeObserver),
          });
        }
        disconnect() {}
      }
    );
    const graph = makeGraph();
    graph.items.push({
      id: "i1b",
      eventId: "e1",
      dishId: "d1",
      text: "A second turkey step",
      sortOrder: 1,
      dayOffset: 0,
      doneAt: null,
      createdAt: "",
      updatedAt: "",
    });
    const { container } = renderCanvas(false, vi.fn(), graph);
    const stepText = screen.getByText("Roast");
    Object.defineProperties(stepText, {
      scrollHeight: { configurable: true, value: 70 },
      clientHeight: { configurable: true, value: 36 },
    });
    act(() => {
      resizeObservers
        .filter(({ target }) => target.querySelector("[data-item-id]"))
        .forEach(({ notify }) => notify());
    });

    const more = screen.getByRole("button", { name: "More — Roast" });
    const adjacentPort = screen.getByRole("button", {
      name: "Start arrow from step A second turkey step",
    });
    const arrow = arrowSourcePath(container);
    expect(arrow.getAttribute("d")).toMatch(/^M 380 208 /);
    expect(adjacentPort.style.top).toBe("241px");

    fireEvent.click(more);
    expect(screen.getByRole("button", { name: "Less — Roast" })).toHaveAttribute(
      "aria-expanded",
      "true"
    );
    expect(adjacentPort.style.top).toBe("277px");
    expect(arrow.getAttribute("d")).toMatch(/^M 380 226 /);

    fireEvent.click(screen.getByRole("button", { name: "Less — Roast" }));
    expect(screen.getByRole("button", { name: "More — Roast" })).toHaveAttribute(
      "aria-expanded",
      "false"
    );
    expect(adjacentPort.style.top).toBe("241px");
    expect(arrow.getAttribute("d")).toMatch(/^M 380 208 /);
  });

  it("shows dish ports and connected step ports at rest, revealing unconnected step ports on hover and highlighting the hovered step row", () => {
    renderCanvas();
    const turkeyPort = screen.getByRole("button", {
      name: "Start arrow from Turkey",
    });
    const connectedStepPort = screen.getByRole("button", {
      name: "Start arrow from step Roast",
    });
    const unconnectedStepPort = screen.getByRole("button", {
      name: "Start arrow from step Whisk",
    });

    expect(turkeyPort).toHaveAttribute("data-port-kind", "dish");
    expect(turkeyPort).toHaveAttribute("data-port-visible", "true");
    expect(turkeyPort).toHaveAttribute("data-port-status", "idle");
    expect(connectedStepPort).toHaveAttribute("data-port-kind", "step");
    expect(connectedStepPort).toHaveAttribute("data-port-visible", "true");
    expect(connectedStepPort).toHaveAttribute("data-port-status", "pending");
    expect(unconnectedStepPort).toHaveAttribute("data-port-kind", "step");
    expect(unconnectedStepPort).toHaveAttribute("data-port-visible", "false");
    expect(unconnectedStepPort).toHaveAttribute("data-port-status", "idle");

    const gravySlot = nodeElement("Gravy").parentElement as HTMLElement;
    fireEvent.pointerEnter(gravySlot);
    expect(unconnectedStepPort).toHaveAttribute("data-port-visible", "true");

    fireEvent.pointerEnter(unconnectedStepPort);
    const whiskRow = screen.getByText("Whisk").closest("li");
    expect(whiskRow).toHaveAttribute("data-port-highlighted", "true");

    fireEvent.pointerLeave(unconnectedStepPort);
    expect(whiskRow).not.toHaveAttribute("data-port-highlighted");

    fireEvent.pointerLeave(gravySlot);
    expect(unconnectedStepPort).toHaveAttribute("data-port-visible", "false");
  });

  it("clears hoveredPort row highlight when readOnly becomes true", () => {
    const graph = makeGraph();
    const client = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });
    const ui = (readOnly: boolean) => (
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <DishNodeActionsContext.Provider value={{ onEditStatus }}>
            <EventCanvas
              graph={graph}
              onSelect={vi.fn()}
              onTickDish={vi.fn()}
              onTickItem={vi.fn()}
              readOnly={readOnly}
              selectedDishId={null}
            />
          </DishNodeActionsContext.Provider>
        </TooltipProvider>
      </QueryClientProvider>
    );

    const { rerender } = render(ui(false));
    const stepPort = screen.getByRole("button", {
      name: "Start arrow from step Whisk",
    });
    fireEvent.pointerEnter(stepPort);
    const whiskRow = screen.getByText("Whisk").closest("li");
    expect(whiskRow).toHaveAttribute("data-port-highlighted", "true");

    rerender(ui(true));
    expect(whiskRow).not.toHaveAttribute("data-port-highlighted");

    // Switching back to editable must not resurrect the stale hover highlight.
    rerender(ui(false));
    expect(whiskRow).not.toHaveAttribute("data-port-highlighted");
  });

  it("drops a dragged arrow onto another node to connect it", async () => {
    renderCanvas();
    const port = screen.getByRole("button", {
      name: "Start arrow from Turkey",
    });
    fireEvent.pointerDown(port, {
      pointerId: 1,
      button: 0,
      clientX: 0,
      clientY: 0,
    });
    expect(await screen.findByTestId("provisional-arrow")).toBeTruthy();

    stubHit(nodeElement("Stuffing"));
    act(() => {
      fireEvent.pointerMove(window, {
        pointerId: 1,
        clientX: 400,
        clientY: 10,
      });
    });
    expect(screen.getByTestId("connect-target-port")).toBeTruthy();
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 400, clientY: 10 });

    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual({
      path: expect.stringContaining("/arrows"),
      method: "POST",
      body: { sourceDishId: "d1", targetDishId: "d3" },
    });
    expect(screen.queryByTestId("provisional-arrow")).toBeNull();
  });

  it("anchors a drag from a step port and refuses a loop", async () => {
    renderCanvas();
    // Gravy -> Turkey would close the Turkey -> Gravy loop.
    const port = screen.getByRole("button", {
      name: "Start arrow from step Whisk",
    });
    fireEvent.pointerDown(port, {
      pointerId: 1,
      button: 0,
      clientX: 0,
      clientY: 0,
    });
    stubHit(nodeElement("Turkey"));
    act(() => {
      fireEvent.pointerMove(window, { pointerId: 1, clientX: 5, clientY: 5 });
    });
    expect((await screen.findByRole("status")).textContent).toBe(
      "Would create a loop"
    );
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 5, clientY: 5 });
    expect(writes()).toHaveLength(0);
  });

  it("reports a rejected drop through the edit status", async () => {
    mocks.fetchJson.mockRejectedValue(new Error("Conflict"));
    renderCanvas();
    const port = screen.getByRole("button", {
      name: "Start arrow from step Roast",
    });
    fireEvent.pointerDown(port, {
      pointerId: 1,
      button: 0,
      clientX: 0,
      clientY: 0,
    });
    stubHit(nodeElement("Stuffing"));
    act(() => {
      fireEvent.pointerMove(window, { pointerId: 1, clientX: 5, clientY: 5 });
    });
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 5, clientY: 5 });

    await waitFor(() => expect(onEditStatus).toHaveBeenCalledWith("error"));
    expect(onEditStatus).toHaveBeenCalledWith("start");
  });

  it("selects an arrow, shows Remove arrow, and Delete removes it", async () => {
    const { container } = renderCanvas();
    expect(screen.queryByRole("button", { name: "Remove arrow" })).toBeNull();

    fireEvent.click(
      container.querySelector("path[data-canvas-interactive]") as Element
    );
    const remove = screen.getByRole("button", { name: "Remove arrow" });
    fireEvent.click(remove);
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toMatchObject({
      method: "DELETE",
      path: expect.stringContaining("/arrows/a1"),
    });

    fireEvent.click(
      container.querySelector("path[data-canvas-interactive]") as Element
    );
    fireEvent.keyDown(screen.getByTestId("event-canvas-surface"), {
      key: "Delete",
    });
    await waitFor(() => expect(writes()).toHaveLength(2));
    expect(screen.queryByRole("button", { name: "Remove arrow" })).toBeNull();
  });

  it("zooms with + and - and fits with 0 while the canvas is focused", () => {
    renderCanvas();
    const surface = screen.getByTestId("event-canvas-surface");
    const scale = () =>
      Number(surface.querySelector("[data-scale]")?.getAttribute("data-scale"));
    expect(scale()).toBe(1);
    fireEvent.keyDown(surface, { key: "+" });
    expect(scale()).toBeGreaterThan(1);
    fireEvent.keyDown(surface, { key: "-" });
    fireEvent.keyDown(surface, { key: "-" });
    expect(scale()).toBeLessThan(1);
    fireEvent.keyDown(surface, { key: "0" });
    expect(Number.isFinite(scale())).toBe(true);
  });
});
