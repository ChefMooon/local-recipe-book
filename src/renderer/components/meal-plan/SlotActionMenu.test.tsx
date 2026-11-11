// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { SlotActionMenu, useSlotActionMenu } from "./SlotActionMenu";

function makeRect({
  left,
  top,
  width,
  height,
}: {
  left: number;
  top: number;
  width: number;
  height: number;
}): DOMRect {
  return {
    x: left,
    y: top,
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height,
    toJSON: () => ({}),
  } as DOMRect;
}

function MenuHarness() {
  const { menu, position, menuRef, firstItemRef, toggle, close } =
    useSlotActionMenu();
  const day = new Date("2026-04-22T12:00:00");

  return (
    <>
      <button
        data-menu-trigger="true"
        onClick={(event) => toggle(event, day, "breakfast")}
        type="button"
      >
        Toggle menu
      </button>
      <SlotActionMenu
        menu={menu}
        position={position}
        menuRef={menuRef}
        firstItemRef={firstItemRef}
        isApplyingDrop={false}
        onAddMeal={close}
        onManage={close}
      />
    </>
  );
}

describe("slot action menu", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("positions within the viewport, recalculates on resize, and focuses Add meal", () => {
    vi.stubGlobal("innerWidth", 400);
    vi.stubGlobal("innerHeight", 300);
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
      function (this: HTMLElement) {
        if (this.dataset.menuTrigger) {
          return makeRect({ left: 340, top: 250, width: 50, height: 20 });
        }
        if (this.getAttribute("role") === "menu") {
          return makeRect({ left: 0, top: 0, width: 180, height: 100 });
        }
        return makeRect({ left: 0, top: 0, width: 0, height: 0 });
      }
    );

    render(<MenuHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Toggle menu" }));

    const menu = screen.getByRole("menu");
    const addMeal = screen.getByRole("menuitem", { name: "Add meal" });
    expect(menu).toHaveStyle({ left: "212px", top: "184px" });
    expect(addMeal).toHaveFocus();

    fireEvent(window, new Event("resize"));
    expect(menu).toHaveStyle({ left: "208px", top: "188px" });
  });

  it("toggles the same slot and dismisses on Escape or an outside pointer", () => {
    render(<MenuHarness />);
    const trigger = screen.getByRole("button", { name: "Toggle menu" });

    fireEvent.click(trigger);
    expect(screen.getByRole("menu")).toBeInTheDocument();
    fireEvent.click(trigger);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();

    fireEvent.click(trigger);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();

    fireEvent.click(trigger);
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });
});
