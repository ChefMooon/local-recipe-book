// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  initOfflineStore,
  resetOfflineStoreForTests,
} from "@/lib/offline/offline-store";
import { mealsRangeKey } from "@/lib/offline/snapshot-queries";
import MealPlanPage from "./meal-plan";

const mocks = vi.hoisted(() => ({ fetchJson: vi.fn() }));

vi.mock("@/lib/api", () => ({
  applySlotBatchAction: vi.fn(),
  createMeal: vi.fn(),
  createRecipe: vi.fn(),
  fetchJson: mocks.fetchJson,
  fetchBlob: vi.fn(),
  reorderSlotMeals: vi.fn(),
}));
vi.mock("@/lib/use-server-config", () => ({
  useServerConfig: () => ({
    mode: "local",
    url: "http://127.0.0.1:3001",
    token: "t",
  }),
}));
vi.mock("@/lib/config", () => ({
  getCachedConfig: () => ({
    mode: "local",
    url: "http://127.0.0.1:3001",
    token: "t",
  }),
  isServerConfigReady: () => true,
}));
vi.mock("@/components/providers/toast-provider", () => ({
  useToast: () => ({
    toast: vi.fn(),
    dismissAll: vi.fn(),
    setDragging: vi.fn(),
  }),
}));
vi.mock("@/lib/use-meal-types", () => ({
  useMealTypeProfiles: () => ({ data: [], isLoading: false }),
  useMealSubTypeDefinitions: () => ({ data: [], isLoading: false }),
}));
vi.mock("@/components/meal-plan/DayView", () => ({ DayView: () => null }));
vi.mock("@/components/meal-plan/MonthView", () => ({ MonthView: () => null }));
vi.mock("@/components/meal-plan/MealBankSidecar", () => ({
  MealBankSidecar: () => null,
}));
vi.mock("@/components/meal-plan/WeekView", () => ({
  WeekView: () => <div data-testid="week-view" />,
}));

function renderPage(seed: boolean) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  if (seed)
    client.setQueryData(
      mealsRangeKey("week", new Date("2026-05-20T12:00:00")),
      []
    );
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/meal-plan"]}>
        <MealPlanPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe("meal plan offline", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-05-20T12:00:00"));
    resetOfflineStoreForTests();
    initOfflineStore({ tier: "readonly", initialReachability: "offline" });
    mocks.fetchJson.mockRejectedValue(new Error("offline"));
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    resetOfflineStoreForTests();
  });

  it("shows a seeded range with Add Meal disabled", async () => {
    renderPage(true);
    expect(await screen.findByTestId("week-view")).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: /add meal/i }) as HTMLButtonElement)
        .disabled
    ).toBe(true);
    expect(screen.queryByText(/isn.t saved for offline use/i)).toBeNull();
  });

  it("shows the not-saved message for an unseeded range", async () => {
    renderPage(false);
    expect(
      await screen.findByText(/isn.t saved for offline use/i)
    ).toBeTruthy();
    expect(screen.queryByTestId("week-view")).toBeNull();
  });
});
