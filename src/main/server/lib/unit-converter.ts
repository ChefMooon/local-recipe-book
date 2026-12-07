import {
  COUNT_UNITS,
  PACKAGE_UNITS,
  TO_G,
  TO_ML,
} from "@shared/recipe-units";

export {
  convertIngredient,
  fromGrams,
  TO_ML,
  TO_G,
  DENSITY_G_PER_CUP,
  densityForExact,
} from "@shared/recipe-units";
export type { UnitMode, ConvertedQuantity, WeightResolutionSource } from "@shared/recipe-units";

export type UnitCategory = "volume" | "weight" | "count" | "package";

function roundTo(value: number, decimals = 2) {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function normalizeUnit(unit: string | null) {
  return unit ? unit.trim().toLowerCase() : null;
}

export function getUnitCategory(unit: string | null): UnitCategory {
  const normalized = normalizeUnit(unit);
  if (!normalized) return "count";
  if (normalized in TO_ML) return "volume";
  if (normalized in TO_G) return "weight";
  if (PACKAGE_UNITS.has(normalized)) return "package";
  return "count";
}

export function fromMl(ml: number): { quantity: number; unit: string } {
  const abs = Math.abs(ml);
  const quarterTspInMl = TO_ML.tsp / 4;
  if (abs >= TO_ML.qt) return { quantity: roundTo(ml / TO_ML.qt), unit: "qt" };
  if (abs >= TO_ML.pt) return { quantity: roundTo(ml / TO_ML.pt), unit: "pt" };
  if (abs >= TO_ML.cup) return { quantity: roundTo(ml / TO_ML.cup), unit: "cup" };
  if (abs >= TO_ML.tbsp) return { quantity: roundTo(ml / TO_ML.tbsp), unit: "tbsp" };
  if (abs >= quarterTspInMl) return { quantity: roundTo(ml / TO_ML.tsp), unit: "tsp" };
  return { quantity: roundTo(ml), unit: "ml" };
}

export function toBaseUnit(
  quantity: number | null,
  unit: string | null,
  _ingredientName: string
): { quantity: number | null; unit: string | null; approximate: boolean } {
  if (quantity === null) return { quantity: null, unit, approximate: false };
  const normalizedUnit = normalizeUnit(unit);
  if (!normalizedUnit) return { quantity, unit: null, approximate: false };
  if (normalizedUnit in TO_ML) return { quantity: roundTo(quantity * TO_ML[normalizedUnit]), unit: "ml", approximate: false };
  if (normalizedUnit in TO_G) return { quantity: roundTo(quantity * TO_G[normalizedUnit]), unit: "g", approximate: false };
  if (COUNT_UNITS.has(normalizedUnit) || PACKAGE_UNITS.has(normalizedUnit)) return { quantity, unit: normalizedUnit, approximate: false };
  return { quantity: null, unit: null, approximate: true };
}
