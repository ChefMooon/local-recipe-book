import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowClockwise, Star } from "@phosphor-icons/react";
import { convertIngredient, type UnitMode } from "@/lib/recipe-units";
import { formatFraction } from "@/lib/fractions";
import { getCompoundAmountLabel } from "@/lib/compound-measure";
import { annotateInstructionSteps } from "@/lib/recipe-instruction-annotations";
import { recipeKeys } from "@/lib/query-keys";
import { getCuisineLabel } from "@shared/api/constants";

import {
  createRecipe,
  type RecipeMadeHistoryPayload,
  type RecipeIterationPayload,
  updateRecipe,
  updateRecipeIngredientWeight,
  applyRecipeReimport,
  type RecipePayload,
} from "@/lib/api";
import type { ReimportApplyInput, ReimportPreviewPayload } from "@shared/schemas/recipe-schemas";
import { AddRecipeModal } from "@/components/recipes/AddRecipeModal";
import { DerivedRecipesModal } from "@/components/recipes/DerivedRecipesModal";
import { RecipeMadeHistoryModal } from "@/components/recipes/RecipeMadeHistoryModal";
import { RecipeDetailExportModal } from "@/components/recipes/RecipeDetailExportModal";
import { Button } from "@/components/ui/button";
import { VisualIcon } from "@/components/ui/icon";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { RecipeReimportModal, type ReimportSelection } from "@/components/recipes/RecipeReimportModal";
import { useToast } from "@/components/providers/toast-provider";

import { CookingMode } from "./CookingMode";
import { IngredientRow } from "./IngredientRow";
import { ServingsScaler } from "./ServingsScaler";
import { SourceBadge } from "./SourceBadge";
import { useOfflineLock } from "@/lib/offline/use-offline";

type RecipeDetailProps = {
  recipe: RecipePayload;
  madeHistory?: RecipeMadeHistoryPayload | null;
  isMadeHistoryLoading?: boolean;
  iterations?: RecipeIterationPayload[];
  isIterationsLoading?: boolean;
  initiallyEditing?: boolean;
  defaultView: "basic" | "detailed" | "cooking";
  defaultUnitMode: UnitMode;
  isDeleting?: boolean;
  onContextStateChange?: (state: {
    activeView: "basic" | "detailed" | "cooking";
    activeUnitMode: UnitMode;
    cookingStepNumber: number | null;
  }) => void;
  onDeleteRequest?: () => void;
};

function buildDuplicateDraft(source: RecipePayload): RecipePayload {
  const baseTitle = source.title.trim();
  return {
    ...source,
    id: `${source.id}-duplicate-draft`,
    title: `${baseTitle} (Copy)`,
    sourceRecipeId: source.id,
    sourceRecipe: {
      id: source.id,
      title: source.title,
    },
  };
}

const VIEW_LABELS = {
  basic: "Basic",
  detailed: "Annotated",
  cooking: "Cooking",
} as const;

export function RecipeDetail({
  recipe,
  madeHistory = null,
  isMadeHistoryLoading = false,
  iterations = [],
  isIterationsLoading = false,
  initiallyEditing = false,
  defaultView,
  defaultUnitMode,
  isDeleting = false,
  onContextStateChange,
  onDeleteRequest,
}: RecipeDetailProps) {
  const navigate = useNavigate();
  const offline = useOfflineLock();
  const writesLocked = offline.writesLocked;
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [view, setView] = useState<"basic" | "detailed" | "cooking">(defaultView);
  const [servings, setServings] = useState(recipe.servings);
  const [unitMode, setUnitMode] = useState<UnitMode>(defaultUnitMode);
  const [cookingStepNumber, setCookingStepNumber] = useState<number | null>(
    defaultView === "cooking" ? 1 : null
  );
  const [showEditModal, setShowEditModal] = useState(false);
  const [showDuplicateModal, setShowDuplicateModal] = useState(false);
  const [showDerivedRecipesModal, setShowDerivedRecipesModal] = useState(false);
  const [showMadeHistoryModal, setShowMadeHistoryModal] = useState(false);
  const [showRecipeExportModal, setShowRecipeExportModal] = useState(false);
  const [duplicateDraft, setDuplicateDraft] = useState<RecipePayload | null>(null);
  const [hasConsumedInitialEdit, setHasConsumedInitialEdit] = useState(false);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [isCreatingDuplicate, setIsCreatingDuplicate] = useState(false);
  const [editingIngredientId, setEditingIngredientId] = useState<string | null>(null);
  const [savingWeightId, setSavingWeightId] = useState<string | null>(null);
  const savingWeightRef = useRef(false);
  const [weightError, setWeightError] = useState<{ id: string; message: string } | null>(null);
  const [showReimportModal, setShowReimportModal] = useState(false);
  const [isApplyingReimport, setIsApplyingReimport] = useState(false);
  const cuisineLabel = getCuisineLabel(recipe.cuisine);

  useEffect(() => {
    setServings(recipe.servings);
  }, [recipe.id, recipe.servings]);

  useEffect(() => {
    setEditingIngredientId(null);
    setWeightError(null);
  }, [recipe.id]);

  useEffect(() => {
    if (unitMode !== "grams") {
      setEditingIngredientId(null);
      setWeightError(null);
    }
  }, [unitMode]);

  useEffect(() => setUnitMode(defaultUnitMode), [defaultUnitMode]);

  useEffect(() => {
    setHasConsumedInitialEdit(false);
  }, [recipe.id]);

  useEffect(() => {
    if (!initiallyEditing || hasConsumedInitialEdit || writesLocked) {
      return;
    }

    setShowEditModal(true);
    setHasConsumedInitialEdit(true);
  }, [hasConsumedInitialEdit, initiallyEditing, writesLocked]);

  useEffect(() => {
    if (!onContextStateChange) {
      return;
    }

    onContextStateChange({
      activeView: view,
      activeUnitMode: unitMode,
      cookingStepNumber,
    });
  }, [cookingStepNumber, onContextStateChange, unitMode, view]);

  useEffect(() => {
    if (iterations.length <= 1) {
      setShowDerivedRecipesModal(false);
    }
  }, [iterations.length]);

  const scale = servings / Math.max(1, recipe.servings);
  const recipeQueryKey = recipeKeys.detail(recipe.id);

  const ingredientDisplays = useMemo(
    () =>
      recipe.ingredients.map((ingredient) => {
        const scaledQuantity = ingredient.quantity == null ? null : ingredient.quantity * scale;
        const converted = convertIngredient(
          scaledQuantity,
          ingredient.unit,
          ingredient.name,
          unitMode,
          { userWeightGrams: ingredient.userWeightGrams, parsedWeightGrams: ingredient.parsedWeightGrams, packageSizeLabel: ingredient.packageSizeLabel, scale }
        );
        const compoundAmountLabel = unitMode === "original" && scale === 1
          ? getCompoundAmountLabel(ingredient)
          : null;
        const quantityPart =
          converted.quantity != null
            ? `${converted.approximate ? "~" : ""}${converted.unit === "g" || converted.unit === "kg" ? String(converted.quantity) : formatFraction(converted.quantity)}`
            : "";
        const amountText = compoundAmountLabel ?? (quantityPart
          ? [quantityPart, converted.unit ?? ""].filter(Boolean).join(" ")
          : null);
        const display = [compoundAmountLabel ?? quantityPart, compoundAmountLabel ? "" : converted.unit ?? "", converted.packageSizeLabel ? `(${converted.packageSizeLabel})` : "", ingredient.name]
          .filter(Boolean)
          .join(" ");

        return {
          id: ingredient.id,
          name: ingredient.name,
          amountText,
          display,
          notes: ingredient.notes,
          group: ingredient.group?.trim() ?? "",
          isEstimate: converted.approximate,
          needsWeightPrompt: converted.needsWeightPrompt,
          canEditWeight: unitMode === "grams",
          hasUserWeight: ingredient.userWeightGrams != null,
          currentGramsForDisplay: converted.unit === "kg" && converted.quantity != null ? converted.quantity * 1000 : converted.unit === "g" ? converted.quantity : null,
          parsedWeightGrams: ingredient.parsedWeightGrams,
        };
      }),
    [recipe.ingredients, scale, unitMode]
  );

  const detailedInstructionSteps = useMemo(
    () =>
      annotateInstructionSteps(
        recipe.instructions,
        ingredientDisplays.map((ingredient) => ({
          ingredientId: ingredient.id,
          ingredientName: ingredient.name,
          amountText: ingredient.amountText,
        }))
      ),
    [ingredientDisplays, recipe.instructions]
  );
  async function saveIngredientWeight(ingredientId: string, grams: number | null): Promise<void> {
    if (writesLocked || savingWeightRef.current) return;
    savingWeightRef.current = true;
    setSavingWeightId(ingredientId);
    setWeightError(null);
    try {
      const updated = await updateRecipeIngredientWeight(recipe.id, ingredientId, grams == null ? null : grams / scale);
      queryClient.setQueryData(recipeQueryKey, updated);
      queryClient.setQueryData(recipeKeys.all, (current: RecipePayload[] | undefined) =>
        current ? current.map((entry) => entry.id === updated.id ? updated : entry) : current);
      setEditingIngredientId(null);
    } catch {
      setWeightError({ id: ingredientId, message: "Could not save weight. Check your connection and try again." });
    } finally {
      savingWeightRef.current = false;
      setSavingWeightId(null);
    }
  }

  async function handleApplyReimport(preview: ReimportPreviewPayload, selection: ReimportSelection): Promise<void> {
    if (writesLocked) return;
    setIsApplyingReimport(true);
    try {
      const input: ReimportApplyInput = {
        ...(selection.ingredients ? { ingredients: preview.ingredients.map(({ name, quantity, unit, group, notes, order, packageSizeLabel, parsedWeightGrams, userWeightGrams, parseRaw, parseConfidence }) => ({ name, quantity, unit: unit as NonNullable<ReimportApplyInput["ingredients"]>[number]["unit"], group, notes, order, packageSizeLabel, parsedWeightGrams, userWeightGrams, parseRaw, parseConfidence })) } : {}),
        ...(selection.instructions ? { instructions: preview.instructions } : {}),
      };
      const updated = await applyRecipeReimport(recipe.id, input);
      queryClient.setQueryData(recipeQueryKey, updated);
      queryClient.setQueryData(recipeKeys.all, (current: RecipePayload[] | undefined) => current ? current.map((entry) => entry.id === updated.id ? updated : entry) : current);
      setShowReimportModal(false);
      toast({ title: selection.ingredients && selection.instructions ? "Recipe ingredients and instructions updated." : selection.ingredients ? "Recipe ingredients updated." : "Recipe instructions updated." });
    } finally {
      setIsApplyingReimport(false);
    }
  }
  const sourceRecipe = recipe.sourceRecipe;
  const derivedCount = iterations.length;
  const singleDerivedRecipe = derivedCount === 1 ? iterations[0] : null;
  const madeCount = madeHistory?.madeCount ?? 0;
  const displayedLastMadeAt = madeHistory?.lastMadeAt ?? recipe.lastMadeAt;

  async function handleSaveEdit(
    input: Parameters<typeof updateRecipe>[1]
  ): Promise<void> {
    if (writesLocked) return;
    setIsSavingEdit(true);
    try {
      const updated = await updateRecipe(recipe.id, input);
      queryClient.setQueryData(recipeQueryKey, updated);
      setServings(updated.servings);

      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: recipeQueryKey,
          refetchType: "active",
        }),
        queryClient.invalidateQueries({
          queryKey: recipeKeys.all,
          refetchType: "active",
        }),
      ]);

      setShowEditModal(false);
    } finally {
      setIsSavingEdit(false);
    }
  }

  async function handleToggleFavourite(nextValue: boolean): Promise<void> {
    if (writesLocked) return;
    const previousRecipe = recipe;
    const optimisticRecipe = { ...recipe, favourite: nextValue };

    queryClient.setQueryData(recipeQueryKey, optimisticRecipe);
    queryClient.setQueryData(recipeKeys.all, (current: RecipePayload[] | undefined) =>
      current?.map((entry) =>
        entry.id === recipe.id ? { ...entry, favourite: nextValue } : entry
      )
    );

    try {
      const updated = await updateRecipe(recipe.id, { favourite: nextValue });
      queryClient.setQueryData(recipeQueryKey, updated);
      queryClient.setQueryData(recipeKeys.all, (current: RecipePayload[] | undefined) =>
        current?.map((entry) =>
          entry.id === updated.id ? updated : entry
        )
      );
    } catch {
      queryClient.setQueryData(recipeQueryKey, previousRecipe);
      queryClient.setQueryData(recipeKeys.all, (current: RecipePayload[] | undefined) =>
        current?.map((entry) =>
          entry.id === previousRecipe.id ? previousRecipe : entry
        )
      );
    }
  }

  async function handleDuplicate(): Promise<void> {
    if (writesLocked) return;
    setDuplicateDraft(buildDuplicateDraft(recipe));
    setShowDuplicateModal(true);
  }

  async function handleSaveDuplicate(
    input: Parameters<typeof createRecipe>[0]
  ): Promise<void> {
    if (writesLocked) return;
    setIsCreatingDuplicate(true);
    try {
      const created = await createRecipe(input);
      queryClient.setQueryData(recipeKeys.detail(created.id), created);

      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: recipeKeys.all,
          refetchType: "active",
        }),
        queryClient.invalidateQueries({
          queryKey: recipeKeys.detail(recipe.id),
          refetchType: "active",
        }),
        queryClient.invalidateQueries({
          queryKey: recipeKeys.iterations(recipe.id),
          refetchType: "active",
        }),
      ]);

      setShowDuplicateModal(false);
      setDuplicateDraft(null);
      navigate(`/recipes/${created.id}`);
    } finally {
      setIsCreatingDuplicate(false);
    }
  }

  if (view === "cooking") {
    return (
      <CookingMode
        onClose={() => {
          setView("basic");
          setCookingStepNumber(null);
        }}
        onStepNumberChange={setCookingStepNumber}
        stepNumber={cookingStepNumber ?? 1}
        steps={recipe.instructions}
      />
    );
  }

  return (
    <div className="recipe-print-root space-y-5">
      <header className="recipe-print-hero rounded-[18px] border border-[rgba(59,94,69,0.1)] bg-white p-5 shadow-card md:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <p className="mb-1 text-sm font-extrabold uppercase tracking-[0.12em] text-orange">
              Recipe Library
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="recipe-print-title font-serif text-[2rem] font-bold leading-[1.12] text-text sm:text-[2.35rem]">
                {recipe.title}
              </h1>
              <button
                aria-label={`${recipe.favourite ? "Remove from" : "Add to"} favourites`}
                disabled={writesLocked}
                className={`print-hidden inline-flex min-h-10 items-center gap-1 rounded-full border px-2 py-1 text-sm transition-colors ${recipe.favourite ? "border-orange/30 bg-orange/10 text-orange" : "border-cream-dark bg-cream text-text-muted hover:border-orange/40 hover:text-orange"}`}
                onClick={() => void handleToggleFavourite(!recipe.favourite)}
                type="button"
              >
                <VisualIcon
                  aria-hidden="true"
                  icon={Star}
                  size={15}
                  weight={recipe.favourite ? "bold" : "regular"}
                />
                Favourite
              </button>
            </div>
            {recipe.description ? (
              <p className="recipe-print-description mt-2 text-sm text-text-muted">
                {recipe.description}
              </p>
            ) : (
              <p className="recipe-print-description mt-2 text-sm text-text-muted">
                Review ingredients, adjust servings, and cook with confidence.
              </p>
            )}
          </div>
          <div className="print-hidden mt-1 flex w-full flex-wrap gap-2 md:w-auto md:shrink-0">
            <Button asChild className="min-h-10" size="sm" type="button" variant="outline">
              <Link to="/recipes">Back to Recipes</Link>
            </Button>
            {(() => {
              let validSource = false;
              try { const parsed = new URL(recipe.sourceUrl ?? ""); validSource = parsed.protocol === "http:" || parsed.protocol === "https:"; } catch { /* hidden for invalid source URLs */ }
              return validSource ? <Tooltip><TooltipTrigger asChild>
                <Button aria-disabled={writesLocked || undefined} aria-describedby={writesLocked ? "reimport-locked-reason" : undefined}
                  className="min-h-10" onClick={() => !writesLocked && setShowReimportModal(true)} size="sm" type="button" variant="outline">
                  <VisualIcon aria-hidden="true" icon={ArrowClockwise} size={16} />Re-import
                </Button>
              </TooltipTrigger>{writesLocked ? <TooltipContent id="reimport-locked-reason">Connect to the server to re-import from source.</TooltipContent> : null}</Tooltip> : null;
            })()}
            <Button
              disabled={writesLocked}
              className="min-h-10"
              onClick={() => setShowEditModal(true)}
              size="sm"
              type="button"
              variant="default"
            >
              Edit
            </Button>
            <Button
              disabled={isCreatingDuplicate || writesLocked}
              className="min-h-10"
              onClick={() => void handleDuplicate()}
              size="sm"
              type="button"
              variant="outline"
            >
              {isCreatingDuplicate ? "Saving..." : "Duplicate"}
            </Button>
            <Button
              disabled={isDeleting || writesLocked}
              className="min-h-10"
              onClick={onDeleteRequest}
              size="sm"
              type="button"
              variant="accent"
            >
              {isDeleting ? "Deleting..." : "Delete"}
            </Button>
          </div>
        </div>
        <div className="recipe-print-meta mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-semibold text-text-muted">
          <SourceBadge
            origin={recipe.origin}
            sourceLabel={recipe.sourceLabel}
            sourceUrl={recipe.sourceUrl}
          />
          {recipe.difficulty ? (
            <span className="rounded-chip border border-cream-dark bg-cream px-2 py-0.5 text-sm font-bold uppercase tracking-[0.06em]">
              {recipe.difficulty}
            </span>
          ) : null}
          {cuisineLabel ? (
            <span className="rounded-chip border border-green/15 bg-green-pale px-2 py-0.5 text-sm font-bold uppercase tracking-[0.06em] text-green">
              {cuisineLabel}
            </span>
          ) : null}
          {recipe.prepTime != null ? (
            <span>Prep {recipe.prepTime}m</span>
          ) : null}
          {recipe.cookTime != null ? (
            <span>Cook {recipe.cookTime}m</span>
          ) : null}
          <span>&#9733; {recipe.rating ?? "-"}</span>
          <button
            className="inline-flex min-h-10 items-center rounded-chip border border-cream-dark bg-cream px-2 py-0.5 text-sm font-bold uppercase tracking-[0.06em] text-text transition-colors hover:border-green-light hover:text-green"
            onClick={() => setShowMadeHistoryModal(true)}
            type="button"
          >
            Last made: {displayedLastMadeAt ? new Date(displayedLastMadeAt).toLocaleDateString() : "Never"}
            {madeCount > 1 ? ` · ${madeCount}x` : ""}
          </button>
          {sourceRecipe ? (
            <Link
              className="inline-flex min-h-10 items-center rounded-chip border border-green/20 bg-green-pale px-2 py-0.5 text-sm font-bold uppercase tracking-[0.06em] text-green transition-colors hover:border-green/35"
              title={sourceRecipe.title}
              to={`/recipes/${sourceRecipe.id}`}
            >
              Source
            </Link>
          ) : null}
          {isIterationsLoading ? (
            <span className="rounded-chip border border-cream-dark bg-cream px-2 py-0.5 text-sm font-bold uppercase tracking-[0.06em] text-text-muted">
              Derived ...
            </span>
          ) : singleDerivedRecipe ? (
            <Link
              className="inline-flex min-h-10 items-center rounded-chip border border-green/20 bg-green-pale px-2 py-0.5 text-sm font-bold uppercase tracking-[0.06em] text-green transition-colors hover:border-green/35"
              title={singleDerivedRecipe.title}
              to={`/recipes/${singleDerivedRecipe.id}`}
            >
              Derived 1
            </Link>
          ) : derivedCount > 1 ? (
            <button
              className="inline-flex min-h-10 items-center rounded-chip border border-green/20 bg-green-pale px-2 py-0.5 text-sm font-bold uppercase tracking-[0.06em] text-green transition-colors hover:border-green/35"
              onClick={() => setShowDerivedRecipesModal(true)}
              type="button"
            >
              Derived {derivedCount}
            </button>
          ) : null}
        </div>
        <div className="print-only recipe-print-settings mt-3 text-[0.8rem] font-semibold text-text-muted">
          Yield: {servings} serving{servings === 1 ? "" : "s"} | Units: {unitMode === "grams" ? "Grams" : "Original"}
        </div>
      </header>

      <div className="print-hidden flex flex-wrap gap-2 rounded-[14px] border border-[rgba(59,94,69,0.08)] bg-white p-2 shadow-card">
        {(["basic", "detailed", "cooking"] as const).map((mode) => (
          <button
            key={mode}
            className={`min-h-10 rounded-[10px] border px-3 py-2 text-sm font-bold capitalize transition-colors ${
              view === mode
                ? "border-green bg-green text-white"
                : "border-cream-dark bg-cream text-text-muted hover:border-green-light hover:text-green"
            }`}
            onClick={() => {
              setView(mode);
              setCookingStepNumber(mode === "cooking" ? 1 : null);
            }}
            type="button"
          >
            {VIEW_LABELS[mode]}
          </button>
        ))}
        <button
          className="min-h-10 rounded-[10px] border border-cream-dark bg-cream px-3 py-2 text-sm font-bold text-text-muted transition-colors hover:border-green-light hover:text-green"
          onClick={() => setShowRecipeExportModal(true)}
          type="button"
        >
          Print / Export
        </button>
      </div>

      <div className="print-hidden">
        <ServingsScaler
          baseServings={recipe.servings}
          onServingsChange={setServings}
          onUnitModeChange={setUnitMode}
          servings={servings}
          unitMode={unitMode}
        />
      </div>

      <section className="recipe-print-section rounded-[18px] border border-[rgba(59,94,69,0.1)] bg-white p-5 shadow-card md:p-6">
        <p className="text-sm font-extrabold uppercase tracking-[0.12em] text-text-muted">
          Ingredients
        </p>
        <div className="recipe-print-groups mt-2 space-y-3">
          {Array.from(
            ingredientDisplays.reduce((acc, ingredient) => {
              const key = ingredient.group;
              const items = acc.get(key) ?? [];
              items.push(ingredient);
              acc.set(key, items);
              return acc;
            }, new Map<string, typeof ingredientDisplays>())
          ).map(([groupName, groupIngredients]) => (
            <div key={groupName || "ungrouped"}>
              {groupName ? (
                <h4 className="mb-1 text-sm font-bold uppercase tracking-[0.08em] text-text-muted">
                  {groupName}
                </h4>
              ) : null}
              <ul className="divide-y divide-cream-dark">
                {groupIngredients.map((ingredient) => (
                  <IngredientRow
                    canEditWeight={ingredient.canEditWeight}
                    currentGramsForDisplay={ingredient.currentGramsForDisplay}
                    maxWeightGrams={Math.min(100000, 100000 * scale)}
                    key={ingredient.id}
                    display={ingredient.display}
                    notes={ingredient.notes}
                    isEstimate={ingredient.isEstimate}
                    needsWeightPrompt={ingredient.needsWeightPrompt}
                    hasUserWeight={ingredient.hasUserWeight}
                    isScaled={scale !== 1}
                    baseServings={recipe.servings}
                    name={ingredient.name}
                    isEditing={editingIngredientId === ingredient.id}
                    isSaving={savingWeightId === ingredient.id}
                    error={weightError?.id === ingredient.id ? weightError.message : null}
                    writesLocked={writesLocked}
                    onStartEdit={() => { setWeightError(null); setEditingIngredientId(ingredient.id); }}
                    onCancelEdit={() => { setEditingIngredientId(null); setWeightError(null); }}
                    onSaveWeight={(grams) => void saveIngredientWeight(ingredient.id, grams)}
                    onClearWeight={() => void saveIngredientWeight(ingredient.id, null)}
                  />
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <RecipeMadeHistoryModal
        history={madeHistory}
        isLoading={isMadeHistoryLoading}
        onClose={() => setShowMadeHistoryModal(false)}
        open={showMadeHistoryModal}
        recipeTitle={recipe.title}
        writesLocked={writesLocked}
      />

      {showRecipeExportModal ? (
        <RecipeDetailExportModal
          iterations={iterations}
          onClose={() => setShowRecipeExportModal(false)}
          recipe={recipe}
          servings={servings}
          unitMode={unitMode}
        />
      ) : null}

      <section className="recipe-print-section rounded-[18px] border border-[rgba(59,94,69,0.1)] bg-white p-5 shadow-card md:p-6">
        <p className="text-sm font-extrabold uppercase tracking-[0.12em] text-text-muted">
          {view === "detailed" ? "Annotated Instructions" : "Instructions"}
        </p>
        {view === "detailed" ? (
          <p className="print-hidden mt-2 text-sm leading-relaxed text-text-muted">
            Matching ingredients show scaled amounts inline when the step text
            directly references them.
          </p>
        ) : null}
        <ol className="recipe-print-steps mt-3 list-decimal space-y-2.5 pl-5 text-[0.92rem] leading-relaxed text-text">
          {view === "detailed"
            ? detailedInstructionSteps.map((step, index) => (
                <li
                  key={`${index}-${step.parts.map((part) => part.type === "text" ? part.value : part.text).join("")}`}
                >
                  {step.parts.map((part, partIndex) => {
                    if (part.type === "text") {
                      return (
                        <span key={`text-${partIndex}`}>{part.value}</span>
                      );
                    }

                    return (
                      <span key={`${part.ingredientId}-${partIndex}`}>
                        {part.text}
                        <span className="ml-1 whitespace-nowrap rounded-full bg-green/10 px-1.5 py-0.5 text-sm font-semibold text-green">
                          {part.amountText}
                        </span>
                      </span>
                    );
                  })}
                </li>
              ))
            : recipe.instructions.map((step, index) => (
                <li key={`${index}-${step}`}>{step}</li>
              ))}
        </ol>
      </section>

      {recipe.cookNotes ? (
        <section className="recipe-print-section rounded-[18px] border border-[rgba(59,94,69,0.1)] bg-white p-5 shadow-card md:p-6">
          <p className="text-sm font-extrabold uppercase tracking-[0.12em] text-text-muted">
            Cook Notes
          </p>
          <p className="mt-2 whitespace-pre-line text-[0.92rem] leading-relaxed text-text">
            {recipe.cookNotes}
          </p>
        </section>
      ) : null}

      <AddRecipeModal
        key={recipe.id}
        initialRecipe={recipe}
        isSaving={isSavingEdit}
        onClose={() => {
          if (!isSavingEdit || writesLocked) {
            setShowEditModal(false);
          }
        }}
        onSave={handleSaveEdit}
        open={showEditModal}
        writesLocked={writesLocked}
      />

      <AddRecipeModal
        initialRecipe={duplicateDraft}
        isSaving={isCreatingDuplicate}
        onClose={() => {
          if (!isCreatingDuplicate || writesLocked) {
            setShowDuplicateModal(false);
            setDuplicateDraft(null);
          }
        }}
        onSave={handleSaveDuplicate}
        open={showDuplicateModal}
        writesLocked={writesLocked}
      />

      <DerivedRecipesModal
        iterations={iterations}
        onClose={() => setShowDerivedRecipesModal(false)}
        open={showDerivedRecipesModal}
      />

      <RecipeReimportModal
        isApplying={isApplyingReimport}
        onApply={handleApplyReimport}
        onClose={() => setShowReimportModal(false)}
        open={showReimportModal}
        recipe={recipe}
        writesLocked={writesLocked}
      />
    </div>
  );
}
