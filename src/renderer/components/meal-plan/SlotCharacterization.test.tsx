// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render as testingRender, screen } from "@testing-library/react";

import { DayView } from "./DayView";
import { MonthView } from "./MonthView";
import { WeekView } from "./WeekView";
import type { EditableMeal } from "@/lib/calendar";
import type { MealTypeProfilePayload } from "@shared/types";
import styles from "./meal-plan.module.css";
import { TooltipProvider } from "@/components/ui/tooltip";

function render(ui: Parameters<typeof testingRender>[0]) {
  return testingRender(<TooltipProvider delayDuration={0}>{ui}</TooltipProvider>);
}

const profile: MealTypeProfilePayload = {
  id: "default-profile",
  name: "Default",
  color: "#3B5E45",
  description: "Everyday planning",
  isDefault: true,
  priority: 0,
  startDate: null,
  endDate: null,
  createdAt: "2026-04-01T00:00:00.000Z",
  updatedAt: "2026-04-01T00:00:00.000Z",
  mealTypes: [
    {
      id: "default-breakfast",
      profileId: "default-profile",
      name: "Breakfast",
      slug: "breakfast",
      color: "#E8885A",
      enabled: true,
      sortOrder: 0,
      createdAt: "2026-04-01T00:00:00.000Z",
      updatedAt: "2026-04-01T00:00:00.000Z",
    },
    {
      id: "default-dinner",
      profileId: "default-profile",
      name: "Dinner",
      slug: "dinner",
      color: "#3B5E45",
      enabled: true,
      sortOrder: 1,
      createdAt: "2026-04-01T00:00:00.000Z",
      updatedAt: "2026-04-01T00:00:00.000Z",
    },
  ],
};

const dayMeals: EditableMeal[] = [
  {
    id: "meal-b",
    name: "Morning Oats",
    date: new Date("2026-04-22T12:00:00"),
    type: "breakfast",
    mealTypeDefinitionId: "default-breakfast",
    mealTypeDefinition: profile.mealTypes[0],
    notes: "",
    ingredients: [],
    description: "",
    cuisine: null,
    instructions: [],
    servings: 1,
    prepTime: null,
    cookTime: null,
    servingsOverride: null,
    recipeId: null,
    linkedRecipe: null,
    sortOrder: 20,
  },
  {
    id: "meal-a",
    name: "Morning Toast",
    date: new Date("2026-04-22T12:00:00"),
    type: "breakfast",
    mealTypeDefinitionId: "default-breakfast",
    mealTypeDefinition: profile.mealTypes[0],
    notes: "",
    ingredients: [],
    description: "",
    cuisine: null,
    instructions: [],
    servings: 1,
    prepTime: null,
    cookTime: null,
    servingsOverride: null,
    recipeId: null,
    linkedRecipe: null,
    sortOrder: 10,
  },
  {
    id: "meal-c",
    name: "Evening Soup",
    date: new Date("2026-04-22T12:00:00"),
    type: "dinner",
    mealTypeDefinitionId: "default-dinner",
    mealTypeDefinition: profile.mealTypes[1],
    notes: "",
    ingredients: [],
    description: "",
    cuisine: null,
    instructions: [],
    servings: 1,
    prepTime: null,
    cookTime: null,
    servingsOverride: null,
    recipeId: null,
    linkedRecipe: null,
    sortOrder: 10,
  },
];

function createDataTransfer() {
  const values = new Map<string, string>();
  let restricted = false;

  return {
    setData: (type: string, value: string) => {
      values.set(type, value);
    },
    getData: (type: string) => (restricted ? "" : values.get(type) ?? ""),
    get types() {
      return Array.from(values.keys());
    },
    setDragRestriction: (value: boolean) => {
      restricted = value;
    },
    setDragImage: vi.fn(),
    effectAllowed: "",
    dropEffect: "",
  } as unknown as DataTransfer & { setDragRestriction: (value: boolean) => void };
}

describe("meal plan slot characterization", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    cleanup();
  });

  it("DayView renders a 2+ meal slot in sortOrder order", () => {
    const { container } = render(
      <DayView
        date={new Date("2026-04-22T12:00:00")}
        meals={dayMeals}
        mealTypeProfiles={[profile]}
        onDropPayload={vi.fn().mockResolvedValue(undefined)}
        onEdit={vi.fn()}
        onOpenSlotManager={vi.fn()}
        setDate={vi.fn()}
      />
    );

    const names = Array.from(
      container.querySelectorAll('[data-meal-plan-drag-source="calendar-meal"]'),
      (meal) => meal.textContent?.trim()
    );

    expect(names).toEqual(["Morning Toast", "Morning Oats", "Evening Soup"]);
  });

  it("WeekView renders a 2+ meal slot in sortOrder order", () => {
    const { container } = render(
      <WeekView
        date={new Date("2026-04-22T12:00:00")}
        meals={dayMeals}
        mealTypeProfiles={[profile]}
        onDropPayload={vi.fn().mockResolvedValue(undefined)}
        onDuplicateMeal={vi.fn()}
        onEdit={vi.fn()}
        onOpenSlotManager={vi.fn()}
        setDate={vi.fn()}
      />
    );

    const mealIds = Array.from(
      container.querySelectorAll<HTMLElement>("[data-meal-id]"),
      (meal) => meal.dataset.mealId
    );

    expect(mealIds).toEqual(["meal-a", "meal-b", "meal-c"]);
  });

  it("DayView shows Manage and Drag only for 2+ meal slots", () => {
    render(
      <DayView
        date={new Date("2026-04-22T12:00:00")}
        meals={dayMeals}
        mealTypeProfiles={[profile]}
        onDropPayload={vi.fn().mockResolvedValue(undefined)}
        onEdit={vi.fn()}
        onOpenSlotManager={vi.fn()}
        setDate={vi.fn()}
      />
    );

    expect(screen.getByLabelText("Manage breakfast meals")).toBeInTheDocument();
    expect(screen.getByLabelText("Drag breakfast slot")).toBeInTheDocument();
    expect(screen.queryByLabelText("Manage dinner meals")).toBeNull();
    expect(screen.queryByLabelText("Drag dinner slot")).toBeNull();
    expect(screen.queryByLabelText("Add breakfast meal")).toBeNull();
  });

  it("DayView has no Duplicate control", () => {
    render(
      <DayView
        date={new Date("2026-04-22T12:00:00")}
        meals={dayMeals}
        mealTypeProfiles={[profile]}
        onDropPayload={vi.fn().mockResolvedValue(undefined)}
        onEdit={vi.fn()}
        onOpenSlotManager={vi.fn()}
        setDate={vi.fn()}
      />
    );

    expect(screen.queryByRole("button", { name: /Duplicate/ })).toBeNull();
  });

  it("WeekView keeps the Duplicate control for meals", () => {
    render(
      <WeekView
        date={new Date("2026-04-22T12:00:00")}
        meals={dayMeals}
        mealTypeProfiles={[profile]}
        onDropPayload={vi.fn().mockResolvedValue(undefined)}
        onDuplicateMeal={vi.fn()}
        onEdit={vi.fn()}
        onOpenSlotManager={vi.fn()}
        setDate={vi.fn()}
      />
    );

    expect(
      screen.getByRole("button", { name: "Duplicate Morning Toast" })
    ).toBeInTheDocument();
  });

  it("preserves the DayView and WeekView meal dragstart preview difference", () => {
    const dayDataTransfer = createDataTransfer();
    const { unmount: unmountDay } = render(
      <DayView
        date={new Date("2026-04-22T12:00:00")}
        meals={dayMeals}
        mealTypeProfiles={[profile]}
        onDropPayload={vi.fn().mockResolvedValue(undefined)}
        onEdit={vi.fn()}
        onOpenSlotManager={vi.fn()}
        setDate={vi.fn()}
      />
    );

    fireEvent.dragStart(screen.getByRole("button", { name: "Morning Toast" }), {
      dataTransfer: dayDataTransfer,
    });
    expect(dayDataTransfer.setDragImage).not.toHaveBeenCalled();
    unmountDay();

    const weekDataTransfer = createDataTransfer();
    render(
      <WeekView
        date={new Date("2026-04-22T12:00:00")}
        meals={dayMeals}
        mealTypeProfiles={[profile]}
        onDropPayload={vi.fn().mockResolvedValue(undefined)}
        onDuplicateMeal={vi.fn()}
        onEdit={vi.fn()}
        onOpenSlotManager={vi.fn()}
        setDate={vi.fn()}
      />
    );

    fireEvent.dragStart(screen.getByRole("button", { name: "Morning Toast" }), {
      dataTransfer: weekDataTransfer,
    });
    expect(weekDataTransfer.setDragImage).toHaveBeenCalledTimes(1);
  });

  it("DayView drop precedence ignores state when drop data is unavailable", () => {
    const onDropPayload = vi.fn().mockResolvedValue(undefined);
    const dataTransfer = createDataTransfer();

    render(
      <DayView
        date={new Date("2026-04-22T12:00:00")}
        meals={dayMeals.filter((meal) => meal.type === "breakfast")}
        mealTypeProfiles={[profile]}
        onDropPayload={onDropPayload}
        onEdit={vi.fn()}
        onOpenSlotManager={vi.fn()}
        setDate={vi.fn()}
      />
    );

    fireEvent.dragStart(screen.getByRole("button", { name: "Morning Toast" }), {
      dataTransfer,
    });
    dataTransfer.setDragRestriction(true);

    const emptyDinnerSlot = screen.getByText("Drop here").closest("div");
    expect(emptyDinnerSlot).not.toBeNull();
    fireEvent.dragOver(emptyDinnerSlot as HTMLElement, { dataTransfer });
    fireEvent.drop(emptyDinnerSlot as HTMLElement, { dataTransfer });

    expect(onDropPayload).not.toHaveBeenCalled();
  });

  it("MonthView lists a 2+ meal slot in sortOrder order", () => {
    const { container } = render(
      <MonthView
        date={new Date("2026-04-22T12:00:00")}
        meals={dayMeals}
        mealTypeProfiles={[profile]}
        onEdit={vi.fn()}
        setDate={vi.fn()}
      />
    );

    const dayCell = screen.getByRole("button", { name: /3 meals planned/ });
    fireEvent.click(dayCell);

    const mealNames = Array.from(
      container.querySelectorAll(`.${styles.popoverMealRow}`),
      (row) =>
        row.querySelector(`.${styles.popoverMealName}`)?.textContent?.trim()
    );

    expect(mealNames).toEqual(["Morning Toast", "Morning Oats", "Evening Soup"]);
    expect(dayCell.querySelectorAll(`.${styles.monthDot}`)).toHaveLength(2);
  });
});
