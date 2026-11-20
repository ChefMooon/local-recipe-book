// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { WeekView as WeekViewComponent } from "@/components/meal-plan/WeekView";
import type { EditModal as EditModalComponent } from "@/components/meal-plan/EditModal";
import type { DuplicateMealModal as DuplicateMealModalComponent } from "@/components/meal-plan/DuplicateMealModal";
import type { EditableMeal } from "@/lib/calendar";
import {
  initOfflineStore,
  resetOfflineStoreForTests,
  setReachability,
} from "@/lib/offline/offline-store";
import { mealsRangeKey } from "@/lib/offline/snapshot-queries";
import MealPlanPage from "./meal-plan";

const mocks = vi.hoisted(() => ({
  fetchJson: vi.fn(),
  createMealBatch: vi.fn(),
  removeRunMeals: vi.fn(),
}));

vi.mock("@/lib/api", () => ({
  applySlotBatchAction: vi.fn(),
  createMeal: vi.fn(),
  createMealBatch: mocks.createMealBatch,
  createRecipe: vi.fn(),
  fetchJson: mocks.fetchJson,
  fetchBlob: vi.fn(),
  reorderSlotMeals: vi.fn(),
  removeRunMeals: mocks.removeRunMeals,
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
  WeekView: (props: ComponentProps<typeof WeekViewComponent>) => (
    <div data-testid="week-view">
      <button onClick={() => props.onEdit(taggedMeal)}>Edit tagged meal</button>
      <button onClick={() => props.onDuplicateMeal(taggedMeal)}>Duplicate tagged meal</button>
    </div>
  ),
}));
vi.mock("@/components/meal-plan/EditModal", () => ({
  EditModal: (props: ComponentProps<typeof EditModalComponent>) => (
    <div>
      <button onClick={() => void props.onCreateRun?.(taggedMeal, [new Date("2026-05-21T12:00:00")])}>
        Invoke page create-run handler
      </button>
      <button onClick={() => void props.onDeleteRun?.(taggedMeal, "following")}>
        Invoke page remove-run handler
      </button>
    </div>
  ),
}));
vi.mock("@/lib/meal-plan-deferred", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/meal-plan-deferred")>();
  return {
    ...actual,
    importMealPlanEditModal: async () => import("@/components/meal-plan/EditModal"),
  };
});
vi.mock("@/components/meal-plan/DuplicateMealModal", () => ({
  DuplicateMealModal: (props: ComponentProps<typeof DuplicateMealModalComponent>) => (
    <button onClick={() => void props.onDuplicateRepeat?.(
      { date: new Date("2026-05-21T12:00:00"), mealType: "BREAKFAST", mealTypeDefinitionId: null },
      [new Date("2026-05-22T12:00:00")]
    )}>Invoke page duplicate-repeat handler</button>
  ),
}));

const taggedMeal: EditableMeal = {
  id: "meal-repeat-1", name: "Oats", description: "", type: "BREAKFAST",
  date: new Date("2026-05-20T12:00:00"), recurrenceRunId: "run-1",
  recipeId: null, linkedRecipe: null, servings: 1, notes: "", ingredients: [],
  instructions: [], cuisine: null, prepTime: null, cookTime: null, servingsOverride: null,
  sortOrder: 0, mealTypeDefinitionId: null, mealTypeDefinition: null,
  mealSubTypeDefinitionId: null,
  photoDataUrl: null, photoFileName: null,
};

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

  it("guards all page repeat handlers after the offline lock transitions on", async () => {
    initOfflineStore({ tier: "readonly", initialReachability: "online" });
    mocks.createMealBatch.mockClear();
    mocks.removeRunMeals.mockClear();
    renderPage(true);

    await screen.findByTestId("week-view");
    fireEvent.click(screen.getByRole("button", { name: "Edit tagged meal" }));
    await screen.findByRole("button", { name: "Invoke page create-run handler" });
    fireEvent.click(screen.getByRole("button", { name: "Duplicate tagged meal" }));
    await screen.findByRole("button", { name: "Invoke page duplicate-repeat handler" });
    act(() => setReachability("offline"));
    fireEvent.click(screen.getByRole("button", { name: "Invoke page create-run handler" }));
    fireEvent.click(screen.getByRole("button", { name: "Invoke page remove-run handler" }));
    fireEvent.click(screen.getByRole("button", { name: "Invoke page duplicate-repeat handler" }));

    expect(mocks.createMealBatch).not.toHaveBeenCalled();
    expect(mocks.removeRunMeals).not.toHaveBeenCalled();
  });
});
