// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { WriteLockFieldset } from "./WriteLockFieldset";

afterEach(cleanup);

describe("WriteLockFieldset", () => {
  it("disables the complete fieldset when locked", () => {
    render(<WriteLockFieldset locked aria-label="Recipe form"><input aria-label="Title" /><button>Save</button></WriteLockFieldset>);
    expect(screen.getByRole("group", { name: "Recipe form" })).toBeDisabled();
    expect(screen.getByRole("textbox", { name: "Title" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("keeps the complete fieldset enabled when unlocked", () => {
    render(<WriteLockFieldset locked={false} aria-label="Recipe form"><input aria-label="Title" /><button>Save</button></WriteLockFieldset>);
    expect(screen.getByRole("group", { name: "Recipe form" })).toBeEnabled();
    expect(screen.getByRole("textbox", { name: "Title" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
  });
});
