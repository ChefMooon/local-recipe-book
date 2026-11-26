// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PersonaGrid } from "./PersonaGrid";

afterEach(() => {
  cleanup();
});

describe("PersonaGrid", () => {
  it("renders custom persona edit buttons as siblings rather than nested buttons", () => {
    const onSelect = vi.fn();
    const onEditCustom = vi.fn();

    const { container } = render(
      <PersonaGrid
        onEditCustom={onEditCustom}
        onSelect={onSelect}
        options={[
          {
            value: "balanced",
            icon: "🍳",
            name: "Balanced",
            subtitle: "Everyday home cooking",
          },
          {
            value: "custom-1",
            icon: "🌶️",
            name: "Spice Chef",
            subtitle: "Bold flavors",
            isCustom: true,
          },
        ]}
        value="balanced"
      />
    );

    expect(container.querySelector("button button")).toBeNull();

    const editButton = screen.getByRole("button", {
      name: "Edit Spice Chef persona",
    });
    expect(editButton).toBeTruthy();

    fireEvent.click(editButton);
    expect(onEditCustom).toHaveBeenCalledWith("custom-1");
    expect(onSelect).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /Bold flavors/ }));
    expect(onSelect).toHaveBeenCalledWith("custom-1");
  });
});
