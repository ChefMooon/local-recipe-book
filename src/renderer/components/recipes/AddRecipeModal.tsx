"use client";

import { useEffect, useRef, useMemo, useState } from "react";
import {
  CaretDown,
  CaretUp,
  DotsSixVertical,
  Plus,
} from "@phosphor-icons/react";

import { type CreateRecipeInput, type RecipeConflict } from "@shared/types";
import {
  CUISINE_OPTIONS,
  CUISINE_VALUES,
  type CuisineValue,
} from "@shared/api/constants";

import { Button } from "@/components/ui/button";
import { ModalShell } from "@/components/ui/ModalShell";
import { VisualIcon } from "@/components/ui/icon";
import { useToast } from "@/components/providers/toast-provider";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { isRecipeConflictError, type RecipePayload } from "@/lib/api";
import { formatFraction, parseFraction } from "@/lib/fractions";
import {
  isRecipeIngredientUnit,
  RECIPE_INGREDIENT_UNITS,
  type RecipeIngredientUnit,
} from "@/lib/ingredient-units";
import {
  type InstructionDraft,
  createEmptyInstructionDraft,
  instructionDraftsToPayload,
  payloadToInstructionDrafts,
} from "@/lib/recipe-instructions";
import { createUuid } from "@/lib/uuid";
import { useOfflineLock } from "@/lib/offline/use-offline";
import { normalizeRecipeUnit, RECIPE_CANONICAL_UNITS } from "@shared/recipe-units";

const WEIGHT_UNIT_VALUES = new Set(["g", "kg", "oz", "lb"]);
const VOLUME_UNIT_VALUES = new Set(["ml", "l", "tsp", "tbsp", "fl oz", "cup", "pt", "qt"]);
const COUNT_UNIT_VALUES = new Set(["count", "clove", "slice", "piece", "pinch", "dash"]);

type IngredientDraft = {
  id: string;
  name: string;
  amount: string;
  notes: string;
  unit: RecipeIngredientUnit | "";
  weightGrams: string;
  weightEdited: boolean;
  parsedWeightGrams: number | null;
  initialUserWeightGrams: number | null;
  packageSizeLabel: string | null;
  parseRaw: string | null;
  parseConfidence: "high" | "low" | null;
};

type IngredientGroupDraft = {
  id: string;
  name: string;
  ingredients: IngredientDraft[];
};

type FormState = {
  title: string;
  description: string;
  sourceUrl: string;
  sourceLabel: string;
  servings: string;
  prepTime: string;
  cookTime: string;
  difficulty: string;
  cuisine: string;
  rating: string;
  cookNotes: string;
  instructions: InstructionDraft[];
  tagsText: string;
  ingredientGroups: IngredientGroupDraft[];
};

type AddRecipeModalProps = {
  open: boolean;
  initialRecipe?: RecipePayload | CreateRecipeInput | null;
  flaggedIngredients?: Array<{ order: number; name: string }>;
  focusTitleRequestKey?: number;
  isSaving?: boolean;
  onClose: () => void;
  onSave: (input: CreateRecipeInput) => Promise<void>;
  onConflict?: (conflict: RecipeConflict) => void;
  onDraftContextChange?: (
    draft: {
      title: string;
      description: string | null;
      servings: number | null;
      ingredientCount: number;
      instructionCount: number;
      cuisine: string | null;
      difficulty: string | null;
      tagsCount: number;
    } | null
  ) => void;
  writesLocked?: boolean;
};

function createEmptyIngredient(): IngredientDraft {
  return {
    id: createUuid(),
    name: "",
    amount: "",
    notes: "",
    unit: "",
    weightGrams: "",
    weightEdited: false,
    parsedWeightGrams: null,
    initialUserWeightGrams: null,
    packageSizeLabel: null,
    parseRaw: null,
    parseConfidence: null,
  };
}

function createEmptyIngredientGroup(name = ""): IngredientGroupDraft {
  return {
    id: createUuid(),
    name,
    ingredients: [createEmptyIngredient()],
  };
}

type RecipeEditorInput = RecipePayload | CreateRecipeInput;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function toEditorString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function toEditorStrings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function toCuisineValue(value: unknown): CuisineValue | "" {
  return typeof value === "string" &&
    CUISINE_VALUES.includes(value as CuisineValue)
    ? (value as CuisineValue)
    : "";
}

function toIngredientGroups(
  recipe?: RecipeEditorInput | null
): IngredientGroupDraft[] {
  const ingredients =
    recipe && Array.isArray(recipe.ingredients) ? recipe.ingredients : [];

  if (ingredients.length === 0) {
    return [createEmptyIngredientGroup()];
  }

  const groupsByName = new Map<string, IngredientGroupDraft>();

  for (const value of ingredients) {
    const ingredient = isRecord(value)
      ? (value as Record<string, unknown>)
      : {};
    const normalizedUnit = toEditorString(ingredient.unit).toLowerCase();
    const normalized = normalizeRecipeUnit(normalizedUnit) ?? "";
    const unit = isRecipeIngredientUnit(normalized) ? normalized : "";
    const parsedWeightGrams = typeof ingredient.parsedWeightGrams === "number" ? ingredient.parsedWeightGrams : null;
    const initialUserWeightGrams = typeof ingredient.userWeightGrams === "number" ? ingredient.userWeightGrams : null;
    const packageSizeLabel = typeof ingredient.packageSizeLabel === "string" ? ingredient.packageSizeLabel : null;
    const parseRaw = typeof ingredient.parseRaw === "string" ? ingredient.parseRaw : null;
    const parseConfidence: "high" | "low" | null = ingredient.parseConfidence === "high" || ingredient.parseConfidence === "low" ? ingredient.parseConfidence : null;
    const weightGrams = initialUserWeightGrams ?? parsedWeightGrams;
    const weightFields = {
      weightGrams: weightGrams == null ? "" : String(Math.round(weightGrams * 10) / 10),
      weightEdited: false,
      parsedWeightGrams,
      initialUserWeightGrams,
      packageSizeLabel,
      parseRaw,
      parseConfidence,
    };

    const groupName = toEditorString(ingredient.group).trim();
    const groupKey = groupName.toLowerCase();
    const existingGroup = groupsByName.get(groupKey);

    const ingredientId =
      typeof ingredient.id === "string" ? ingredient.id : createUuid();
    const ingredientName = toEditorString(ingredient.name);
    const ingredientQuantity = ingredient.quantity;
    const ingredientNotes = toEditorString(ingredient.notes);

    if (existingGroup) {
      existingGroup.ingredients.push({
        id: ingredientId,
        name: ingredientName,
        amount:
          typeof ingredientQuantity === "number" &&
          Number.isFinite(ingredientQuantity)
            ? formatFraction(ingredientQuantity)
            : "",
        notes: ingredientNotes,
        unit,
        ...weightFields,
      });
      continue;
    }

    groupsByName.set(groupKey, {
      id: createUuid(),
      name: groupName,
      ingredients: [
        {
          id: ingredientId,
          name: ingredientName,
          amount:
            typeof ingredientQuantity === "number" &&
            Number.isFinite(ingredientQuantity)
              ? formatFraction(ingredientQuantity)
              : "",
          notes: ingredientNotes,
          unit,
          ...weightFields,
        },
      ],
    });
  }

  const groups = Array.from(groupsByName.values());
  return groups.length > 0 ? groups : [createEmptyIngredientGroup()];
}

function flattenIngredientGroups(groups: IngredientGroupDraft[]) {
  return groups.flatMap((group) =>
    group.ingredients.map((ingredient) => ({
      ...ingredient,
      group: group.name.trim() || null,
    }))
  );
}

export function AddRecipeModal({
  open,
  initialRecipe,
  flaggedIngredients = [],
  focusTitleRequestKey,
  isSaving,
  onClose,
  onSave,
  onConflict,
  onDraftContextChange,
  writesLocked: writesLockedProp,
}: AddRecipeModalProps) {
  const offline = useOfflineLock();
  const writesLocked = writesLockedProp ?? offline.writesLocked;
  const { toast } = useToast();
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const lastFocusRequestKeyRef = useRef<number | undefined>(
    focusTitleRequestKey
  );
  const previousOpenRef = useRef(false);
  const openRef = useRef(open);
  const mountedRef = useRef(true);
  openRef.current = open;
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [form, setForm] = useState<FormState>({
    title: "",
    description: "",
    sourceUrl: "",
    sourceLabel: "",
    servings: "2",
    prepTime: "",
    cookTime: "",
    difficulty: "",
    cuisine: "",
    rating: "",
    cookNotes: "",
    instructions: [],
    tagsText: "",
    ingredientGroups: [createEmptyIngredientGroup()],
  });

  const setField = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (writesLocked) return;
    const openingNow = open && !previousOpenRef.current;

    if (openingNow) {
      setForm({
        title: toEditorString(initialRecipe?.title),
        description: toEditorString(initialRecipe?.description),
        sourceUrl: toEditorString(initialRecipe?.sourceUrl),
        sourceLabel: toEditorString(initialRecipe?.sourceLabel),
        servings: String(initialRecipe?.servings ?? 2),
        prepTime:
          initialRecipe?.prepTime != null ? String(initialRecipe.prepTime) : "",
        cookTime:
          initialRecipe?.cookTime != null ? String(initialRecipe.cookTime) : "",
        difficulty: toEditorString(initialRecipe?.difficulty),
        cuisine: toCuisineValue(initialRecipe?.cuisine),
        rating:
          initialRecipe?.rating != null ? String(initialRecipe.rating) : "",
        cookNotes: toEditorString(initialRecipe?.cookNotes),
        instructions: payloadToInstructionDrafts(
          toEditorStrings(initialRecipe?.instructions)
        ),
        tagsText: toEditorStrings(initialRecipe?.tags).join(", "),
        ingredientGroups: toIngredientGroups(initialRecipe),
      });
    }

    previousOpenRef.current = open;
  }, [open, initialRecipe, writesLocked]);

  useEffect(() => {
    if (!open || focusTitleRequestKey === undefined) {
      return;
    }

    if (lastFocusRequestKeyRef.current === focusTitleRequestKey) {
      return;
    }

    lastFocusRequestKeyRef.current = focusTitleRequestKey;

    const frame = window.requestAnimationFrame(() => {
      titleInputRef.current?.focus();
      titleInputRef.current?.select();
    });

    return () => {
      window.cancelAnimationFrame(frame);
    };
  }, [focusTitleRequestKey, open]);

  const instructionList = useMemo(
    () => instructionDraftsToPayload(form.instructions),
    [form.instructions]
  );

  const flattenedIngredients = useMemo(
    () => flattenIngredientGroups(form.ingredientGroups),
    [form.ingredientGroups]
  );

  useEffect(() => {
    if (!onDraftContextChange) {
      return;
    }

    if (!open) {
      onDraftContextChange(null);
      return;
    }

    const parsedServings = Number.parseInt(form.servings, 10);
    const instructionCount = instructionList.filter(
      (step) => step.trim().length > 0
    ).length;
    const ingredientCount = flattenedIngredients.filter(
      (ingredient) => ingredient.name.trim().length > 0
    ).length;
    const tagsCount = form.tagsText
      .split(",")
      .map((tag) => tag.trim())
      .filter(Boolean).length;

    onDraftContextChange({
      title: form.title.trim(),
      description: form.description.trim() || null,
      servings:
        Number.isFinite(parsedServings) && parsedServings > 0
          ? parsedServings
          : null,
      ingredientCount,
      instructionCount,
      cuisine: toCuisineValue(form.cuisine) || null,
      difficulty: form.difficulty.trim() || null,
      tagsCount,
    });
  }, [
    flattenedIngredients,
    form.cuisine,
    form.description,
    form.difficulty,
    form.servings,
    form.tagsText,
    form.title,
    instructionList,
    onDraftContextChange,
    open,
  ]);

  const hasAtLeastOneIngredient = flattenedIngredients.some(
    (ingredient) => ingredient.name.trim().length > 0
  );

  async function handleSave() {
    if (writesLocked) return;
    if (!form.title.trim()) {
      toast({ title: "Recipe title is required.", variant: "error" });
      return;
    }

    if (instructionList.length === 0) {
      toast({ title: "Add at least one instruction step.", variant: "error" });
      return;
    }

    if (!hasAtLeastOneIngredient) {
      toast({ title: "Add at least one ingredient.", variant: "error" });
      return;
    }

    const invalidWeight = flattenedIngredients.find((ingredient) => {
      if (!ingredient.weightEdited || !ingredient.weightGrams.trim()) return false;
      const value = Number(ingredient.weightGrams);
      return !Number.isFinite(value) || value <= 0 || value > 100000;
    });
    if (invalidWeight) {
      toast({ title: "Weight must be greater than 0 g and no more than 100000 g.", variant: "error" });
      return;
    }

    const parsedServings = Number.parseInt(form.servings, 10);
    const input: CreateRecipeInput = {
      title: form.title.trim(),
      description: form.description.trim() || null,
      servings:
        Number.isFinite(parsedServings) && parsedServings > 0
          ? parsedServings
          : 2,
      instructions: instructionList,
      sourceUrl: form.sourceUrl.trim() || null,
      sourceLabel: form.sourceLabel.trim() || null,
      ingredients: flattenedIngredients
        .map((ingredient, index) => ({
          name: ingredient.name.trim(),
          quantity:
            ingredient.amount.trim().length > 0
              ? parseFraction(ingredient.amount.trim())
              : null,
          unit: ingredient.unit || null,
          group: ingredient.group,
          notes: ingredient.notes.trim() || null,
          packageSizeLabel: ingredient.packageSizeLabel,
          parsedWeightGrams: ingredient.parsedWeightGrams,
          parseRaw: ingredient.parseRaw,
          parseConfidence: ingredient.parseConfidence,
          userWeightGrams: ingredient.weightEdited
            ? ingredient.weightGrams.trim() ? Number(ingredient.weightGrams) : null
            : ingredient.initialUserWeightGrams,
          order: index,
        }))
        .filter((ingredient) => ingredient.name.length > 0),
      tags: form.tagsText
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean),
      origin:
        initialRecipe?.origin === "imported" ? initialRecipe.origin : "manual",
      prepTime: form.prepTime.trim()
        ? Number.parseInt(form.prepTime.trim(), 10)
        : null,
      cookTime: form.cookTime.trim()
        ? Number.parseInt(form.cookTime.trim(), 10)
        : null,
      difficulty: form.difficulty.trim() || null,
      cuisine: toCuisineValue(form.cuisine) || null,
      rating: form.rating.trim()
        ? Number.parseInt(form.rating.trim(), 10)
        : null,
      cookNotes: form.cookNotes.trim() || null,
      sourceRecipeId: initialRecipe?.sourceRecipeId ?? undefined,
    };

    try {
      await onSave(input);
      if (!mountedRef.current || !openRef.current) return;
    } catch (error) {
      if (!mountedRef.current || !openRef.current) return;
      if (isRecipeConflictError(error) && error.data) {
        if (onConflict) {
          onConflict(error.data);
          return;
        }

        toast({
          title: "Duplicate recipe found.",
          description:
            error.code === "RECIPE_DUPLICATE_SOURCE_URL"
              ? "A recipe from this source URL already exists in your Recipe Book."
              : `A recipe named "${error.data.existing.title}" already exists in your Recipe Book.`,
          variant: "error",
        });
        return;
      }

      toast({
        title: "Could not save recipe.",
        description: "Please try again in a moment.",
        variant: "error",
      });
    }
  }

  return (
    <ModalShell
      open={open}
      ariaLabel={initialRecipe ? "Edit recipe" : "Add recipe"}
      bodyClassName="flex-1 overflow-y-auto px-3.5 py-3 sm:px-5 sm:py-4"
      className="max-w-3xl"
      closeDisabled={Boolean(isSaving) && !writesLocked}
      closeLabel="Close"
      onClose={onClose}
      eyebrow="Recipe Editor"
      title={initialRecipe ? "Edit Recipe" : "Add Recipe"}
      footerRight={
        <>
          <Button
            className="min-h-[var(--touch-target-min)] px-3 text-sm"
            disabled={Boolean(isSaving) && !writesLocked}
            onClick={onClose}
            type="button"
            variant="outline"
          >
            Cancel
          </Button>
          <Button
            className="min-h-[var(--touch-target-min)] px-3 text-sm"
            disabled={Boolean(isSaving) || writesLocked}
            onClick={() => void handleSave()}
            type="button"
            variant="accent"
          >
            {isSaving
              ? "Saving..."
              : initialRecipe
                ? "Save Changes"
                : "Save Recipe"}
          </Button>
        </>
      }
    >
      {flaggedIngredients.length > 0 ? (
        <div
          className="mb-4 rounded-card border border-orange/30 bg-orange/5 p-3"
          role="status"
        >
          <p className="font-semibold text-text">Review imported ingredients</p>
          <p className="mt-1 text-sm text-text-muted">
            These ingredients were parsed with lower confidence. You can edit
            them before saving.
          </p>
          <ul className="mt-2 list-disc pl-5 text-sm text-text-muted">
            {flaggedIngredients.map((ingredient) => (
              <li key={`${ingredient.order}-${ingredient.name}`}>
                {ingredient.name}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className="grid gap-2.5 sm:gap-3 md:grid-cols-2">
        <div className="md:col-span-2">
          <label className="mb-1 block text-sm font-semibold uppercase tracking-[0.06em] text-text-muted sm:normal-case sm:tracking-normal">
            Recipe Name
          </label>
          <Input
            ref={titleInputRef}
            onChange={(event) => setField("title", event.target.value)}
            placeholder="Weeknight Lemon Pasta"
            value={form.title}
          />
        </div>

        <div>
          <label className="mb-1 block text-sm font-semibold uppercase tracking-[0.06em] text-text-muted sm:normal-case sm:tracking-normal">
            Servings
          </label>
          <Input
            min={1}
            onChange={(event) => setField("servings", event.target.value)}
            type="number"
            value={form.servings}
          />
        </div>

        <div>
          <label className="mb-1 block text-sm font-semibold uppercase tracking-[0.06em] text-text-muted sm:normal-case sm:tracking-normal">
            Tags
          </label>
          <Input
            onChange={(event) => setField("tagsText", event.target.value)}
            placeholder="quick, dinner, vegetarian"
            value={form.tagsText}
          />
        </div>

        <div>
          <label className="mb-1 block text-sm font-semibold uppercase tracking-[0.06em] text-text-muted sm:normal-case sm:tracking-normal">
            Prep Time (min)
          </label>
          <Input
            min={0}
            onChange={(event) => setField("prepTime", event.target.value)}
            placeholder="15"
            type="number"
            value={form.prepTime}
          />
        </div>

        <div>
          <label className="mb-1 block text-sm font-semibold uppercase tracking-[0.06em] text-text-muted sm:normal-case sm:tracking-normal">
            Cook Time (min)
          </label>
          <Input
            min={0}
            onChange={(event) => setField("cookTime", event.target.value)}
            placeholder="30"
            type="number"
            value={form.cookTime}
          />
        </div>

        <div>
          <label className="mb-1 block text-sm font-semibold uppercase tracking-[0.06em] text-text-muted sm:normal-case sm:tracking-normal">
            Difficulty
          </label>
          <select
            className="h-10 w-full rounded-btn border border-cream-dark bg-cream px-2.5 py-2 font-sans text-sm text-text outline-none transition focus:border-green-light focus:ring-2 focus:ring-green/10"
            onChange={(event) => setField("difficulty", event.target.value)}
            value={form.difficulty}
          >
            <option value="">Any level</option>
            <option value="Easy">Easy</option>
            <option value="Medium">Medium</option>
            <option value="Hard">Hard</option>
          </select>
        </div>

        <div>
          <label className="mb-1 block text-sm font-semibold uppercase tracking-[0.06em] text-text-muted sm:normal-case sm:tracking-normal">
            Cuisine
          </label>
          <select
            className="h-10 w-full rounded-btn border border-cream-dark bg-cream px-2.5 py-2 font-sans text-sm text-text outline-none transition focus:border-green-light focus:ring-2 focus:ring-green/10"
            onChange={(event) => setField("cuisine", event.target.value)}
            value={form.cuisine}
          >
            <option value="">No cuisine</option>
            {CUISINE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block text-sm font-semibold uppercase tracking-[0.06em] text-text-muted sm:normal-case sm:tracking-normal">
            Rating
          </label>
          <select
            className="h-10 w-full rounded-btn border border-cream-dark bg-cream px-2.5 py-2 font-sans text-sm text-text outline-none transition focus:border-green-light focus:ring-2 focus:ring-green/10"
            onChange={(event) => setField("rating", event.target.value)}
            value={form.rating}
          >
            <option value="">No rating</option>
            <option value="1">&#9733; 1</option>
            <option value="2">&#9733;&#9733; 2</option>
            <option value="3">&#9733;&#9733;&#9733; 3</option>
            <option value="4">&#9733;&#9733;&#9733;&#9733; 4</option>
            <option value="5">&#9733;&#9733;&#9733;&#9733;&#9733; 5</option>
          </select>
        </div>

        <div className="md:col-span-2">
          <label className="mb-1 block text-sm font-semibold uppercase tracking-[0.06em] text-text-muted sm:normal-case sm:tracking-normal">
            Description
          </label>
          <Input
            onChange={(event) => setField("description", event.target.value)}
            placeholder="A bright and fast weeknight pasta with spinach and parmesan."
            value={form.description}
          />
        </div>

        <div>
          <label className="mb-1 block text-sm font-semibold uppercase tracking-[0.06em] text-text-muted sm:normal-case sm:tracking-normal">
            Source URL
          </label>
          <Input
            onChange={(event) => setField("sourceUrl", event.target.value)}
            placeholder="https://example.com/recipe"
            value={form.sourceUrl}
          />
        </div>

        <div>
          <label className="mb-1 block text-sm font-semibold uppercase tracking-[0.06em] text-text-muted sm:normal-case sm:tracking-normal">
            Source Label
          </label>
          <Input
            onChange={(event) => setField("sourceLabel", event.target.value)}
            placeholder="example.com"
            value={form.sourceLabel}
          />
        </div>

        <div className="md:col-span-2">
          <label className="mb-1 block text-sm font-semibold uppercase tracking-[0.06em] text-text-muted sm:normal-case sm:tracking-normal">
            Instructions
          </label>
          <div className="rounded-card border border-cream-dark bg-cream/70 p-3 sm:p-4">
            <div className="mb-2.5 flex items-center justify-between sm:mb-3">
              <p className="text-sm font-medium text-text-muted">Steps</p>
            </div>

            {form.instructions.length === 0 ? (
              <div className="rounded-btn border border-dashed border-cream-dark bg-white p-3 text-center">
                <p className="text-sm text-text-muted">
                  No steps yet. Click "Add Step" to begin.
                </p>
              </div>
            ) : (
              <div className="space-y-1.5 sm:space-y-2">
                {form.instructions.map((instruction, index) => (
                  <div
                    className={`group relative flex gap-1.5 rounded-btn border transition ${
                      draggedIndex === index
                        ? "border-green-light bg-green/10"
                        : "border-cream-dark bg-white"
                    } p-2.5 sm:p-3`}
                    key={instruction.id}
                    onDragOver={(e) => {
                      if (draggedIndex !== null && draggedIndex !== index) {
                        e.preventDefault();
                        e.currentTarget.style.borderTop = "2px solid var(--primary)";
                      }
                    }}
                    onDragLeave={(e) => {
                      e.currentTarget.style.borderTop = "";
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.currentTarget.style.borderTop = "";
                      if (draggedIndex !== null && draggedIndex !== index) {
                        const next = [...form.instructions];
                        const [moved] = next.splice(draggedIndex, 1);
                        next.splice(index, 0, moved);
                        setField("instructions", next);
                      }
                      setDraggedIndex(null);
                    }}
                  >
                    <div
                      className="flex cursor-grab flex-col gap-1 active:cursor-grabbing sm:gap-1.5"
                      draggable
                      onDragStart={() => setDraggedIndex(index)}
                      onDragEnd={() => setDraggedIndex(null)}
                      aria-hidden="true"
                      title="Drag to reorder step"
                    >
                      <div className="flex h-7 w-7 items-center justify-center text-sm text-text-muted">
                        <VisualIcon
                          aria-hidden="true"
                          icon={DotsSixVertical}
                          size={16}
                        />
                      </div>
                      <Button
                        className="h-8 min-h-[var(--touch-target-compact)] w-8 min-w-[var(--touch-target-compact)] p-0 text-sm opacity-100 transition sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
                        disabled={index === 0}
                        onClick={() => {
                          const next = [...form.instructions];
                          [next[index - 1], next[index]] = [
                            next[index],
                            next[index - 1],
                          ];
                          setField("instructions", next);
                        }}
                        size="sm"
                        aria-label={`Move step ${index + 1} up`}
                        type="button"
                        variant="ghost"
                      >
                        <VisualIcon
                          aria-hidden="true"
                          icon={CaretUp}
                          size={14}
                        />
                      </Button>
                      <Button
                        className="h-8 min-h-[var(--touch-target-compact)] w-8 min-w-[var(--touch-target-compact)] p-0 text-sm opacity-100 transition sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
                        disabled={index === form.instructions.length - 1}
                        onClick={() => {
                          const next = [...form.instructions];
                          [next[index], next[index + 1]] = [
                            next[index + 1],
                            next[index],
                          ];
                          setField("instructions", next);
                        }}
                        size="sm"
                        aria-label={`Move step ${index + 1} down`}
                        type="button"
                        variant="ghost"
                      >
                        <VisualIcon
                          aria-hidden="true"
                          icon={CaretDown}
                          size={14}
                        />
                      </Button>
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="mb-1.5 text-sm font-medium text-text-muted">
                        Step {index + 1}
                      </p>
                      <Textarea
                        className="resize-none min-h-16"
                        onChange={(event) => {
                          const nextValue = event.target.value;
                          setField(
                            "instructions",
                            form.instructions.map((item) =>
                              item.id === instruction.id
                                ? { ...item, text: nextValue }
                                : item
                            )
                          );
                        }}
                        placeholder="Describe this step"
                        value={instruction.text}
                      />
                    </div>
                    <Button
                      className="min-h-[var(--touch-target-min)] self-start px-3 text-sm"
                      disabled={form.instructions.length === 1}
                      onClick={() => {
                        setField(
                          "instructions",
                          form.instructions.filter(
                            (item) => item.id !== instruction.id
                          )
                        );
                      }}
                      type="button"
                      variant="ghost"
                    >
                      Remove
                    </Button>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-2.5 sm:mt-3">
              <Button
                className="min-h-[var(--touch-target-min)] px-3 text-sm"
                onClick={() =>
                  setField("instructions", [
                    ...form.instructions,
                    createEmptyInstructionDraft(),
                  ])
                }
                type="button"
                variant="outline"
              >
                <VisualIcon aria-hidden="true" icon={Plus} size={14} />
                Add Step
              </Button>
            </div>
          </div>
        </div>

        <div className="md:col-span-2">
          <label className="mb-1 block text-sm font-semibold uppercase tracking-[0.06em] text-text-muted sm:normal-case sm:tracking-normal">
            Cook Notes
          </label>
          <Textarea
            onChange={(event) => setField("cookNotes", event.target.value)}
            placeholder="Personal notes from cooking this recipe — substitutions, tips, variations."
            rows={3}
            value={form.cookNotes}
          />
        </div>
      </div>

      <div className="mt-4 rounded-card border border-cream-dark bg-cream/70 p-3 sm:mt-5 sm:p-4">
        <div className="mb-2.5">
          <h3 className="font-serif text-lg font-semibold text-text sm:text-xl">
            Ingredients
          </h3>
        </div>

        <div className="space-y-3">
          {form.ingredientGroups.map((group, groupIndex) => {
            const totalIngredients = form.ingredientGroups.reduce(
              (count, entry) => count + entry.ingredients.length,
              0
            );
            const showGroupHeader =
              form.ingredientGroups.length > 1 || group.name.trim().length > 0;

            return (
              <div
                className="rounded-btn border border-cream-dark bg-white p-2.5 sm:p-3"
                key={group.id}
              >
                {showGroupHeader ? (
                  <div className="mb-2 flex items-center gap-2">
                    <Input
                      onChange={(event) => {
                        const nextValue = event.target.value;
                        setField(
                          "ingredientGroups",
                          form.ingredientGroups.map((entry) =>
                            entry.id === group.id
                              ? { ...entry, name: nextValue }
                              : entry
                          )
                        );
                      }}
                      placeholder="Group name (optional)"
                      value={group.name}
                    />
                    <Button
                      className="min-h-[var(--touch-target-min)] px-3 text-sm"
                      disabled={form.ingredientGroups.length === 1}
                      onClick={() => {
                        if (form.ingredientGroups.length === 1) {
                          return;
                        }

                        const targetIndex = groupIndex === 0 ? 1 : 0;
                        const nextGroups = form.ingredientGroups
                          .map((entry, index) => {
                            if (index === targetIndex) {
                              return {
                                ...entry,
                                ingredients: [
                                  ...group.ingredients,
                                  ...entry.ingredients,
                                ],
                              };
                            }
                            return entry;
                          })
                          .filter((entry) => entry.id !== group.id);

                        setField("ingredientGroups", nextGroups);
                      }}
                      type="button"
                      variant="ghost"
                    >
                      Remove Group
                    </Button>
                  </div>
                ) : null}

                <div className="space-y-1.5 sm:space-y-2">
                  {group.ingredients.map((ingredient) => (
                    <div
                      className="grid gap-2 rounded-btn border border-cream-dark bg-cream p-2.5 md:grid-cols-[1fr_110px_160px_auto] sm:p-3"
                      key={ingredient.id}
                    >
                      <Input
                        onChange={(event) => {
                          const nextValue = event.target.value;
                          setField(
                            "ingredientGroups",
                            form.ingredientGroups.map((entry) =>
                              entry.id !== group.id
                                ? entry
                                : {
                                    ...entry,
                                    ingredients: entry.ingredients.map(
                                      (item) =>
                                        item.id === ingredient.id
                                          ? { ...item, name: nextValue }
                                          : item
                                    ),
                                  }
                            )
                          );
                        }}
                        placeholder="Ingredient name"
                        value={ingredient.name}
                      />
                      <Input
                        onChange={(event) => {
                          const nextValue = event.target.value;
                          setField(
                            "ingredientGroups",
                            form.ingredientGroups.map((entry) =>
                              entry.id !== group.id
                                ? entry
                                : {
                                    ...entry,
                                    ingredients: entry.ingredients.map(
                                      (item) =>
                                        item.id === ingredient.id
                                          ? { ...item, amount: nextValue }
                                          : item
                                    ),
                                  }
                            )
                          );
                        }}
                        placeholder="Amount (e.g. 1/8)"
                        type="text"
                        value={ingredient.amount}
                      />
                      <select
                        aria-label="Unit"
                        className="h-10 rounded-btn border border-cream-dark bg-white px-2.5 py-2 font-sans text-sm text-text outline-none transition focus:border-green-light focus:ring-2 focus:ring-green/10"
                        onChange={(event) => {
                          const selected = event.target.value;
                          const nextValue = selected === "" ? "" : selected as RecipeIngredientUnit;
                          setField(
                            "ingredientGroups",
                            form.ingredientGroups.map((entry) =>
                              entry.id !== group.id
                                ? entry
                                : {
                                    ...entry,
                                    ingredients: entry.ingredients.map(
                                      (item) =>
                                        item.id === ingredient.id
                                          ? { ...item, unit: nextValue }
                                          : item
                                    ),
                                  }
                            )
                          );
                        }}
                        value={ingredient.unit}
                      >
                        <option value="">No unit</option>
                        <optgroup label="Weight">
                          {RECIPE_CANONICAL_UNITS.filter((unit) => WEIGHT_UNIT_VALUES.has(unit)).map((unit) => <option key={unit} value={unit}>{RECIPE_INGREDIENT_UNITS.find((entry) => entry.value === unit)?.label ?? unit}</option>)}
                        </optgroup>
                        <optgroup label="Volume">
                          {RECIPE_CANONICAL_UNITS.filter((unit) => VOLUME_UNIT_VALUES.has(unit)).map((unit) => <option key={unit} value={unit}>{RECIPE_INGREDIENT_UNITS.find((entry) => entry.value === unit)?.label ?? unit}</option>)}
                        </optgroup>
                        <optgroup label="Count">
                          {RECIPE_CANONICAL_UNITS.filter((unit) => COUNT_UNIT_VALUES.has(unit)).map((unit) => <option key={unit} value={unit}>{RECIPE_INGREDIENT_UNITS.find((entry) => entry.value === unit)?.label ?? unit}</option>)}
                        </optgroup>
                        <optgroup label="Package">
                          {RECIPE_CANONICAL_UNITS.filter((unit) => !WEIGHT_UNIT_VALUES.has(unit) && !VOLUME_UNIT_VALUES.has(unit) && !COUNT_UNIT_VALUES.has(unit)).map((unit) => <option key={unit} value={unit}>{RECIPE_INGREDIENT_UNITS.find((entry) => entry.value === unit)?.label ?? unit}</option>)}
                        </optgroup>
                      </select>
                      <Button
                        className="min-h-[var(--touch-target-min)] self-center px-3 text-sm"
                        disabled={totalIngredients === 1}
                        onClick={() => {
                          if (totalIngredients === 1) {
                            return;
                          }

                          const nextGroups = form.ingredientGroups
                            .map((entry) =>
                              entry.id !== group.id
                                ? entry
                                : {
                                    ...entry,
                                    ingredients: entry.ingredients.filter(
                                      (item) => item.id !== ingredient.id
                                    ),
                                  }
                            )
                            .filter((entry) => entry.ingredients.length > 0);

                          setField(
                            "ingredientGroups",
                            nextGroups.length > 0
                              ? nextGroups
                              : [createEmptyIngredientGroup()]
                          );
                        }}
                        type="button"
                        variant="ghost"
                      >
                        Remove
                      </Button>

                      <div className="grid gap-2 md:col-span-4 md:grid-cols-[1fr_150px]">
                        <Input
                          onChange={(event) => {
                            const nextValue = event.target.value;
                            setField(
                              "ingredientGroups",
                              form.ingredientGroups.map((entry) =>
                                entry.id !== group.id
                                  ? entry
                                  : {
                                      ...entry,
                                      ingredients: entry.ingredients.map(
                                        (item) =>
                                          item.id === ingredient.id
                                            ? { ...item, notes: nextValue }
                                            : item
                                      ),
                                    }
                              )
                            );
                          }}
                          placeholder="Notes (optional)"
                          value={ingredient.notes}
                        />
                        <Input
                          aria-label="Weight in grams"
                          className="tabular-nums"
                          inputMode="decimal"
                          min="0.1"
                          onChange={(event) => {
                            const nextValue = event.target.value;
                            setField("ingredientGroups", form.ingredientGroups.map((entry) => entry.id !== group.id ? entry : {
                              ...entry,
                              ingredients: entry.ingredients.map((item) => item.id === ingredient.id ? { ...item, weightGrams: nextValue, weightEdited: true } : item),
                            }));
                          }}
                          placeholder="Weight (g)"
                          step="any"
                          type="number"
                          value={ingredient.weightGrams}
                        />
                      </div>
                    </div>
                  ))}
                </div>

                <div className="mt-2">
                  <Button
                    className="min-h-[var(--touch-target-min)] px-3 text-sm"
                    onClick={() => {
                      setField(
                        "ingredientGroups",
                        form.ingredientGroups.map((entry) =>
                          entry.id === group.id
                            ? {
                                ...entry,
                                ingredients: [
                                  ...entry.ingredients,
                                  createEmptyIngredient(),
                                ],
                              }
                            : entry
                        )
                      );
                    }}
                    type="button"
                    variant="outline"
                  >
                    <VisualIcon aria-hidden="true" icon={Plus} size={14} />
                    Add Ingredient
                  </Button>
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-3">
          <Button
            className="min-h-[var(--touch-target-min)] px-3 text-sm"
            onClick={() => {
              setField("ingredientGroups", [
                ...form.ingredientGroups,
                createEmptyIngredientGroup(),
              ]);
            }}
            type="button"
            variant="outline"
          >
            <VisualIcon aria-hidden="true" icon={Plus} size={14} />
            Add Group
          </Button>
        </div>
      </div>
    </ModalShell>
  );
}
