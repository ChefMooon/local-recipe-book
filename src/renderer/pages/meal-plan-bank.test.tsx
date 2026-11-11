// @vitest-environment jsdom

import { useEffect, useRef } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  EditableMeal,
  MealPlanDropAnchor,
  MealPlanDropTarget,
  MealPlanDragPayload,
} from "@/lib/calendar";
import MealPlanPage from "./meal-plan";

const mocks = vi.hoisted(() => ({
  fetchJson: vi.fn(),
  fetchBlob: vi.fn(),
  toast: vi.fn(),
}));

const mealFixture: EditableMeal = {
  id: "meal-1",
  name: "Weeknight Pasta",
  date: new Date("2026-05-18T12:00:00.000Z"),
  type: "breakfast",
  sortOrder: 0,
  mealTypeDefinitionId: "def-breakfast",
  mealTypeDefinition: {
    id: "def-breakfast",
    profileId: "profile-1",
    name: "Breakfast",
    slug: "breakfast",
    color: "#F59E0B",
    enabled: true,
    sortOrder: 0,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  mealSubTypeDefinitionId: null,
  mealSubTypeDefinition: null,
  notes: "",
  ingredients: [],
  description: "",
  cuisine: "italian",
  instructions: [],
  servings: 2,
  prepTime: null,
  cookTime: null,
  servingsOverride: null,
  recipeId: null,
  photoUrl: "/api/meals/meal-1/photo",
  photoFileName: "pasta.jpg",
  linkedRecipe: null,
};

vi.mock("@/lib/api", () => ({
  applySlotBatchAction: vi.fn(),
  createMeal: vi.fn(),
  createRecipe: vi.fn(),
  fetchJson: mocks.fetchJson,
  fetchBlob: mocks.fetchBlob,
  reorderSlotMeals: vi.fn(),
}));

vi.mock("@/lib/use-server-config", () => ({
  useServerConfig: () => ({
    mode: "local",
    url: "http://127.0.0.1:3001",
    token: "test-token",
  }),
}));

vi.mock("@/lib/config", () => ({
  getCachedConfig: () => ({
    mode: "local",
    url: "http://127.0.0.1:3001",
    token: "test-token",
  }),
  isServerConfigReady: () => true,
}));

vi.mock("@/components/providers/toast-provider", () => ({
  useToast: () => ({
    toast: mocks.toast,
    dismissAll: vi.fn(),
    setDragging: vi.fn(),
  }),
}));

vi.mock("@/lib/use-meal-types", () => ({
  useMealTypeProfiles: () => ({
    data: [
      {
        id: "profile-1",
        name: "Default",
        color: "#3B5E45",
        description: null,
        isDefault: true,
        priority: 0,
        startDate: null,
        endDate: null,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
        mealTypes: [
          {
            id: "def-breakfast",
            profileId: "profile-1",
            name: "Breakfast",
            slug: "breakfast",
            color: "#F59E0B",
            enabled: true,
            sortOrder: 0,
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
          },
        ],
      },
    ],
    isLoading: false,
  }),
  useMealSubTypeDefinitions: () => ({
    data: [],
    isLoading: false,
  }),
}));

vi.mock("@/components/meal-plan/DayView", () => ({ DayView: () => null }));
vi.mock("@/components/meal-plan/MonthView", () => ({ MonthView: () => null }));
vi.mock("@/components/meal-plan/DropIntentPopover", () => ({ DropIntentPopover: () => null }));
vi.mock("@/components/meal-plan/DeleteConfirmationModal", () => ({ DeleteConfirmationModal: () => null }));
vi.mock("@/components/meal-plan/TrashDropZone", () => ({ TrashDropZone: () => null }));
vi.mock("@/components/meal-plan/DuplicateMealModal", () => ({ DuplicateMealModal: () => null }));
vi.mock("@/components/meal-plan/SlotManagerModal", () => ({ SlotManagerModal: () => null }));
vi.mock("@/components/meal-plan/MenuPrintExportModal", () => ({ MenuPrintExportModal: () => null }));

vi.mock("@/components/meal-plan/WeekView", () => ({
  WeekView: ({
    onDropPayload,
    onEdit,
    setDate,
  }: {
    onDropPayload: (
      payload: MealPlanDragPayload,
      target: MealPlanDropTarget,
      anchor: MealPlanDropAnchor
    ) => Promise<void>;
    onEdit: (meal: EditableMeal) => void;
    setDate: (date: Date) => void;
  }) => (
    <div>
      <button onClick={() => onEdit(mealFixture)} type="button">
        Open Edit
      </button>
      <button
        data-meal-id={mealFixture.id}
        data-meal-plan-drag-source="calendar-meal"
        draggable
        type="button"
      >
        Drag Source
      </button>
      <button
        onClick={() => setDate(new Date("2026-05-25T12:00:00.000Z"))}
        type="button"
      >
        Navigate Week
      </button>
      <button
        onClick={() =>
          void onDropPayload(
            { kind: "meal", mealId: mealFixture.id },
            {
              kind: "slot",
              slotDate: "2026-05-25T12:00:00.000Z",
              slotType: "breakfast",
            },
            { x: 0, y: 0 }
          )
        }
        type="button"
      >
        Drop Source
      </button>
    </div>
  ),
}));

vi.mock("@/components/meal-plan/EditModal", () => ({
  EditModal: ({
    meal,
    onSaveAsRecipe,
  }: {
    meal: EditableMeal;
    onSaveAsRecipe?: (meal: EditableMeal) => void;
  }) => (
    <button
      onClick={() => onSaveAsRecipe?.(meal)}
      type="button"
    >
      Save As Recipe
    </button>
  ),
}));

vi.mock("@/components/recipes/AddRecipeModal", () => ({
  AddRecipeModal: ({
    open,
    focusTitleRequestKey,
    onConflict,
  }: {
    open: boolean;
    focusTitleRequestKey?: number;
    onConflict?: (conflict: {
      error: string;
      code: "RECIPE_DUPLICATE_TITLE" | "RECIPE_DUPLICATE_SOURCE_URL";
      reason: "duplicate_title" | "duplicate_source_url";
      existing: {
        id?: string;
        title: string;
        description: string | null;
        servings: number;
        prepTime: number | null;
        cookTime: number | null;
        difficulty: string | null;
        cuisine?: string | null;
        instructions: string[];
        sourceUrl: string | null;
        sourceLabel: string | null;
        origin: "manual" | "imported";
        favourite: boolean;
        rating: number | null;
        cookNotes: string | null;
        lastMadeAt: string | null;
        tags: string[];
        ingredients: Array<{
          id: string;
          name: string;
          quantity: number | null;
          unit: string | null;
          group: string | null;
          notes: string | null;
          order: number;
        }>;
      };
    }) => void;
  }) => {
    const titleInputRef = useRef<HTMLInputElement | null>(null);
    const lastFocusKeyRef = useRef<number | undefined>(focusTitleRequestKey);

    useEffect(() => {
      if (!open || focusTitleRequestKey === undefined) {
        return;
      }

      if (lastFocusKeyRef.current === focusTitleRequestKey) {
        return;
      }

      lastFocusKeyRef.current = focusTitleRequestKey;
      titleInputRef.current?.focus();
    }, [focusTitleRequestKey, open]);

    if (!open) {
      return null;
    }

    return (
      <div>
        <input ref={titleInputRef} aria-label="Recipe Name" />
        <button
          onClick={() => {
            onConflict?.({
              error: "A recipe named \"Weeknight Pasta\" already exists.",
              code: "RECIPE_DUPLICATE_TITLE",
              reason: "duplicate_title",
              existing: {
                id: "recipe-existing-1",
                title: "Weeknight Pasta",
                description: null,
                servings: 2,
                prepTime: null,
                cookTime: null,
                difficulty: null,
                cuisine: "italian",
                instructions: ["Cook pasta"],
                sourceUrl: null,
                sourceLabel: null,
                origin: "manual",
                favourite: false,
                rating: null,
                cookNotes: null,
                lastMadeAt: null,
                tags: [],
                ingredients: [
                  {
                    id: "ingredient-1",
                    name: "Pasta",
                    quantity: null,
                    unit: null,
                    group: null,
                    notes: null,
                    order: 0,
                  },
                ],
              },
            });
          }}
          type="button"
        >
          Trigger Conflict
        </button>
      </div>
    );
  },
}));

vi.mock("@/components/meal-plan/MealBankSidecar", () => ({
  MealBankSidecar: ({ onDelete }: { onDelete: (meal: unknown) => void }) => <button onClick={() => onDelete({ ...mealFixture, id: "bank-1", date: null, name: "Bank A" })}>Remove Bank A</button>,
}));

function renderMealPlanPage() {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/meal-plan"]}>
        <MealPlanPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe("Meal Bank restore", () => {
  beforeEach(() => {
    mocks.toast.mockImplementation(() => vi.fn());
    mocks.fetchBlob.mockResolvedValue(new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" }));
    mocks.fetchJson.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.startsWith("/api/meals?") || url === "/api/meals/unscheduled") return { data: [] };
      if (url === "/api/meals/bank-1" && init?.method === "DELETE") return { data: { id: "bank-1" } };
      if (url === "/api/meals" && init?.method === "POST") throw new Error("restore failed");
      return { data: [] };
    });
  });
  afterEach(() => { cleanup(); mocks.fetchJson.mockReset(); mocks.toast.mockReset(); });
  it("shows the restore error and keeps the delete undoable", async () => {
    renderMealPlanPage();
    const remove = await screen.findAllByText("Remove Bank A");
    fireEvent.click(remove[0]);
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Deleted Bank A from Meal Bank" })));
    const deletedToast = mocks.toast.mock.calls.find(([input]) => input.title === "Deleted Bank A from Meal Bank")![0];
    await deletedToast.action.onClick();
    expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Unable to restore meal", variant: "error" }));
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    await waitFor(() => expect(mocks.fetchJson.mock.calls.filter(([url, init]) => url === "/api/meals" && init?.method === "POST")).toHaveLength(2));
    expect(JSON.parse(mocks.fetchJson.mock.calls.filter(([url, init]) => url === "/api/meals" && init?.method === "POST")[0][1].body)).not.toHaveProperty("sortOrder");
  });
  it("captures and restores bank meal photos before deleting", async () => {
    mocks.fetchJson.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.startsWith("/api/meals?") || url === "/api/meals/unscheduled") return { data: [] };
      if (url === "/api/meals/bank-1" && init?.method === "DELETE") return { data: { id: "bank-1" } };
      if (url === "/api/meals" && init?.method === "POST") return { data: { id: "restored-id" } };
      return { data: [] };
    });
    renderMealPlanPage();
    fireEvent.click((await screen.findAllByText("Remove Bank A"))[0]);
    await waitFor(() => expect(mocks.fetchJson).toHaveBeenCalledWith("/api/meals/bank-1", { method: "DELETE" }));
    expect(mocks.fetchBlob).toHaveBeenCalledWith("/api/meals/meal-1/photo");
    const deletedToast = mocks.toast.mock.calls.find(([input]) => input.title === "Deleted Bank A from Meal Bank")![0];
    await deletedToast.action.onClick();
    const createCall = mocks.fetchJson.mock.calls.find(([url, init]) => url === "/api/meals" && init?.method === "POST")!;
    const payload = JSON.parse(createCall[1].body as string);
    expect(payload.photoDataUrl).toMatch(/^data:image\/png;base64,/);
    expect(payload.photoFileName).toBe("pasta.jpg");
  });
  it("does not delete a bank meal when photo capture fails", async () => {
    mocks.fetchBlob.mockRejectedValue(new Error("photo unavailable"));
    renderMealPlanPage();
    fireEvent.click((await screen.findAllByText("Remove Bank A"))[0]);
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Unable to remove meal" })));
    expect(mocks.fetchJson).not.toHaveBeenCalledWith("/api/meals/bank-1", { method: "DELETE" });
  });
});
