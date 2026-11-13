// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ItemRow } from "./ItemRow";
import { ListEditor } from "./ListEditor";
import { ListsSidebar } from "./ListsSidebar";

const item = { id: "item-1", name: "Tomatoes", qty: "2", unit: "kg", category: "Produce", notes: null, meal: null, checked: false, sortOrder: 0 };

describe("offline grocery editing lock", () => {
  afterEach(() => cleanup());

  it("disables item edits, movement, deletion, and drag while read-only", () => {
    const onUpdate = vi.fn();
    const onDelete = vi.fn();
    const onMove = vi.fn();
    const onDragStartItem = vi.fn();
    const { container } = render(<TooltipProvider><ItemRow readOnly dropPosition={null} index={0} item={item} onDelete={onDelete} onDragEndItem={vi.fn()} onDragHoverItem={vi.fn()} onDragStartItem={onDragStartItem} onDropItem={vi.fn()} onMove={onMove} onUpdate={onUpdate} total={2} /></TooltipProvider>);

    expect(screen.getByLabelText("Mark Tomatoes as collected")).toBeDisabled();
    expect(screen.getByLabelText("Item name")).toBeDisabled();
    expect(screen.getByLabelText("Quantity for Tomatoes")).toBeDisabled();
    expect(screen.getByLabelText("Unit for Tomatoes")).toBeDisabled();
    expect(screen.getByLabelText("Category for Tomatoes")).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Show more fields" }));
    expect(screen.getByLabelText("Notes for Tomatoes")).toBeDisabled();
    expect(screen.getByLabelText("Linked meal for Tomatoes")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Move item down" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Remove Tomatoes" })).toBeDisabled();
    expect(container.querySelector("[draggable]")).toHaveAttribute("draggable", "false");
    fireEvent.dragStart(container.querySelector("[draggable]")!);
    fireEvent.change(screen.getByLabelText("Item name"), { target: { value: "Ignored" } });
    expect(onUpdate).not.toHaveBeenCalled();
    expect(onDelete).not.toHaveBeenCalled();
    expect(onMove).not.toHaveBeenCalled();
    expect(onDragStartItem).not.toHaveBeenCalled();
  });

  it("disables list metadata, deletion, and item creation while read-only", () => {
    render(<TooltipProvider><ListEditor readOnly list={{ id: "list-1", name: "Groceries", date: null, favourite: false, createdAt: "2026-01-01", updatedAt: "2026-01-01", items: [item], checkedCount: 0, totalItems: 1, completionPercentage: 0 }} onUpdateList={vi.fn()} onDeleteList={vi.fn()} onCreateItem={vi.fn()} onUpdateItem={vi.fn()} onDeleteItem={vi.fn()} onReorder={vi.fn()} onShop={vi.fn()} /></TooltipProvider>);
    expect(screen.getByRole("button", { name: "Ongoing" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Delete list Groceries" })).toBeDisabled();
    expect(screen.getByLabelText("Add grocery item")).toBeDisabled();
    expect(screen.getByRole("button", { name: "+ Add" })).toBeDisabled();
    expect(screen.getByTitle("Change date")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Shop this list" })).toBeEnabled();
    fireEvent.click(screen.getByRole("heading", { name: "Groceries" }));
    expect(screen.queryByLabelText("List name")).not.toBeInTheDocument();
    render(<TooltipProvider><ListsSidebar readOnly lists={[{ id: "list-1", name: "Groceries", date: null, favourite: false, createdAt: "2026-01-01", updatedAt: "2026-01-01", items: [item], checkedCount: 0, totalItems: 1, completionPercentage: 0 }]} selectedId="list-1" onSelect={vi.fn()} onToggleFav={vi.fn()} /></TooltipProvider>);
    expect(screen.getByRole("button", { name: "Add Groceries to favourites" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Show more fields" }));
    expect(screen.getByLabelText("Notes for Tomatoes")).toBeDisabled();
    expect(screen.getByLabelText("Linked meal for Tomatoes")).toBeDisabled();
  });
});
