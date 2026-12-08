import { parseIngredient } from "parse-ingredient";

import { PACKAGE_UNITS, RECIPE_UNIT_ALIASES, TO_G, TO_ML, normalizeRecipeUnit } from "./recipe-units";

export type ParsedIngredient = {
  quantity: number | null;
  quantity2: number | null;
  unitOfMeasureID: string | null;
  unitOfMeasure: string | null;
  description: string;
  isGroupHeader: boolean;
};

export type ExtractedWeight = { amount: number; unit: string; label: string };

export function parseFirstIngredient(raw: string): ParsedIngredient | null {
  const parsed = parseIngredient(raw, { normalizeUOM: true });
  if (!parsed || parsed.length === 0) return null;
  return parsed[0] as ParsedIngredient;
}

export function cleanIngredientLine(line: string) {
  return line
    .replace(/\(\(([^()]*)\)\)/g, "($1)")
    .replace(/([^\s*])\s*\*+(?=\s*(?:$|[,(]))/g, "$1")
    .replace(/^(\d+)\s+and\s+(?=\d+\/\d+|[¼½¾⅓⅔⅛⅜⅝⅞])/i, "$1 ");
}

export function parseAmount(value: string) {
  const normalized = value.trim();
  const mixed = normalized.match(/^(\d+)\s+(\d+)\/(\d+)$/);
  if (mixed) return Number(mixed[3]) === 0 ? Number.NaN : Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]);
  const fraction = normalized.match(/^(\d+)\/(\d+)$/);
  if (fraction) return Number(fraction[2]) === 0 ? Number.NaN : Number(fraction[1]) / Number(fraction[2]);
  return Number(normalized);
}

export function canonicalMassUnit(unit: string) {
  const normalized = normalizeRecipeUnit(unit);
  return normalized && Object.prototype.hasOwnProperty.call(TO_G, normalized) ? normalized : null;
}

export function extractInlineWeight(raw: string): { working: string; weight: ExtractedWeight | null } {
  const amount = String.raw`(?:\d+(?:\.\d+)?|\d+\s+\d+\/\d+|\d+\/\d+)`;
  const mass = String.raw`(g|grams?|kg|kilograms?|oz|ounces?|lb|lbs|pounds?)`;
  const parenthetical = new RegExp(`\\(\\s*(${amount})\\s*${mass}(?:\\s+(?:size|each|pkg|package|bag|can|jar|box|bottle|container|carton|pouch|pack|tin))?\\s*\\)`, "i");
  const parentheticalMatch = raw.match(parenthetical);
  if (parentheticalMatch && parentheticalMatch.index != null) {
    const unit = canonicalMassUnit(parentheticalMatch[2]);
    if (unit) {
      const working = `${raw.slice(0, parentheticalMatch.index)} ${raw.slice(parentheticalMatch.index + parentheticalMatch[0].length)}`.replace(/\s+/g, " ").trim();
      return { working, weight: { amount: parseAmount(parentheticalMatch[1]), unit, label: `${parentheticalMatch[1].trim()} ${unit}` } };
    }
  }
  const packageAliases = Object.keys(RECIPE_UNIT_ALIASES)
    .filter((alias) => PACKAGE_UNITS.has(RECIPE_UNIT_ALIASES[alias]))
    .sort((left, right) => right.length - left.length)
    .map((alias) => alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const hyphenated = new RegExp(`^(${amount})\\s+(\\d+(?:\\.\\d+)?)-(g|kg|oz|lb)\\s+(${packageAliases.join("|")})\\b`, "i");
  const hyphenMatch = raw.match(hyphenated);
  if (hyphenMatch) {
    const unit = canonicalMassUnit(hyphenMatch[3]);
    const working = raw.replace(hyphenMatch[0], `${hyphenMatch[1]} ${hyphenMatch[4]}`);
    return { working, weight: unit ? { amount: parseAmount(hyphenMatch[2]), unit, label: `${hyphenMatch[2]} ${unit}` } : null };
  }
  return { working: raw, weight: null };
}

type MeasurePair = { first: { quantity: number; unit: string }; second: { quantity: number; unit: string }; total: number; secondParsed: ParsedIngredient };

export function combineMeasure(parsed: ParsedIngredient): MeasurePair | null {
  const firstUnit = normalizeRecipeUnit(parsed.unitOfMeasureID ?? parsed.unitOfMeasure);
  const addition = parsed.description?.match(/^(?:\+|plus\b)\s*(.+)$/i);
  if (!addition || parsed.quantity == null || parsed.isGroupHeader || !firstUnit) return null;
  const family = Object.prototype.hasOwnProperty.call(TO_ML, firstUnit) ? TO_ML : Object.prototype.hasOwnProperty.call(TO_G, firstUnit) ? TO_G : null;
  if (!family) return null;
  const secondParsed = parseFirstIngredient(addition[1]);
  const secondUnit = secondParsed && normalizeRecipeUnit(secondParsed.unitOfMeasureID ?? secondParsed.unitOfMeasure);
  if (!secondParsed || secondParsed.isGroupHeader || secondParsed.quantity == null || !secondUnit || !Object.prototype.hasOwnProperty.call(family, secondUnit)) return null;
  const total = Math.round((parsed.quantity + (secondParsed.quantity * family[secondUnit]) / family[firstUnit]) * 1000) / 1000;
  return { first: { quantity: parsed.quantity, unit: firstUnit }, second: { quantity: secondParsed.quantity, unit: secondUnit }, total, secondParsed };
}

export function parseCompoundMeasure(raw: string): { first: { quantity: number; unit: string }; second: { quantity: number; unit: string }; total: number } | null {
  if (!/(?:\+|\bplus\b)/i.test(raw)) return null;
  const extracted = extractInlineWeight(cleanIngredientLine(raw.trim())).working;
  const parsed = parseFirstIngredient(extracted);
  if (!parsed || parsed.isGroupHeader) return null;
  const pair = combineMeasure(parsed);
  if (!pair || parsed.quantity2 != null || parsed.quantity == null || parsed.quantity <= 0 || pair.secondParsed.quantity2 != null || pair.second.quantity <= 0 || /^(?:\+|plus\b)/i.test(pair.secondParsed.description.trim())) return null;
  return { first: pair.first, second: pair.second, total: pair.total };
}
