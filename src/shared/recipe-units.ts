export const RECIPE_PACKAGE_UNITS = [
  "bag", "package", "can", "stick", "jar", "box", "bottle", "bunch", "carton", "container", "pack", "packet", "pouch", "tube", "bar", "loaf", "head", "stalk", "sprig", "leaf", "sheet", "roll", "envelope", "tin",
] as const;

export const RECIPE_CANONICAL_UNITS = [
  "ml", "l", "tsp", "tbsp", "fl oz", "cup", "pt", "qt", "g", "kg", "oz", "lb",
  "clove", "slice", "piece", "pinch", "dash", "count", ...RECIPE_PACKAGE_UNITS,
] as const;

export type RecipeCanonicalUnit = (typeof RECIPE_CANONICAL_UNITS)[number];

export const RECIPE_MANUAL_ENTRY_UNITS = [
  "g", "ml", "cup", "tbsp", "tsp", "oz", "lb", "count", ...RECIPE_PACKAGE_UNITS,
] as const;

export type RecipeManualEntryUnit = (typeof RECIPE_MANUAL_ENTRY_UNITS)[number];
export type UnitMode = "original" | "grams";
export type WeightResolutionSource = "original" | "user-weight" | "parsed-weight" | "density-estimate" | "unconverted";
export type ConvertedQuantity = {
  quantity: number | null;
  unit: string | null;
  packageSizeLabel: string | null;
  approximate: boolean;
  source: WeightResolutionSource;
  needsWeightPrompt: boolean;
};

export const RECIPE_UNIT_ALIASES: Record<string, RecipeCanonicalUnit> = {
  ml: "ml", milliliter: "ml", milliliters: "ml", millilitre: "ml", millilitres: "ml",
  l: "l", liter: "l", liters: "l", litre: "l", litres: "l",
  tsp: "tsp", teaspoon: "tsp", teaspoons: "tsp", tbsp: "tbsp", tablespoon: "tbsp", tablespoons: "tbsp", t: "tbsp",
  "fl oz": "fl oz", "fluid ounce": "fl oz", "fluid ounces": "fl oz", cup: "cup", cups: "cup",
  pt: "pt", pint: "pt", pints: "pt", qt: "qt", quart: "qt", quarts: "qt",
  g: "g", gram: "g", grams: "g", kg: "kg", kilogram: "kg", kilograms: "kg", oz: "oz", ounce: "oz", ounces: "oz",
  lb: "lb", lbs: "lb", pound: "lb", pounds: "lb",
  clove: "clove", cloves: "clove", slice: "slice", slices: "slice", piece: "piece", pieces: "piece",
  pinch: "pinch", pinches: "pinch", dash: "dash", dashes: "dash", count: "count", counts: "count", item: "count", items: "count", each: "count", ea: "count",
  bag: "bag", bags: "bag", package: "package", packages: "package", pkg: "package", pkgs: "package",
  can: "can", cans: "can", stick: "stick", sticks: "stick", jar: "jar", jars: "jar", box: "box", boxes: "box",
  bottle: "bottle", bottles: "bottle", bunch: "bunch", bunches: "bunch", carton: "carton", cartons: "carton",
  container: "container", containers: "container", pack: "pack", packs: "pack", packet: "packet", packets: "packet",
  pouch: "pouch", pouches: "pouch", tube: "tube", tubes: "tube", bar: "bar", bars: "bar", loaf: "loaf", loaves: "loaf",
  head: "head", heads: "head", stalk: "stalk", stalks: "stalk", sprig: "sprig", sprigs: "sprig", leaf: "leaf", leaves: "leaf",
  sheet: "sheet", sheets: "sheet", roll: "roll", rolls: "roll", envelope: "envelope", envelopes: "envelope", tin: "tin", tins: "tin",
};

export const TO_ML: Record<string, number> = { ml: 1, l: 1000, tsp: 4.92892, tbsp: 14.7868, "fl oz": 29.5735, cup: 236.588, pt: 473.176, qt: 946.353 };
export const TO_G: Record<string, number> = { g: 1, kg: 1000, oz: 28.3495, lb: 453.592 };
export const COUNT_UNITS = new Set(["clove", "slice", "piece", "pinch", "dash", "count"]);
export const PACKAGE_UNITS = new Set<string>(RECIPE_PACKAGE_UNITS);

export const DENSITY_G_PER_CUP: Record<string, number> = {
  flour: 125, "all-purpose flour": 125, "bread flour": 120, "whole wheat flour": 120, sugar: 200,
  "brown sugar": 220, "powdered sugar": 120, "icing sugar": 120, butter: 227, "unsalted butter": 227,
  "salted butter": 227, "olive oil": 216, "vegetable oil": 218, "coconut oil": 218, milk: 244, water: 237,
  "rolled oats": 90, oats: 90, oat: 90, "cocoa powder": 85, "cacao powder": 85, salt: 273, honey: 340,
  "maple syrup": 322, rice: 185, cornstarch: 128, "corn starch": 128, "baking soda": 230, "baking powder": 192,
  "crushed tomatoes": 245, "tomato sauce": 245, "tomato paste": 262, tomato: 245,
  "peanut butter": 270, "smooth peanut butter": 270, "creamy peanut butter": 270,
  "granulated sugar": 200, "white sugar": 200, "light brown sugar": 220, "dark brown sugar": 220,
  "heavy cream": 238, "sour cream": 242, yogurt: 245, "greek yogurt": 245,
};

export function normalizeRecipeUnit(value: string | null | undefined): RecipeCanonicalUnit | null {
  if (value == null) return null;
  const normalized = value.trim().toLowerCase();
  return normalized ? RECIPE_UNIT_ALIASES[normalized] ?? null : null;
}

export function isRecipeCanonicalUnit(value: string | null | undefined): value is RecipeCanonicalUnit {
  return normalizeRecipeUnit(value) !== null;
}

export function isRecipeManualEntryUnit(value: string | null | undefined): value is RecipeManualEntryUnit {
  const normalized = normalizeRecipeUnit(value);
  return normalized !== null && RECIPE_MANUAL_ENTRY_UNITS.includes(normalized as RecipeManualEntryUnit);
}

export function densityForExact(ingredientName: string): number | null {
  const normalized = ingredientName.trim().toLowerCase().replace(/\s+/g, " ");
  return normalized && Object.prototype.hasOwnProperty.call(DENSITY_G_PER_CUP, normalized)
    ? DENSITY_G_PER_CUP[normalized]
    : null;
}

function roundTo(value: number, decimals: number) {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export function fromGrams(grams: number): { quantity: number; unit: "g" | "kg" } {
  if (Math.abs(grams) >= 1000) return { quantity: roundTo(grams / 1000, 2), unit: "kg" };
  if (Math.abs(grams) >= 10) return { quantity: Math.round(grams), unit: "g" };
  return { quantity: roundTo(grams, 1), unit: "g" };
}

export function convertIngredient(
  quantity: number | null,
  unit: string | null,
  ingredientName: string,
  targetMode: UnitMode,
  options?: { userWeightGrams?: number | null; parsedWeightGrams?: number | null; packageSizeLabel?: string | null; scale?: number }
): ConvertedQuantity {
  const normalizedUnit = unit?.trim().toLowerCase() || null;
  const packageSizeLabel = options?.packageSizeLabel ?? null;
  if (targetMode === "original") return { quantity, unit: normalizedUnit, packageSizeLabel, approximate: false, source: "original", needsWeightPrompt: false };
  const scale = options?.scale ?? 1;
  const userWeight = options?.userWeightGrams;
  if (userWeight != null && userWeight > 0) return { ...fromGrams(userWeight * scale), packageSizeLabel: null, approximate: false, source: "user-weight", needsWeightPrompt: false };
  const parsedWeight = options?.parsedWeightGrams;
  if (parsedWeight != null && parsedWeight > 0) return { ...fromGrams(parsedWeight * scale), packageSizeLabel: null, approximate: false, source: "parsed-weight", needsWeightPrompt: false };
  if (quantity != null && normalizedUnit && Object.prototype.hasOwnProperty.call(TO_G, normalizedUnit)) {
    return { ...fromGrams(quantity * TO_G[normalizedUnit]), packageSizeLabel: null, approximate: false, source: "parsed-weight", needsWeightPrompt: false };
  }
  if (quantity != null && normalizedUnit && Object.prototype.hasOwnProperty.call(TO_ML, normalizedUnit)) {
    const density = densityForExact(ingredientName);
    if (density != null) {
      const grams = (quantity * TO_ML[normalizedUnit] / TO_ML.cup) * density;
      return { ...fromGrams(grams), packageSizeLabel: null, approximate: true, source: "density-estimate", needsWeightPrompt: false };
    }
  }
  return { quantity, unit: normalizedUnit, packageSizeLabel, approximate: false, source: "unconverted", needsWeightPrompt: true };
}
