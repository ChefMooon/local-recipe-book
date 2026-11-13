// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { IngestResult } from "@shared/types";

import { ingestRecipe } from "@/lib/api";
import { setOfflineState } from "@/lib/offline/offline-store";

import { IngestModal } from "./IngestModal";

vi.mock("@/lib/api", () => ({
  ingestRecipe: vi.fn(),
}));

const mockedIngestRecipe = vi.mocked(ingestRecipe);

const duplicateResult: Extract<IngestResult, { duplicate: true }> = {
  duplicate: true,
  existing: {
    id: "recipe-1",
    title: "Already Saved Pasta",
    description: "A saved recipe",
    servings: 2,
    prepTime: null,
    cookTime: null,
    difficulty: null,
    instructions: ["Cook pasta"],
    sourceUrl: "https://example.com/pasta",
    sourceLabel: "example.com",
    origin: "imported",
    favourite: false,
    rating: null,
    cookNotes: null,
    lastMadeAt: null,
    tags: [],
    ingredients: [],
  },
};

afterEach(() => {
  cleanup();
  mockedIngestRecipe.mockReset();
  setOfflineState({ tier: "none", reachability: "online", ownership: "unsupported", snapshotReady: true, queueReady: true, pendingCount: 0 });
});

describe("IngestModal", () => {
  it("keeps close available and blocks submit while offline, including form submission", () => {
    setOfflineState({ tier: "readonly", reachability: "offline" });
    const onClose = vi.fn();
    render(<IngestModal onClose={onClose} onDraft={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Recipe URL"), {
      target: { value: "https://example.com/recipe" },
    });

    expect(screen.getByRole("button", { name: "Import" })).toBeDisabled();
    expect(screen.getByText("Close").closest("button")).toBeEnabled();
    fireEvent.submit(document.getElementById("ingest-recipe-form") as HTMLFormElement);
    fireEvent.click(screen.getByText("Close"));

    expect(mockedIngestRecipe).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("shows loading feedback and disables the form while importing", async () => {
    let resolveRequest!: (result: IngestResult) => void;
    mockedIngestRecipe.mockReturnValue(
      new Promise<IngestResult>((resolve) => {
        resolveRequest = resolve;
      })
    );

    render(<IngestModal onClose={vi.fn()} onDraft={vi.fn()} />);

    fireEvent.change(screen.getByLabelText("Recipe URL"), {
      target: { value: "https://example.com/recipe" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Import" }));

    expect(screen.getByRole("status")).toHaveTextContent("Fetching recipe page...");
    expect(screen.getByRole("progressbar")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Importing..." })).toBeDisabled();

    resolveRequest(duplicateResult);
    await waitFor(() => {
      expect(screen.getByText("This recipe is already in your library.")).toBeVisible();
    });
  });

  it("allows closing and aborts a pending import after connectivity drops", async () => {
    let resolveRequest!: (result: IngestResult) => void;
    let requestSignal: AbortSignal | undefined;
    const onClose = vi.fn();
    const onDraft = vi.fn();
    mockedIngestRecipe.mockImplementation((_url, options) => {
      requestSignal = options?.signal;
      return new Promise<IngestResult>((resolve) => { resolveRequest = resolve; });
    });

    render(<IngestModal onClose={onClose} onDraft={onDraft} />);
    fireEvent.change(screen.getByLabelText("Recipe URL"), {
      target: { value: "https://example.com/recipe" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Import" }));

    act(() => setOfflineState({ tier: "readonly", reachability: "offline" }));
    const closeButton = screen.getAllByRole("button", { name: "Close" })[1];
    expect(closeButton).toBeEnabled();
    fireEvent.click(closeButton);
    expect(onClose).toHaveBeenCalledOnce();
    expect(requestSignal?.aborted).toBe(true);

    resolveRequest({
      duplicate: false,
      recipe: {
        title: "Pasta",
        instructions: ["Cook pasta"],
        ingredients: [],
        tags: [],
        linkedSubRecipes: [],
      },
      flaggedIngredients: [],
    });
    await waitFor(() => expect(onDraft).not.toHaveBeenCalled());
  });

  it("keeps duplicate imports visible and allows retry", async () => {
    mockedIngestRecipe.mockResolvedValueOnce(duplicateResult);
    const onClose = vi.fn();
    const onDraft = vi.fn();

    render(<IngestModal onClose={onClose} onDraft={onDraft} />);

    fireEvent.change(screen.getByLabelText("Recipe URL"), {
      target: { value: "https://example.com/pasta" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Import" }));

    await waitFor(() => {
      expect(screen.getByText("Already Saved Pasta")).toBeVisible();
    });
    expect(onDraft).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Try another URL" }));
    expect(screen.queryByText("Already Saved Pasta")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Recipe URL")).toHaveValue("");
  });

  it("offers to view an existing duplicate recipe", async () => {
    mockedIngestRecipe.mockResolvedValueOnce(duplicateResult);
    const onViewRecipe = vi.fn();

    render(
      <IngestModal
        onClose={vi.fn()}
        onDraft={vi.fn()}
        onViewRecipe={onViewRecipe}
      />
    );

    fireEvent.change(screen.getByLabelText("Recipe URL"), {
      target: { value: "https://example.com/pasta" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Import" }));

    await waitFor(() => {
      expect(screen.getByText("Already Saved Pasta")).toBeVisible();
    });
    fireEvent.click(screen.getByRole("button", { name: "View recipe" }));

    expect(onViewRecipe).toHaveBeenCalledWith("recipe-1");
  });
});
