// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { DropIntentPopover } from "./DropIntentPopover";

describe("DropIntentPopover", () => {
  afterEach(() => {
    cleanup();
  });

  it("clamps position near viewport edges", async () => {
    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      value: 320,
    });
    Object.defineProperty(window, "innerHeight", {
      configurable: true,
      value: 240,
    });

    render(
      <DropIntentPopover
        anchor={{ x: 310, y: 230 }}
        isOpen
        onCancel={vi.fn()}
        onSelect={vi.fn()}
      />
    );

    const panel = screen.getByRole("dialog", {
      name: /Choose drop behavior/i,
    }) as HTMLDivElement;

    expect(panel.style.left).toBe("28px");
    expect(panel.style.top).toBe("88px");
    expect(panel.style.transform).toBe("");
  });

  it("calls action handlers", async () => {
    const onCancel = vi.fn();
    const onSelect = vi.fn();

    render(
      <DropIntentPopover
        anchor={{ x: 20, y: 20 }}
        isOpen
        onCancel={onCancel}
        onSelect={onSelect}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /Insert here/i }));
    fireEvent.click(screen.getByRole("button", { name: /Swap/i }));
    fireEvent.click(screen.getByRole("button", { name: /Cancel/i }));

    expect(onSelect).toHaveBeenNthCalledWith(1, "insert");
    expect(onSelect).toHaveBeenNthCalledWith(2, "swap");
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("dismisses on outside pointer and Escape", () => {
    const onCancel = vi.fn();

    render(
      <DropIntentPopover
        anchor={{ x: 20, y: 20 }}
        isOpen
        onCancel={onCancel}
        onSelect={vi.fn()}
      />
    );

    fireEvent.pointerDown(document.body);
    fireEvent.keyDown(window, { key: "Escape" });

    expect(onCancel).toHaveBeenCalledTimes(2);
  });

  it("disables actions while applying", () => {
    render(
      <DropIntentPopover
        anchor={{ x: 20, y: 20 }}
        isApplying
        isOpen
        onCancel={vi.fn()}
        onSelect={vi.fn()}
      />
    );

    expect(screen.getByRole("button", { name: /Insert here/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Swap/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Cancel/i })).toBeDisabled();
  });

  it("locks drop confirmations while leaving cancel available", () => {
    const onSelect = vi.fn();
    const onCancel = vi.fn();
    render(
      <DropIntentPopover
        anchor={{ x: 20, y: 20 }}
        isOpen
        writesDisabled
        onCancel={onCancel}
        onSelect={onSelect}
      />
    );
    expect(screen.getByRole("button", { name: /Insert here/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Swap/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Cancel/i })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: /Insert here/i }));
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("portals to document.body, focuses the first enabled action, and restores focus on close", () => {
    const trigger = document.createElement("button");
    trigger.textContent = "Slot trigger";
    document.body.appendChild(trigger);
    trigger.focus();

    const { rerender, unmount } = render(
      <div data-testid="wrapper">
        <DropIntentPopover
          anchor={{ x: 20, y: 20 }}
          isOpen
          onCancel={vi.fn()}
          onSelect={vi.fn()}
        />
      </div>
    );

    const dialog = screen.getByRole("dialog", { name: /Choose drop behavior/i });
    expect(dialog.parentElement).toBe(document.body);
    expect(screen.getByRole("button", { name: /Insert here/i })).toHaveFocus();

    rerender(
      <div data-testid="wrapper">
        <DropIntentPopover
          anchor={{ x: 20, y: 20 }}
          isOpen={false}
          onCancel={vi.fn()}
          onSelect={vi.fn()}
        />
      </div>
    );

    expect(trigger).toHaveFocus();
    unmount();
    trigger.remove();
  });
});
