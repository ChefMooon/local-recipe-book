// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { TooltipProvider } from "@/components/ui/tooltip";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { RecipePayload } from "@/lib/api";
import { setOfflineState } from "@/lib/offline/offline-store";
import RecipesPage from "./recipes";

const api = vi.hoisted(() => ({
  listRecipes: vi.fn(), createRecipe: vi.fn(), updateRecipe: vi.fn(),
  deleteRecipe: vi.fn(), importRecipes: vi.fn(), exportRecipes: vi.fn(),
}));

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, ...api };
});
vi.mock("@/lib/use-server-config", () => ({ useServerConfig: () => ({ url: "http://example.test", token: "test" }) }));
vi.mock("@/lib/config", () => ({ isServerConfigReady: () => true }));
vi.mock("@/components/providers/toast-provider", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/components/ui/PageHeader", () => ({ PageHeader: ({ actions }: { actions: React.ReactNode }) => <>{actions}</> }));
vi.mock("@/components/recipes/AddRecipeModal", () => ({
  AddRecipeModal: ({
    open,
    isSaving,
    onClose,
    onSave,
  }: {
    open: boolean;
    isSaving: boolean;
    onClose: () => void;
    onSave: (input: never) => Promise<void>;
  }) => open ? (
    <div role="dialog" aria-label="Recipe editor">
      <button onClick={() => void onSave({ title: "Pending recipe" } as never)} type="button">Start save</button>
      <button onClick={onClose} type="button">Close editor</button>
      <span>{isSaving ? "Saving" : "Idle"}</span>
    </div>
  ) : null,
}));

const recipe: RecipePayload = {
  id: "recipe-1", title: "Cached stew", description: "A warm cached recipe", servings: 2,
  prepTime: null, cookTime: null, difficulty: null, cuisine: null, instructions: ["Cook"],
  sourceUrl: null, sourceLabel: null, origin: "manual", favourite: false, rating: null,
  cookNotes: null, lastMadeAt: null, sourceRecipeId: null, sourceRecipe: null,
  ingredients: [], tags: [], linkedSubRecipes: [],
};

function renderOffline(allRecipes?: RecipePayload[]) {
  setOfflineState({ tier: "readonly", reachability: "offline", ownership: "other-tab", snapshotReady: true, queueReady: true, pendingCount: 0 });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  if (allRecipes) client.setQueryData(["recipes", "all"], allRecipes);
  return render(<QueryClientProvider client={client}><MemoryRouter><TooltipProvider><RecipesPage /></TooltipProvider></MemoryRouter></QueryClientProvider>);
}

afterEach(() => {
  cleanup();
  setOfflineState({ tier: "none", reachability: "online", ownership: "unsupported", snapshotReady: true, queueReady: true, pendingCount: 0 });
  Object.values(api).forEach((mock) => mock.mockReset());
  vi.restoreAllMocks();
});

describe("RecipesPage offline snapshot behavior", () => {
  it("allows closing a pending recipe editor after going offline, while blocking online close", async () => {
    let finishSave!: (recipe: RecipePayload) => void;
    api.createRecipe.mockImplementation(() => new Promise((resolve) => {
      finishSave = resolve;
    }));
    api.listRecipes.mockRejectedValue(new Error("offline"));
    renderOffline([recipe]);

    setOfflineState({ tier: "none", reachability: "online", ownership: "unsupported", snapshotReady: true, queueReady: true, pendingCount: 0 });
    fireEvent.click(await screen.findByRole("button", { name: "Add Recipe" }));
    fireEvent.click(await screen.findByRole("button", { name: "Start save" }));
    expect(await screen.findByText("Saving")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Close editor" }));
    expect(screen.getByRole("dialog", { name: "Recipe editor" })).toBeInTheDocument();

    act(() => setOfflineState({ tier: "readonly", reachability: "offline", ownership: "other-tab", snapshotReady: true, queueReady: true, pendingCount: 0 }));
    fireEvent.click(screen.getByRole("button", { name: "Close editor" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Recipe editor" })).not.toBeInTheDocument());
    expect(api.createRecipe).toHaveBeenCalledTimes(1);
    finishSave(recipe);
  });

  it("uses cached unfiltered recipes when the filtered snapshot is missing and locks writes", async () => {
    api.listRecipes.mockRejectedValue(new Error("offline"));
    renderOffline([recipe]);

    expect(await screen.findByText("Cached stew")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Showing all recipes. Filters need a connection.");
    expect(screen.getByRole("button", { name: "Import from URL" })).toBeDisabled();
    expect(screen.getByText("Import JSON").closest("label")).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByLabelText("Import JSON")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Add Recipe" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Export" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Add Cached stew to favourites" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Edit Cached stew" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Delete Cached stew" })).toBeDisabled();
    expect(screen.queryByText(/could not be loaded|rate limited/i)).not.toBeInTheDocument();
    expect(api.createRecipe).not.toHaveBeenCalled();
    expect(api.updateRecipe).not.toHaveBeenCalled();
    expect(api.deleteRecipe).not.toHaveBeenCalled();
    expect(api.importRecipes).not.toHaveBeenCalled();
    expect(api.exportRecipes).not.toHaveBeenCalled();
  });

  it("shows the connection state instead of loading or request errors without cached data", async () => {
    api.listRecipes.mockRejectedValue(new Error("offline"));
    renderOffline();

    expect(await screen.findByRole("heading", { name: "Not available offline yet" })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText(/could not be loaded|rate limited/i)).not.toBeInTheDocument());
    expect(screen.queryByText("Loading recipes...")).not.toBeInTheDocument();
  });
});
