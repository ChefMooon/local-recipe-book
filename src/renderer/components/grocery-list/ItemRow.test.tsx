// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";
import type { GroceryItem } from "@/lib/grocery";
import { ItemRow } from "./ItemRow";

const item: GroceryItem = {
  id: "item-1",
  name: "Tomatoes",
  qty: "2",
  unit: "kg",
  category: "Produce",
  notes: null,
  meal: null,
  checked: false,
  sortOrder: 0,
};

describe("ItemRow icon actions", () => {
  afterEach(() => cleanup());

  it("keeps row actions named and preserves boundary disabled states", async () => {
    render(
      <TooltipProvider delayDuration={0}>
        <ItemRow
          dropPosition={null}
          index={0}
          item={item}
          onDelete={vi.fn()}
          onDragEndItem={vi.fn()}
          onDragHoverItem={vi.fn()}
          onDragStartItem={vi.fn()}
          onDropItem={vi.fn()}
          onMove={vi.fn()}
          onUpdate={vi.fn()}
          total={2}
        />
      </TooltipProvider>
    );

    expect(screen.getByRole("button", { name: "Move item up" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Move item down" })).not.toBeDisabled();
    expect(screen.getByRole("button", { name: "Show more fields" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Remove Tomatoes" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Remove Tomatoes" }).querySelector("svg")).toHaveAttribute(
      "aria-hidden",
      "true"
    );

    fireEvent.focus(screen.getByRole("button", { name: "Move item down" }));
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Move down");
  });

  it("buffers text edits without jumping the caret on async parent updates and coalesces patches", () => {
    vi.useFakeTimers();
    const updates: Array<Partial<GroceryItem>> = [];

    function AsyncRowHost() {
      const [current, setCurrent] = useState<GroceryItem>(item);
      return (
        <TooltipProvider delayDuration={0}>
          <ItemRow
            dropPosition={null}
            index={0}
            item={current}
            onDelete={vi.fn()}
            onDragEndItem={vi.fn()}
            onDragHoverItem={vi.fn()}
            onDragStartItem={vi.fn()}
            onDropItem={vi.fn()}
            onMove={vi.fn()}
            onUpdate={(changes) => {
              updates.push(changes);
              setTimeout(() => {
                setCurrent((prev) => ({ ...prev, ...changes }));
              }, 0);
            }}
            total={2}
          />
        </TooltipProvider>
      );
    }

    render(<AsyncRowHost />);
    const nameInput = screen.getByLabelText("Item name") as HTMLInputElement;
    nameInput.focus();
    nameInput.setSelectionRange(2, 2);

    fireEvent.change(nameInput, { target: { value: "Toxmatoes" } });
    nameInput.setSelectionRange(3, 3);
    fireEvent.change(nameInput, { target: { value: "Toxymatoes" } });
    nameInput.setSelectionRange(4, 4);

    // Rapid typing updates the DOM synchronously without firing per-keystroke patches.
    expect(nameInput.value).toBe("Toxymatoes");
    expect(nameInput.selectionStart).toBe(4);
    expect(updates).toEqual([]);

    // After debounce settles and the async parent re-renders, caret stays at 4 and only one patch fires.
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(updates).toEqual([{ name: "Toxymatoes" }]);
    expect(nameInput.value).toBe("Toxymatoes");
    expect(nameInput.selectionStart).toBe(4);

    vi.useRealTimers();
  });

  it("skips flushing a pending edit on unmount when the item is deleted", () => {
    vi.useFakeTimers();
    const onUpdate = vi.fn();
    const onDelete = vi.fn();
    const { unmount } = render(
      <TooltipProvider delayDuration={0}>
        <ItemRow
          dropPosition={null}
          index={0}
          item={item}
          onDelete={onDelete}
          onDragEndItem={vi.fn()}
          onDragHoverItem={vi.fn()}
          onDragStartItem={vi.fn()}
          onDropItem={vi.fn()}
          onMove={vi.fn()}
          onUpdate={onUpdate}
          total={2}
        />
      </TooltipProvider>
    );

    const nameInput = screen.getByLabelText("Item name");
    fireEvent.focus(nameInput);
    fireEvent.change(nameInput, { target: { value: "Cherry Tomatoes" } });
    fireEvent.click(screen.getByRole("button", { name: "Remove Tomatoes" }));
    unmount();

    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onUpdate).not.toHaveBeenCalled();
    vi.useRealTimers();
  });
});
