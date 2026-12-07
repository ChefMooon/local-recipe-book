import {
  RECIPE_MANUAL_ENTRY_UNITS,
  RECIPE_CANONICAL_UNITS,
  type RecipeCanonicalUnit,
  normalizeRecipeUnit,
} from "@shared/recipe-units";

const UNIT_LABELS: Record<string, string> = {
  g: "Grams (g)",
  ml: "Milliliters (ml)",
  cup: "Cups",
  tbsp: "Tablespoons (tbsp)",
  tsp: "Teaspoons (tsp)",
  oz: "Ounces (oz)",
  lb: "Pounds (lb)",
  count: "Count (items)",
  bag: "Bag", package: "Package", can: "Can", stick: "Stick", jar: "Jar", box: "Box",
  bottle: "Bottle", bunch: "Bunch", carton: "Carton", container: "Container", pack: "Pack",
  packet: "Packet", pouch: "Pouch", tube: "Tube", bar: "Bar", loaf: "Loaf", head: "Head",
  stalk: "Stalk", sprig: "Sprig", leaf: "Leaf", sheet: "Sheet", roll: "Roll", envelope: "Envelope", tin: "Tin",
};

export const RECIPE_INGREDIENT_UNITS = RECIPE_MANUAL_ENTRY_UNITS.map((value) => ({
  value,
  label: UNIT_LABELS[value],
}));

export type RecipeIngredientUnit = RecipeCanonicalUnit;

export function isRecipeIngredientUnit(value: string | null | undefined): value is RecipeIngredientUnit {
  return normalizeRecipeUnit(value) !== null && RECIPE_CANONICAL_UNITS.includes(normalizeRecipeUnit(value)!);
}
