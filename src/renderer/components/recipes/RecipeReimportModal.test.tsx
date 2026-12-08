// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RecipeReimportModal } from "./RecipeReimportModal";

const { previewMock, applyMock } = vi.hoisted(() => ({ previewMock: vi.fn(), applyMock: vi.fn() }));
vi.mock("@/lib/api", async () => ({ ...(await vi.importActual<typeof import("@/lib/api")>("@/lib/api")), previewRecipeReimport: previewMock }));

const recipe = {
  id: "recipe-1", title: "Recipe", sourceUrl: "https://example.com/recipe", sourceLabel: null, origin: "imported" as const,
  servings: 4, description: null, prepTime: null, cookTime: null, difficulty: null, cuisine: null, instructions: ["Saved step"], tags: [],
  favourite: false, rating: null, cookNotes: null, lastMadeAt: null, sourceRecipeId: null, sourceRecipe: null, linkedSubRecipes: [],
  ingredients: [{ id: "old", name: "Old ingredient", quantity: 1, unit: "cup", group: null, notes: null, order: 0, packageSizeLabel: null, parsedWeightGrams: null, userWeightGrams: 20 }],
} as never;
const preview = {
  ingredients: [{ name: "New ingredient", quantity: 2, unit: "bag", packageSizeLabel: "10 oz", parsedWeightGrams: 283.495, userWeightGrams: 25, group: null, notes: null, parseRaw: null, parseConfidence: "high", carriedUserWeight: false, order: 0 }],
  instructions: ["New step"],
  preservedWeights: [{ name: "New ingredient", userWeightGrams: 25, order: 0 }], droppedWeights: [{ name: "Removed line", userWeightGrams: 40, order: 1 }], warnings: ["Parser warning"], weightSummary: { matched: 1, unmatched: 1, preserved: 1 },
};

describe("RecipeReimportModal", () => {
  afterEach(() => { cleanup(); previewMock.mockReset(); applyMock.mockReset(); });

  it("loads a comparison and applies only after explicit confirmation", async () => {
    previewMock.mockResolvedValue(preview);
    render(<RecipeReimportModal recipe={recipe} open writesLocked={false} onClose={vi.fn()} onApply={applyMock} />);
    expect(screen.getByRole("status")).toHaveTextContent("Fetching latest recipe");
    expect(screen.getByText("Choose what to replace with the latest version from example.com.")).toBeInTheDocument();
    expect(await screen.findByText("Re-imported ingredients")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Ingredients" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Instructions" })).toBeChecked();
    expect(screen.getByText("Re-imported instructions")).toBeInTheDocument();
    const reimportedLine = screen.getAllByRole("listitem").find((item) => item.textContent?.includes("New ingredient"));
    expect(reimportedLine?.textContent).toContain("2 bag (10 oz) New ingredient · 283 g parsed");
    expect(screen.getByText("Kept custom weights")).toBeInTheDocument();
    expect(screen.getByText("Custom weights that will be removed")).toBeInTheDocument();
    expect(screen.getByText("Meal plans, ratings, last-made history, and cook notes will stay unchanged.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Replace Selected" }));
    await waitFor(() => expect(applyMock).toHaveBeenCalledWith(preview, { ingredients: true, instructions: true }));
  });

  it("collapses exact matches and offers only an enabled Close action", async () => {
    const onClose = vi.fn();
    previewMock.mockResolvedValue({ ...preview, ingredients: [{ ...preview.ingredients[0], name: "Old ingredient", quantity: 1, unit: "cup", packageSizeLabel: null, parsedWeightGrams: null, userWeightGrams: 20, carriedUserWeight: true }], instructions: ["Saved   step"] });
    render(<RecipeReimportModal recipe={recipe} open writesLocked onClose={onClose} onApply={applyMock} />);
    expect(await screen.findByText("Already matches the source. Nothing to replace.")).toBeInTheDocument();
    expect(screen.getByText("Compared with the latest version from example.com.")).toBeInTheDocument();
    expect(screen.getAllByText("Matches the source.")).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "Replace Selected" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument();
    const ingredientToggle = screen.getByRole("button", { name: "Show comparison for Ingredients" });
    const instructionToggle = screen.getByRole("button", { name: "Show comparison for Instructions" });
    expect(ingredientToggle).toHaveAttribute("aria-expanded", "false");
    expect(ingredientToggle).toHaveAttribute("aria-controls", "ingredients-comparison");
    expect(instructionToggle).toHaveAttribute("aria-expanded", "false");
    expect(instructionToggle).toHaveAttribute("aria-controls", "instructions-comparison");
    expect(document.getElementById("ingredients-comparison")).toBeNull();
    expect(document.getElementById("instructions-comparison")).toBeNull();
    fireEvent.click(ingredientToggle);
    expect(screen.getByRole("button", { name: "Hide comparison for Ingredients" })).toHaveAttribute("aria-expanded", "true");
    expect(document.getElementById("ingredients-comparison")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Hide comparison for Ingredients" }));
    expect(screen.getByRole("button", { name: "Show comparison for Ingredients" })).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(instructionToggle);
    expect(screen.getByRole("button", { name: "Hide comparison for Instructions" })).toHaveAttribute("aria-expanded", "true");
    expect(document.getElementById("instructions-comparison")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Hide comparison for Instructions" }));
    expect(screen.getByRole("button", { name: "Show comparison for Instructions" })).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(applyMock).not.toHaveBeenCalled();
  });

  it("only selects the differing section when the other section matches", async () => {
    previewMock.mockResolvedValue({ ...preview, instructions: ["Saved step"] });
    render(<RecipeReimportModal recipe={recipe} open writesLocked={false} onClose={vi.fn()} onApply={applyMock} />);
    expect(await screen.findByText("Matches the source.")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Ingredients" })).toBeChecked();
    expect(screen.queryByRole("checkbox", { name: "Instructions" })).not.toBeInTheDocument();
    expect(screen.getByText("Choose what to replace with the latest version from example.com.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Show comparison for Ingredients" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Replace Selected" }));
    await waitFor(() => expect(applyMock).toHaveBeenCalledWith(expect.anything(), { ingredients: true, instructions: false }));
  });

  it("shows an up-to-date footer when one section matches and the other is unavailable", async () => {
    const unavailablePreview = { ...preview, instructions: ["Saved step"], ingredients: [] };
    previewMock.mockResolvedValue(unavailablePreview);
    render(<RecipeReimportModal recipe={recipe} open writesLocked={false} onClose={vi.fn()} onApply={applyMock} />);
    expect(await screen.findByText("No ingredients were found on the source page. Your saved ingredients will stay.")).toBeInTheDocument();
    expect(screen.getByText("Already matches the source. Nothing to replace.")).toBeInTheDocument();
    expect(screen.getByText("Compared with the latest version from example.com.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Show comparison for Ingredients" })).not.toBeInTheDocument();
    expect(screen.getByText("Current ingredients")).toBeInTheDocument();
  });

  it.each([
    ["ingredients", { ingredients: true, instructions: false }],
    ["instructions", { ingredients: false, instructions: true }],
  ] as const)("applies only the selected %s section", async (selected, expected) => {
    previewMock.mockResolvedValue(preview);
    render(<RecipeReimportModal recipe={recipe} open writesLocked={false} onClose={vi.fn()} onApply={applyMock} />);
    await screen.findByText("Current ingredients");
    fireEvent.click(screen.getByRole("checkbox", { name: selected === "ingredients" ? "Instructions" : "Ingredients" }));
    expect(screen.getByText(selected === "ingredients" ? "Will replace ingredients only." : "Will replace instructions only.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Replace Selected" }));
    await waitFor(() => expect(applyMock).toHaveBeenCalledWith(preview, expected));
  });

  it("blocks apply when neither section is selected", async () => {
    previewMock.mockResolvedValue(preview);
    render(<RecipeReimportModal recipe={recipe} open writesLocked={false} onClose={vi.fn()} onApply={applyMock} />);
    await screen.findByText("Current ingredients");
    fireEvent.click(screen.getByRole("checkbox", { name: "Ingredients" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Instructions" }));
    expect(screen.getByText("Select at least one section to replace.")).toBeInTheDocument();
    const button = screen.getByRole("button", { name: "Replace Selected" });
    expect(button).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(button);
    expect(applyMock).not.toHaveBeenCalled();
  });

  it.each([
    ["ingredients", { ...preview, ingredients: [] }, "Ingredients", "ingredients-availability", "No ingredients were found on the source page. Your saved ingredients will stay.", { ingredients: false, instructions: true }],
    ["instructions", { ...preview, instructions: [] }, "Instructions", "instructions-availability", "No steps were found on the source page. Your saved steps will stay.", { ingredients: true, instructions: false }],
  ] as const)("keeps saved %s and exposes its unavailable reason", async (_name, missingPreview, label, messageId, message, expected) => {
    previewMock.mockResolvedValue(missingPreview);
    render(<RecipeReimportModal recipe={recipe} open writesLocked={false} onClose={vi.fn()} onApply={applyMock} />);
    await screen.findByText(message);
    const checkbox = screen.getByRole("checkbox", { name: label });
    expect(checkbox).not.toBeChecked();
    expect(checkbox).not.toBeDisabled();
    expect(checkbox).toHaveAttribute("aria-disabled", "true");
    const reasonId = checkbox.getAttribute("aria-describedby");
    expect(reasonId).toBe(messageId);
    expect(document.getElementById(reasonId!)).toHaveTextContent(message);
    expect(screen.getAllByRole("listitem").some((item) => item.textContent?.includes(label === "Ingredients" ? "Old ingredient" : "Saved step"))).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Replace Selected" }));
    await waitFor(() => expect(applyMock).toHaveBeenCalledWith(missingPreview, expected));
  });

  it("hides weight changes when ingredients are unchecked but keeps parser warnings", async () => {
    previewMock.mockResolvedValue(preview);
    render(<RecipeReimportModal recipe={recipe} open writesLocked={false} onClose={vi.fn()} onApply={applyMock} />);
    await screen.findByText("Kept custom weights");
    fireEvent.click(screen.getByRole("checkbox", { name: "Ingredients" }));
    expect(screen.queryByText("Kept custom weights")).not.toBeInTheDocument();
    expect(screen.queryByText("Custom weights that will be removed")).not.toBeInTheDocument();
    expect(screen.getByText("Parser warning")).toBeInTheDocument();
  });

  it("keeps parser warnings visible while matching comparisons are collapsed", async () => {
    previewMock.mockResolvedValue({ ...preview, ingredients: [{ ...preview.ingredients[0], name: "Old ingredient", quantity: 1, unit: "cup", packageSizeLabel: null, parsedWeightGrams: null, userWeightGrams: 20, carriedUserWeight: true }] });
    render(<RecipeReimportModal recipe={recipe} open writesLocked={false} onClose={vi.fn()} onApply={applyMock} />);
    expect(await screen.findByText("Matches the source.")).toBeInTheDocument();
    expect(screen.queryByText("Current ingredients")).not.toBeInTheDocument();
    expect(screen.getByText("Parser warning")).toBeInTheDocument();
  });

  it("keeps the dialog open throughout an apply even if writes become locked", async () => {
    previewMock.mockResolvedValue(preview);
    const onClose = vi.fn();
    const view = render(<RecipeReimportModal recipe={recipe} open writesLocked={false} isApplying onClose={onClose} onApply={applyMock} />);
    const cancel = await screen.findByRole("button", { name: "Cancel" });
    expect(cancel).toBeDisabled();
    view.rerender(<RecipeReimportModal recipe={recipe} open writesLocked isApplying onClose={onClose} onApply={applyMock} />);
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Close dialog" })).toBeDisabled();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).not.toHaveBeenCalled();
  });

  it("blocks applying when writes are locked", async () => {
    previewMock.mockResolvedValue(preview);
    render(<RecipeReimportModal recipe={recipe} open writesLocked onClose={vi.fn()} onApply={applyMock} />);
    await screen.findByText("Connect to the server to replace content.");
    const button = screen.getByRole("button", { name: "Replace Selected" });
    expect(button).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(button);
    expect(applyMock).not.toHaveBeenCalled();
  });

  it("keeps selection after apply failure and clears the error on reopen", async () => {
    previewMock.mockResolvedValue(preview);
    applyMock.mockRejectedValueOnce(new Error("write failed")).mockResolvedValueOnce(undefined);
    const view = render(<RecipeReimportModal recipe={recipe} open writesLocked={false} onClose={vi.fn()} onApply={applyMock} />);
    await screen.findByText("Current ingredients");
    fireEvent.click(screen.getByRole("checkbox", { name: "Ingredients" }));
    fireEvent.click(screen.getByRole("button", { name: "Replace Selected" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not replace the selected content. write failed");
    expect(screen.getByRole("checkbox", { name: "Ingredients" })).not.toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Replace Selected" }));
    await waitFor(() => expect(applyMock).toHaveBeenLastCalledWith(preview, { ingredients: false, instructions: true }));
    expect(await screen.findByText("Will replace instructions only.")).toBeInTheDocument();
    view.rerender(<RecipeReimportModal recipe={recipe} open={false} writesLocked={false} onClose={vi.fn()} onApply={applyMock} />);
    view.rerender(<RecipeReimportModal recipe={recipe} open writesLocked={false} onClose={vi.fn()} onApply={applyMock} />);
    await screen.findByText("Current ingredients");
    expect(screen.getByRole("checkbox", { name: "Ingredients" })).toBeChecked();
    await waitFor(() => expect(screen.queryByText("Could not replace the selected content. write failed")).not.toBeInTheDocument());
  });

  it("surfaces a fetch error and retries", async () => {
    previewMock.mockRejectedValueOnce(new Error("network unavailable")).mockResolvedValueOnce(preview);
    render(<RecipeReimportModal recipe={recipe} open writesLocked={false} onClose={vi.fn()} onApply={applyMock} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not fetch the latest recipe. network unavailable");
    expect(screen.getByText("Choose what to replace with the latest version from example.com.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try Again" }));
    expect(await screen.findByText("Current ingredients")).toBeInTheDocument();
    expect(previewMock).toHaveBeenCalledTimes(2);
  });

  it("aborts a pending preview and ignores its late result after reopening", async () => {
    let receivedSignal: AbortSignal | undefined;
    let resolveFirst!: (value: typeof preview) => void;
    let resolveSecond!: (value: typeof preview) => void;
    previewMock.mockImplementationOnce((_id: string, options: { signal: AbortSignal }) => {
      receivedSignal = options.signal;
      return new Promise((resolve) => { resolveFirst = resolve; });
    }).mockImplementationOnce(() => new Promise((resolve) => { resolveSecond = resolve; }));
    const onClose = vi.fn();
    const view = render(<RecipeReimportModal recipe={recipe} open writesLocked={false} onClose={onClose} onApply={applyMock} />);
    await waitFor(() => expect(receivedSignal).toBeDefined());
    view.rerender(<RecipeReimportModal recipe={recipe} open={false} writesLocked={false} onClose={onClose} onApply={applyMock} />);
    expect(receivedSignal?.aborted).toBe(true);
    view.rerender(<RecipeReimportModal recipe={recipe} open writesLocked={false} onClose={onClose} onApply={applyMock} />);
    await waitFor(() => expect(previewMock).toHaveBeenCalledTimes(2));
    await act(async () => { resolveFirst(preview); });
    expect(screen.queryByText("Current ingredients")).not.toBeInTheDocument();
    await act(async () => { resolveSecond(preview); });
    expect(await screen.findByText("Current ingredients")).toBeInTheDocument();
  });

  it("shows nothing to replace when both source sections are unavailable, even while writes are locked", async () => {
    previewMock.mockResolvedValue({ ...preview, ingredients: [], instructions: [] });
    render(<RecipeReimportModal recipe={recipe} open writesLocked onClose={vi.fn()} onApply={applyMock} />);
    expect(await screen.findByText("No ingredients were found on the source page. Your saved ingredients will stay.")).toBeInTheDocument();
    expect(screen.getByText("No steps were found on the source page. Your saved steps will stay.")).toBeInTheDocument();
    expect(screen.getByText("Choose what to replace with the latest version from example.com.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Show comparison for Ingredients" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Show comparison for Instructions" })).not.toBeInTheDocument();
    expect(screen.getByText("Current ingredients")).toBeInTheDocument();
    expect(screen.getByText("Current instructions")).toBeInTheDocument();
    expect(screen.getByText("Nothing to replace. Your saved recipe has not been changed.")).toBeInTheDocument();
    const button = screen.getByRole("button", { name: "Replace Selected" });
    expect(button).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(button);
    expect(applyMock).not.toHaveBeenCalled();
  });

  it("blocks the footer Cancel while applying", async () => {
    previewMock.mockResolvedValue(preview);
    const onClose = vi.fn();
    const view = render(<RecipeReimportModal recipe={recipe} open writesLocked={false} isApplying onClose={onClose} onApply={applyMock} />);
    const cancel = await screen.findByRole("button", { name: "Cancel" });
    expect(cancel).toBeDisabled();
    fireEvent.click(cancel);
    expect(onClose).not.toHaveBeenCalled();
    view.rerender(<RecipeReimportModal recipe={recipe} open writesLocked isApplying onClose={onClose} onApply={applyMock} />);
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Close dialog" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).not.toHaveBeenCalled();
  });
});
