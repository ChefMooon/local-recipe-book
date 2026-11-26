// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";

import { MealBankSidecar } from "./MealBankSidecar";
import { setMealPlanDragPayload, type BankMeal } from "@/lib/calendar";
import type { MealTypeDefinitionPayload } from "@shared/types";
import styles from "./meal-plan.module.css";

type Props = ComponentProps<typeof MealBankSidecar>;

const mealTypes: MealTypeDefinitionPayload[] = [
  {
    id: "breakfast",
    profileId: "profile-default",
    slug: "breakfast",
    name: "Breakfast",
    color: "#E8885A",
    enabled: true,
    sortOrder: 0,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "dinner",
    profileId: "profile-default",
    slug: "dinner",
    name: "Dinner",
    color: "#3B5E45",
    enabled: true,
    sortOrder: 1,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
];

const bankMeals: BankMeal[] = [
  {
    id: "bank-1",
    name: "Freezer Chili",
    date: null,
    type: "bank",
    sortOrder: 10,
    mealTypeDefinitionId: null,
    mealTypeDefinition: null,
    mealSubTypeDefinitionId: null,
    mealSubTypeDefinition: null,
    notes: "Make with cornbread",
    ingredients: [],
    description: "",
    cuisine: "Tex-Mex",
    instructions: [],
    servings: 4,
    prepTime: null,
    cookTime: null,
    servingsOverride: null,
    recipeId: null,
    linkedRecipe: null,
  },
  {
    id: "bank-2",
    name: "Pesto Pasta",
    date: null,
    type: "bank",
    sortOrder: 20,
    mealTypeDefinitionId: null,
    mealTypeDefinition: null,
    mealSubTypeDefinitionId: null,
    mealSubTypeDefinition: null,
    notes: "",
    ingredients: [],
    description: "",
    cuisine: null,
    instructions: [],
    servings: 2,
    prepTime: null,
    cookTime: null,
    servingsOverride: null,
    recipeId: null,
    linkedRecipe: null,
  },
];

function createDataTransfer() {
  const values = new Map<string, string>();
  let restricted = false;

  return {
    setData: (type: string, value: string) => {
      values.set(type, value);
    },
    getData: (type: string) => (restricted ? "" : (values.get(type) ?? "")),
    setDragRestriction: (value: boolean) => {
      restricted = value;
    },
    effectAllowed: "",
    dropEffect: "",
  } as unknown as DataTransfer & { setDragRestriction: (value: boolean) => void };
}

const ui = (props: Props) => (
  <TooltipProvider delayDuration={0}>
    <MealBankSidecar {...props} />
  </TooltipProvider>
);

function buildMealBankProps(overrides: Partial<Props> = {}): Props {
  return {
    activeDate: new Date("2026-05-25T12:00:00.000Z"),
    collapsed: false,
    isLoading: false,
    mealTypes,
    meals: bankMeals,
    placement: "right",
    onAddCustomMeal: vi.fn(),
    onAddFromRecipe: vi.fn(),
    onDelete: vi.fn(),
    onDuplicate: vi.fn(),
    onDropMealToBank: vi.fn().mockResolvedValue(undefined),
    onEdit: vi.fn(),
    onReorder: vi.fn().mockResolvedValue(undefined),
    onSchedule: vi.fn().mockResolvedValue(undefined),
    onToggleCollapsed: vi.fn(),
    ...overrides,
  };
}

function renderMealBank(overrides: Partial<Props> = {}) {
  const props = buildMealBankProps(overrides);

  render(ui(props));
  return props;
}

function renderMealBankView(overrides: Partial<Props> = {}) {
  const props = buildMealBankProps(overrides);
  const view = render(ui(props));
  return {
    props,
    rerenderWith: (next: Partial<Props>) =>
      view.rerender(ui({ ...props, ...next })),
    unmount: view.unmount,
  };
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("MealBankSidecar", () => {
  it("locks Meal Bank changes and drag targets while preserving meal viewing", () => {
    const props = renderMealBank({ writesDisabled: true, dragDisabled: true });
    expect(screen.getByRole("button", { name: "Add a meal to the Meal Bank" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Move Freezer Chili down" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Edit Freezer Chili" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Schedule Freezer Chili as Dinner" })).toBeDisabled();
    expect(screen.getByText("Freezer Chili")).toBeInTheDocument();
    expect(screen.getByText("Freezer Chili").closest("button")).toHaveAttribute("draggable", "false");
    fireEvent.click(screen.getByRole("button", { name: "Schedule Freezer Chili as Dinner" }));
    expect(props.onSchedule).not.toHaveBeenCalled();
  });

  it("renders banked meals and schedules by visible meal type", () => {
    const props = renderMealBank();

    expect(screen.getByText("Freezer Chili")).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Schedule Freezer Chili as Dinner" })
    );

    expect(props.onSchedule).toHaveBeenCalledWith(bankMeals[0], "dinner");
  });

  it("collapses to a clickable handle", () => {
    const props = renderMealBank({ collapsed: true });

    expect(screen.getByText("Freezer Chili")).toBeInTheDocument();
    const handle = screen.getByRole("button", { name: /Meal Bank/i });
    const panel = document.getElementById(handle.getAttribute("aria-controls")!);
    expect(panel).toHaveAttribute("inert");
    expect(panel).toHaveAttribute("aria-hidden", "true");
    expect(screen.queryByRole("button", { name: "Edit Freezer Chili" })).toBeNull();
    expect(handle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(handle);

    expect(props.onToggleCollapsed).toHaveBeenCalledWith(false);
  });

  it("renders the MEALS tab copy and count badge", () => {
    renderMealBank({ collapsed: true });

    expect(screen.getByText("MEALS")).toBeInTheDocument();
    expect(screen.getByText("2")).toBeInTheDocument();
  });

  it("uses a vertical handle for side placements in both states", () => {
    renderMealBank({ collapsed: true, placement: "right" });

    expect(screen.getByRole("button", { name: /Meal Bank/i })).toHaveClass(
      styles.mealBankHandleVertical
    );
    cleanup();
    renderMealBank({ collapsed: false, placement: "right" });
    expect(screen.getByRole("button", { name: "Toggle Meal Bank drawer" })).toHaveClass(styles.mealBankHandleVertical);
  });

  it("keeps bottom placement handle horizontal", () => {
    renderMealBank({ collapsed: true, placement: "bottom" });

    expect(screen.getByRole("button", { name: /Meal Bank/i })).not.toHaveClass(
      styles.mealBankHandleVertical
    );
    expect(screen.getByRole("button", { name: /Meal Bank/i })).toHaveClass(styles.mealBankHandleHorizontal);
  });

  it("applies left placement class when configured", () => {
    renderMealBank({ placement: "left" });

    expect(screen.getByRole("complementary")).toHaveClass(styles.mealBankLeft);
    expect(screen.getByRole("complementary")).toHaveAttribute("data-placement", "left");
  });

  it("reorders banked meals with explicit controls", () => {
    const props = renderMealBank();

    fireEvent.click(
      screen.getByRole("button", { name: "Move Freezer Chili down" })
    );

    expect(props.onReorder).toHaveBeenCalledWith(["bank-2", "bank-1"]);
  });

  it("opens the add menu and triggers custom meal action", () => {
    const props = renderMealBank();

    fireEvent.click(
      screen.getByRole("button", { name: "Add a meal to the Meal Bank" })
    );
    fireEvent.click(screen.getByRole("menuitem", { name: "Custom Meal" }));

    expect(props.onAddCustomMeal).toHaveBeenCalledTimes(1);
  });

  it("opens the add menu and triggers from recipe action", () => {
    const props = renderMealBank();

    fireEvent.click(
      screen.getByRole("button", { name: "Add a meal to the Meal Bank" })
    );
    fireEvent.click(screen.getByRole("menuitem", { name: "From Recipe" }));

    expect(props.onAddFromRecipe).toHaveBeenCalledTimes(1);
  });

  it("duplicates a meal from the card actions", () => {
    const props = renderMealBank();

    fireEvent.click(
      screen.getByRole("button", { name: "Duplicate Freezer Chili" })
    );

    expect(props.onDuplicate).toHaveBeenCalledWith(bankMeals[0]);
  });

  it("shows tooltips on the icon actions", async () => {
    renderMealBank();
    const actions = [
      ["Move Freezer Chili down", "Move down"],
      ["Edit Freezer Chili", "Edit"],
      ["Duplicate Freezer Chili", "Duplicate"],
      ["Remove Freezer Chili", "Remove"],
    ];

    for (const [label, tooltip] of actions) {
      const button = screen.getByRole("button", { name: label });
      fireEvent.focus(button);
      expect(await screen.findByRole("tooltip")).toHaveTextContent(tooltip);
      fireEvent.blur(button);
    }
  });

  it("disables move buttons at the list ends", () => {
    renderMealBank();
    expect(
      screen.getByRole("button", { name: "Move Freezer Chili up" })
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Move Freezer Chili down" })
    ).toBeEnabled();
    expect(
      screen.getByRole("button", { name: "Move Pesto Pasta down" })
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Move Pesto Pasta up" })
    ).toBeEnabled();
  });

  it("disables both move buttons when there is one meal", () => {
    renderMealBank({ meals: [bankMeals[0]] });
    expect(
      screen.getByRole("button", { name: "Move Freezer Chili up" })
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Move Freezer Chili down" })
    ).toBeDisabled();
  });

  it("calls onDelete from the remove action", () => {
    const props = renderMealBank();
    fireEvent.click(
      screen.getByRole("button", { name: "Remove Freezer Chili" })
    );
    expect(props.onDelete).toHaveBeenCalledWith(bankMeals[0]);
  });

  it("calls onEdit from the edit action", () => {
    const props = renderMealBank();
    fireEvent.click(screen.getByRole("button", { name: "Edit Freezer Chili" }));
    expect(props.onEdit).toHaveBeenCalledWith(bankMeals[0]);
  });

  it("suppresses tooltips while a calendar meal is dragged", () => {
    renderMealBank({ isCalendarMealDragging: true });
    fireEvent.focus(screen.getByRole("button", { name: "Edit Freezer Chili" }));
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("suppresses tooltips while a bank card is dragged", () => {
    renderMealBankView();
    fireEvent.dragStart(screen.getByText("Freezer Chili").closest("button")!, {
      dataTransfer: createDataTransfer(),
    });
    fireEvent.focus(screen.getByRole("button", { name: "Edit Freezer Chili" }));
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("accepts scheduled meal drops into the bank", () => {
    const dataTransfer = createDataTransfer();
    setMealPlanDragPayload(dataTransfer, {
      kind: "meal",
      mealId: "scheduled-1",
    });
    const props = renderMealBank({ isCalendarMealDragging: true });

    fireEvent.drop(screen.getByRole("complementary"), { dataTransfer });

    expect(props.onDropMealToBank).toHaveBeenCalledWith("scheduled-1");
  });

  it("allows dragover while browsers hide drag data until drop", () => {
    const dataTransfer = createDataTransfer();
    setMealPlanDragPayload(dataTransfer, {
      kind: "meal",
      mealId: "scheduled-1",
    });
    const props = renderMealBank({ isCalendarMealDragging: true });
    const dragOverEvent = new Event("dragover", {
      bubbles: true,
      cancelable: true,
    }) as Event & { dataTransfer?: DataTransfer };

    dataTransfer.setDragRestriction(true);
    dragOverEvent.dataTransfer = dataTransfer;
    screen.getByRole("complementary").dispatchEvent(dragOverEvent);

    expect(dragOverEvent.defaultPrevented).toBe(true);
    expect(props.onToggleCollapsed).not.toHaveBeenCalled();
  });

  it("accepts scheduled meal drops on the collapsed tab", () => {
    const dataTransfer = createDataTransfer();
    setMealPlanDragPayload(dataTransfer, {
      kind: "meal",
      mealId: "scheduled-2",
    });
    const props = renderMealBank({
      collapsed: true,
      isCalendarMealDragging: true,
    });

    fireEvent.drop(screen.getByRole("button", { name: /Meal Bank/i }), {
      dataTransfer,
    });

    expect(props.onDropMealToBank).toHaveBeenCalledWith("scheduled-2");
  });

  it("opens the collapsed drawer after hovering while dragging", () => {
    vi.useFakeTimers();
    const props = renderMealBank({
      collapsed: true,
      isCalendarMealDragging: true,
    });

    fireEvent.dragOver(screen.getByRole("button", { name: /Meal Bank/i }), {
      dataTransfer: createDataTransfer(),
    });
    act(() => {
      vi.advanceTimersByTime(451);
    });

    expect(props.onToggleCollapsed).toHaveBeenCalledWith(false);
  });

  it("open drawer exposes the panel", () => {
    renderMealBank({ collapsed: false });
    const handle = screen.getByRole("button", { name: "Toggle Meal Bank drawer" });
    const panel = document.getElementById(handle.getAttribute("aria-controls")!);
    expect(handle).toHaveAttribute("aria-expanded", "true");
    expect(panel).not.toHaveAttribute("inert");
    expect(panel).not.toHaveAttribute("aria-hidden");
  });

  it("describes the count on the handle", () => {
    renderMealBank({ collapsed: true });
    const handle = screen.getByRole("button", { name: /Meal Bank/i });
    expect(document.getElementById(handle.getAttribute("aria-describedby")!)).toHaveTextContent("2 banked meals");
    cleanup();
    renderMealBank({ collapsed: true, meals: [bankMeals[0]] });
    const singleHandle = screen.getByRole("button", { name: /Meal Bank/i });
    expect(document.getElementById(singleHandle.getAttribute("aria-describedby")!)).toHaveTextContent("1 banked meal");
  });

  it("does not animate until the user toggles", () => {
    const view = renderMealBankView({ collapsed: false });
    const aside = screen.getByRole("complementary");
    expect(aside).not.toHaveClass(styles.mealBankAnimated);
    view.rerenderWith({ collapsed: true });
    expect(aside).not.toHaveClass(styles.mealBankAnimated);
    fireEvent.click(screen.getByRole("button", { name: /Meal Bank/i }));
    expect(aside).toHaveClass(styles.mealBankAnimated);
  });

  it("enables animation on hover-open", () => {
    vi.useFakeTimers();
    const props = renderMealBank({ collapsed: true, isCalendarMealDragging: true });
    fireEvent.dragOver(screen.getByRole("button", { name: /Meal Bank/i }), { dataTransfer: createDataTransfer() });
    act(() => vi.advanceTimersByTime(451));
    expect(screen.getByRole("complementary")).toHaveClass(styles.mealBankAnimated);
    expect(props.onToggleCollapsed).toHaveBeenCalledWith(false);
  });

  it("returns focus to the handle when collapsing with focus inside", () => {
    const view = renderMealBankView({ collapsed: false });
    screen.getByRole("button", { name: "Edit Freezer Chili" }).focus();
    view.rerenderWith({ collapsed: true });
    expect(screen.getByRole("button", { name: /Meal Bank/i })).toHaveFocus();
  });

  it("closes the add menu on collapse", () => {
    const view = renderMealBankView({ collapsed: false });
    fireEvent.click(screen.getByRole("button", { name: "Add a meal to the Meal Bank" }));
    expect(screen.getByRole("menu")).toBeInTheDocument();
    view.rerenderWith({ collapsed: true });
    view.rerenderWith({ collapsed: false });
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("cancels hover-open on drag leave", () => {
    vi.useFakeTimers();
    const props = renderMealBank({ collapsed: true, isCalendarMealDragging: true });
    fireEvent.dragOver(screen.getByRole("button", { name: /Meal Bank/i }), { dataTransfer: createDataTransfer() });
    fireEvent.dragLeave(screen.getByRole("complementary"));
    act(() => vi.advanceTimersByTime(500));
    expect(props.onToggleCollapsed).not.toHaveBeenCalled();
  });

  it("cancels hover-open on unmount", () => {
    vi.useFakeTimers();
    const view = renderMealBankView({ collapsed: true, isCalendarMealDragging: true });
    fireEvent.dragOver(screen.getByRole("button", { name: /Meal Bank/i }), { dataTransfer: createDataTransfer() });
    view.unmount();
    act(() => vi.advanceTimersByTime(500));
    expect(view.props.onToggleCollapsed).not.toHaveBeenCalled();
  });

  it("ignores drags when dragDisabled", () => {
    vi.useFakeTimers();
    const props = renderMealBank({ collapsed: true, isCalendarMealDragging: true, dragDisabled: true });
    fireEvent.dragOver(screen.getByRole("button", { name: /Meal Bank/i }), { dataTransfer: createDataTransfer() });
    act(() => vi.advanceTimersByTime(500));
    expect(props.onToggleCollapsed).not.toHaveBeenCalled();
  });

  it("ignores invalid drop payloads", () => {
    const dataTransfer = createDataTransfer();
    setMealPlanDragPayload(dataTransfer, {
      kind: "bank-meal",
      mealId: "bank-1",
    });
    const props = renderMealBank({ isCalendarMealDragging: true });

    fireEvent.drop(screen.getByRole("complementary"), { dataTransfer });

    expect(props.onDropMealToBank).not.toHaveBeenCalled();
  });

  it("shows the scheduling date chip", () => {
    renderMealBank();
    const label = new Date("2026-05-25T12:00:00Z").toLocaleDateString("default", { month: "short", day: "numeric" });
    expect(screen.getByText(`Scheduling to ${label}`)).toBeInTheDocument();
    expect(screen.queryByText(/Hold meals off-calendar\. Drop planned meals/)).toBeNull();
    expect(screen.getByText("Hold meals off-calendar until you need them.")).toBeInTheDocument();
  });

  it("mutes the count when empty", () => {
    renderMealBank({ meals: [] });
    expect(screen.getByText("0")).toHaveClass(styles.mealBankHandleCountEmpty);
    cleanup();
    renderMealBank();
    expect(screen.getByText("2")).not.toHaveClass(styles.mealBankHandleCountEmpty);
  });

  it("pulses the count only when it increases after load", () => {
    const view = renderMealBankView();
    expect(screen.getByText("2")).not.toHaveClass(styles.mealBankHandleCountPulse);
    view.rerenderWith({ meals: [...bankMeals, { ...bankMeals[0], id: "bank-3", name: "Lentil Soup" }] });
    expect(screen.getByText("3")).toHaveClass(styles.mealBankHandleCountPulse);
    cleanup();
    const loadingView = renderMealBankView({ isLoading: true, meals: [] });
    loadingView.rerenderWith({ isLoading: false, meals: bankMeals });
    expect(screen.getByText("2")).not.toHaveClass(styles.mealBankHandleCountPulse);
    cleanup();
    const reorderView = renderMealBankView();
    reorderView.rerenderWith({ meals: [bankMeals[1], bankMeals[0]] });
    expect(screen.getByText("2")).not.toHaveClass(styles.mealBankHandleCountPulse);
  });

  it("shows the drop message only for calendar meal drags", () => {
    renderMealBank({ isCalendarMealDragging: true });
    fireEvent.dragOver(screen.getByRole("complementary"), { dataTransfer: createDataTransfer() });
    expect(screen.getByText("Drop to move to Meal Bank")).toBeInTheDocument();
    cleanup();
    renderMealBank();
    fireEvent.dragOver(screen.getByRole("complementary"), { dataTransfer: createDataTransfer() });
    expect(screen.queryByText("Drop to move to Meal Bank")).toBeNull();
    cleanup();
    renderMealBank({ isCalendarMealDragging: true, dragDisabled: true });
    fireEvent.dragOver(screen.getByRole("complementary"), { dataTransfer: createDataTransfer() });
    expect(screen.queryByText("Drop to move to Meal Bank")).toBeNull();
  });

  it("marks the drawer as a drag target while a calendar meal is dragged", () => {
    const view = renderMealBankView({ isCalendarMealDragging: true });
    expect(screen.getByRole("complementary")).toHaveClass(styles.mealBankDragTarget);
    view.rerenderWith({ isCalendarMealDragging: false });
    expect(screen.getByRole("complementary")).not.toHaveClass(styles.mealBankDragTarget);
    view.rerenderWith({ isCalendarMealDragging: true, dragDisabled: true });
    expect(screen.getByRole("complementary")).not.toHaveClass(styles.mealBankDragTarget);
  });

  it("flips the chevron when open", () => {
    const view = renderMealBankView({ collapsed: false });
    const handle = screen.getByRole("button", { name: "Toggle Meal Bank drawer" });
    expect(handle.querySelector(`.${styles.mealBankHandleChevron}`)).toHaveClass(styles.mealBankHandleChevronOpen);
    view.rerenderWith({ collapsed: true });
    expect(handle.querySelector(`.${styles.mealBankHandleChevron}`)).not.toHaveClass(styles.mealBankHandleChevronOpen);
  });


  it("clears drag suppression when the dragged card unmounts before drop", async () => {
    const view = renderMealBankView();
    fireEvent.dragStart(screen.getByText("Freezer Chili").closest("button")!, { dataTransfer: createDataTransfer() });
    view.rerenderWith({ meals: [bankMeals[1]] });
    fireEvent.drop(window);
    fireEvent.focus(screen.getByRole("button", { name: "Edit Pesto Pasta" }));
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Edit");
  });

  it("does not hover-open during the collapse transition", () => {
    vi.useFakeTimers();
    const view = renderMealBankView({ isCalendarMealDragging: true });
    fireEvent.click(screen.getByRole("button", { name: "Toggle Meal Bank drawer" }));
    view.rerenderWith({ collapsed: true });
    fireEvent.dragOver(screen.getByRole("button", { name: "Toggle Meal Bank drawer" }), { dataTransfer: createDataTransfer() });
    act(() => vi.advanceTimersByTime(500));
    expect(view.props.onToggleCollapsed).toHaveBeenCalledTimes(1);
  });

  it("closes on Escape when open and focuses the handle, unless a dialog or add menu is open", () => {
    const props = renderMealBank({ collapsed: false });
    const handle = screen.getByRole("button", { name: "Toggle Meal Bank drawer" });

    // Open add menu: Escape closes add menu without collapsing drawer
    fireEvent.click(screen.getByRole("button", { name: "Add a meal to the Meal Bank" }));
    expect(screen.getByRole("menu")).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(props.onToggleCollapsed).not.toHaveBeenCalled();

    // When a modal dialog is open, Escape does not collapse the drawer
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    document.body.appendChild(dialog);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(props.onToggleCollapsed).not.toHaveBeenCalled();
    dialog.remove();

    // Otherwise Escape collapses the drawer and focuses the handle
    fireEvent.keyDown(document, { key: "Escape" });
    expect(props.onToggleCollapsed).toHaveBeenCalledWith(true);
    expect(handle).toHaveFocus();
  });

});
