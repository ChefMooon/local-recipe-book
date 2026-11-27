// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";

import { APP_SHELL_HEADER_MEDIA_QUERY } from "@/lib/use-media-query";
import { AppShell } from "./app-shell";
import styles from "./app-shell.module.css";

const platformMocks = vi.hoisted(() => ({
  runtime: "browser" as "browser" | "electron",
}));
const preloadMocks = vi.hoisted(() => ({
  preloadMealPlanRoute: vi.fn(() => Promise.resolve()),
}));
const mediaQueryListeners = new Set<(event: MediaQueryListEvent) => void>();

vi.mock("@/lib/platform", () => ({
  getPlatform: () => ({ runtime: platformMocks.runtime }),
}));

vi.mock("@/lib/meal-plan-route", () => ({
  preloadMealPlanRoute: preloadMocks.preloadMealPlanRoute,
}));

const setViewportWidth = (width: number) => {
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    writable: true,
    value: width,
  });
  mediaQueryListeners.forEach((listener) =>
    listener({
      matches: width <= Number(APP_SHELL_HEADER_MEDIA_QUERY.match(/\d+/)?.[0]),
    } as MediaQueryListEvent)
  );
  window.dispatchEvent(new Event("resize"));
};

describe("AppShell", () => {
  beforeEach(() => {
    platformMocks.runtime = "browser";
    vi.clearAllMocks();
    mediaQueryListeners.clear();
    window.matchMedia = vi.fn((query: string) => ({
      matches:
        query === APP_SHELL_HEADER_MEDIA_QUERY &&
        window.innerWidth <=
          Number(APP_SHELL_HEADER_MEDIA_QUERY.match(/\d+/)?.[0]),
      media: query,
      onchange: null,
      addEventListener: (
        _type: string,
        listener: EventListenerOrEventListenerObject
      ) => {
        mediaQueryListeners.add(
          listener as (event: MediaQueryListEvent) => void
        );
      },
      addListener: (listener: Parameters<MediaQueryList["addListener"]>[0]) => {
        if (listener) {
          mediaQueryListeners.add(
            listener as (event: MediaQueryListEvent) => void
          );
        }
      },
      removeEventListener: (
        _type: string,
        listener: EventListenerOrEventListenerObject
      ) => {
        mediaQueryListeners.delete(
          listener as (event: MediaQueryListEvent) => void
        );
      },
      removeListener: (
        listener: Parameters<MediaQueryList["removeListener"]>[0]
      ) => {
        if (listener) {
          mediaQueryListeners.delete(
            listener as (event: MediaQueryListEvent) => void
          );
        }
      },
      dispatchEvent: () => true,
    })) as typeof window.matchMedia;

    setViewportWidth(1280);

    Object.defineProperty(window.navigator, "platform", {
      configurable: true,
      value: "Win32",
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("renders the global header and browser navigation link", () => {
    render(
      <MemoryRouter initialEntries={["/"]}>
        <AppShell>
          <div>content</div>
        </AppShell>
      </MemoryRouter>
    );

    expect(screen.getByRole("banner")).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Local Recipe Book" })
    ).toBeTruthy();
  });

  it("shows header settings button on wide layouts", () => {
    render(
      <MemoryRouter initialEntries={["/"]}>
        <AppShell>
          <div>content</div>
        </AppShell>
      </MemoryRouter>
    );

    const settingsLink = document.querySelector(`.${styles.settingsButton}`);
    expect(settingsLink).not.toBeNull();
    expect(settingsLink).toBeTruthy();
    expect(settingsLink?.querySelector("svg")).toHaveAttribute(
      "aria-hidden",
      "true"
    );
  });

  it("collapses the header at 1024px and keeps settings in the hamburger menu", () => {
    setViewportWidth(1024);

    render(
      <MemoryRouter initialEntries={["/"]}>
        <AppShell>
          <div>content</div>
        </AppShell>
      </MemoryRouter>
    );

    expect(document.querySelector(`.${styles.settingsButton}`)).toBeNull();

    const menu = document.querySelector(`.${styles.mobileMenu}`);
    expect(menu).toBeTruthy();
    expect(menu?.classList.contains(styles.mobileMenuOpen)).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Open navigation" }));

    expect(menu?.classList.contains(styles.mobileMenuOpen)).toBe(true);
    expect(
      within(menu as HTMLElement).getByRole("link", { name: "Settings" })
    ).toBeTruthy();
    expect(within(menu as HTMLElement).getAllByRole("link")).toHaveLength(8);
  });

  it("shows header settings and keeps the menu closed at 1025px", () => {
    setViewportWidth(1025);

    render(
      <MemoryRouter initialEntries={["/"]}>
        <AppShell>
          <div>content</div>
        </AppShell>
      </MemoryRouter>
    );

    expect(document.querySelector(`.${styles.settingsButton}`)).not.toBeNull();
    expect(
      document.querySelector(`.${styles.mobileMenu}`)?.classList.contains(styles.mobileMenuOpen)
    ).toBe(false);
  });

  it("closes the open menu when widening past the compact header breakpoint", () => {
    setViewportWidth(1000);

    render(
      <MemoryRouter initialEntries={["/"]}>
        <AppShell>
          <div>content</div>
        </AppShell>
      </MemoryRouter>
    );

    const menu = document.querySelector(`.${styles.mobileMenu}`);
    fireEvent.click(screen.getByRole("button", { name: "Open navigation" }));
    expect(menu?.classList.contains(styles.mobileMenuOpen)).toBe(true);

    act(() => setViewportWidth(1100));

    expect(menu?.classList.contains(styles.mobileMenuOpen)).toBe(false);
    expect(document.querySelector(`.${styles.settingsButton}`)).not.toBeNull();
  });

  it("closes the mobile menu after navigating", () => {
    setViewportWidth(768);

    render(
      <MemoryRouter initialEntries={["/"]}>
        <AppShell>
          <div>content</div>
        </AppShell>
      </MemoryRouter>
    );

    const menu = document.querySelector(`.${styles.mobileMenu}`);
    expect(menu).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Open navigation" }));
    expect(menu?.classList.contains(styles.mobileMenuOpen)).toBe(true);
    expect(
      screen.getByRole("button", { name: "Close navigation" })
    ).toHaveAttribute("aria-expanded", "true");

    fireEvent.click(
      within(menu as HTMLElement).getByRole("link", { name: "Meal Plan" })
    );

    expect(menu?.classList.contains(styles.mobileMenuOpen)).toBe(false);
  });

  it("moves focus to the first link on open, closes on Escape, and returns focus to its trigger", () => {
    setViewportWidth(390);

    render(
      <MemoryRouter initialEntries={["/"]}>
        <AppShell>
          <div>content</div>
        </AppShell>
      </MemoryRouter>
    );

    const trigger = screen.getByRole("button", { name: "Open navigation" });
    fireEvent.click(trigger);
    const menu = screen.getByRole("navigation", { name: "Mobile navigation" });
    expect(document.activeElement).toBe(
      within(menu).getByRole("link", { name: "Home" })
    );
    fireEvent.keyDown(window, { key: "Escape" });

    expect(menu.classList.contains(styles.mobileMenuOpen)).toBe(false);
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(document.activeElement).toBe(trigger);
  });

  it("preloads Meal Plan immediately on focus without awaiting navigation", () => {
    render(
      <MemoryRouter initialEntries={["/"]}>
        <AppShell>
          <div>content</div>
        </AppShell>
      </MemoryRouter>
    );

    const mealPlanLinks = screen.getAllByRole("link", { name: "Meal Plan" });
    fireEvent.focus(mealPlanLinks[0]);
    fireEvent.click(mealPlanLinks[0]);

    expect(preloadMocks.preloadMealPlanRoute).toHaveBeenCalledTimes(1);
  });

  it("delays mouse intent, ignores touch events, and cancels only pending work", () => {
    vi.useFakeTimers();

    try {
      render(
        <MemoryRouter initialEntries={["/"]}>
          <AppShell>
            <div>content</div>
          </AppShell>
        </MemoryRouter>
      );

      const mealPlanLink = screen.getAllByRole("link", {
        name: "Meal Plan",
      })[0];
      fireEvent.pointerEnter(mealPlanLink, { pointerType: "touch" });
      expect(preloadMocks.preloadMealPlanRoute).not.toHaveBeenCalled();

      fireEvent.pointerEnter(mealPlanLink, { pointerType: "mouse" });
      vi.advanceTimersByTime(124);
      expect(preloadMocks.preloadMealPlanRoute).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(preloadMocks.preloadMealPlanRoute).toHaveBeenCalledTimes(1);

      fireEvent.pointerLeave(mealPlanLink);
      expect(preloadMocks.preloadMealPlanRoute).toHaveBeenCalledTimes(1);

      fireEvent.pointerEnter(mealPlanLink, { pointerType: "pen" });
      fireEvent.pointerLeave(mealPlanLink);
      vi.advanceTimersByTime(125);
      expect(preloadMocks.preloadMealPlanRoute).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not treat compatibility mouse movement after touch as intent", () => {
    render(
      <MemoryRouter initialEntries={["/"]}>
        <AppShell>
          <div>content</div>
        </AppShell>
      </MemoryRouter>
    );

    const mealPlanLink = screen.getAllByRole("link", { name: "Meal Plan" })[0];
    fireEvent.pointerDown(mealPlanLink, { pointerType: "touch" });
    fireEvent.pointerEnter(mealPlanLink, { pointerType: "mouse" });

    expect(preloadMocks.preloadMealPlanRoute).not.toHaveBeenCalled();
  });

  it("contains a rejected preload without blocking the click", async () => {
    preloadMocks.preloadMealPlanRoute.mockRejectedValueOnce(
      new Error("chunk unavailable")
    );

    render(
      <MemoryRouter initialEntries={["/"]}>
        <AppShell>
          <div>content</div>
        </AppShell>
      </MemoryRouter>
    );

    const mealPlanLink = screen.getAllByRole("link", { name: "Meal Plan" })[0];
    fireEvent.focus(mealPlanLink);
    fireEvent.click(mealPlanLink);
    await Promise.resolve();

    expect(preloadMocks.preloadMealPlanRoute).toHaveBeenCalledTimes(1);
  });

  it("keeps custom window controls in narrow desktop electron layout with hamburger", () => {
    platformMocks.runtime = "electron";
    setViewportWidth(768);

    render(
      <MemoryRouter initialEntries={["/"]}>
        <AppShell>
          <div>content</div>
        </AppShell>
      </MemoryRouter>
    );

    expect(
      screen.getByRole("button", { name: "Open navigation" })
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Minimize window" })
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Maximize window" })
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Close window" })).toBeTruthy();
  });

  it("does not render custom window controls in browser runtime", () => {
    platformMocks.runtime = "browser";
    setViewportWidth(768);

    render(
      <MemoryRouter initialEntries={["/"]}>
        <AppShell>
          <div>content</div>
        </AppShell>
      </MemoryRouter>
    );

    expect(
      screen.queryByRole("button", { name: "Minimize window" })
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Maximize window" })
    ).toBeNull();
    expect(screen.queryByRole("button", { name: "Close window" })).toBeNull();
  });
});
