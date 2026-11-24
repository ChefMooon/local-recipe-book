// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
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

import { EventNowList } from "./EventNowList";
import { MealEventPlanOverlay } from "./MealEventPlanOverlay";

const TODAY = "2026-12-24";

function makeGraph(doneIds: string[] = []): MealEventGraph {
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
    sortOrder = 0
  ) => ({
    id,
    eventId: "e1",
    dishId,
    text,
    sortOrder,
    dayOffset,
    doneAt: doneIds.includes(id) ? "2026-12-23T10:00:00.000Z" : null,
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
      item("i0", "d1", "Buy the bird", 3, 0),
      item("i1", "d1", "Brine the bird", 1, 1),
      item("i2", "d1", "Roast", 0, 2),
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
    availableSlotMeals: [],
  };
}

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  document.body.style.overflow = "";
  mocks.fetchJson.mockReset();
  vi.unstubAllGlobals();
});

describe("EventNowList", () => {
  it("groups by day in date order with Overdue, Today and Event day headings", () => {
    render(
      <EventNowList graph={makeGraph()} onTickItem={vi.fn()} todayKey={TODAY} />
    );
    const headings = screen
      .getAllByRole("heading", { level: 3 })
      .map((heading) => heading.textContent ?? "");
    expect(headings).toHaveLength(3);
    expect(headings[0]).toMatch(/^Overdue · /);
    expect(headings[1]).toMatch(/^Today · /);
    expect(headings[2]).toMatch(/^Event day · /);

    // Accessible names skip the aria-hidden dot while preserving whitespace between badge and date.
    expect(
      screen.getByRole("heading", { level: 3, name: /^Overdue \S/ })
    ).toBeTruthy();
    expect(
      screen.getByRole("heading", { level: 3, name: /^Today \S/ })
    ).toBeTruthy();
    expect(
      screen.getByRole("heading", { level: 3, name: /^Event day \S/ })
    ).toBeTruthy();
    expect(screen.getByRole("region", { name: /^Overdue \S/ })).toBeTruthy();
    expect(screen.getByRole("region", { name: /^Today \S/ })).toBeTruthy();
    expect(screen.getByRole("region", { name: /^Event day \S/ })).toBeTruthy();
  });

  it("orders Now before Next before Later and explains blocked steps", () => {
    render(
      <EventNowList graph={makeGraph()} onTickItem={vi.fn()} todayKey={TODAY} />
    );
    const sections = screen.getAllByRole("region");
    expect(
      within(sections[0]).getByRole("heading", { name: "Now" })
    ).toBeTruthy();
    expect(
      within(sections[0]).getByRole("checkbox", { name: "Buy the bird" })
    ).toBeTruthy();
    expect(
      within(sections[1]).getByRole("heading", { name: "Later" })
    ).toBeTruthy();
    expect(
      within(sections[2]).getByText("Waiting on Turkey: Roast")
    ).toBeTruthy();
  });

  it("moves the dependent dish's first step into Now once the anchored step is ticked", () => {
    const { rerender } = render(
      <EventNowList
        graph={makeGraph()}
        onTickItem={vi.fn()}
        todayKey="2026-12-25"
      />
    );
    expect(screen.getByText("Waiting on Turkey: Roast")).toBeTruthy();
    rerender(
      <EventNowList
        graph={makeGraph(["i0", "i1", "i2"])}
        onTickItem={vi.fn()}
        todayKey="2026-12-25"
      />
    );
    const section = screen.getByRole("region", { name: /^Today/ });
    expect(within(section).getByRole("heading", { name: "Now" })).toBeTruthy();
    expect(
      within(section).getByRole("checkbox", { name: "Whisk" })
    ).toBeTruthy();
    expect(screen.queryByText(/^Waiting on/)).toBeNull();
  });

  it("ticks through onTickItem and shows a Done disclosure", () => {
    const onTickItem = vi.fn();
    render(
      <EventNowList
        graph={makeGraph(["i0"])}
        onTickItem={onTickItem}
        todayKey={TODAY}
      />
    );
    fireEvent.click(screen.getByRole("checkbox", { name: "Brine the bird" }));
    expect(onTickItem).toHaveBeenCalledWith("i1", true);
    const toggle = screen.getByRole("button", { name: "Done (1)" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("checkbox", { name: "Buy the bird" })).toBeNull();
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    const done = screen.getByRole("checkbox", {
      name: "Buy the bird",
    }) as HTMLInputElement;
    expect(done.checked).toBe(true);
  });
});

function stubMatchMedia(phone: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: phone && query.includes("600px"),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

function LocationSpy() {
  const location = useLocation();
  return <output data-testid="router-location">{location.pathname}</output>;
}

function renderOverlay(
  entry = "/",
  options: { graph?: MealEventGraph; onClose?: () => void } = {}
) {
  const onClose = options.onClose ?? vi.fn();
  mocks.fetchJson.mockImplementation(async () => ({
    data: options.graph ?? makeGraph(),
  }));
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const result = render(
    <MemoryRouter initialEntries={[entry]}>
      <LocationSpy />
      <QueryClientProvider client={client}>
        <MealEventPlanOverlay
          eventId="e1"
          onClose={onClose}
          writesDisabled={false}
        />
      </QueryClientProvider>
    </MemoryRouter>
  );
  return { ...result, onClose };
}

describe("MealEventPlanOverlay views", () => {
  beforeEach(() => {
    stubMatchMedia(false);
  });

  it("opens on the canvas on larger screens and switches to the list", async () => {
    renderOverlay();
    await screen.findByLabelText("Plan canvas");
    fireEvent.click(screen.getByRole("button", { name: "List" }));
    expect(screen.getByTestId("event-now-list")).toBeTruthy();
    expect(screen.queryByLabelText("Plan canvas")).toBeNull();
  });

  it("opens on the list when the URL asks for it", async () => {
    renderOverlay("/?event=e1&view=list");
    expect(await screen.findByTestId("event-now-list")).toBeTruthy();
  });

  it("opens on the list on a phone, with a read-only map and a Map label", async () => {
    stubMatchMedia(true);
    renderOverlay();
    expect(await screen.findByTestId("event-now-list")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Map" }));
    await screen.findByLabelText("Plan canvas");
    expect(screen.queryByRole("button", { name: /^Move / })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Start arrow/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add dish" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Tidy layout" })).toBeNull();
    expect(screen.getByRole("button", { name: "Fit to screen" })).toBeTruthy();
  });

  it("opens a dish sheet from a map node on a phone and closes it with Escape only", async () => {
    stubMatchMedia(true);
    renderOverlay();
    await screen.findByTestId("event-now-list");
    fireEvent.click(screen.getByRole("button", { name: "Map" }));
    fireEvent.click(await screen.findByRole("group", { name: /^Turkey, / }));
    const sheet = await screen.findByRole("dialog", { name: "Turkey" });
    expect(within(sheet).getByRole("checkbox", { name: "Roast" })).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Turkey" })).toBeNull();
    expect(
      screen.getByRole("dialog", { name: "Christmas Dinner" })
    ).toBeTruthy();
  });

  it("navigates to the recipe from the phone dish sheet when recipe-linked", async () => {
    stubMatchMedia(true);
    const graph = makeGraph();
    graph.dishes[0]!.recipeId = "rec-turkey";
    const { onClose } = renderOverlay("/", { graph });
    await screen.findByTestId("event-now-list");
    fireEvent.click(screen.getByRole("button", { name: "Map" }));
    fireEvent.click(await screen.findByRole("group", { name: /^Turkey, / }));
    const sheet = await screen.findByRole("dialog", { name: "Turkey" });
    fireEvent.click(within(sheet).getByRole("button", { name: "Open recipe" }));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByTestId("router-location").textContent).toBe(
      "/recipes/rec-turkey"
    );
  });
});

describe("MealEventPlanOverlay reminder day", () => {
  let scrollSpy: ReturnType<typeof vi.fn>;
  let scrolledDays: string[];

  beforeEach(() => {
    stubMatchMedia(false);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-20T12:00:00"));
    scrolledDays = [];
    scrollSpy = vi.fn(function (this: HTMLElement) {
      scrolledDays.push(this.getAttribute("data-day-key") ?? "");
    });
    Element.prototype.scrollIntoView = scrollSpy as never;
  });

  afterEach(() => {
    vi.useRealTimers();
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  });

  it("scrolls to the clicked reminder day instead of the earliest", async () => {
    renderOverlay("/?event=e1&view=list&day=2026-12-24");
    await screen.findByTestId("event-now-list");
    expect(scrolledDays).toEqual(["2026-12-24"]);
  });

  it("falls back to the earliest upcoming day when the day param is invalid", async () => {
    renderOverlay("/?event=e1&view=list&day=tomorrow");
    await screen.findByTestId("event-now-list");
    expect(scrolledDays).toEqual(["2026-12-22"]);
  });

  it("falls back when the day has no section", async () => {
    renderOverlay("/?event=e1&view=list&day=2026-01-01");
    await screen.findByTestId("event-now-list");
    expect(scrolledDays).toEqual(["2026-12-22"]);
  });
});
