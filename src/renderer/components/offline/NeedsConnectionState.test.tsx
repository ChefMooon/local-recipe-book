// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import { NeedsConnectionState, RequiresConnection } from "./NeedsConnectionState";
import { resetOfflineStoreForTests, setOfflineState } from "@/lib/offline/offline-store";

const getPlatform = vi.hoisted(() =>
  vi.fn((): { runtime: "browser" | "electron" } => ({ runtime: "browser" })),
);
vi.mock("@/lib/platform", () => ({ getPlatform }));

afterEach(() => {
  cleanup();
  resetOfflineStoreForTests();
  getPlatform.mockReturnValue({ runtime: "browser" });
});

describe("offline connection states", () => {
  it("shows available offline route links and browser connect link while locked", () => {
    setOfflineState({ tier: "readonly", reachability: "offline" });
    render(<MemoryRouter><RequiresConnection><p>Online content</p></RequiresConnection></MemoryRouter>);

    expect(screen.getByRole("heading", { name: "This page needs a connection" })).toBeInTheDocument();
    expect(screen.getByText("Available offline: Grocery Lists, Recipes, Meal Plan and Prep Lists.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Grocery Lists" })).toHaveAttribute("href", "/grocery-list");
    expect(screen.getByRole("link", { name: "Recipes" })).toHaveAttribute("href", "/recipes");
    expect(screen.getByRole("link", { name: "Meal Plan" })).toHaveAttribute("href", "/meal-plan");
    expect(screen.getByRole("link", { name: "Prep Lists" })).toHaveAttribute("href", "/prep-lists");
    expect(screen.getByRole("link", { name: "Connection settings" })).toHaveAttribute("href", "/connect");
    expect(screen.queryByText("Online content")).not.toBeInTheDocument();
  });

  it("renders the no-snapshot state with its default copy", () => {
    render(<MemoryRouter><NeedsConnectionState variant="no-snapshot" /></MemoryRouter>);
    expect(screen.getByRole("heading", { name: "Not available offline yet" })).toBeInTheDocument();
    expect(screen.getByText("Connect to your server once to save this for offline use.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Connect" })).toHaveAttribute("href", "/connect");
  });

  it("does not show the browser connect route in Electron", () => {
    getPlatform.mockReturnValue({ runtime: "electron" });
    render(<MemoryRouter><NeedsConnectionState variant="needs-connection" /></MemoryRouter>);
    expect(screen.queryByRole("link", { name: "Connect" })).not.toBeInTheDocument();
  });
});
