import { parseIngredient } from "parse-ingredient";

import {
  COUNT_UNITS,
  PACKAGE_UNITS,
  RECIPE_CANONICAL_UNITS,
  RECIPE_UNIT_ALIASES,
  TO_G,
  TO_ML,
  normalizeRecipeUnit,
} from "@shared/recipe-units";

const NAME_NOTE_PATTERNS = [
  /\(optional\)/gi,
  /\boptional\b/gi,
  /\bto taste\b/gi,
  /\b(?:roughly|finely|thinly|coarsely)\s+(?:chopped|diced|sliced|minced|grated)\b/gi,
  /\bdiced\b/gi,
  /\bminced\b/gi,
  /\bgrated\b/gi,
  /\bpeeled\b/gi,
  /\((?:[^()]|\([^()]*\))*\)/g,
];

const CANONICAL_UNITS = new Set<string>(RECIPE_CANONICAL_UNITS);
// parse-ingredient reads these as units, but they describe the item.
const SIZE_WORDS = new Set(["small", "medium", "large"]);

export interface NormalizedIngredient {
  raw: string;
  name: string;
  quantity: number | null;
  unit: string | null;
  notes: string | null;
  packageSizeLabel: string | null;
  parsedWeightGrams: number | null;
  confidence: "high" | "low";
}

type ParsedIngredient = {
  quantity: number | null;
  quantity2: number | null;
  unitOfMeasureID: string | null;
  unitOfMeasure: string | null;
  description: string;
  isGroupHeader: boolean;
};

type ExtractedWeight = { amount: number; unit: string; label: string };

function collectNotes(rawName: string) {
  const notes: string[] = [];
  let working = rawName;
  for (const pattern of NAME_NOTE_PATTERNS) {
    const matches = working.match(pattern);
    if (matches) {
      notes.push(...matches.map((entry) => entry.trim()).filter(Boolean));
      working = working.replace(pattern, " ");
    }
  }
  return {
    name: working.replace(/\s+/g, " ").trim().replace(/^[,.:-]+|[,.-]+$/g, "").trim(),
    // Removing a nested weight can leave "(about 4 )".
    notes: notes.length > 0 ? notes.join("; ").replace(/\s+\)/g, ")") : null,
  };
}

function parseFirstIngredient(raw: string): ParsedIngredient | null {
  const parsed = parseIngredient(raw, { normalizeUOM: true });
  if (!parsed || parsed.length === 0) return null;
  return parsed[0] as ParsedIngredient;
}

// Recipe-card phrasing that parse-ingredient does not understand.
function cleanIngredientLine(line: string) {
  return line
    .replace(/\(\(([^()]*)\)\)/g, "($1)") // doubled parentheses around a note
    .replace(/(?<=[^\s*])\s*\*+(?=\s*(?:$|[,(]))/g, "") // footnote markers
    .replace(/^(\d+)\s+and\s+(?=\d+\/\d+|[¼½¾⅓⅔⅛⅜⅝⅞])/i, "$1 "); // "1 and 1/2"
}

// "1 cup + 2 Tablespoons flour" is one volume, expressed in the first unit.
function addCompoundVolume(parsed: ParsedIngredient): ParsedIngredient {
  const unit = normalizeRecipeUnit(parsed.unitOfMeasureID ?? parsed.unitOfMeasure);
  const addition = parsed.description?.match(/^(?:\+|plus\b)\s*(.+)$/i);
  if (!addition || parsed.quantity == null || !unit || !Object.hasOwn(TO_ML, unit)) return parsed;
  const extra = parseFirstIngredient(addition[1]);
  const extraUnit = extra && normalizeRecipeUnit(extra.unitOfMeasureID ?? extra.unitOfMeasure);
  if (!extra || extra.quantity == null || !extraUnit || !Object.hasOwn(TO_ML, extraUnit)) return parsed;
  const total = parsed.quantity + (extra.quantity * TO_ML[extraUnit]) / TO_ML[unit];
  return { ...parsed, quantity: Math.round(total * 1000) / 1000, description: extra.description };
}

function parseAmount(value: string) {
  const normalized = value.trim();
  const mixed = normalized.match(/^(\d+)\s+(\d+)\/(\d+)$/);
  if (mixed) return Number(mixed[3]) === 0 ? Number.NaN : Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]);
  const fraction = normalized.match(/^(\d+)\/(\d+)$/);
  if (fraction) return Number(fraction[2]) === 0 ? Number.NaN : Number(fraction[1]) / Number(fraction[2]);
  return Number(normalized);
}

function canonicalMassUnit(unit: string) {
  const normalized = normalizeRecipeUnit(unit);
  return normalized && Object.hasOwn(TO_G, normalized) ? normalized : null;
}

function extractInlineWeight(raw: string): { working: string; weight: ExtractedWeight | null } {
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

function promoteLeadingUnit(name: string, unit: string | null): { name: string; unit: string | null } {
  if (unit || !name) return { name, unit };
  const aliases = Object.entries(RECIPE_UNIT_ALIASES)
    .filter(([, canonical]) => COUNT_UNITS.has(canonical) || PACKAGE_UNITS.has(canonical))
    .sort(([left], [right]) => right.length - left.length);
  for (const [alias, canonical] of aliases) {
    const pattern = new RegExp(`^${alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b(?:\\s+of\\b)?\\s*`, "i");
    if (!pattern.test(name)) continue;
    const nextName = name.replace(pattern, "").trim();
    if (nextName) return { name: nextName, unit: canonical };
  }
  return { name, unit };
}

function normalizeExtractedWeight(weight: ExtractedWeight | null, quantity: number | null, unit: string | null) {
  if (!weight || (unit !== null && Object.hasOwn(TO_G, unit))) {
    return { packageSizeLabel: null, parsedWeightGrams: null };
  }
  const gramsPerUnit = TO_G[weight.unit];
  const lineWeight = weight.amount * gramsPerUnit * (unit === null || PACKAGE_UNITS.has(unit) || COUNT_UNITS.has(unit) ? quantity ?? 1 : 1);
  if (!Number.isFinite(lineWeight) || lineWeight <= 0 || lineWeight > 100000) {
    return { packageSizeLabel: null, parsedWeightGrams: null };
  }
  if (unit && Object.hasOwn(TO_ML, unit)) return { packageSizeLabel: null, parsedWeightGrams: weight.amount * gramsPerUnit };
  return { packageSizeLabel: weight.label, parsedWeightGrams: lineWeight };
}

export function normalizeIngredient(raw: string): NormalizedIngredient {
  const trimmedRaw = raw.trim();
  const extracted = extractInlineWeight(cleanIngredientLine(trimmedRaw));
  const first = parseFirstIngredient(extracted.working);
  const parsed = first && addCompoundVolume(first);

  if (!parsed || parsed.isGroupHeader) {
    const fallback = collectNotes(extracted.working);
    return {
      raw: trimmedRaw,
      name: fallback.name,
      quantity: null,
      unit: null,
      notes: fallback.notes,
      ...normalizeExtractedWeight(extracted.weight, null, null),
      confidence: "low",
    };
  }

  const normalizedUnit = normalizeRecipeUnit(parsed.unitOfMeasureID ?? parsed.unitOfMeasure);
  const nameData = collectNotes(parsed.description ?? extracted.working);
  const promoted = promoteLeadingUnit(nameData.name, normalizedUnit);
  const size = parsed.unitOfMeasureID?.toLowerCase();
  const notes = [size && SIZE_WORDS.has(size) ? size : null, nameData.notes]
    .filter(Boolean)
    .join("; ");
  const hasValidQuantity = typeof parsed.quantity === "number";
  const hasKnownUnit = promoted.unit === null || CANONICAL_UNITS.has(promoted.unit);
  const confidence: "high" | "low" = !hasValidQuantity || !hasKnownUnit || !promoted.name ? "low" : "high";

  return {
    raw: trimmedRaw,
    name: promoted.name || trimmedRaw,
    quantity: hasValidQuantity ? parsed.quantity : null,
    unit: promoted.unit,
    notes: notes || null,
    ...normalizeExtractedWeight(extracted.weight, hasValidQuantity ? parsed.quantity : null, promoted.unit),
    confidence,
  };
}

export function normalizeIngredients(raws: string[]): NormalizedIngredient[] {
  return raws.map((raw) => normalizeIngredient(raw));
}
