import type { ReimportPreviewPayload } from "@shared/schemas/recipe-schemas";
import type { RecipeIngredientPayload, RecipePayload } from "@shared/types";
import { formatFraction } from "./fractions";
import { fromGrams } from "./recipe-units";

type IngredientText = Pick<RecipeIngredientPayload, "quantity" | "unit" | "packageSizeLabel" | "name">;

export function formatIngredientText(item: IngredientText): string {
  const quantity = item.quantity == null ? "" : formatFraction(item.quantity);
  const packageSize = item.packageSizeLabel ? `(${item.packageSizeLabel})` : "";
  return [quantity, item.unit, packageSize, item.name].filter(Boolean).join(" ");
}

export function formatIngredientWeight(grams: number): string {
  const formatted = fromGrams(grams);
  return `${formatted.quantity} ${formatted.unit}`;
}

export function normalizeComparisonText(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

function visibleWeight(grams: number | null): string | null {
  return grams == null ? null : normalizeComparisonText(formatIngredientWeight(grams));
}

export function ingredientsMatchSource(saved: RecipePayload["ingredients"], preview: ReimportPreviewPayload["ingredients"]): boolean {
  if (preview.length === 0 || saved.length !== preview.length) return false;
  return saved.every((item, index) => {
    const next = preview[index];
    const savedText = normalizeComparisonText(formatIngredientText(item));
    const previewText = normalizeComparisonText(formatIngredientText(next));
    const savedWeight = visibleWeight(item.userWeightGrams ?? item.parsedWeightGrams);
    const previewWeight = visibleWeight(next.carriedUserWeight && next.userWeightGrams != null ? next.userWeightGrams : next.parsedWeightGrams);
    return savedText === previewText && savedWeight === previewWeight;
  });
}

export function instructionsMatchSource(saved: string[], preview: ReimportPreviewPayload["instructions"]): boolean {
  if (preview.length === 0 || saved.length !== preview.length) return false;
  return saved.every((step, index) => normalizeComparisonText(step) === normalizeComparisonText(preview[index]));
}
