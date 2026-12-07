// @vitest-environment jsdom

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/components/providers/toast-provider";
import { ApiError } from "@/lib/api";
import type { RecipeConflict } from "@shared/types";
import type { CreateRecipeInput } from "@shared/types";

import { AddRecipeModal } from "./AddRecipeModal";

const originalCrypto = globalThis.crypto;

describe("AddRecipeModal", () => {
  afterEach(() => {
    cleanup();
    Object.defineProperty(globalThis, "crypto", {
      configurable: true,
      value: originalCrypto,
    });
  });

  it("renders even when crypto.randomUUID is unavailable", () => {
    Object.defineProperty(globalThis, "crypto", {
      configurable: true,
      value: {
        getRandomValues: vi.fn((array: Uint8Array) => {
          array.fill(7);
          return array;
        }),
      },
    });

    expect(() => {
      render(
        <ToastProvider>
          <AddRecipeModal
            onClose={() => {}}
            onSave={async () => {}}
            open={false}
          />
        </ToastProvider>
      );
    }).not.toThrow();
  });

  it("keeps cancel available and blocks save while offline", () => {
    const onClose = vi.fn();
    const onSave = vi.fn();
    render(
      <ToastProvider>
        <AddRecipeModal onClose={onClose} onSave={onSave} open writesLocked />
      </ToastProvider>
    );

    expect(screen.getByRole("button", { name: "Save Recipe" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("allows closing a pending save after connectivity drops", async () => {
    let resolveSave!: () => void;
    const onClose = vi.fn();
    const onSave = vi.fn(() => new Promise<void>((resolve) => { resolveSave = resolve; }));
    const { rerender } = render(
      <ToastProvider>
        <AddRecipeModal onClose={onClose} onSave={onSave} open isSaving={false} writesLocked={false} />
      </ToastProvider>
    );

    fireEvent.change(screen.getByPlaceholderText("Weeknight Lemon Pasta"), { target: { value: "Pasta" } });
    fireEvent.click(screen.getByRole("button", { name: "Add Step" }));
    fireEvent.change(screen.getByPlaceholderText("Describe this step"), { target: { value: "Cook pasta" } });
    fireEvent.change(screen.getByPlaceholderText("Ingredient name"), { target: { value: "Pasta" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Recipe" }));
    expect(onSave).toHaveBeenCalledOnce();

    rerender(
      <ToastProvider>
        <AddRecipeModal onClose={onClose} onSave={onSave} open isSaving writesLocked />
      </ToastProvider>
    );

    expect(screen.getByRole("button", { name: "Cancel" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(onSave).toHaveBeenCalledOnce();
    resolveSave();
  });

  it("surfaces duplicate-name conflicts through onConflict", async () => {
    const conflict: RecipeConflict = {
      error: 'A recipe named "Pasta" already exists.',
      code: "RECIPE_DUPLICATE_TITLE",
      reason: "duplicate_title",
      existing: {
        id: "recipe-1",
        title: "Pasta",
        description: null,
        servings: 2,
        prepTime: null,
        cookTime: null,
        difficulty: null,
        cuisine: null,
        instructions: ["Boil water"],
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
            name: "Pasta",
            quantity: null,
            unit: null,
            group: null,
            notes: null,
            order: 0,
          },
        ],
      },
    };

    const onConflict = vi.fn();
    const onSave = vi
      .fn()
      .mockRejectedValue(
        new ApiError<RecipeConflict>(
          conflict.error,
          409,
          conflict.code,
          conflict
        )
      );

    render(
      <ToastProvider>
        <AddRecipeModal
          onClose={() => {}}
          onConflict={onConflict}
          onSave={onSave}
          open
        />
      </ToastProvider>
    );

    fireEvent.change(screen.getByPlaceholderText("Weeknight Lemon Pasta"), {
      target: { value: "Pasta" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add Step" }));
    fireEvent.change(screen.getByPlaceholderText("Describe this step"), {
      target: { value: "Boil water" },
    });
    fireEvent.change(screen.getByPlaceholderText("Ingredient name"), {
      target: { value: "Pasta" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Save Recipe" }));

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(1);
      expect(onConflict).toHaveBeenCalledTimes(1);
    });

    expect(onConflict).toHaveBeenCalledWith(conflict);
  });

  it("focuses the recipe title input when focusTitleRequestKey changes", async () => {
    const { rerender } = render(
      <ToastProvider>
        <AddRecipeModal
          focusTitleRequestKey={0}
          onClose={() => {}}
          onSave={async () => {}}
          open
        />
      </ToastProvider>
    );

    const closeButton = screen.getAllByRole("button", { name: "Close" })[0];
    closeButton.focus();
    expect(document.activeElement).toBe(closeButton);

    rerender(
      <ToastProvider>
        <AddRecipeModal
          focusTitleRequestKey={1}
          onClose={() => {}}
          onSave={async () => {}}
          open
        />
      </ToastProvider>
    );

    await waitFor(() => {
      expect(
        screen.getByPlaceholderText("Weeknight Lemon Pasta")
      ).toHaveFocus();
    });
  });

  it("keeps edited fields focused when draft context updates its parent", () => {
    function RecipeEditorHost() {
      const [, setDraftContext] = useState<unknown>(null);

      return (
        <ToastProvider>
          <AddRecipeModal
            onClose={() => {}}
            onDraftContextChange={setDraftContext}
            onSave={async () => {}}
            open
          />
        </ToastProvider>
      );
    }

    render(<RecipeEditorHost />);

    const titleInput = screen.getByPlaceholderText("Weeknight Lemon Pasta");
    titleInput.focus();
    fireEvent.change(titleInput, { target: { value: "Updated Recipe" } });

    expect(titleInput).toHaveValue("Updated Recipe");
    expect(titleInput).toHaveFocus();
  });

  it("names instruction reorder controls and preserves disabled boundaries", () => {
    render(
      <ToastProvider>
        <AddRecipeModal onClose={() => {}} onSave={async () => {}} open />
      </ToastProvider>
    );

    fireEvent.click(screen.getByRole("button", { name: "Add Step" }));

    const moveUp = screen.getByRole("button", {
      hidden: true,
      name: "Move step 1 up",
    });
    const moveDown = screen.getByRole("button", {
      hidden: true,
      name: "Move step 1 down",
    });

    expect(moveUp).toBeDisabled();
    expect(moveDown).toBeDisabled();
    expect(moveUp.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    expect(moveDown.querySelector("svg")).toHaveAttribute(
      "aria-hidden",
      "true"
    );
  });

  it("preserves package and unitless ingredients and saves an edited gram weight", async () => {
    const onSave = vi.fn(async (_input: CreateRecipeInput) => {});
    const initialRecipe = {
      title: "Squares",
      servings: 4,
      instructions: ["Mix"],
      ingredients: [
        { id: "bag", name: "Chips", quantity: 1, unit: "bag", packageSizeLabel: "10 oz", parsedWeightGrams: 283.5, userWeightGrams: null, group: null, notes: null, order: 0 },
        { id: "eggs", name: "Eggs", quantity: 2, unit: null, packageSizeLabel: null, parsedWeightGrams: null, userWeightGrams: null, group: null, notes: null, order: 1 },
        { id: "water", name: "Water", quantity: 1, unit: "cups", packageSizeLabel: null, parsedWeightGrams: null, userWeightGrams: null, group: null, notes: null, order: 2 },
      ],
    } as never;
    render(<ToastProvider><AddRecipeModal initialRecipe={initialRecipe} onClose={() => {}} onSave={onSave} open /></ToastProvider>);

    await waitFor(() => expect(screen.getAllByRole("combobox", { name: "Unit" })).toHaveLength(3));
    const unitSelects = screen.getAllByRole("combobox", { name: "Unit" });
    expect(unitSelects[0]).toHaveValue("bag");
    expect(unitSelects[1]).toHaveValue("");
    expect(unitSelects[2]).toHaveValue("cup");
    const weights = screen.getAllByRole("spinbutton", { name: "Weight in grams" });
    expect(weights[0]).toHaveValue(283.5);
    expect(weights[1]).toHaveValue(null);
    fireEvent.change(weights[0]!, { target: { value: "100001" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    expect(await screen.findByText("Weight must be greater than 0 g and no more than 100000 g.")).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.change(weights[0]!, { target: { value: "300" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
    const saved = onSave.mock.calls[0]![0];
    expect(saved.ingredients![0]).toMatchObject({ unit: "bag", packageSizeLabel: "10 oz", parsedWeightGrams: 283.5, userWeightGrams: 300 });
    expect(saved.ingredients![1]).toMatchObject({ unit: null, userWeightGrams: null });
  });
});
