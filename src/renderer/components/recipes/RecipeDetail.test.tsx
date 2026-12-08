// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/components/providers/toast-provider";
import { TooltipProvider } from "@/components/ui/tooltip";
import { setOfflineState } from "@/lib/offline/offline-store";
import { recipeKeys } from "@/lib/query-keys";
import {
  type RecipeIterationPayload,
  type RecipeMadeHistoryPayload,
  type RecipePayload,
} from "@/lib/api";
import { RecipeDetail } from "./RecipeDetail";

const TEST_IMAGE_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO6p9xkAAAAASUVORK5CYII=";

const { createRecipeMock, updateRecipeMock, updateWeightMock, previewReimportMock, applyReimportMock } = vi.hoisted(() => ({
  createRecipeMock: vi.fn(),
  updateRecipeMock: vi.fn(),
  updateWeightMock: vi.fn(),
  previewReimportMock: vi.fn(),
  applyReimportMock: vi.fn(),
}));

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    createRecipe: createRecipeMock,
    updateRecipe: updateRecipeMock,
    updateRecipeIngredientWeight: updateWeightMock,
    previewRecipeReimport: previewReimportMock,
    applyRecipeReimport: applyReimportMock,
  };
});

const baseRecipe: RecipePayload = {
  id: "recipe-1",
  title: "Roast Chicken",
  description: "Classic roast chicken.",
  servings: 4,
  prepTime: 20,
  cookTime: 90,
  difficulty: "Medium",
  cuisine: "american",
  instructions: ["Season chicken.", "Roast until golden."],
  sourceUrl: null,
  sourceLabel: null,
  origin: "manual",
  favourite: false,
  rating: null,
  cookNotes: null,
  lastMadeAt: null,
  sourceRecipeId: null,
  sourceRecipe: null,
  ingredients: [
    {
      id: "ingredient-1",
      name: "Chicken",
      quantity: 1,
      quantityNumerator: 1,
      quantityDenominator: 1,
      unit: "lb",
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
  tags: ["dinner"],
  linkedSubRecipes: [],
};

function renderRecipeDetail({
  recipe,
  madeHistory,
  isMadeHistoryLoading,
  iterations,
  isIterationsLoading,
}: {
  recipe?: RecipePayload;
  madeHistory?: RecipeMadeHistoryPayload | null;
  isMadeHistoryLoading?: boolean;
  iterations?: RecipeIterationPayload[];
  isIterationsLoading?: boolean;
} = {}) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  const renderTree = (nextRecipe: RecipePayload) => <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <TooltipProvider delayDuration={0}>
          <MemoryRouter>
            <RecipeDetail
              defaultUnitMode="original"
              defaultView="basic"
              isMadeHistoryLoading={isMadeHistoryLoading ?? false}
              isIterationsLoading={isIterationsLoading ?? false}
              iterations={iterations ?? []}
              madeHistory={madeHistory ?? null}
              recipe={nextRecipe}
            />
          </MemoryRouter>
        </TooltipProvider>
      </ToastProvider>
    </QueryClientProvider>;
  const view = render(renderTree(recipe ?? baseRecipe));
  return Object.assign(view, {
    queryClient,
    rerenderRecipe: (nextRecipe: RecipePayload) => view.rerender(renderTree(nextRecipe)),
  });
}

describe("RecipeDetail duplicate draft flow", () => {
  beforeEach(() => {
    setOfflineState({ tier: "none", reachability: "online", ownership: "unsupported", snapshotReady: true, queueReady: true, pendingCount: 0 });
  });

  afterEach(() => {
    cleanup();
    setOfflineState({ tier: "none", reachability: "online", ownership: "unsupported", snapshotReady: true, queueReady: true, pendingCount: 0 });
    createRecipeMock.mockReset();
    updateRecipeMock.mockReset();
    updateWeightMock.mockReset();
    previewReimportMock.mockReset();
    applyReimportMock.mockReset();
  });

  it("lets a pending edit close after going offline and keeps it open while online", async () => {
    updateRecipeMock.mockReset();
    updateRecipeMock.mockReturnValue(new Promise(() => {}));
    renderRecipeDetail();

    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit recipe" });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    await screen.findAllByRole("button", { name: "Saving..." });

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(dialog).toBeInTheDocument();

    act(() => setOfflineState({ tier: "readonly", reachability: "offline", ownership: "other-tab", snapshotReady: true, queueReady: true, pendingCount: 0 }));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(updateRecipeMock).toHaveBeenCalledTimes(1);
    setOfflineState({ tier: "none", reachability: "online", ownership: "unsupported", snapshotReady: true, queueReady: true, pendingCount: 0 });
  });

  it("lets a pending duplicate close after going offline without creating another recipe", async () => {
    createRecipeMock.mockReset();
    createRecipeMock.mockReturnValue(new Promise(() => {}));
    renderRecipeDetail();

    fireEvent.click(screen.getByRole("button", { name: "Duplicate" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit recipe" });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    await screen.findAllByRole("button", { name: "Saving..." });

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(dialog).toBeInTheDocument();

    act(() => setOfflineState({ tier: "readonly", reachability: "offline", ownership: "other-tab", snapshotReady: true, queueReady: true, pendingCount: 0 }));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(createRecipeMock).toHaveBeenCalledTimes(1);
    setOfflineState({ tier: "none", reachability: "online", ownership: "unsupported", snapshotReady: true, queueReady: true, pendingCount: 0 });
  });

  it("wraps the hero actions below the content on narrow screens", () => {
    const rendered = renderRecipeDetail();

    const backLink = screen.getByRole("link", { name: "Back to Recipes" });
    const actionGroup = backLink.parentElement;

    expect(actionGroup).toHaveClass("w-full", "md:w-auto", "md:shrink-0");
    expect(actionGroup?.parentElement).toHaveClass("flex-wrap");

    rendered.unmount();
  });

  it("does not create a recipe when duplicate modal is closed without saving", async () => {
    createRecipeMock.mockReset();
    updateRecipeMock.mockReset();

    renderRecipeDetail();

    fireEvent.click(screen.getByRole("button", { name: "Duplicate" }));

    const dialog = await screen.findByRole("dialog", { name: "Edit recipe" });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    await waitFor(() => {
      expect(dialog).not.toBeInTheDocument();
    });

    expect(createRecipeMock).not.toHaveBeenCalled();
  });

  it("renders source chip and removes legacy lineage sections", () => {
    renderRecipeDetail({
      recipe: {
        ...baseRecipe,
        sourceRecipeId: "recipe-parent",
        sourceRecipe: {
          id: "recipe-parent",
          title: "Original Roast Chicken",
        },
      },
    });

    const sourceChip = screen.getByRole("link", { name: "Source" });

    expect(sourceChip).toHaveAttribute("href", "/recipes/recipe-parent");
    expect(sourceChip).toHaveAttribute("title", "Original Roast Chicken");
    expect(screen.queryByText("Source Recipe")).not.toBeInTheDocument();
    expect(screen.queryByText("Derived Recipes")).not.toBeInTheDocument();
  });

  it("renders direct derived link chip when one derived recipe exists", () => {
    renderRecipeDetail({
      iterations: [
        {
          id: "recipe-derived-1",
          title: "Roast Chicken with Lemon",
          parentId: "recipe-1",
          depth: 1,
        },
      ],
    });

    const derivedChip = screen.getByRole("link", { name: "Derived 1" });
    expect(derivedChip).toHaveAttribute("href", "/recipes/recipe-derived-1");
    expect(derivedChip).toHaveAttribute("title", "Roast Chicken with Lemon");
  });

  it("opens a derived recipes modal when multiple derived recipes exist", async () => {
    renderRecipeDetail({
      iterations: [
        {
          id: "recipe-derived-1",
          title: "Roast Chicken with Lemon",
          parentId: "recipe-1",
          depth: 1,
        },
        {
          id: "recipe-derived-2",
          title: "Roast Chicken with Herbs",
          parentId: "recipe-1",
          depth: 1,
        },
      ],
    });

    const derivedButton = screen.getByRole("button", { name: "Derived 2" });
    expect(derivedButton).not.toHaveAttribute("title");

    fireEvent.click(derivedButton);

    const modal = await screen.findByRole("dialog", { name: "Derived recipes" });
    expect(modal).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Roast Chicken with Lemon" })
    ).toHaveAttribute("href", "/recipes/recipe-derived-1");
    expect(
      screen.getByRole("link", { name: "Roast Chicken with Herbs" })
    ).toHaveAttribute("href", "/recipes/recipe-derived-2");

    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: "Derived recipes" })
      ).not.toBeInTheDocument();
    });
  });

  it("shows made count in chip and opens made history modal", async () => {
    renderRecipeDetail({
      recipe: {
        ...baseRecipe,
        lastMadeAt: "2026-05-20T12:00:00.000Z",
      },
    });

    const lastMadeButtons = screen.getAllByRole("button", { name: /Last made:/i });
    fireEvent.click(lastMadeButtons[lastMadeButtons.length - 1]);

    const openedHistoryDialogs = await screen.findAllByRole("dialog", {
      name: "Recipe made history",
    });
    expect(openedHistoryDialogs[openedHistoryDialogs.length - 1]).toBeInTheDocument();
  });

  it("prefers made-history last made date when recipe timestamp is missing", () => {
    renderRecipeDetail({
      recipe: {
        ...baseRecipe,
        lastMadeAt: null,
      },
      madeHistory: {
        recipeId: baseRecipe.id,
        madeCount: 2,
        lastMadeAt: "2026-05-20T12:00:00.000Z",
        entries: [
          {
            mealId: "meal-1",
            mealName: "Roast Chicken",
            date: "2026-05-20T12:00:00.000Z",
            mealType: "dinner",
            notes: null,
            photoUrl: null,
            photoDataUrl: null,
            photoMimeType: null,
            photoFileName: null,
          },
        ],
      },
    });

    const lastMadeButtons = screen.getAllByRole("button", { name: /Last made:/i });
    const lastMadeButton = lastMadeButtons[lastMadeButtons.length - 1];

    expect(lastMadeButton).not.toHaveTextContent("Never");
    expect(lastMadeButton).toHaveTextContent("2x");
  });

  it("opens full photo viewer and supports close + zoom interactions", async () => {
    renderRecipeDetail({
      recipe: {
        ...baseRecipe,
        lastMadeAt: "2026-05-20T12:00:00.000Z",
      },
      madeHistory: {
        recipeId: baseRecipe.id,
        madeCount: 1,
        lastMadeAt: "2026-05-20T12:00:00.000Z",
        entries: [
          {
            mealId: "meal-1",
            date: "2026-05-20T12:00:00.000Z",
            mealType: "dinner",
            mealName: "Roast Chicken",
            photoUrl: null,
            photoDataUrl: TEST_IMAGE_DATA_URL,
            photoFileName: "roast-chicken.png",
            photoMimeType: "image/png",
            notes: null,
          },
        ],
      },
    });

    const lastMadeButtons = screen.getAllByRole("button", { name: /Last made:/i });
    fireEvent.click(lastMadeButtons[lastMadeButtons.length - 1]);

    const openedHistoryDialogs = await screen.findAllByRole("dialog", {
      name: "Recipe made history",
    });
    expect(openedHistoryDialogs[openedHistoryDialogs.length - 1]).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /(?:View|Open) full photo/i }));

    expect(
      await screen.findByRole("dialog", { name: "Cooking history photo viewer" })
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(screen.getByRole("button", { name: "Reset zoom" })).toHaveTextContent("125%");

    fireEvent.keyDown(window, { key: "=" });
    expect(screen.getByRole("button", { name: "Reset zoom" })).toHaveTextContent("150%");

    fireEvent.wheel(screen.getByLabelText("Cooking history photo canvas"), { deltaY: -100 });
    expect(screen.getByRole("button", { name: "Reset zoom" })).toHaveTextContent("175%");

    fireEvent.doubleClick(screen.getByLabelText("Cooking history photo canvas"));
    expect(screen.getByRole("button", { name: "Reset zoom" })).toHaveTextContent("100%");

    fireEvent.keyDown(window, { key: "0" });
    expect(screen.getByRole("button", { name: "Reset zoom" })).toHaveTextContent("100%");

    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: "Cooking history photo viewer" })
      ).not.toBeInTheDocument();
    });
    const remainingHistoryDialogs = screen.getAllByRole("dialog", {
      name: "Recipe made history",
    });
    expect(remainingHistoryDialogs[remainingHistoryDialogs.length - 1]).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /(?:View|Open) full photo/i }));
    expect(
      await screen.findByRole("dialog", { name: "Cooking history photo viewer" })
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Close viewer" }));
    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: "Cooking history photo viewer" })
      ).not.toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /(?:View|Open) full photo/i }));
    expect(
      await screen.findByRole("dialog", { name: "Cooking history photo viewer" })
    ).toBeInTheDocument();

    fireEvent.mouseDown(screen.getByLabelText("Cooking history photo viewer backdrop"));
    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: "Cooking history photo viewer" })
      ).not.toBeInTheDocument();
    });
  }, 15_000);
});

describe("RecipeDetail original and gram ingredient views", () => {
  beforeEach(() => setOfflineState({ tier: "none", reachability: "online", ownership: "unsupported", snapshotReady: true, queueReady: true, pendingCount: 0 }));
  afterEach(() => {
    cleanup();
    updateWeightMock.mockReset();
    previewReimportMock.mockReset();
    applyReimportMock.mockReset();
  });

  it("shows a matching compound amount in Original, then restores converted and scaled amounts", () => {
    const recipe: RecipePayload = {
      ...baseRecipe,
      title: "Cake",
      instructions: ["Whisk cake flour into the bowl."],
      ingredients: [{
        ...baseRecipe.ingredients[0]!,
        name: "cake flour",
        quantity: 1.125,
        unit: "cup",
        parseRaw: "1 cup + 2 tbsp cake flour",
        parsedWeightGrams: 133,
      }],
    };
    const view = renderRecipeDetail({ recipe });
    expect(screen.getByText("1 cup + 2 tbsp cake flour")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Grams" }));
    expect(screen.getByText("133 g cake flour")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Original" }));
    expect(screen.getByText("1 cup + 2 tbsp cake flour")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Increase servings" }));
    expect(screen.getByText("1.41 cup cake flour")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Decrease servings" }));
    expect(screen.getByText("1 cup + 2 tbsp cake flour")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Annotated" }));
    const annotationPill = screen.getByText("1 cup + 2 tbsp", { selector: "span" });
    expect(annotationPill).toBeInTheDocument();
    expect(annotationPill).toHaveClass("whitespace-nowrap");

    view.rerenderRecipe({
      ...recipe,
      ingredients: [{ ...recipe.ingredients[0]!, quantity: 2 }],
    });
    expect(screen.getByText("2 cup cake flour")).toBeInTheDocument();
    expect(screen.queryByText("1 cup + 2 tbsp", { selector: "span" })).not.toBeInTheDocument();
  });

  it("shows preserved package sizes in Original and exact or estimated grams in Grams", () => {
    const recipe: RecipePayload = {
      ...baseRecipe, title: "Butterscotch Confetti Squares", sourceUrl: "https://example.com/recipe",
      ingredients: [
        { ...baseRecipe.ingredients[0]!, id: "pb", name: "peanut butter", quantity: 0.5, unit: "cup", parsedWeightGrams: null },
        { ...baseRecipe.ingredients[0]!, id: "butter", name: "butter", quantity: 0.25, unit: "cup", parsedWeightGrams: null },
        { ...baseRecipe.ingredients[0]!, id: "chips", name: "butterscotch chips", quantity: 1, unit: "package", packageSizeLabel: "10 oz", parsedWeightGrams: 283.495 },
        { ...baseRecipe.ingredients[0]!, id: "marshmallow", name: "miniature marshmallows", quantity: 1, unit: "bag", packageSizeLabel: "10 oz", parsedWeightGrams: 283.495 },
      ],
    };
    renderRecipeDetail({ recipe });
    expect(screen.getByText("½ cup peanut butter")).toBeInTheDocument();
    expect(screen.getByText("¼ cup butter")).toBeInTheDocument();
    expect(screen.getByText("1 package (10 oz) butterscotch chips")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Grams" }));
    expect(screen.getByText("~135 g peanut butter")).toBeInTheDocument();
    expect(screen.getByText("~57 g butter")).toBeInTheDocument();
    expect(screen.getByText("283 g butterscotch chips")).toBeInTheDocument();
    expect(screen.getByText("283 g miniature marshmallows")).toBeInTheDocument();
    expect(screen.getAllByText("Estimate")).toHaveLength(2);
  });

  it("keeps unconverted count lines and offers a focused weight editor", async () => {
    const recipe: RecipePayload = { ...baseRecipe, ingredients: [{ ...baseRecipe.ingredients[0]!, name: "eggs", quantity: 2, unit: null }] };
    updateWeightMock.mockRejectedValue(new Error("offline"));
    renderRecipeDetail({ recipe });
    fireEvent.click(screen.getByRole("button", { name: "Grams" }));
    expect(screen.getByText("2 eggs")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add weight" }));
    const input = screen.getByRole("spinbutton", { name: "Weight in grams for eggs" });
    fireEvent.change(input, { target: { value: "100" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not save weight");
    expect(input).toHaveValue(100);
  });

  it("closes the inline editor when switching out of Grams", () => {
    renderRecipeDetail({ recipe: { ...baseRecipe, ingredients: [{ ...baseRecipe.ingredients[0]!, unit: null }] } });
    fireEvent.click(screen.getByRole("button", { name: "Grams" }));
    fireEvent.click(screen.getByRole("button", { name: "Add weight" }));
    expect(screen.getByRole("spinbutton", { name: "Weight in grams for Chicken" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Original" }));
    expect(screen.queryByRole("spinbutton", { name: "Weight in grams for Chicken" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Grams" }));
    expect(screen.queryByRole("spinbutton", { name: "Weight in grams for Chicken" })).not.toBeInTheDocument();
  });

  it("keeps scaled servings when a saved recipe object changes", () => {
    const recipe = { ...baseRecipe, ingredients: [{ ...baseRecipe.ingredients[0]!, parsedWeightGrams: 250 }] };
    const view = renderRecipeDetail({ recipe });
    fireEvent.click(screen.getByRole("button", { name: "Increase servings" }));
    expect(screen.getByText(/Yield: 5 servings/)).toBeInTheDocument();
    view.rerenderRecipe({ ...recipe, ingredients: [{ ...recipe.ingredients[0]!, parsedWeightGrams: 300 }] });
    expect(screen.getByText(/Yield: 5 servings/)).toBeInTheDocument();
  });

  it("enforces the inline weight limit in both displayed and base servings", () => {
    const recipe: RecipePayload = { ...baseRecipe, ingredients: [{ ...baseRecipe.ingredients[0]!, unit: null }] };
    renderRecipeDetail({ recipe });
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Grams" }));
    fireEvent.click(screen.getByRole("button", { name: "Add weight" }));
    const input = screen.getByRole("spinbutton", { name: "Weight in grams for Chicken" });
    fireEvent.change(input, { target: { value: "50001" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(screen.getByRole("alert")).toHaveTextContent("no more than 50000 g");
    expect(updateWeightMock).not.toHaveBeenCalled();
  });

  it("uses distinct accessible description IDs for duplicate ingredient names", () => {
    setOfflineState({ tier: "readonly", reachability: "offline", ownership: "other-tab", snapshotReady: true, queueReady: true, pendingCount: 0 });
    const recipe: RecipePayload = { ...baseRecipe, ingredients: [
      { ...baseRecipe.ingredients[0]!, id: "egg-1", name: "eggs", unit: null },
      { ...baseRecipe.ingredients[0]!, id: "egg-2", name: "eggs", unit: null, order: 1 },
    ] };
    renderRecipeDetail({ recipe });
    fireEvent.click(screen.getByRole("button", { name: "Grams" }));
    const addWeightButtons = screen.getAllByRole("button", { name: "Add weight" });
    const descriptionIds = addWeightButtons.map((button) => button.getAttribute("aria-describedby"));
    expect(descriptionIds.every(Boolean)).toBe(true);
    expect(new Set(descriptionIds).size).toBe(2);
  });

  it("leaves the recipe list cache unpopulated after an inline weight save", async () => {
    const recipe: RecipePayload = { ...baseRecipe, ingredients: [{ ...baseRecipe.ingredients[0]!, unit: null }] };
    updateWeightMock.mockResolvedValue({ ...recipe, ingredients: [{ ...recipe.ingredients[0]!, userWeightGrams: 100 }] });
    const view = renderRecipeDetail({ recipe });
    expect(view.queryClient.getQueryData(recipeKeys.all)).toBeUndefined();
    fireEvent.click(screen.getByRole("button", { name: "Grams" }));
    fireEvent.click(screen.getByRole("button", { name: "Add weight" }));
    const input = screen.getByRole("spinbutton", { name: "Weight in grams for Chicken" });
    fireEvent.change(input, { target: { value: "100" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(updateWeightMock).toHaveBeenCalledOnce());
    await waitFor(() => expect(view.queryClient.getQueryData(recipeKeys.all)).toBeUndefined());
  });

  it("saves scaled gram input as the recipe base weight and offers re-import for web sources", async () => {
    const recipe: RecipePayload = { ...baseRecipe, sourceUrl: "https://example.com/recipe", ingredients: [{ ...baseRecipe.ingredients[0]!, id: "egg-line", name: "eggs", quantity: 2, unit: null }] };
    updateWeightMock.mockResolvedValue({ ...recipe, ingredients: [{ ...recipe.ingredients[0]!, userWeightGrams: 60 }] });
    renderRecipeDetail({ recipe });
    expect(screen.getByRole("button", { name: "Re-import" })).toBeInTheDocument();
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "8" } });
    fireEvent.click(screen.getByRole("button", { name: "Grams" }));
    fireEvent.click(screen.getByRole("button", { name: "Add weight" }));
    const input = screen.getByRole("spinbutton", { name: "Weight in grams for eggs" });
    fireEvent.change(input, { target: { value: "120" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(updateWeightMock).toHaveBeenCalledWith("recipe-1", "egg-line", 60));
  });

  it("omits unchecked re-import sections from the apply payload", async () => {
    const recipe: RecipePayload = { ...baseRecipe, sourceUrl: "https://example.com/recipe" };
    const preview = { ingredients: [{ name: "New", quantity: 1, unit: null, group: null, notes: null, order: 0, packageSizeLabel: null, parsedWeightGrams: null, userWeightGrams: null, parseRaw: null, parseConfidence: null, carriedUserWeight: false }], instructions: ["New step"], preservedWeights: [], droppedWeights: [], warnings: [], weightSummary: { matched: 0, unmatched: 0, preserved: 0 } };
    previewReimportMock.mockResolvedValue(preview);
    applyReimportMock.mockResolvedValue(recipe);
    renderRecipeDetail({ recipe });
    fireEvent.click(screen.getByRole("button", { name: "Re-import" }));
    await screen.findByText("Re-imported instructions");
    fireEvent.click(screen.getByRole("checkbox", { name: "Instructions" }));
    fireEvent.click(screen.getByRole("button", { name: "Replace Selected" }));
    await waitFor(() => expect(applyReimportMock).toHaveBeenCalledWith("recipe-1", expect.objectContaining({ ingredients: expect.any(Array) })));
    expect(applyReimportMock.mock.calls[0]?.[1]).not.toHaveProperty("instructions");
  });

  it("omits unchecked ingredients from an instructions-only re-import", async () => {
    const recipe: RecipePayload = { ...baseRecipe, sourceUrl: "https://example.com/recipe" };
    const preview = { ingredients: [{ name: "New", quantity: 1, unit: null, group: null, notes: null, order: 0, packageSizeLabel: null, parsedWeightGrams: null, userWeightGrams: null, parseRaw: null, parseConfidence: null, carriedUserWeight: false }], instructions: ["New step"], preservedWeights: [], droppedWeights: [], warnings: [], weightSummary: { matched: 0, unmatched: 0, preserved: 0 } };
    previewReimportMock.mockResolvedValue(preview);
    applyReimportMock.mockResolvedValue(recipe);
    renderRecipeDetail({ recipe });
    fireEvent.click(screen.getByRole("button", { name: "Re-import" }));
    await screen.findByText("Re-imported instructions");
    fireEvent.click(screen.getByRole("checkbox", { name: "Ingredients" }));
    await waitFor(() => expect(screen.getByRole("checkbox", { name: "Ingredients" })).not.toBeChecked());
    expect(screen.getByText("Will replace instructions only.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Replace Selected" }));
    await waitFor(() => expect(applyReimportMock).toHaveBeenCalledWith("recipe-1", expect.objectContaining({ instructions: ["New step"] })));
    expect(applyReimportMock.mock.calls.at(-1)?.[1]).not.toHaveProperty("ingredients");
  });

  it("selects the inline value and restores focus to the remounted trigger on Escape and Cancel", async () => {
    const selectSpy = vi.spyOn(HTMLInputElement.prototype, "select");
    renderRecipeDetail();
    fireEvent.click(screen.getByRole("button", { name: "Grams" }));
    const triggerName = "Edit gram weight for Chicken";
    fireEvent.click(screen.getByRole("button", { name: triggerName }));
    const input = screen.getByRole("spinbutton", { name: "Weight in grams for Chicken" });
    expect(document.activeElement).toBe(input);
    expect(selectSpy).toHaveBeenCalled();
    fireEvent.keyDown(input, { key: "Escape" });
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: triggerName })));

    fireEvent.click(screen.getByRole("button", { name: triggerName }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel weight edit" }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: triggerName })));
    selectSpy.mockRestore();
  });

  it("prevents repeated save and clear requests while a weight update is pending", async () => {
    updateWeightMock.mockReturnValue(new Promise(() => {}));
    const recipe: RecipePayload = { ...baseRecipe, ingredients: [{ ...baseRecipe.ingredients[0]!, userWeightGrams: 200 }] };
    renderRecipeDetail({ recipe });
    fireEvent.click(screen.getByRole("button", { name: "Grams" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit gram weight for Chicken" }));
    fireEvent.change(screen.getByRole("spinbutton", { name: "Weight in grams for Chicken" }), { target: { value: "300" } });
    fireEvent.click(screen.getByRole("button", { name: "Save gram weight for Chicken" }));
    const save = await screen.findByRole("button", { name: "Save gram weight for Chicken" });
    const clear = screen.getByRole("button", { name: "Clear custom weight for Chicken" });
    await waitFor(() => { expect(save).toBeDisabled(); expect(clear).toBeDisabled(); });
    fireEvent.click(save);
    fireEvent.click(clear);
    expect(updateWeightMock).toHaveBeenCalledTimes(1);
  });

  it("associates the locked re-import tooltip with the focusable button", async () => {
    setOfflineState({ tier: "readonly", reachability: "offline", ownership: "other-tab", snapshotReady: true, queueReady: true, pendingCount: 0 });
    const recipe: RecipePayload = { ...baseRecipe, sourceUrl: "https://example.com/recipe" };
    renderRecipeDetail({ recipe });
    const button = screen.getByRole("button", { name: "Re-import" });
    expect(button).toHaveAttribute("aria-disabled", "true");
    const descriptionId = button.getAttribute("aria-describedby");
    expect(descriptionId).toBeTruthy();
    fireEvent.focus(button);
    const message = await screen.findByText("Connect to the server to re-import from source.");
    expect(message).toHaveAttribute("id", descriptionId);
    fireEvent.click(button);
    expect(previewReimportMock).not.toHaveBeenCalled();
  });
});
