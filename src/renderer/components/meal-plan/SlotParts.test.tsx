// @vitest-environment jsdom

import {
  cleanup,
  fireEvent,
  render as testingRender,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { EditableMeal } from "@/lib/calendar";
import { TooltipProvider } from "@/components/ui/tooltip";

import { SlotActionsRow, SlotEmpty, SlotMealCard } from "./SlotParts";
import styles from "./meal-plan.module.css";

type SlotDrag = Parameters<typeof SlotEmpty>[0]["drag"];

function render(ui: Parameters<typeof testingRender>[0]) {
  return testingRender(
    <TooltipProvider delayDuration={0}>{ui}</TooltipProvider>
  );
}

function createDrag(overrides: Partial<SlotDrag> = {}): SlotDrag {
  return {
    draggedPayload: null,
    dropTargetKey: null,
    canStartDrag: true,
    draggedMealId: null,
    draggedSlotMealIds: null,
    isApplyingDrop: false,
    scheduleClearDragState: vi.fn(),
    onDragStartMeal: vi.fn(),
    onDragStartSlot: vi.fn(),
    getSlotContainerDropProps: vi.fn(() => ({})),
    getSlotEmptyButtonDropProps: vi.fn(() => ({})),
    getMealDropProps: vi.fn(() => ({})),
    ...overrides,
  } as unknown as SlotDrag;
}

const meal = {
  id: "meal-1",
  name: "Morning Oats",
  notes: "Add berries",
  mealSubTypeDefinition: {
    name: "Hot",
    color: "#E8885A",
  },
} as EditableMeal;

const secondMeal = {
  ...meal,
  id: "meal-2",
  name: "Scrambled Eggs",
};

describe("shared meal-plan slot parts", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders a drop hint and uses the container drop handler while dragging", () => {
    const drag = createDrag({
      draggedPayload: { kind: "meal", mealId: meal.id },
      dropTargetKey: "breakfast-slot",
    });

    const { container } = render(
      <SlotEmpty
        className="empty-slot"
        drag={drag}
        onAdd={vi.fn()}
        slotDate={new Date("2026-04-22T12:00:00")}
        slotType="breakfast"
        targetKey="breakfast-slot"
      />
    );

    expect(container.firstElementChild?.tagName).toBe("DIV");
    expect(screen.getByText("Drop here")).toBeInTheDocument();
    expect(container.firstElementChild).toHaveClass(
      "empty-slot",
      styles.slotDropTarget
    );
    expect(drag.getSlotContainerDropProps).toHaveBeenCalledWith({
      targetKey: "breakfast-slot",
      slotDate: new Date("2026-04-22T12:00:00"),
      slotType: "breakfast",
      clearInsertAfterOnLeave: false,
    });
    expect(drag.getSlotEmptyButtonDropProps).not.toHaveBeenCalled();
  });

  it("renders the add button and invokes onAdd when not dragging", () => {
    const onAdd = vi.fn();
    const drag = createDrag({ dropTargetKey: "breakfast-slot" });

    render(
      <SlotEmpty
        className="empty-slot"
        drag={drag}
        onAdd={onAdd}
        slotDate={new Date("2026-04-22T12:00:00")}
        slotType="breakfast"
        targetKey="breakfast-slot"
      />
    );

    const button = screen.getByRole("button", { name: "+ Add" });
    expect(button).toHaveClass(
      "empty-slot",
      styles.emptySlotButton,
      styles.slotDropTarget
    );
    fireEvent.click(button);
    expect(onAdd).toHaveBeenCalledOnce();
    expect(drag.getSlotEmptyButtonDropProps).toHaveBeenCalledOnce();
    expect(drag.getSlotContainerDropProps).not.toHaveBeenCalled();
  });

  it("renders the meal id when requested and applies active drag state classes", () => {
    const drag = createDrag({
      canStartDrag: true,
      draggedMealId: meal.id,
      draggedSlotMealIds: new Set([meal.id]),
      dropTargetKey: "meal-target",
    });

    render(
      <SlotMealCard
        className="meal-card"
        drag={drag}
        includeMealIdAttribute
        meal={meal}
        nameClassName="meal-name"
        notesClassName="meal-notes"
        onEdit={vi.fn()}
        subTypeClassName="meal-sub-type"
        targetKey="meal-target"
        typeColor="#3B5E45"
      />
    );

    const card = screen.getByRole("button");
    expect(card).toHaveAttribute("data-meal-id", meal.id);
    expect(card).toHaveAttribute("data-meal-plan-drag-source", "calendar-meal");
    expect(card).toHaveAttribute("draggable", "true");
    expect(card).toHaveClass(
      styles.mealCardDragging,
      styles.slotMealInDraggedGroup,
      styles.slotDropTarget
    );
    expect(screen.getByText("Morning Oats")).toHaveClass("meal-name");
    expect(screen.getByText("Hot")).toHaveClass("meal-sub-type");
    expect(screen.getByText("Add berries")).toHaveClass("meal-notes");
  });

  it("omits the meal id and drag state classes when not requested or active", () => {
    const drag = createDrag({ canStartDrag: false });

    render(
      <SlotMealCard
        className="meal-card"
        drag={drag}
        includeMealIdAttribute={false}
        meal={meal}
        nameClassName="meal-name"
        notesClassName="meal-notes"
        onEdit={vi.fn()}
        subTypeClassName="meal-sub-type"
        targetKey="another-target"
        typeColor="#3B5E45"
      />
    );

    const card = screen.getByRole("button");
    expect(card).not.toHaveAttribute("data-meal-id");
    expect(card).toHaveAttribute("draggable", "false");
    expect(card).not.toHaveClass(
      styles.mealCardDragging,
      styles.slotMealInDraggedGroup,
      styles.slotDropTarget
    );
  });

  it("shows the accessible repeat badge only for tagged meals", () => {
    const drag = createDrag({ canStartDrag: false });
    const { rerender } = render(
      <SlotMealCard
        className="meal-card"
        drag={drag}
        includeMealIdAttribute={false}
        meal={{ ...meal, recurrenceRunId: "run-1" }}
        nameClassName="meal-name"
        notesClassName="meal-notes"
        onEdit={vi.fn()}
        subTypeClassName="meal-sub-type"
        targetKey="target"
        typeColor="#3B5E45"
      />
    );

    expect(screen.getByText("Part of a repeat run")).toHaveClass("sr-only");
    expect(screen.getByRole("button")).toContainElement(
      screen.getByText("Part of a repeat run").parentElement
    );

    rerender(
      <SlotMealCard
        className="meal-card"
        drag={drag}
        includeMealIdAttribute={false}
        meal={meal}
        nameClassName="meal-name"
        notesClassName="meal-notes"
        onEdit={vi.fn()}
        subTypeClassName="meal-sub-type"
        targetKey="target"
        typeColor="#3B5E45"
      />
    );
    expect(screen.queryByText("Part of a repeat run")).toBeNull();
  });

  it("renders Day Add actions with one meal and adds without a Week aria label", () => {
    const onAdd = vi.fn();
    const slotDate = new Date("2026-04-22T12:00:00");

    render(
      <SlotActionsRow
        addVariant="day-text"
        drag={createDrag()}
        onAdd={onAdd}
        onOpenSlotManager={vi.fn()}
        slotDate={slotDate}
        slotMeals={[meal]}
        slotType="breakfast"
      />
    );

    const row = screen.getByRole("button", { name: "+ Add" }).parentElement;
    const addButton = screen.getByRole("button", { name: "+ Add" });
    expect(row).toHaveClass(styles.slotActionsRow);
    expect(addButton).toHaveClass(styles.slotAddMoreBtn);
    expect(addButton).not.toHaveClass(styles.emptySlotButton);
    expect(addButton).not.toHaveAttribute("aria-label");
    expect(screen.queryByRole("button", { name: /Manage/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Drag/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /More actions/ })).toBeNull();

    fireEvent.click(addButton);
    expect(onAdd).toHaveBeenCalledOnce();
  });

  it("renders Day Manage and drag actions only with two meals", () => {
    const drag = createDrag();
    const onAdd = vi.fn();
    const onOpenSlotManager = vi.fn();
    const slotDate = new Date("2026-04-22T12:00:00");

    render(
      <SlotActionsRow
        addVariant="day-text"
        drag={drag}
        onAdd={onAdd}
        onOpenSlotManager={onOpenSlotManager}
        slotDate={slotDate}
        slotMeals={[meal, secondMeal]}
        slotType="breakfast"
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "+ Add" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Manage breakfast meals" })
    );
    fireEvent.dragStart(
      screen.getByRole("button", { name: "Drag breakfast slot" })
    );
    fireEvent.dragEnd(
      screen.getByRole("button", { name: "Drag breakfast slot" })
    );

    expect(onAdd).toHaveBeenCalledOnce();
    expect(onOpenSlotManager).toHaveBeenCalledWith(slotDate, "breakfast");
    expect(drag.onDragStartSlot).toHaveBeenCalledWith(
      expect.anything(),
      [meal, secondMeal],
      slotDate,
      "breakfast"
    );
    expect(drag.scheduleClearDragState).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: /More actions/ })).toBeNull();
  });

  it("renders the Week text Add variant without extra actions for one meal", () => {
    const onAdd = vi.fn();

    render(
      <SlotActionsRow
        addVariant="week-responsive"
        desktopActionClassName="desktop-action"
        drag={createDrag()}
        onAdd={onAdd}
        onOpenSlotManager={vi.fn()}
        slotDate={new Date("2026-04-22T12:00:00")}
        slotMeals={[meal]}
        slotType="breakfast"
      />
    );

    const addButton = screen.getByRole("button", {
      name: "Add breakfast meal",
    });
    expect(addButton).toHaveClass(
      styles.slotAddMoreBtn,
      styles.emptySlotButton
    );
    expect(screen.getByText("+ Add")).toHaveClass(styles.btnAddSlot);
    expect(screen.queryByRole("button", { name: /Manage/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Drag/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /More actions/ })).toBeNull();

    fireEvent.click(addButton);
    expect(onAdd).toHaveBeenCalledOnce();
  });

  it("renders Week icon actions and overflow menu semantics with two meals", () => {
    const drag = createDrag();
    const onAdd = vi.fn();
    const onOpenSlotManager = vi.fn();
    const onToggle = vi.fn();
    const slotDate = new Date("2026-04-22T12:00:00");

    render(
      <SlotActionsRow
        addVariant="week-responsive"
        desktopActionClassName="desktop-action"
        drag={drag}
        onAdd={onAdd}
        onOpenSlotManager={onOpenSlotManager}
        overflow={{ isOpen: true, onToggle }}
        slotDate={slotDate}
        slotMeals={[meal, secondMeal]}
        slotType="breakfast"
      />
    );

    const addButton = screen.getByRole("button", {
      name: "Add breakfast meal",
    });
    const manageButton = screen.getByRole("button", {
      name: "Manage breakfast meals",
    });
    const overflowButton = screen.getByRole("button", {
      name: "More actions for breakfast meals",
    });
    expect(addButton).toHaveClass(styles.slotAddIconBtn, "desktop-action");
    expect(manageButton).toHaveClass(
      styles.slotManageIconBtn,
      "desktop-action"
    );
    expect(overflowButton).toHaveAttribute("aria-expanded", "true");
    expect(overflowButton).toHaveAttribute("aria-haspopup", "menu");
    expect(overflowButton).toHaveClass(styles.slotOverflowBtn);
    expect(
      screen.getByRole("button", { name: "Drag breakfast slot" })
    ).toHaveClass(styles.slotDragHandleBtn);

    fireEvent.click(addButton);
    fireEvent.click(manageButton);
    fireEvent.click(overflowButton);

    expect(onAdd).toHaveBeenCalledOnce();
    expect(onOpenSlotManager).toHaveBeenCalledWith(slotDate, "breakfast");
    expect(onToggle).toHaveBeenCalledOnce();
  });

  it("preserves tooltip text for Week actions", async () => {
    render(
      <SlotActionsRow
        addVariant="week-responsive"
        desktopActionClassName="desktop-action"
        drag={createDrag()}
        onAdd={vi.fn()}
        onOpenSlotManager={vi.fn()}
        overflow={{ isOpen: false, onToggle: vi.fn() }}
        slotDate={new Date("2026-04-22T12:00:00")}
        slotMeals={[meal, secondMeal]}
        slotType="breakfast"
      />
    );

    const actions = [
      ["Add breakfast meal", "Add meal"],
      ["Manage breakfast meals", "Manage meals"],
      ["More actions for breakfast meals", "More slot actions"],
      ["Drag breakfast slot", "Drag entire slot"],
    ] as const;

    for (const [name, tooltipText] of actions) {
      const trigger = screen.getByRole("button", { name });
      fireEvent.focus(trigger);
      expect(await screen.findByRole("tooltip")).toHaveTextContent(tooltipText);
      fireEvent.blur(trigger);
      await waitFor(() => expect(screen.queryByRole("tooltip")).toBeNull());
    }
  });

  it("disables Add, Manage, and overflow actions while a drag is active", () => {
    render(
      <SlotActionsRow
        addVariant="week-responsive"
        desktopActionClassName="desktop-action"
        drag={createDrag({
          draggedPayload: { kind: "meal", mealId: meal.id },
        })}
        onAdd={vi.fn()}
        onOpenSlotManager={vi.fn()}
        overflow={{ isOpen: false, onToggle: vi.fn() }}
        slotDate={new Date("2026-04-22T12:00:00")}
        slotMeals={[meal, secondMeal]}
        slotType="breakfast"
      />
    );

    expect(
      screen.getByRole("button", { name: "Add breakfast meal" })
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Manage breakfast meals" })
    ).toBeDisabled();
    expect(
      screen.getByRole("button", {
        name: "More actions for breakfast meals",
      })
    ).toBeDisabled();
  });
});
