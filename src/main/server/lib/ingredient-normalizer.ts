import {
  COUNT_UNITS,
  PACKAGE_UNITS,
  RECIPE_CANONICAL_UNITS,
  RECIPE_UNIT_ALIASES,
  TO_G,
  TO_ML,
  normalizeRecipeUnit,
} from "@shared/recipe-units";
import { combineMeasure, cleanIngredientLine, extractInlineWeight, type ExtractedWeight, parseFirstIngredient } from "@shared/ingredient-measure";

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
  if (!weight || (unit !== null && Object.prototype.hasOwnProperty.call(TO_G, unit))) {
    return { packageSizeLabel: null, parsedWeightGrams: null };
  }
  const gramsPerUnit = TO_G[weight.unit];
  const lineWeight = weight.amount * gramsPerUnit * (unit === null || PACKAGE_UNITS.has(unit) || COUNT_UNITS.has(unit) ? quantity ?? 1 : 1);
  if (!Number.isFinite(lineWeight) || lineWeight <= 0 || lineWeight > 100000) {
    return { packageSizeLabel: null, parsedWeightGrams: null };
  }
  if (unit && Object.prototype.hasOwnProperty.call(TO_ML, unit)) return { packageSizeLabel: null, parsedWeightGrams: weight.amount * gramsPerUnit };
  return { packageSizeLabel: weight.label, parsedWeightGrams: lineWeight };
}

export function normalizeIngredient(raw: string): NormalizedIngredient {
  const trimmedRaw = raw.trim();
  const extracted = extractInlineWeight(cleanIngredientLine(trimmedRaw));
  const first = parseFirstIngredient(extracted.working);
  const pair = first && combineMeasure(first);
  const parsed = first ? (pair ? { ...first, quantity: pair.total, description: pair.secondParsed.description } : first) : null;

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
