// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import RecipeDetailPage from "./detail";
import { setOfflineState } from "@/lib/offline/offline-store";

const { deleteRecipeMock, fetchJsonMock } = vi.hoisted(() => ({
  deleteRecipeMock: vi.fn(),
  fetchJsonMock: vi.fn(),
}));

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    deleteRecipe: deleteRecipeMock,
    fetchJson: fetchJsonMock,
  };
});

vi.mock("@/components/recipes/RecipeDetail", () => ({
  RecipeDetail: ({
    isDeleting,
    onDeleteRequest,
    defaultUnitMode,
  }: {
    isDeleting?: boolean;
    onDeleteRequest?: () => void;
    defaultUnitMode?: string;
  }) => (
    <div>
      <span data-testid="default-unit-mode">{defaultUnitMode}</span>
      <button onClick={onDeleteRequest} type="button">
        Open Delete
      </button>
      <span>{isDeleting ? "Deleting" : "Idle"}</span>
    </div>
  ),
}));

function renderRecipeDetailPage(preferences: { defaultUnitMode?: string } = {}) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        staleTime: Infinity,
      },
      mutations: {
        retry: false,
      },
    },
  });
  queryClient.setQueryData(["preferences"], preferences);

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/recipes/recipe-1"]}>
        <Routes>
          <Route element={<RecipeDetailPage />} path="/recipes/:recipeId" />
          <Route element={<div>Recipes Index</div>} path="/recipes" />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe("RecipeDetailPage", () => {
  afterEach(() => {
    cleanup();
    fetchJsonMock.mockReset();
    deleteRecipeMock.mockReset();
    vi.restoreAllMocks();
    setOfflineState({ tier: "none", reachability: "online", ownership: "unsupported", snapshotReady: true, queueReady: true, pendingCount: 0 });
  });

  it("uses the custom delete dialog from the detail view", async () => {
    const confirmSpy = vi.spyOn(window, "confirm");

    fetchJsonMock.mockImplementation(async (url: string) => {
      if (url === "/api/recipes/recipe-1") {
        return {
          data: {
            id: "recipe-1",
            title: "Roast Chicken",
            description: null,
            servings: 4,
            ingredients: [],
            instructions: [],
            tags: [],
            origin: "manual",
            favourite: false,
            prepTime: null,
            cookTime: null,
            difficulty: null,
            cuisine: null,
            rating: null,
            cookNotes: null,
            sourceLabel: null,
            lastMadeAt: null,
            createdAt: "2026-04-20T00:00:00.000Z",
            updatedAt: "2026-04-28T00:00:00.000Z",
          },
        };
      }

      if (url === "/api/preferences") {
        return {
          data: {},
        };
      }

      if (url === "/api/recipes/recipe-1/iterations") {
        return {
          data: [],
        };
      }

      if (url === "/api/recipes/recipe-1/made-history") {
        return {
          data: {
            recipeId: "recipe-1",
            madeCount: 0,
            lastMadeAt: null,
            entries: [],
          },
        };
      }

      throw new Error(`Unhandled URL: ${url}`);
    });
    deleteRecipeMock.mockResolvedValue(undefined);

    renderRecipeDetailPage({ defaultUnitMode: "cup" });

    expect(await screen.findByTestId("default-unit-mode")).toHaveTextContent("original");
    cleanup();
    renderRecipeDetailPage({ defaultUnitMode: "grams" });
    expect(await screen.findByTestId("default-unit-mode")).toHaveTextContent("grams");

    fireEvent.click(await screen.findByRole("button", { name: "Open Delete" }));

    expect(confirmSpy).not.toHaveBeenCalled();
    expect(await screen.findByText("Delete recipe?")).toBeTruthy();
    expect(screen.getByText("This will permanently delete Roast Chicken.")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Delete" }));

    await waitFor(() => {
      expect(deleteRecipeMock).toHaveBeenCalled();
    });
    expect(deleteRecipeMock.mock.calls[0]?.[0]).toBe("recipe-1");
    expect(await screen.findByText("Recipes Index")).toBeTruthy();
  });

  it("shows the no-snapshot connection state for a missing offline detail", async () => {
    setOfflineState({ tier: "readonly", reachability: "offline", ownership: "other-tab", snapshotReady: true, queueReady: true, pendingCount: 0 });
    fetchJsonMock.mockRejectedValue(new Error("offline"));
    renderRecipeDetailPage();

    expect(await screen.findByRole("heading", { name: "Not available offline yet" })).toBeInTheDocument();
    expect(screen.queryByText("Recipe not found")).not.toBeInTheDocument();
  });
});
