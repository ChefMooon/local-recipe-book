import type { RecipeIngredientPayload } from "@shared/types";
import { parseCompoundMeasure } from "@shared/ingredient-measure";
import { normalizeRecipeUnit } from "@shared/recipe-units";
import { formatFraction, parseFraction } from "./fractions";

export function getCompoundAmountLabel(
  ingredient: Pick<RecipeIngredientPayload, "quantity" | "unit" | "parseRaw">
): string | null {
  if (ingredient.quantity == null || !ingredient.parseRaw?.trim()) return null;

  const parsed = parseCompoundMeasure(ingredient.parseRaw);
  if (!parsed) return null;

  const storedUnit = normalizeRecipeUnit(ingredient.unit);
  if (!storedUnit || storedUnit !== parsed.first.unit) return null;

  const roundedTotal = Math.round(parsed.total * 1000) / 1000;
  const formattedTotal = parseFraction(formatFraction(parsed.total));
  const matchesRoundedTotal = Math.abs(ingredient.quantity - roundedTotal) <= 0.001;
  const matchesFormattedTotal = formattedTotal != null && Math.abs(ingredient.quantity - formattedTotal) <= 0.001;
  if (!matchesRoundedTotal && !matchesFormattedTotal) return null;

  return `${formatFraction(parsed.first.quantity)} ${parsed.first.unit} + ${formatFraction(parsed.second.quantity)} ${parsed.second.unit}`;
}
