// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  normalizeMealDate,
  type EditableMeal,
  type BankMeal,
  type MealPlanDropAnchor,
  type MealPlanDropTarget,
  type MealPlanDragPayload,
} from "@/lib/calendar";
import type { RecipePayload } from "@/lib/api";
import { setOfflineState, resetOfflineStoreForTests } from "@/lib/offline/offline-store";
import { mealsRangeKey } from "@/lib/offline/snapshot-queries";
import MealPlanPage from "./meal-plan";

const mocks = vi.hoisted(() => ({
  applySlotBatchAction: vi.fn(),
  createMeal: vi.fn(),
  createRecipe: vi.fn(),
  discardLast: vi.fn(),
  fetchBlob: vi.fn(),
  fetchJson: vi.fn<
    (url: string, init?: RequestInit) => Promise<unknown>
  >(),
  listUnscheduledMeals: vi.fn(),
  recordAction: vi.fn(),
  redo: vi.fn(),
  reorderSlotMeals: vi.fn(),
  reorderUnscheduledMeals: vi.fn(),
  restoreDelete: vi.fn(),
  toast: vi.fn(),
  undo: vi.fn(),
  dropIntentPromise: { current: null as unknown },
  weekProps: { current: null as unknown },
  editProps: { current: null as unknown },
  duplicateProps: { current: null as unknown },
  sidecarProps: { current: null as unknown },
  recipeSearchProps: { current: null as unknown },
  deleteConfirmationProps: { current: null as unknown },
  trashDropZoneProps: { current: null as unknown },
}));

vi.mock("@/lib/api", () => ({
  applySlotBatchAction: mocks.applySlotBatchAction,
  createMeal: mocks.createMeal,
  createRecipe: mocks.createRecipe,
  fetchBlob: mocks.fetchBlob,
  fetchJson: mocks.fetchJson,
  listUnscheduledMeals: mocks.listUnscheduledMeals,
  reorderSlotMeals: mocks.reorderSlotMeals,
  reorderUnscheduledMeals: mocks.reorderUnscheduledMeals,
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

vi.mock("@/components/meal-plan/use-meal-undo-redo", () => ({
  useMealUndoRedo: () => ({
    recordAction: mocks.recordAction,
    restoreDelete: mocks.restoreDelete,
    discardLast: mocks.discardLast,
    undo: mocks.undo,
    redo: mocks.redo,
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
          {
            id: "def-lunch",
            profileId: "profile-1",
            name: "Lunch",
            slug: "lunch",
            color: "#34D399",
            enabled: true,
            sortOrder: 1,
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
          },
          {
            id: "def-dinner",
            profileId: "profile-1",
            name: "Dinner",
            slug: "dinner",
            color: "#60A5FA",
            enabled: true,
            sortOrder: 2,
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
vi.mock("@/components/meal-plan/TrashDropZone", () => ({
  TrashDropZone: (props: unknown) => {
    mocks.trashDropZoneProps.current = props;
    return null;
  },
}));
vi.mock("@/components/meal-plan/DuplicateMealModal", () => ({
  DuplicateMealModal: (props: unknown) => {
    mocks.duplicateProps.current = props;
    return null;
  },
}));
vi.mock("@/components/meal-plan/SlotManagerModal", () => ({ SlotManagerModal: () => null }));
vi.mock("@/components/meal-plan/MenuPrintExportModal", () => ({ MenuPrintExportModal: () => null }));
vi.mock("@/components/meal-plan/DeleteConfirmationModal", () => ({
  DeleteConfirmationModal: (props: unknown) => {
    mocks.deleteConfirmationProps.current = props;
    return null;
  },
}));
vi.mock("@/components/meal-plan/MealBankSidecar", () => ({
  MealBankSidecar: (props: unknown) => {
    mocks.sidecarProps.current = props;
    return null;
  },
}));
vi.mock("@/components/meal-plan/RecipeSearchModal", () => ({
  RecipeSearchModal: (props: unknown) => {
    mocks.recipeSearchProps.current = props;
    return null;
  },
}));

vi.mock("@/components/meal-plan/WeekView", () => ({
  WeekView: (props: {
    meals: EditableMeal[];
    onAddMeal: (meal: EditableMeal) => void;
    onEdit: (meal: EditableMeal) => void;
    onDuplicateMeal: (meal: EditableMeal) => void;
    onDropPayload: (
      payload: MealPlanDragPayload,
      target: MealPlanDropTarget,
      anchor: MealPlanDropAnchor
    ) => Promise<void>;
  }) => {
    mocks.weekProps.current = props;
    return null;
  },
}));

vi.mock("@/components/meal-plan/DropIntentPopover", () => ({
  DropIntentPopover: ({
    isOpen,
    onSelect,
  }: {
    isOpen: boolean;
    onSelect: (action: "swap" | "insert") => Promise<void>;
  }) => {
    if (!isOpen) {
      return null;
    }

    return (
      <>
        <button
          onClick={() => {
            mocks.dropIntentPromise.current = onSelect("swap");
          }}
          type="button"
        >
          Pick Swap
        </button>
        <button
          onClick={() => {
            mocks.dropIntentPromise.current = onSelect("insert");
          }}
          type="button"
        >
          Pick Insert
        </button>
      </>
    );
  },
}));

vi.mock("@/components/meal-plan/EditModal", () => ({
  EditModal: (props: unknown) => {
    mocks.editProps.current = props;
    return null;
  },
}));
const slotDate = "2026-05-18T12:00:00.000Z";
const anchor: MealPlanDropAnchor = { x: 0, y: 0 };

function apiMealFixture(
  id: string,
  mealType: string,
  sortOrder: number,
  date: string | null = slotDate
) {
  return {
    id,
    name: id.toUpperCase(),
    date,
    mealType,
    sortOrder,
    mealTypeDefinitionId: `def-${mealType}`,
    mealTypeDefinition: null,
    mealSubTypeDefinitionId: null,
    mealSubTypeDefinition: null,
    notes: null,
    ingredients: [],
    description: null,
    cuisine: null,
    instructions: [],
    servings: 2,
    prepTime: null,
    cookTime: null,
    servingsOverride: null,
    recipeId: null,
    linkedRecipe: null,
  };
}

function getWeekProps() {
  expect(mocks.weekProps.current).not.toBeNull();
  return mocks.weekProps.current as {
    meals: EditableMeal[];
    dragDisabled?: boolean;
    onAddMeal: (meal: EditableMeal) => void;
    onEdit: (meal: EditableMeal) => void;
    onDuplicateMeal: (meal: EditableMeal) => void;
    onDropPayload: (
      payload: MealPlanDragPayload,
      target: MealPlanDropTarget,
      anchor: MealPlanDropAnchor
    ) => Promise<void>;
  };
}

function getPatchCalls() {
  return mocks.fetchJson.mock.calls.filter(
    ([url, init]) => typeof url === "string" && url.startsWith("/api/meals/") && init?.method === "PATCH"
  );
}

function parsePatchBody(call: [string, RequestInit?]) {
  return JSON.parse(String(call[1]?.body)) as Record<string, unknown>;
}

function expectJsonBody(
  call: [string, RequestInit?] | undefined,
  expected: Record<string, unknown>
) {
  expect(call).toBeDefined();
  const body = String(call?.[1]?.body);
  expect(JSON.parse(body)).toStrictEqual(expected);
  expect(body).toBe(JSON.stringify(expected));
}

function renderMealPlanPage(view: "day" | "week" | "month" = "week", seedRange = false) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  localStorage.setItem("cal_view", view);
  if (seedRange) {
    client.setQueryData(mealsRangeKey(view, new Date()), []);
  }

  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/meal-plan"]}>
        <MealPlanPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
  return client;
}

function getEditProps() {
  expect(mocks.editProps.current).not.toBeNull();
  return mocks.editProps.current as {
    onDelete: (mealId: string) => Promise<void>;
    onSave: (meal: EditableMeal) => Promise<void>;
    onClose: () => void;
    readOnly?: boolean;
  };
}

function getDuplicateProps() {
  expect(mocks.duplicateProps.current).not.toBeNull();
  return mocks.duplicateProps.current as {
    onDuplicate: (target: {
      date: Date;
      mealType: string;
      mealTypeDefinitionId: string | null;
    }) => void;
  };
}

function getSidecarProps() {
  expect(mocks.sidecarProps.current).not.toBeNull();
  return mocks.sidecarProps.current as {
    meals: BankMeal[];
    onAddCustomMeal: () => void;
    onAddFromRecipe: () => void;
    onDelete: (meal: BankMeal) => void;
    onDuplicate: (meal: BankMeal) => void;
    onEdit: (meal: BankMeal) => void;
    writesDisabled?: boolean;
  };
}

function getRecipeSearchProps() {
  expect(mocks.recipeSearchProps.current).not.toBeNull();
  return mocks.recipeSearchProps.current as {
    onSelectRecipe: (
      recipe: RecipePayload,
      servings: number,
      personalNote: string
    ) => Promise<void>;
  };
}

function getDeleteConfirmationProps() {
  expect(mocks.deleteConfirmationProps.current).not.toBeNull();
  return mocks.deleteConfirmationProps.current as {
    onConfirm: () => Promise<void>;
  };
}

function getTrashDropZoneProps() {
  expect(mocks.trashDropZoneProps.current).not.toBeNull();
  return mocks.trashDropZoneProps.current as {
    onDropMeal: (mealId: string) => void;
  };
}

function payloadMealFixture(id = ""): EditableMeal {
  return {
    id,
    name: "Payload meal",
    date: new Date(slotDate),
    type: "breakfast",
    sortOrder: 20,
    mealTypeDefinitionId: "def-breakfast",
    mealTypeDefinition: null,
    mealSubTypeDefinitionId: undefined,
    notes: "",
    ingredients: [
      {
        name: "Rice",
        quantity: "1",
        unit: "cup",
        group: null,
        notes: null,
        order: 0,
      },
    ],
    description: "",
    cuisine: "Japanese",
    instructions: ["Cook the rice."],
    servings: 2,
    prepTime: 10,
    cookTime: 20,
    servingsOverride: null,
    recipeId: "recipe-1",
    linkedRecipe: null,
    photoDataUrl: "data:image/png;base64,abc",
    photoFileName: "meal.png",
  };
}

function bankMealFixture(id = "bank-1"): BankMeal {
  return {
    ...payloadMealFixture(id),
    date: null,
    type: "bank",
    sortOrder: 30,
    mealTypeDefinitionId: null,
    notes: "",
    description: "",
    photoUrl: null,
  };
}

function recipeFixture(): RecipePayload {
  return {
    id: "recipe-1",
    title: "Rice bowl",
    description: null,
    servings: 2,
    prepTime: 10,
    cookTime: 20,
    difficulty: null,
    cuisine: "Japanese",
    instructions: ["Cook the rice."],
    sourceUrl: null,
    sourceLabel: null,
    origin: "manual",
    favourite: false,
    rating: null,
    cookNotes: null,
    lastMadeAt: null,
    ingredients: [
      {
        id: "ingredient-1",
        name: "Rice",
        quantity: 1,
        quantityNumerator: 1,
        quantityDenominator: 1,
        unit: "cup",
        packageSizeLabel: null,
        parsedWeightGrams: null,
        userWeightGrams: null,
        group: null,
        notes: null,
        parseConfidence: null,
        parseRaw: null,
        order: 0,
      },
    ],
    tags: [],
    linkedSubRecipes: [],
  };
}

async function waitForFourMeals() {
  await waitFor(() => expect(getWeekProps().meals).toHaveLength(4));
}

async function drop(
  payload: MealPlanDragPayload,
  target: MealPlanDropTarget
) {
  await act(async () => {
    await getWeekProps().onDropPayload(payload, target, anchor);
  });
}

function updateMealApiResponseAfterMove(
  mealApiResponse: ReturnType<typeof apiMealFixture>[]
) {
  const fetchJsonImplementation = mocks.fetchJson.getMockImplementation();
  if (!fetchJsonImplementation) {
    throw new Error("Expected the meal API mock to be configured");
  }

  mocks.fetchJson.mockImplementation(async (url: string, init?: RequestInit) => {
    const response = await fetchJsonImplementation(url, init);
    if (url === "/api/meals/m1" && init?.method === "PATCH") {
      const body = parsePatchBody([url, init]);
      const movedMeal = mealApiResponse.find((meal) => meal.id === "m1");
      if (movedMeal) {
        movedMeal.date = String(body.date);
        movedMeal.mealType = String(body.mealType);
        movedMeal.mealTypeDefinitionId = String(body.mealTypeDefinitionId);
      }
    }
    return response;
  });
}

describe("MealPlanPage slot drops", () => {
  let mealApiResponse: ReturnType<typeof apiMealFixture>[];

  beforeEach(() => {
    resetOfflineStoreForTests();
    localStorage.clear();
    mealApiResponse = [
      apiMealFixture("m1", "breakfast", 10),
      apiMealFixture("m2", "breakfast", 20),
      apiMealFixture("m3", "breakfast", 30),
      apiMealFixture("l1", "lunch", 10),
    ];
    mocks.weekProps.current = null;
    mocks.editProps.current = null;
    mocks.duplicateProps.current = null;
    mocks.sidecarProps.current = null;
    mocks.recipeSearchProps.current = null;
    mocks.deleteConfirmationProps.current = null;
    mocks.trashDropZoneProps.current = null;
    mocks.dropIntentPromise.current = null;
    mocks.recordAction.mockImplementation((action) => action);
    mocks.restoreDelete.mockImplementation(async (_action, restore) => {
      await restore();
      return true;
    });
    mocks.fetchJson.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.startsWith("/api/meals?")) {
        return { data: mealApiResponse };
      }

      if (url.startsWith("/api/meals/") && init?.method === "PATCH") {
        return { data: { id: url.slice("/api/meals/".length) } };
      }

      if (url.startsWith("/api/meals/") && init?.method === "DELETE") {
        return { data: { id: url.slice("/api/meals/".length) } };
      }

      if (url === "/api/meals" && init?.method === "POST") {
        return { data: { id: "restored-meal", sortOrder: 70 } };
      }

      throw new Error(`Unhandled URL: ${url}`);
    });
    mocks.listUnscheduledMeals.mockResolvedValue([]);
  });

  afterEach(() => {
    cleanup();
    resetOfflineStoreForTests();
    vi.clearAllMocks();
  });

  it.each(["day", "week", "month"] as const)("shows an offline range message for an unsaved %s", async (view) => {
    setOfflineState({ tier: "readonly", reachability: "offline" });
    mocks.fetchJson.mockRejectedValue(new Error("offline"));
    renderMealPlanPage(view);
    await screen.findByText("This period isn’t saved for offline use.");
    expect(screen.queryByRole("button", { name: "Add Meal" })).toBeDisabled();
  });

  it.each(["day", "week", "month"] as const)("keeps a seeded %s range available offline and locks writes", async (view) => {
    setOfflineState({ tier: "readonly", reachability: "offline" });
    mocks.fetchJson.mockRejectedValue(new Error("offline"));
    renderMealPlanPage(view, true);
    await waitFor(() => expect(screen.queryByText("This period isn’t saved for offline use.")).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Add Meal" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Undo last meal plan action" })).toBeDisabled();
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    expect(mocks.undo).not.toHaveBeenCalled();
  });

  it("guards page mutation handlers while offline", async () => {
    setOfflineState({ tier: "readonly", reachability: "offline" });
    mocks.fetchJson.mockRejectedValue(new Error("offline"));
    renderMealPlanPage("week", true);
    await waitFor(() => expect(mocks.weekProps.current).not.toBeNull());
    await act(async () => {
      await getWeekProps().onDropPayload(
        { kind: "meal", mealId: "m1" },
        { kind: "slot", slotDate, slotType: "dinner" },
        anchor
      );
    });
    expect(getWeekProps().dragDisabled).toBe(true);
    expect((getSidecarProps() as { writesDisabled?: boolean }).writesDisabled).toBe(true);
    expect(mocks.fetchJson.mock.calls.filter(([, init]) => init?.method && init.method !== "GET")).toHaveLength(0);
    expect(mocks.reorderSlotMeals).not.toHaveBeenCalled();
  });

  it("opens saved meals for viewing offline but ignores edits", async () => {
    setOfflineState({ tier: "readonly", reachability: "offline" });
    renderMealPlanPage("week", true);
    await waitFor(() => expect(mocks.weekProps.current).not.toBeNull());
    await act(async () => getWeekProps().onEdit(payloadMealFixture("m1")));
    expect(getEditProps().readOnly).toBe(true);
    await act(async () => getEditProps().onSave(payloadMealFixture("m1")));
    expect(mocks.fetchJson.mock.calls.filter(([, init]) => init?.method && init.method !== "GET")).toHaveLength(0);
    expect(getEditProps().onClose).toBeTypeOf("function");
  });

  it("keeps online add and keyboard undo available", async () => {
    renderMealPlanPage("week", true);
    await waitForFourMeals();
    expect(screen.getByRole("button", { name: "Add Meal" })).toBeEnabled();
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    expect(mocks.undo).toHaveBeenCalledOnce();
  });

  it("same-slot meal drop reorders", async () => {
    renderMealPlanPage();
    await waitForFourMeals();

    await drop(
      { kind: "meal", mealId: "m3" },
      { kind: "meal", mealId: "m1", insertAfter: false }
    );

    expect(mocks.reorderSlotMeals).toHaveBeenCalledWith(
      normalizeMealDate(new Date(slotDate)).toISOString(),
      "breakfast",
      ["m3", "m1", "m2"]
    );
    expect(mocks.recordAction).toHaveBeenCalledTimes(1);
    expect(mocks.recordAction).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "reorder",
        previousOrderedIds: ["m1", "m2", "m3"],
        nextOrderedIds: ["m3", "m1", "m2"],
      })
    );
    expect(getPatchCalls()).toHaveLength(0);
  });

  it("[C5] reorder uses displayed order when cache order differs", async () => {
    mealApiResponse = [
      apiMealFixture("m2", "breakfast", 20),
      apiMealFixture("m1", "breakfast", 10),
      apiMealFixture("m3", "breakfast", 30),
      apiMealFixture("l1", "lunch", 10),
    ];
    renderMealPlanPage();
    await waitForFourMeals();

    await drop(
      { kind: "meal", mealId: "m3" },
      { kind: "meal", mealId: "m1", insertAfter: false }
    );

    expect(mocks.reorderSlotMeals).toHaveBeenCalledWith(
      normalizeMealDate(new Date(slotDate)).toISOString(),
      "breakfast",
      ["m3", "m1", "m2"]
    );
    expect(mocks.recordAction).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "reorder",
        previousOrderedIds: ["m1", "m2", "m3"],
        nextOrderedIds: ["m3", "m1", "m2"],
      })
    );
  });

  it("same-slot drop that keeps order is a no-op", async () => {
    renderMealPlanPage();
    await waitForFourMeals();

    await drop(
      { kind: "meal", mealId: "m1" },
      { kind: "meal", mealId: "m2", insertAfter: false }
    );

    expect(mocks.reorderSlotMeals).not.toHaveBeenCalled();
    expect(mocks.recordAction).not.toHaveBeenCalled();
  });

  it.each([70, 0, undefined, null, "70"])(
    "[C1/D3/D5] move omits sortOrder in PATCH and records returned numeric order (%s)",
    async (updatedSortOrder) => {
      renderMealPlanPage();
      await waitForFourMeals();
      mocks.fetchJson.mockResolvedValueOnce({
        data: { id: "m1", sortOrder: updatedSortOrder },
      });

      await drop(
        { kind: "meal", mealId: "m1" },
        { kind: "slot", slotDate, slotType: "dinner" }
      );

      await waitFor(() => expect(getPatchCalls()).toHaveLength(1));
      const [patchCall] = getPatchCalls();
      expect(patchCall[0]).toBe("/api/meals/m1");
      const body = parsePatchBody(patchCall);
      expect(Object.keys(body).sort()).toEqual(["date", "mealType", "mealTypeDefinitionId"]);
      expect(mocks.recordAction).toHaveBeenCalledTimes(1);
      expect(mocks.recordAction).toHaveBeenCalledWith({
        type: "move",
        mealId: "m1",
        fromDate: normalizeMealDate(new Date(slotDate)).toISOString(),
        fromType: "breakfast",
        fromMealTypeDefinitionId: "def-breakfast",
        fromSortOrder: 10,
        toDate: normalizeMealDate(new Date(slotDate)).toISOString(),
        toType: "dinner",
        toMealTypeDefinitionId: "def-dinner",
        ...(typeof updatedSortOrder === "number"
          ? { toSortOrder: updatedSortOrder }
          : {}),
        summary: "Moved M1",
      });
      if (typeof updatedSortOrder !== "number") {
        expect(mocks.recordAction.mock.calls[0][0]).not.toHaveProperty("toSortOrder");
      }
    }
  );

  it("same-slot slot-target drop does nothing", async () => {
    renderMealPlanPage();
    await waitForFourMeals();

    await drop(
      { kind: "meal", mealId: "m1" },
      { kind: "slot", slotDate, slotType: "breakfast" }
    );

    expect(getPatchCalls()).toHaveLength(0);
    expect(mocks.recordAction).not.toHaveBeenCalled();
  });

  it("[C1/D4/D5] cross-slot swap exchanges order and records each meal's pre-action state", async () => {
    mealApiResponse = [
      apiMealFixture("m1", "breakfast", 20),
      apiMealFixture("m2", "breakfast", 20),
      apiMealFixture("m3", "breakfast", 30),
      apiMealFixture("l1", "lunch", 10),
    ];
    mealApiResponse[0].mealTypeDefinitionId = "original-breakfast";
    mealApiResponse[3].mealTypeDefinitionId = "original-lunch";
    renderMealPlanPage();
    await waitForFourMeals();

    await drop(
      { kind: "meal", mealId: "m1" },
      { kind: "meal", mealId: "l1", insertAfter: false }
    );

    expect(getPatchCalls()).toHaveLength(0);
    fireEvent.click(await screen.findByRole("button", { name: "Pick Swap" }));

    await waitFor(() => expect(getPatchCalls()).toHaveLength(2));
    const patchCalls = getPatchCalls();
    expect(patchCalls.map(([url]) => url).sort()).toEqual([
      "/api/meals/l1",
      "/api/meals/m1",
    ]);
    const patchBodiesByUrl = new Map(
      patchCalls.map(([url, init]) => [url, parsePatchBody([url, init])])
    );
    expect(patchBodiesByUrl.get("/api/meals/m1")).toEqual(
      expect.objectContaining({
        date: normalizeMealDate(new Date(slotDate)).toISOString(),
        mealType: "lunch",
        sortOrder: 10,
      })
    );
    expect(patchBodiesByUrl.get("/api/meals/l1")).toEqual(
      expect.objectContaining({
        date: normalizeMealDate(new Date(slotDate)).toISOString(),
        mealType: "breakfast",
        sortOrder: 20,
      })
    );
    expect(mocks.recordAction).toHaveBeenCalledTimes(1);
    expect(mocks.recordAction).toHaveBeenCalledWith(
      {
        type: "swap",
        meal1Id: "m1",
        meal1Date: normalizeMealDate(new Date(slotDate)).toISOString(),
        meal1Type: "breakfast",
        meal1MealTypeDefinitionId: "original-breakfast",
        meal1SortOrder: 20,
        meal2Id: "l1",
        meal2Date: normalizeMealDate(new Date(slotDate)).toISOString(),
        meal2Type: "lunch",
        meal2MealTypeDefinitionId: "original-lunch",
        meal2SortOrder: 10,
        summary: "Swapped M1 and L1",
      }
    );
  });

  it("[changes in Phase 17] cross-slot Insert into a one-meal slot records one composite action", async () => {
    const fetchJsonImplementation = mocks.fetchJson.getMockImplementation();
    if (!fetchJsonImplementation) {
      throw new Error("Expected the meal API mock to be configured");
    }
    mocks.fetchJson.mockImplementation(async (url: string, init?: RequestInit) => {
      const response = await fetchJsonImplementation(url, init);
      if (url === "/api/meals/m1" && init?.method === "PATCH") {
        const body = parsePatchBody([url, init]);
        const movedMeal = mealApiResponse.find((meal) => meal.id === "m1");
        if (movedMeal) {
          movedMeal.date = String(body.date);
          movedMeal.mealType = String(body.mealType);
          movedMeal.mealTypeDefinitionId = String(body.mealTypeDefinitionId);
        }
      }
      return response;
    });

    renderMealPlanPage();
    await waitForFourMeals();

    await drop(
      { kind: "meal", mealId: "m1" },
      { kind: "meal", mealId: "l1", insertAfter: false }
    );
    fireEvent.click(await screen.findByRole("button", { name: "Pick Insert" }));
    await waitFor(() => expect(getPatchCalls()).toHaveLength(1));
    expect(getPatchCalls()[0][0]).toBe("/api/meals/m1");
    await waitFor(() => expect(mocks.reorderSlotMeals).toHaveBeenCalledOnce());
    expect(mocks.reorderSlotMeals).toHaveBeenCalledWith(
      normalizeMealDate(new Date(slotDate)).toISOString(),
      "lunch",
      ["m1", "l1"]
    );
    expect(mocks.recordAction).toHaveBeenCalledTimes(1);
    expect(mocks.recordAction).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "composite",
        summary: "Inserted M1",
        actions: [
          expect.objectContaining({ type: "move" }),
          expect.objectContaining({ type: "reorder" }),
        ],
      })
    );
  });

  it("records the move alone when Insert reordering fails after the move succeeds", async () => {
    updateMealApiResponseAfterMove(mealApiResponse);
    mocks.reorderSlotMeals.mockRejectedValueOnce(new Error("reorder failed"));

    renderMealPlanPage();
    await waitForFourMeals();
    await drop(
      { kind: "meal", mealId: "m1" },
      { kind: "meal", mealId: "l1", insertAfter: false }
    );

    await expect(
      act(async () => {
        fireEvent.click(await screen.findByRole("button", { name: "Pick Insert" }));
        const pending = mocks.dropIntentPromise.current as Promise<void>;
        await pending;
      })
    ).rejects.toThrow("reorder failed");

    expect(getPatchCalls()).toHaveLength(1);
    expect(getPatchCalls()[0][0]).toBe("/api/meals/m1");
    expect(parsePatchBody(getPatchCalls()[0])).toEqual({
      date: normalizeMealDate(new Date(slotDate)).toISOString(),
      mealType: "lunch",
      mealTypeDefinitionId: "def-lunch",
    });
    expect(mocks.reorderSlotMeals).toHaveBeenCalledExactlyOnceWith(
      normalizeMealDate(new Date(slotDate)).toISOString(),
      "lunch",
      ["m1", "l1"]
    );
    expect(mocks.recordAction).toHaveBeenCalledExactlyOnceWith({
      type: "move",
      mealId: "m1",
      fromDate: normalizeMealDate(new Date(slotDate)).toISOString(),
      fromType: "breakfast",
      fromMealTypeDefinitionId: "def-breakfast",
      fromSortOrder: 10,
      toDate: normalizeMealDate(new Date(slotDate)).toISOString(),
      toType: "lunch",
      toMealTypeDefinitionId: "def-lunch",
      summary: "Moved M1",
    });
  });

  it("records the move alone when Insert reordering is a no-op", async () => {
    updateMealApiResponseAfterMove(mealApiResponse);

    renderMealPlanPage();
    await waitForFourMeals();
    await drop(
      { kind: "meal", mealId: "m1" },
      { kind: "meal", mealId: "l1", insertAfter: true }
    );

    await act(async () => {
      fireEvent.click(await screen.findByRole("button", { name: "Pick Insert" }));
      await (mocks.dropIntentPromise.current as Promise<void>);
    });

    expect(getPatchCalls()).toHaveLength(1);
    expect(getPatchCalls()[0][0]).toBe("/api/meals/m1");
    expect(mocks.reorderSlotMeals).not.toHaveBeenCalled();
    expect(mocks.recordAction).toHaveBeenCalledExactlyOnceWith({
      type: "move",
      mealId: "m1",
      fromDate: normalizeMealDate(new Date(slotDate)).toISOString(),
      fromType: "breakfast",
      fromMealTypeDefinitionId: "def-breakfast",
      fromSortOrder: 10,
      toDate: normalizeMealDate(new Date(slotDate)).toISOString(),
      toType: "lunch",
      toMealTypeDefinitionId: "def-lunch",
      summary: "Moved M1",
    });
  });

  it("slot drop on empty slot records one undoable move", async () => {
    renderMealPlanPage();
    await waitForFourMeals();
    const affectedBefore = [
      {
        mealId: "m1",
        date: normalizeMealDate(new Date(slotDate)).toISOString(),
        mealType: "breakfast",
        mealTypeDefinitionId: "def-breakfast",
        sortOrder: 10,
      },
      {
        mealId: "m2",
        date: normalizeMealDate(new Date(slotDate)).toISOString(),
        mealType: "breakfast",
        mealTypeDefinitionId: "def-breakfast",
        sortOrder: 20,
      },
      {
        mealId: "m3",
        date: normalizeMealDate(new Date(slotDate)).toISOString(),
        mealType: "breakfast",
        mealTypeDefinitionId: "def-breakfast",
        sortOrder: 30,
      },
    ];
    const affectedAfter = affectedBefore.map((meal, index) => ({
      ...meal,
      mealType: "dinner",
      mealTypeDefinitionId: "def-dinner",
      sortOrder: (index + 1) * 10,
    }));
    mocks.applySlotBatchAction.mockResolvedValueOnce({
      affectedBefore,
      affectedAfter,
      movedCount: 3,
    });

    await drop(
      { kind: "slot", slotDate, slotType: "breakfast", mealIds: ["m1", "m2", "m3"] },
      { kind: "slot", slotDate, slotType: "dinner" }
    );

    expect(mocks.applySlotBatchAction).toHaveBeenCalledTimes(1);
    expect(mocks.applySlotBatchAction).toHaveBeenCalledWith(
      expect.objectContaining({ action: "move" })
    );
    expect(screen.queryByRole("button", { name: "Pick Swap" })).not.toBeInTheDocument();
    expect(mocks.recordAction).toHaveBeenCalledExactlyOnceWith({
      type: "slot-batch",
      before: affectedBefore,
      after: affectedAfter,
      summary: "Moved 3 meals",
    });
  });

  it("slot drop on occupied slot records one undoable swap", async () => {
    renderMealPlanPage();
    await waitForFourMeals();
    const affectedBefore = [
      {
        mealId: "m1",
        date: normalizeMealDate(new Date(slotDate)).toISOString(),
        mealType: "breakfast",
        mealTypeDefinitionId: "def-breakfast",
        sortOrder: 10,
      },
      {
        mealId: "l1",
        date: normalizeMealDate(new Date(slotDate)).toISOString(),
        mealType: "lunch",
        mealTypeDefinitionId: "def-lunch",
        sortOrder: 10,
      },
    ];
    const affectedAfter = [
      { ...affectedBefore[0], mealType: "lunch", mealTypeDefinitionId: "def-lunch" },
      { ...affectedBefore[1], mealType: "breakfast", mealTypeDefinitionId: "def-breakfast" },
    ];
    mocks.applySlotBatchAction.mockResolvedValueOnce({
      affectedBefore,
      affectedAfter,
      movedCount: 1,
    });

    await drop(
      { kind: "slot", slotDate, slotType: "breakfast", mealIds: ["m1", "m2", "m3"] },
      { kind: "slot", slotDate, slotType: "lunch" }
    );
    fireEvent.click(await screen.findByRole("button", { name: "Pick Swap" }));

    await waitFor(() =>
      expect(mocks.applySlotBatchAction).toHaveBeenCalledWith(
        expect.objectContaining({ action: "swap" })
      )
    );
    expect(mocks.recordAction).toHaveBeenCalledExactlyOnceWith({
      type: "slot-batch",
      before: affectedBefore,
      after: affectedAfter,
      summary: "Swapped slots",
    });
  });

  it("slot drop onto itself does nothing", async () => {
    renderMealPlanPage();
    await waitForFourMeals();

    await drop(
      { kind: "slot", slotDate, slotType: "breakfast", mealIds: ["m1", "m2", "m3"] },
      { kind: "slot", slotDate, slotType: "breakfast" }
    );

    expect(mocks.applySlotBatchAction).not.toHaveBeenCalled();
  });

  it("bank meal schedules", async () => {
    mocks.listUnscheduledMeals.mockResolvedValue([
      apiMealFixture("b1", "bank", 0, null),
    ]);
    renderMealPlanPage();
    await waitForFourMeals();
    await waitFor(() => expect(mocks.listUnscheduledMeals).toHaveBeenCalled());

    await drop(
      { kind: "bank-meal", mealId: "b1" },
      { kind: "slot", slotDate, slotType: "dinner" }
    );

    await waitFor(() => expect(getPatchCalls()).toHaveLength(1));
    const [patchCall] = getPatchCalls();
    expect(patchCall[0]).toBe("/api/meals/b1");
    expect(parsePatchBody(patchCall)).toEqual({
      date: normalizeMealDate(new Date(slotDate)).toISOString(),
      mealType: "dinner",
      mealTypeDefinitionId: "def-dinner",
      mealSubTypeDefinitionId: null,
    });
    expect(mocks.recordAction).toHaveBeenCalledWith(
      expect.objectContaining({ type: "bank-transfer" })
    );
  });

  it("characterizes onSaveMeal request body and add snapshot", async () => {
    renderMealPlanPage();
    await waitForFourMeals();
    const meal = payloadMealFixture();

    await act(async () => getWeekProps().onAddMeal(meal));
    await waitFor(() => expect(mocks.editProps.current).not.toBeNull());
    await act(async () => getEditProps().onSave(meal));

    const post = mocks.fetchJson.mock.calls.find(
      ([url, init]) => url === "/api/meals" && init?.method === "POST"
    );
    expectJsonBody(post, {
      name: "Payload meal",
      date: normalizeMealDate(meal.date).toISOString(),
      mealType: "breakfast",
      mealTypeDefinitionId: "def-breakfast",
      mealSubTypeDefinitionId: null,
      notes: "",
      ingredients: meal.ingredients,
      description: null,
      cuisine: "Japanese",
      instructions: ["Cook the rice."],
      servings: 2,
      prepTime: 10,
      cookTime: 20,
      servingsOverride: null,
      recipeId: "recipe-1",
      photoDataUrl: "data:image/png;base64,abc",
      photoFileName: "meal.png",
    });
    expect(mocks.recordAction).toHaveBeenCalledExactlyOnceWith({
      type: "add",
      mealId: "restored-meal",
      snapshot: {
        name: "Payload meal",
        date: normalizeMealDate(meal.date).toISOString(),
        mealType: "breakfast",
        sortOrder: 70,
        mealSubTypeDefinitionId: null,
        notes: null,
        ingredients: meal.ingredients,
        description: null,
        cuisine: "Japanese",
        instructions: ["Cook the rice."],
        servings: 2,
        prepTime: 10,
        cookTime: 20,
        servingsOverride: null,
        recipeId: "recipe-1",
      },
      summary: "Added Payload meal",
    });
  });

  it("characterizes onSaveMeal update request body", async () => {
    renderMealPlanPage();
    await waitForFourMeals();
    const meal = payloadMealFixture("m1");
    await act(async () => getWeekProps().onEdit(meal));
    await waitFor(() => expect(mocks.editProps.current).not.toBeNull());

    await act(async () => getEditProps().onSave(meal));

    const patch = mocks.fetchJson.mock.calls.find(
      ([url, init]) => url === "/api/meals/m1" && init?.method === "PATCH"
    );
    expectJsonBody(patch, {
      name: "Payload meal",
      date: normalizeMealDate(meal.date).toISOString(),
      mealType: "breakfast",
      mealTypeDefinitionId: "def-breakfast",
      mealSubTypeDefinitionId: null,
      notes: "",
      ingredients: meal.ingredients,
      description: null,
      cuisine: "Japanese",
      instructions: ["Cook the rice."],
      servings: 2,
      prepTime: 10,
      cookTime: 20,
      servingsOverride: null,
      recipeId: "recipe-1",
      photoDataUrl: "data:image/png;base64,abc",
      photoFileName: "meal.png",
    });
    expect(mocks.recordAction).not.toHaveBeenCalled();
  });

  it("characterizes the Meal Bank custom-meal create body and snapshot", async () => {
    mocks.createMeal.mockResolvedValue({ id: "created-bank" });
    renderMealPlanPage();
    await waitForFourMeals();
    await waitFor(() => expect(mocks.sidecarProps.current).not.toBeNull());

    await act(async () => getSidecarProps().onAddCustomMeal());
    await waitFor(() => expect(mocks.editProps.current).not.toBeNull());
    const meal = { ...bankMealFixture(""), date: new Date(slotDate) };
    await act(async () => getEditProps().onSave(meal));

    expect(mocks.createMeal).toHaveBeenCalledExactlyOnceWith({
      name: "Payload meal",
      date: null,
      mealType: "bank",
      sortOrder: 10,
      mealTypeDefinitionId: null,
      mealSubTypeDefinitionId: null,
      notes: null,
      ingredients: meal.ingredients,
      description: null,
      cuisine: "Japanese",
      instructions: ["Cook the rice."],
      servings: 2,
      prepTime: 10,
      cookTime: 20,
      servingsOverride: null,
      recipeId: "recipe-1",
      photoDataUrl: "data:image/png;base64,abc",
      photoFileName: "meal.png",
    });
    expect(mocks.recordAction).toHaveBeenCalledExactlyOnceWith({
      type: "add",
      mealId: "created-bank",
      snapshot: {
        name: "Payload meal",
        date: null,
        mealType: "bank",
        mealTypeDefinitionId: null,
        mealSubTypeDefinitionId: null,
        sortOrder: 10,
        notes: null,
        ingredients: meal.ingredients,
        description: null,
        cuisine: "Japanese",
        instructions: ["Cook the rice."],
        servings: 2,
        prepTime: 10,
        cookTime: 20,
        servingsOverride: null,
        recipeId: "recipe-1",
      },
      summary: "Added Payload meal to Meal Bank",
    });
  });

  it("characterizes the Meal Bank custom-meal update body", async () => {
    const bankMeal = bankMealFixture("bank-existing");
    mocks.listUnscheduledMeals.mockResolvedValue([bankMeal]);
    renderMealPlanPage();
    await waitForFourMeals();
    await waitFor(() => expect(mocks.sidecarProps.current).not.toBeNull());
    await waitFor(() => expect(getSidecarProps().meals).toHaveLength(1));

    await act(async () => getSidecarProps().onEdit(bankMeal));
    await waitFor(() => expect(mocks.editProps.current).not.toBeNull());
    await act(async () =>
      getEditProps().onSave({ ...bankMeal, date: new Date(slotDate) })
    );

    const patch = mocks.fetchJson.mock.calls.find(
      ([url, init]) =>
        url === "/api/meals/bank-existing" && init?.method === "PATCH"
    );
    expectJsonBody(patch, {
      name: "Payload meal",
      date: null,
      mealType: "bank",
      mealTypeDefinitionId: null,
      mealSubTypeDefinitionId: null,
      notes: "",
      ingredients: bankMeal.ingredients,
      description: null,
      cuisine: "Japanese",
      instructions: ["Cook the rice."],
      servings: 2,
      prepTime: 10,
      cookTime: 20,
      servingsOverride: null,
      recipeId: "recipe-1",
      photoDataUrl: "data:image/png;base64,abc",
      photoFileName: "meal.png",
    });
    expect(mocks.recordAction).not.toHaveBeenCalled();
  });

  it("characterizes recipe-to-Meal-Bank creation through Sidecar props", async () => {
    mocks.createMeal.mockResolvedValue({ id: "recipe-bank" });
    renderMealPlanPage();
    await waitForFourMeals();
    await waitFor(() => expect(mocks.sidecarProps.current).not.toBeNull());

    await act(async () => getSidecarProps().onAddFromRecipe());
    await waitFor(() => expect(mocks.recipeSearchProps.current).not.toBeNull());
    await act(async () =>
      getRecipeSearchProps().onSelectRecipe(recipeFixture(), 4, "  prep note  ")
    );

    expect(mocks.createMeal).toHaveBeenCalledExactlyOnceWith({
      name: "Rice bowl",
      date: null,
      mealType: "bank",
      sortOrder: 10,
      mealTypeDefinitionId: null,
      mealSubTypeDefinitionId: null,
      notes: "prep note",
      ingredients: [
        {
          name: "Rice",
          quantity: "1",
          unit: "cup",
          group: null,
          notes: null,
          order: 0,
        },
      ],
      description: null,
      cuisine: "Japanese",
      instructions: ["Cook the rice."],
      servings: 2,
      prepTime: 10,
      cookTime: 20,
      servingsOverride: 4,
      recipeId: "recipe-1",
    });
    expect(mocks.recordAction).toHaveBeenCalledExactlyOnceWith({
      type: "add",
      mealId: "recipe-bank",
      snapshot: {
        name: "Rice bowl",
        date: null,
        mealType: "bank",
        mealTypeDefinitionId: null,
        mealSubTypeDefinitionId: null,
        sortOrder: 10,
        notes: "prep note",
        ingredients: [
          {
            name: "Rice",
            quantity: "1",
            unit: "cup",
            group: null,
            notes: null,
            order: 0,
          },
        ],
        description: null,
        cuisine: "Japanese",
        instructions: ["Cook the rice."],
        servings: 2,
        prepTime: 10,
        cookTime: 20,
        servingsOverride: 4,
        recipeId: "recipe-1",
      },
      summary: "Added Rice bowl to Meal Bank",
    });
  });

  it("characterizes Meal Bank duplication body and snapshot", async () => {
    mocks.createMeal.mockResolvedValue({ id: "bank-copy" });
    const meal = bankMealFixture();
    mocks.listUnscheduledMeals.mockResolvedValue([meal]);
    renderMealPlanPage();
    await waitForFourMeals();
    await waitFor(() => expect(mocks.sidecarProps.current).not.toBeNull());
    await waitFor(() => expect(getSidecarProps().meals).toHaveLength(1));

    await act(async () => getSidecarProps().onDuplicate(meal));
    await waitFor(() => expect(mocks.recordAction).toHaveBeenCalledOnce());

    expect(mocks.createMeal).toHaveBeenCalledExactlyOnceWith({
      name: "Payload meal",
      date: null,
      mealType: "bank",
      sortOrder: 20,
      mealTypeDefinitionId: null,
      mealSubTypeDefinitionId: null,
      notes: null,
      ingredients: meal.ingredients,
      description: null,
      cuisine: "Japanese",
      instructions: ["Cook the rice."],
      servings: 2,
      prepTime: 10,
      cookTime: 20,
      servingsOverride: null,
      recipeId: "recipe-1",
    });
    expect(mocks.recordAction).toHaveBeenCalledExactlyOnceWith({
      type: "add",
      mealId: "bank-copy",
      snapshot: {
        name: "Payload meal",
        date: null,
        mealType: "bank",
        mealTypeDefinitionId: null,
        mealSubTypeDefinitionId: null,
        sortOrder: 20,
        notes: null,
        ingredients: meal.ingredients,
        description: null,
        cuisine: "Japanese",
        instructions: ["Cook the rice."],
        servings: 2,
        prepTime: 10,
        cookTime: 20,
        servingsOverride: null,
        recipeId: "recipe-1",
      },
      summary: "Duplicated Payload meal in Meal Bank",
    });
  });

  it("characterizes Meal Bank deletion snapshot and undo request body", async () => {
    const meal = bankMealFixture();
    mocks.listUnscheduledMeals.mockResolvedValue([meal]);
    renderMealPlanPage();
    await waitForFourMeals();
    await waitFor(() => expect(mocks.sidecarProps.current).not.toBeNull());
    await waitFor(() => expect(getSidecarProps().meals).toHaveLength(1));

    await act(async () => getSidecarProps().onDelete(meal));
    await waitFor(() => expect(mocks.recordAction).toHaveBeenCalledOnce());
    const deleteAction = mocks.recordAction.mock.calls[0][0];
    expect(deleteAction).toEqual({
      type: "delete",
      mealId: "bank-1",
      snapshot: {
        name: "Payload meal",
        date: null,
        mealType: "bank",
        mealTypeDefinitionId: null,
        mealSubTypeDefinitionId: null,
        sortOrder: 30,
        notes: null,
        ingredients: meal.ingredients,
        description: null,
        cuisine: "Japanese",
        instructions: ["Cook the rice."],
        servings: 2,
        prepTime: 10,
        cookTime: 20,
        servingsOverride: null,
        recipeId: "recipe-1",
        photoDataUrl: "data:image/png;base64,abc",
        photoFileName: "meal.png",
      },
      summary: "Deleted Payload meal from Meal Bank",
    });
    expect(deleteAction.snapshot.ingredients).not.toBe(meal.ingredients);
    expect(deleteAction.snapshot.instructions).not.toBe(meal.instructions);

    const deleteToast = mocks.toast.mock.calls.find(
      ([toastOptions]) =>
        toastOptions &&
        typeof toastOptions === "object" &&
        "action" in toastOptions
    )?.[0] as { action: { onClick: () => Promise<void> } };
    await act(async () => deleteToast.action.onClick());
    const post = mocks.fetchJson.mock.calls.find(
      ([url, init]) => url === "/api/meals" && init?.method === "POST"
    );
    expectJsonBody(post, {
      name: "Payload meal",
      date: null,
      mealType: "bank",
      mealTypeDefinitionId: null,
      mealSubTypeDefinitionId: null,
      recurrenceRunId: null,
      notes: null,
      ingredients: meal.ingredients,
      description: null,
      cuisine: "Japanese",
      instructions: ["Cook the rice."],
      servings: 2,
      prepTime: 10,
      cookTime: 20,
      servingsOverride: null,
      recipeId: "recipe-1",
      photoDataUrl: "data:image/png;base64,abc",
      photoFileName: "meal.png",
    });
  });

  it("characterizes calendar-meal duplication body and snapshot", async () => {
    mocks.createMeal.mockResolvedValue({ id: "calendar-copy" });
    renderMealPlanPage();
    await waitForFourMeals();
    const meal = payloadMealFixture("m1");

    await act(async () => getWeekProps().onDuplicateMeal?.(meal));
    await waitFor(() => expect(mocks.duplicateProps.current).not.toBeNull());
    const date = new Date("2026-05-22T13:00:00.000Z");
    await act(async () =>
      getDuplicateProps().onDuplicate({
        date,
        mealType: "lunch",
        mealTypeDefinitionId: "def-lunch",
      })
    );

    expect(mocks.createMeal).toHaveBeenCalledExactlyOnceWith({
      name: "Payload meal",
      date: date.toISOString(),
      mealType: "lunch",
      mealTypeDefinitionId: "def-lunch",
      mealSubTypeDefinitionId: null,
      notes: null,
      ingredients: meal.ingredients,
      description: "",
      cuisine: "Japanese",
      instructions: ["Cook the rice."],
      servings: 2,
      prepTime: 10,
      cookTime: 20,
      servingsOverride: null,
      recipeId: "recipe-1",
    });
    expect(mocks.recordAction).toHaveBeenCalledExactlyOnceWith({
      type: "add",
      mealId: "calendar-copy",
      snapshot: {
        name: "Payload meal",
        date: date.toISOString(),
        mealType: "lunch",
        mealSubTypeDefinitionId: null,
        notes: null,
        ingredients: meal.ingredients,
        description: "",
        cuisine: "Japanese",
        instructions: ["Cook the rice."],
        servings: 2,
        prepTime: 10,
        cookTime: 20,
        servingsOverride: null,
        recipeId: "recipe-1",
      },
      summary: "Duplicated Payload meal",
    });
  });

  it("characterizes onDeleteMeal snapshot and undo request body", async () => {
    renderMealPlanPage();
    await waitForFourMeals();
    await act(async () => getWeekProps().onEdit(getWeekProps().meals[0]));
    await waitFor(() => expect(mocks.editProps.current).not.toBeNull());
    await act(async () => getEditProps().onDelete("m1"));

    expect(mocks.recordAction).toHaveBeenCalledExactlyOnceWith({
      type: "delete",
      mealId: "m1",
      snapshot: {
        name: "M1",
        date: normalizeMealDate(new Date(slotDate)).toISOString(),
        mealType: "breakfast",
        sortOrder: 10,
        notes: null,
        ingredients: [],
        description: null,
        cuisine: null,
        instructions: [],
        servings: 2,
        prepTime: null,
        cookTime: null,
        servingsOverride: null,
        recipeId: null,
        photoDataUrl: null,
        photoFileName: null,
      },
      summary: "Deleted M1",
    });
    const deleteAction = mocks.recordAction.mock.calls[0][0];
    expect(deleteAction.snapshot.ingredients).not.toBe(
      getWeekProps().meals[0].ingredients
    );
    expect(deleteAction.snapshot.instructions).not.toBe(
      getWeekProps().meals[0].instructions
    );

    const deleteToast = mocks.toast.mock.calls.find(
      ([toastOptions]) =>
        toastOptions &&
        typeof toastOptions === "object" &&
        "action" in toastOptions
    )?.[0] as { action: { onClick: () => Promise<void> } };
    await act(async () => deleteToast.action.onClick());
    const post = mocks.fetchJson.mock.calls.find(
      ([url, init]) => url === "/api/meals" && init?.method === "POST"
    );
    expectJsonBody(post, {
      name: "M1",
      date: normalizeMealDate(new Date(slotDate)).toISOString(),
      mealType: "breakfast",
      sortOrder: 10,
      mealTypeDefinitionId: "def-breakfast",
      mealSubTypeDefinitionId: null,
      recurrenceRunId: null,
      notes: null,
      ingredients: [],
      description: null,
      cuisine: null,
      instructions: [],
      servings: 2,
      prepTime: null,
      cookTime: null,
      servingsOverride: null,
      recipeId: null,
      photoDataUrl: null,
      photoFileName: null,
    });
  });

  it("characterizes trash-delete snapshot through confirmation child props", async () => {
    renderMealPlanPage();
    await waitForFourMeals();
    await act(async () => getTrashDropZoneProps().onDropMeal("m1"));
    await waitFor(() =>
      expect(mocks.deleteConfirmationProps.current).not.toBeNull()
    );
    await act(async () => getDeleteConfirmationProps().onConfirm());

    expect(mocks.recordAction).toHaveBeenCalledExactlyOnceWith({
      type: "delete",
      mealId: "m1",
      snapshot: {
        name: "M1",
        date: normalizeMealDate(new Date(slotDate)).toISOString(),
        mealType: "breakfast",
        sortOrder: 10,
        notes: null,
        ingredients: [],
        description: null,
        cuisine: null,
        instructions: [],
        servings: 2,
        prepTime: null,
        cookTime: null,
        servingsOverride: null,
        recipeId: null,
        photoDataUrl: null,
        photoFileName: null,
      },
      summary: "Deleted M1",
    });
    const deleteAction = mocks.recordAction.mock.calls[0][0];
    expect(deleteAction.snapshot.ingredients).not.toBe(
      getWeekProps().meals[0].ingredients
    );
    expect(deleteAction.snapshot.instructions).not.toBe(
      getWeekProps().meals[0].instructions
    );
  });
});
