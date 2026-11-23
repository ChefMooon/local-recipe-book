import { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  FilePlus,
  LinkSimple,
  Trash,
  X,
} from "@phosphor-icons/react";

import {
  buildTypeConfig,
  formatMealIngredient,
  getMealTypeDefinitionsForDate,
  toDateInputValue,
  type EditableMeal,
  type LinkedRecipeSummary,
} from "@/lib/calendar";
import { type RecipePayload } from "@/lib/api";
import { RECIPE_INGREDIENT_UNITS } from "@/lib/ingredient-units";
import { getPlatform } from "@/lib/platform";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type {
  MealIngredient,
  MealSubTypeDefinitionPayload,
  MealTypeProfilePayload,
} from "@shared/types";
import { CUISINE_OPTIONS, getCuisineLabel } from "@shared/api/constants";

import { DeleteConfirmationModal, type DeleteScope } from "./DeleteConfirmationModal";
import { RecipeSearchModal } from "./RecipeSearchModal";
import { AuthenticatedImage } from "@/components/ui/AuthenticatedImage";
import { ModalShell } from "@/components/ui/ModalShell";
import { Button } from "@/components/ui/button";
import { WriteLockFieldset } from "@/components/offline/WriteLockFieldset";
import { RepeatSection, defaultRepeatRule } from "./repeat/RepeatSection";
import type { RecurrenceRule } from "@shared/recurrence";

import styles from "./meal-plan.module.css";

type EditModalProps = {
  meal: EditableMeal;
  addContext?: "global" | "calendar-slot";
  mealSubTypes: MealSubTypeDefinitionPayload[];
  mealTypeProfiles: MealTypeProfilePayload[];
  onClose: () => void;
  onSave: (meal: EditableMeal) => Promise<void>;
  onDelete: (mealId: string) => Promise<void>;
  onSaveAsRecipe?: (meal: EditableMeal) => void;
  onUnlinkRecipe?: (meal: EditableMeal) => Promise<void>;
  onViewLinkedRecipe?: (recipeId: string) => void;
  onCreateRun?: (meal: EditableMeal, dates: Date[]) => Promise<void>;
  onDeleteRun?: (meal: EditableMeal, scope: "all" | "following" | "after") => Promise<void>;
  readOnly?: boolean;
};

export function EditModal({
  meal,
  addContext = "global",
  mealSubTypes,
  mealTypeProfiles,
  onClose,
  onSave,
  onDelete,
  onSaveAsRecipe,
  onUnlinkRecipe,
  onViewLinkedRecipe,
  onCreateRun,
  onDeleteRun,
  readOnly = false,
}: EditModalProps) {
  const [form, setForm] = useState<EditableMeal>({ ...meal });
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isUnlinking, setIsUnlinking] = useState(false);
  const [deleteError, setDeleteError] = useState<string | undefined>();
  const [recipeLinkError, setRecipeLinkError] = useState<string | null>(null);
  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState(false);
  const [showRecipeSearchModal, setShowRecipeSearchModal] = useState(false);
  const [isPhotoSectionOpen, setIsPhotoSectionOpen] = useState(false);
  const [repeatExpanded, setRepeatExpanded] = useState(false);
  const [repeatActive, setRepeatActive] = useState(false);
  const [repeatRule, setRepeatRule] = useState<RecurrenceRule>(() => defaultRepeatRule(meal.date));
  const [repeatDates, setRepeatDates] = useState<Date[]>([]);
  const [runError, setRunError] = useState<string | null>(null);
  const [runPending, setRunPending] = useState(false);
  const [confirmLargeRun, setConfirmLargeRun] = useState(false);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const largeRunConfirmRef = useRef<HTMLButtonElement | null>(null);

  const isLinked = form.recipeId !== null && form.linkedRecipe !== null;
  const isNewMeal = !form.id;
  const isCalendarSlotAdd = isNewMeal && addContext === "calendar-slot";
  const linkedRecipe = form.linkedRecipe;

  const setField = <K extends keyof EditableMeal>(
    key: K,
    value: EditableMeal[K]
  ) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const normalizeIngredientOrder = (ingredients: MealIngredient[]) =>
    ingredients.map((ingredient, index) => ({ ...ingredient, order: index }));

  const createEmptyIngredient = (order: number): MealIngredient => ({
    name: "",
    quantity: null,
    unit: null,
    group: null,
    notes: null,
    order,
  });

  // ── Ingredient row management ───────────────────────────────────────────
  const addIngredient = () => {
    setField("ingredients", [
      ...normalizeIngredientOrder(form.ingredients),
      createEmptyIngredient(form.ingredients.length),
    ]);
  };

  const removeIngredient = (index: number) => {
    setField(
      "ingredients",
      normalizeIngredientOrder(
        form.ingredients.filter((_, currentIndex) => currentIndex !== index)
      )
    );
  };

  const updateIngredient = (
    index: number,
    key: keyof Omit<MealIngredient, "order">,
    value: string | null
  ) => {
    const next = [...form.ingredients];
    next[index] = {
      ...next[index],
      [key]: value,
    };
    setField("ingredients", normalizeIngredientOrder(next));
  };

  // ── Instructions management ─────────────────────────────────────────────
  const addInstruction = () => {
    setField("instructions", [...form.instructions, ""]);
  };

  const updateInstruction = (index: number, value: string) => {
    const next = [...form.instructions];
    next[index] = value;
    setField("instructions", next);
  };

  const removeInstruction = (index: number) => {
    setField(
      "instructions",
      form.instructions.filter((_, i) => i !== index)
    );
  };

  const moveInstruction = (index: number, direction: "up" | "down") => {
    const next = [...form.instructions];
    const target = direction === "up" ? index - 1 : index + 1;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    setField("instructions", next);
  };

  const buildLinkedMeal = (
    currentMeal: EditableMeal,
    recipe: RecipePayload,
    options?: { servings?: number; personalNote?: string }
  ): EditableMeal => {
    const summary: LinkedRecipeSummary = {
      id: recipe.id,
      title: recipe.title,
      description: recipe.description,
      instructions: recipe.instructions,
      cookNotes: recipe.cookNotes,
      servings: recipe.servings,
      prepTime: recipe.prepTime,
      cookTime: recipe.cookTime,
      cuisine: recipe.cuisine,
      ingredients: recipe.ingredients.map((ingredient, index) => ({
        name: ingredient.name,
        quantity:
          ingredient.quantity === null || ingredient.quantity === undefined
            ? null
            : `${ingredient.quantity}`,
        unit: ingredient.unit,
        group: ingredient.group ?? null,
        notes: ingredient.notes,
        order: ingredient.order ?? index,
      })),
    };

    const metadataLines: string[] = [];
    if (options?.personalNote) {
      metadataLines.push(options.personalNote.trim());
    }

    return {
      ...currentMeal,
      name: recipe.title,
      servingsOverride:
        options?.servings && options.servings !== recipe.servings
          ? options.servings
          : null,
      recipeId: recipe.id,
      cuisine: recipe.cuisine,
      linkedRecipe: summary,
      notes:
        metadataLines.length > 0
          ? [currentMeal.notes.trim(), ...metadataLines]
              .filter((line) => line.length > 0)
              .join("\n")
          : currentMeal.notes,
    };
  };

  const mealTypes = getMealTypeDefinitionsForDate(form.date, mealTypeProfiles);
  const linkedCuisineLabel = getCuisineLabel(linkedRecipe?.cuisine);
  const isPhotoAttachSupported = getPlatform().runtime === "electron";
  const hasAssociatedMealType = mealTypes.some(
    (definition) => definition.slug === form.type && definition.enabled
  );
  const activePhotoSrc =
    form.photoDataUrl === null ? null : (form.photoDataUrl ?? form.photoUrl ?? null);
  const activePhotoLabel =
    form.photoFileName ?? (activePhotoSrc ? "Photo attached" : "No photo selected");
  const mealTypeConfig = buildTypeConfig(mealTypes);
  const typeConfig =
    mealTypeConfig[form.type] ?? {
      dot: "#6A7C91",
      text: "#31404F",
      label: form.mealTypeDefinition?.name ?? (form.type || "Select meal type"),
      enabled: true,
      sortOrder: Number.MAX_SAFE_INTEGER,
    };
  const selectableMealTypes = mealTypes.filter(
    (definition) => definition.enabled || definition.slug === form.type
  );
  const selectableMealSubTypes = mealSubTypes.filter(
    (definition) =>
      definition.enabled || definition.id === form.mealSubTypeDefinitionId
  );
  const hasRequiredMealFields = form.name.trim().length > 0 && form.type.trim().length > 0;
  const canCreateRun = isNewMeal && !!onCreateRun;
  const runDates = repeatDates;
  useEffect(() => {
    if (confirmLargeRun) largeRunConfirmRef.current?.focus();
  }, [confirmLargeRun]);
  const normalizeIngredientsForSubmit = (ingredients: MealIngredient[]) =>
    ingredients.map((ingredient) => ({
      ...ingredient,
      name: ingredient.name.trim(),
      quantity: ingredient.quantity?.trim() || null,
      notes: ingredient.notes?.trim() || null,
    }));

  const submitMeal = async () => {
    if (readOnly) return;
    const normalizedIngredients = normalizeIngredientsForSubmit(form.ingredients);
    if (canCreateRun && repeatActive && runDates.length > 0) {
      if (runDates.length > 25 && !confirmLargeRun) {
        setConfirmLargeRun(true);
        return;
      }
      setRunPending(true);
      setRunError(null);
      try {
        await onCreateRun?.(
          { ...form, name: form.name.trim(), ingredients: normalizedIngredients },
          runDates
        );
        onClose();
      } catch {
        setRunError("Couldn't create the repeated meals. Nothing was added. Try again.");
      } finally {
        setRunPending(false);
        setConfirmLargeRun(false);
      }
      return;
    }
    setIsSaving(true);
    try {
      await onSave({
        ...form,
        name: isLinked ? (form.linkedRecipe?.title ?? form.name) : form.name.trim(),
        ingredients: normalizedIngredients,
      });
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  const mealContextFields = (
    <div className={styles.formRow}>
      {!isCalendarSlotAdd ? (
        <div className={styles.formGroup}>
          <label className={styles.formLabel} htmlFor="meal-type-select">
            Meal Type
          </label>
          <select
            className={styles.formInput}
            id="meal-type-select"
            onChange={(event) => {
              const nextType = event.target.value as EditableMeal["type"];
              const definition =
                mealTypes.find((entry) => entry.slug === nextType) ?? null;
              setForm((current) => ({
                ...current,
                type: nextType,
                mealTypeDefinitionId: definition?.id ?? null,
                mealTypeDefinition: definition,
              }));
            }}
            value={form.type}
          >
            {isNewMeal ? <option value="">Select meal type</option> : null}
            {selectableMealTypes.map((definition) => (
              <option key={definition.id} value={definition.slug}>
                {definition.name}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <div className={styles.formGroup}>
        <label className={styles.formLabel} htmlFor="meal-sub-type-select">
          Sub-type
        </label>
        <select
          className={styles.formInput}
          id="meal-sub-type-select"
          onChange={(event) => {
            const nextId = event.target.value;
            const definition =
              selectableMealSubTypes.find((entry) => entry.id === nextId) ?? null;
            setForm((current) => ({
              ...current,
              mealSubTypeDefinitionId: definition?.id ?? null,
              mealSubTypeDefinition: definition,
            }));
          }}
          value={form.mealSubTypeDefinitionId ?? ""}
        >
          <option value="">None</option>
          {selectableMealSubTypes.map((definition) => (
            <option key={definition.id} value={definition.id}>
              {definition.name}
            </option>
          ))}
        </select>
      </div>
      {!isCalendarSlotAdd ? (
        <div className={styles.formGroup}>
          <label className={styles.formLabel} htmlFor="meal-day-input">
            Day
          </label>
          <input
            className={styles.formInput}
            id="meal-day-input"
            onChange={(event) => {
              const nextDate = new Date(`${event.target.value}T12:00:00`);
              if (!Number.isNaN(nextDate.getTime())) {
                setForm((current) => {
                  if (!isNewMeal || isCalendarSlotAdd || !current.type) {
                    return { ...current, date: nextDate };
                  }

                  const nextDefinition = getMealTypeDefinitionsForDate(
                    nextDate,
                    mealTypeProfiles
                  ).find(
                    (definition) =>
                      definition.slug === current.type && definition.enabled
                  );

                  return {
                    ...current,
                    date: nextDate,
                    type: nextDefinition ? current.type : "",
                    mealTypeDefinitionId: nextDefinition?.id ?? null,
                    mealTypeDefinition: nextDefinition ?? null,
                  };
                });
              }
            }}
            type="date"
            value={toDateInputValue(form.date)}
          />
        </div>
      ) : null}
    </div>
  );

  const mealPhotoSection = (
    <div className={styles.formGroup}>
      <button
        aria-controls="meal-photo-section"
        aria-expanded={isPhotoSectionOpen}
        className={styles.photoSectionToggle}
        onClick={() => setIsPhotoSectionOpen((current) => !current)}
        type="button"
      >
        <span>Meal Photo</span>
        <span className={styles.photoSectionToggleRight}>
          {activePhotoSrc ? (
            <span className={styles.photoAttachmentStatus}>Photo attached.</span>
          ) : null}
          <span className={styles.photoSectionToggleHint}>
            {isPhotoSectionOpen ? "Hide" : "Show"}
          </span>
        </span>
      </button>
      {isPhotoSectionOpen ? (
        <div className={styles.photoSectionContent} id="meal-photo-section">
          {activePhotoSrc ? (
            <div className="mb-2">
              <AuthenticatedImage
                alt={form.photoFileName ?? "Meal photo"}
                className={styles.photoPreviewImage}
                src={activePhotoSrc}
              />
            </div>
          ) : null}
          <div className={styles.photoInputRow}>
            <input
              accept="image/*"
              aria-label="Meal Photo"
              className={styles.photoFileInputHidden}
              disabled={!isPhotoAttachSupported}
              id="meal-photo-input"
              onChange={(event) => {
                const file = event.target.files?.[0] ?? null;
                void handlePhotoChange(file);
              }}
              ref={photoInputRef}
              type="file"
            />
            <button
              className={styles.photoFilePickerButton}
              disabled={!isPhotoAttachSupported}
              onClick={() => photoInputRef.current?.click()}
              type="button"
            >
              Choose File
            </button>
            <span className={styles.photoFileName} title={activePhotoLabel}>
              {activePhotoLabel}
            </span>
            {activePhotoSrc ? (
              <button
                className={styles.btnGhost}
                onClick={() => {
                  setField("photoDataUrl", null);
                  setField("photoUrl", null);
                  setField("photoFileName", null);
                }}
                type="button"
              >
                Remove Photo
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
      {!isPhotoAttachSupported ? (
        <span className={styles.formHint}>
          Photo attachment is available in the desktop app.
        </span>
      ) : null}
    </div>
  );

  const handleDeleteConfirm = async (scope: DeleteScope = "this") => {
    if (readOnly || !form.id) {
      return;
    }

    setIsDeleting(true);
    setDeleteError(undefined);

    try {
      if (scope === "this" || !onDeleteRun) await onDelete(form.id);
      else await onDeleteRun(form, scope);
      setShowDeleteConfirmation(false);
      onClose();
    } catch (error) {
      setDeleteError(
        error instanceof Error
          ? error.message
          : "Unable to delete meal. Please try again."
      );
    } finally {
      setIsDeleting(false);
    }
  };

  const handlePhotoChange = async (file: File | null) => {
    if (readOnly || !file) {
      return;
    }

    if (!file.type.startsWith("image/")) {
      return;
    }

    const reader = new FileReader();
    const result = await new Promise<string | null>((resolve) => {
      reader.onload = () =>
        resolve(typeof reader.result === "string" ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(file);
    });

    if (!result) {
      return;
    }

    setField("photoDataUrl", result);
    setField("photoFileName", file.name);
  };

  return (
    <>
      <ModalShell
        ariaLabel="Edit meal"
        bodyClassName={styles.modalShellBody}
        className={styles.modalPanel}
        closeLabel="Close dialog"
        open={!showDeleteConfirmation && !showRecipeSearchModal}
        onClose={() => {
          if (showRecipeSearchModal) {
            setShowRecipeSearchModal(false);
            return;
          }
          if (showDeleteConfirmation) {
            setShowDeleteConfirmation(false);
            return;
          }
          onClose();
        }}
        eyebrow={
          <span
            className={`${styles.modalTypeBadge} ${styles.modalShellTypeBadge}`}
            style={{ "--meal-type-color": typeConfig.dot } as React.CSSProperties}
          >
            {typeConfig.label}
          </span>
        }
        subtitle={form.date.toLocaleDateString("default", {
          weekday: "long",
          month: "long",
          day: "numeric",
        })}
        title={
          <span className={styles.modalTitleWithRun}>
            {isLinked ? "Edit linked meal" : "Edit meal"}
            {form.recurrenceRunId ? <span className={styles.repeatRunPill}>Repeat run</span> : null}
          </span>
        }
        footerLeft={
          <div className={styles.modalFooterSecondary}>
            {form.id && onSaveAsRecipe && !isLinked ? (
              <button
                aria-label="Save as Recipe"
                className={`${styles.btnSaveAsRecipe} ${styles.footerActionButton}`}
                disabled={readOnly || isSaving || !form.name.trim()}
                onClick={() =>
                  onSaveAsRecipe({
                    ...form,
                    name: form.name.trim(),
                    ingredients: normalizeIngredientsForSubmit(form.ingredients),
                  })
                }
                title="Save as Recipe"
                type="button"
              >
                <FilePlus aria-hidden="true" size={18} weight="regular" />
              </button>
            ) : null}
            {form.id ? (
              <button
                aria-label="Delete"
                className={`${styles.btnDelete} ${styles.footerActionButton}`}
                disabled={readOnly || isSaving || isDeleting}
                onClick={() => {
                  setDeleteError(undefined);
                  setShowDeleteConfirmation(true);
                }}
                title="Delete"
                type="button"
              >
                <Trash aria-hidden="true" size={18} weight="regular" />
              </button>
            ) : null}
            {!isLinked ? (
              <button
                aria-label="Link Recipe"
                className={`${styles.btnLinkRecipe} ${styles.footerActionButton}`}
                disabled={readOnly || isSaving || isDeleting}
                onClick={() => {
                  setRecipeLinkError(null);
                  setShowRecipeSearchModal(true);
                }}
                title="Link Recipe"
                type="button"
              >
                <LinkSimple aria-hidden="true" size={18} weight="regular" />
              </button>
            ) : null}
          </div>
        }
        footerRight={
          <div className={styles.modalFooterPrimary}>
            {recipeLinkError ? (
              <span className={styles.confirmationError} role="alert">
                {recipeLinkError}
              </span>
            ) : null}
            <Button
              className={styles.footerActionButton}
              onClick={onClose}
              type="button"
              variant="outline"
            >
              Cancel
            </Button>
            <button
              className={`${styles.btnSave} ${styles.footerActionButton}`}
              disabled={readOnly || isSaving || runPending || !hasRequiredMealFields || (canCreateRun && repeatActive && runDates.length === 0)}
              onClick={() => void submitMeal()}
              type="button"
            >
              {runPending ? "Creating…" : canCreateRun && repeatActive && runDates.length > 0 ? `Create ${runDates.length} meals` : isSaving ? "Saving..." : "Save Changes"}
            </button>
          </div>
        }
      >
        {hasAssociatedMealType ? (
          <div
            aria-hidden="true"
            className={styles.mealTypeColorBar}
            data-testid="meal-type-color-bar"
            style={{ "--meal-type-color": typeConfig.dot } as React.CSSProperties}
          />
        ) : null}
        <WriteLockFieldset className={styles.modalBody} locked={readOnly}>

              {/* ── Mode B: Recipe-linked header ─────────────────────── */}
              {isLinked && linkedRecipe ? (
                <div className={styles.linkedRecipeBanner}>
                  <span className={styles.linkedRecipeIcon}>📖</span>
                  <div className={styles.linkedRecipeBannerContent}>
                    <span className={styles.linkedRecipeLabel}>
                      Linked to <strong>{linkedRecipe.title}</strong>
                    </span>
                    <span className={styles.linkedRecipeMeta}>
                      Recipe serves {linkedRecipe.servings}
                      {linkedCuisineLabel ? ` · ${linkedCuisineLabel}` : ""}
                      {form.servingsOverride &&
                      form.servingsOverride !== linkedRecipe.servings
                        ? ` · This meal plans ${form.servingsOverride}`
                        : " · Using recipe servings"}
                    </span>
                  </div>
                  <div className={styles.linkedRecipeActions}>
                    {linkedRecipe.id ? (
                      <button
                        className={styles.btnViewRecipe}
                        onClick={() => {
                          onViewLinkedRecipe?.(linkedRecipe.id);
                        }}
                        type="button"
                      >
                        View Recipe
                      </button>
                    ) : null}
                    <button
                      className={styles.btnUnlink}
                      disabled={isUnlinking}
                      onClick={async () => {
                        if (readOnly || !onUnlinkRecipe) return;
                        setIsUnlinking(true);
                        try {
                          await onUnlinkRecipe(form);
                        } finally {
                          setIsUnlinking(false);
                        }
                      }}
                      type="button"
                    >
                      {isUnlinking ? "Unlinking..." : "Unlink"}
                    </button>
                  </div>
                </div>
              ) : null}

              {isLinked ? <>
              <div className={styles.formRow}>
                {!isCalendarSlotAdd ? (
                  <div className={styles.formGroup}>
                    <label className={styles.formLabel} htmlFor="meal-type-select">
                      Meal Type
                    </label>
                    <select
                      className={styles.formInput}
                      id="meal-type-select"
                      onChange={(event) => {
                        const nextType = event.target.value as EditableMeal["type"];
                        const definition =
                          mealTypes.find((entry) => entry.slug === nextType) ?? null;
                        setForm((current) => ({
                          ...current,
                          type: nextType,
                          mealTypeDefinitionId: definition?.id ?? null,
                          mealTypeDefinition: definition,
                        }));
                      }}
                      value={form.type}
                    >
                      {isNewMeal ? <option value="">Select meal type</option> : null}
                      {selectableMealTypes.map((definition) => (
                        <option key={definition.id} value={definition.slug}>
                          {definition.name}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : null}
                <div className={styles.formGroup}>
                  <label className={styles.formLabel} htmlFor="meal-sub-type-select">
                    Sub-type
                  </label>
                  <select
                    className={styles.formInput}
                    id="meal-sub-type-select"
                    onChange={(event) => {
                      const nextId = event.target.value;
                      const definition =
                        selectableMealSubTypes.find((entry) => entry.id === nextId) ??
                        null;
                      setForm((current) => ({
                        ...current,
                        mealSubTypeDefinitionId: definition?.id ?? null,
                        mealSubTypeDefinition: definition,
                      }));
                    }}
                    value={form.mealSubTypeDefinitionId ?? ""}
                  >
                    <option value="">None</option>
                    {selectableMealSubTypes.map((definition) => (
                      <option key={definition.id} value={definition.id}>
                        {definition.name}
                      </option>
                    ))}
                  </select>
                </div>
                {!isCalendarSlotAdd ? (
                  <div className={styles.formGroup}>
                    <label className={styles.formLabel} htmlFor="meal-day-input">
                      Day
                    </label>
                    <input
                      className={styles.formInput}
                      id="meal-day-input"
                      onChange={(event) => {
                        const nextDate = new Date(`${event.target.value}T12:00:00`);
                        if (!Number.isNaN(nextDate.getTime())) {
                          setForm((current) => {
                            if (!isNewMeal || isCalendarSlotAdd || !current.type) {
                              return { ...current, date: nextDate };
                            }

                            const nextDefinition = getMealTypeDefinitionsForDate(
                              nextDate,
                              mealTypeProfiles
                            ).find(
                              (definition) =>
                                definition.slug === current.type && definition.enabled
                            );

                            return {
                              ...current,
                              date: nextDate,
                              type: nextDefinition ? current.type : "",
                              mealTypeDefinitionId: nextDefinition?.id ?? null,
                              mealTypeDefinition: nextDefinition ?? null,
                            };
                          });
                        }
                      }}
                      type="date"
                      value={toDateInputValue(form.date)}
                    />
                  </div>
                ) : null}
              </div>

              <div className={styles.formGroup}>
                <button
                  aria-controls="meal-photo-section"
                  aria-expanded={isPhotoSectionOpen}
                  className={styles.photoSectionToggle}
                  onClick={() => setIsPhotoSectionOpen((current) => !current)}
                  type="button"
                >
                  <span>Meal Photo</span>
                  <span className={styles.photoSectionToggleRight}>
                    {activePhotoSrc ? (
                      <span className={styles.photoAttachmentStatus}>Photo attached.</span>
                    ) : null}
                    <span className={styles.photoSectionToggleHint}>
                      {isPhotoSectionOpen ? "Hide" : "Show"}
                    </span>
                  </span>
                </button>
                {isPhotoSectionOpen ? (
                  <div className={styles.photoSectionContent} id="meal-photo-section">
                    {activePhotoSrc ? (
                      <div className="mb-2">
                        <AuthenticatedImage
                          alt={form.photoFileName ?? "Meal photo"}
                          className={styles.photoPreviewImage}
                          src={activePhotoSrc}
                        />
                      </div>
                    ) : null}
                    <div className={styles.photoInputRow}>
                      <input
                        accept="image/*"
                        aria-label="Meal Photo"
                        className={styles.photoFileInputHidden}
                        disabled={!isPhotoAttachSupported}
                        id="meal-photo-input"
                        onChange={(event) => {
                          const file = event.target.files?.[0] ?? null;
                          void handlePhotoChange(file);
                        }}
                        ref={photoInputRef}
                        type="file"
                      />
                      <button
                        className={styles.photoFilePickerButton}
                        disabled={!isPhotoAttachSupported}
                        onClick={() => photoInputRef.current?.click()}
                        type="button"
                      >
                        Choose File
                      </button>
                      <span className={styles.photoFileName} title={activePhotoLabel}>
                        {activePhotoLabel}
                      </span>
                      {activePhotoSrc ? (
                        <button
                          className={styles.btnGhost}
                          onClick={() => {
                            setField("photoDataUrl", null);
                            setField("photoUrl", null);
                            setField("photoFileName", null);
                          }}
                          type="button"
                        >
                          Remove Photo
                        </button>
                      ) : null}
                    </div>
                  </div>
                ) : null}
                {!isPhotoAttachSupported ? (
                  <span className={styles.formHint}>
                    Photo attachment is available in the desktop app.
                  </span>
                ) : null}
              </div>
              </> : null}

              {/* ── Mode B: Read-only recipe display ────────────────── */}
              {isLinked && linkedRecipe ? (
                <>
                  <div className={styles.formGroup}>
                    <label className={styles.formLabel}>Meal Name</label>
                    <div className={styles.readOnlyValue}>{linkedRecipe.title}</div>
                  </div>

                  {linkedRecipe.description ? (
                    <div className={styles.formGroup}>
                      <label className={styles.formLabel}>Description</label>
                      <div className={styles.readOnlyValue}>{linkedRecipe.description}</div>
                    </div>
                  ) : null}

                  <div className={styles.linkedRecipeStatsRow}>
                    <div className={styles.linkedRecipeStatCard}>
                      <span className={styles.linkedRecipeStatLabel}>Recipe Servings</span>
                      <span className={styles.linkedRecipeStatValue}>{linkedRecipe.servings}</span>
                    </div>
                    {linkedCuisineLabel ? (
                      <div className={styles.linkedRecipeStatCard}>
                        <span className={styles.linkedRecipeStatLabel}>Cuisine</span>
                        <span className={styles.linkedRecipeStatValue}>{linkedCuisineLabel}</span>
                      </div>
                    ) : null}
                    <div className={styles.linkedRecipeStatCard}>
                      <span className={styles.linkedRecipeStatLabel}>Prep</span>
                      <span className={styles.linkedRecipeStatValue}>
                        {linkedRecipe.prepTime ? `${linkedRecipe.prepTime} min` : "—"}
                      </span>
                    </div>
                    <div className={styles.linkedRecipeStatCard}>
                      <span className={styles.linkedRecipeStatLabel}>Cook</span>
                      <span className={styles.linkedRecipeStatValue}>
                        {linkedRecipe.cookTime ? `${linkedRecipe.cookTime} min` : "—"}
                      </span>
                    </div>
                  </div>

                  <div className={styles.formRow}>
                    <div className={styles.formGroup}>
                      <label className={styles.formLabel} htmlFor="meal-servings-override-input">
                        Planned Servings
                      </label>
                      <input
                        className={styles.formInput}
                        id="meal-servings-override-input"
                        min={1}
                        onChange={(event) => {
                          const nextValue = event.target.value;
                          const parsed =
                            nextValue === ""
                              ? linkedRecipe.servings
                              : Math.max(1, Math.floor(Number(nextValue) || 1));
                          setField(
                            "servingsOverride",
                            parsed === linkedRecipe.servings ? null : parsed
                          );
                        }}
                        type="number"
                        value={form.servingsOverride ?? linkedRecipe.servings}
                      />
                      <span className={styles.formHint}>
                        Set a custom serving count for this meal. Matching the recipe default resets the override.
                      </span>
                    </div>
                    <div className={styles.formGroup}>
                      <label className={styles.formLabel}>Effective Servings</label>
                      <div className={styles.readOnlyValue}>
                        {form.servingsOverride ?? linkedRecipe.servings}
                      </div>
                    </div>
                  </div>

                  <div className={styles.formGroup}>
                    <label className={styles.formLabel}>Ingredients</label>
                    <div className={styles.ingredientsList}>
                      {linkedRecipe.ingredients.map((ing, i) => (
                        <span className={styles.ingredientChip} key={`linked-ing-${i}`}>
                          {formatMealIngredient(ing)}
                        </span>
                      ))}
                      {linkedRecipe.ingredients.length === 0 ? (
                        <span className={styles.readOnlyEmpty}>No ingredients listed</span>
                      ) : null}
                    </div>
                  </div>

                  {linkedRecipe.instructions.length > 0 ? (
                    <div className={styles.formGroup}>
                      <label className={styles.formLabel}>Instructions</label>
                      <ol className={styles.instructionsList}>
                        {linkedRecipe.instructions.map((step, i) => (
                          <li className={styles.instructionReadOnly} key={`linked-step-${i}`}>
                            {step}
                          </li>
                        ))}
                      </ol>
                    </div>
                  ) : null}

                  {linkedRecipe.cookNotes ? (
                    <div className={styles.formGroup}>
                      <label className={styles.formLabel}>Recipe Notes</label>
                      <div className={styles.readOnlyValue}>{linkedRecipe.cookNotes}</div>
                    </div>
                  ) : null}

                  <div className={styles.formGroup}>
                    <label className={styles.formLabel} htmlFor="meal-notes-input">
                      Personal Note
                    </label>
                    <textarea
                      className={`${styles.formInput} ${styles.formTextarea}`}
                      id="meal-notes-input"
                      onChange={(event) => setField("notes", event.target.value)}
                      placeholder="Your own notes for this meal..."
                      value={form.notes}
                    />
                  </div>
                </>
              ) : (
                <>
                  {/* ── Mode A: Full standalone editing ─────────────── */}
                  <div className={styles.formGroup}>
                    <label className={styles.formLabel} htmlFor="meal-name-input">
                      Meal Name
                    </label>
                    <input
                      autoFocus
                      data-autofocus="true"
                      className={styles.formInput}
                      id="meal-name-input"
                      onChange={(event) => setField("name", event.target.value)}
                      placeholder="e.g. Lemon Ricotta Pancakes"
                      value={form.name}
                    />
                  </div>

                  <div className={styles.formGroup}>
                    <label
                      className={styles.formLabel}
                      htmlFor="meal-description-input"
                    >
                      Description
                    </label>
                    <textarea
                      className={`${styles.formInput} ${styles.formTextarea}`}
                      id="meal-description-input"
                      onChange={(event) => setField("description", event.target.value)}
                      placeholder="A short description of this meal..."
                      rows={2}
                      value={form.description}
                    />
                  </div>

                  {mealContextFields}
                  {canCreateRun ? (
                    <RepeatSection
                      disabled={readOnly || runPending}
                      active={repeatActive}
                      expanded={repeatExpanded}
                      onActiveChange={setRepeatActive}
                      mealType={form.type}
                      noun="meals"
                      onExpandedChange={(expanded) => { setRepeatExpanded(expanded); setConfirmLargeRun(false); setRunError(null); }}
                      onPreviewChange={setRepeatDates}
                      onRuleChange={setRepeatRule}
                      rule={repeatRule}
                      startDate={form.date}
                    />
                  ) : null}
                  {canCreateRun && activePhotoSrc ? <p className={styles.formHint}>Photos are not added to repeated meals.</p> : null}
                  {confirmLargeRun ? (
                    <div className={styles.runConfirmation}>
                      <p>This adds {runDates.length} meals, last on {runDates[runDates.length - 1]?.toLocaleDateString("en", { month: "long", day: "numeric", year: "numeric" })}.</p>
                      <Button ref={largeRunConfirmRef} disabled={runPending} onClick={() => void submitMeal()} type="button" variant="accent">Create {runDates.length} meals</Button>
                      <Button disabled={runPending} onClick={() => { setConfirmLargeRun(false); document.querySelector<HTMLButtonElement>(`[aria-controls="repeat-section-controls"]`)?.focus(); }} type="button" variant="outline">Back</Button>
                    </div>
                  ) : null}
                  {runError ? <p className={styles.confirmationError} role="alert">{runError}</p> : null}
                  {mealPhotoSection}

                  <div className={styles.formGroup}>
                    <label className={styles.formLabel} htmlFor="meal-cuisine-select">
                      Cuisine
                    </label>
                    <select
                      className={styles.formInput}
                      id="meal-cuisine-select"
                      onChange={(event) =>
                        setField("cuisine", event.target.value || null)
                      }
                      value={form.cuisine ?? ""}
                    >
                      <option value="">No cuisine</option>
                      {CUISINE_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className={styles.formRow}>
                    <div className={styles.formGroup}>
                      <label className={styles.formLabel} htmlFor="meal-servings-input">
                        Servings
                      </label>
                      <input
                        className={styles.formInput}
                        id="meal-servings-input"
                        min={1}
                        onChange={(event) =>
                          setField("servings", Math.max(1, Number(event.target.value) || 1))
                        }
                        type="number"
                        value={form.servings}
                      />
                    </div>
                    <div className={styles.formGroup}>
                      <label className={styles.formLabel} htmlFor="meal-prep-time-input">
                        Prep Time
                      </label>
                      <input
                        className={styles.formInput}
                        id="meal-prep-time-input"
                        min={0}
                        onChange={(event) =>
                          setField(
                            "prepTime",
                            event.target.value === "" ? null : Math.max(0, Number(event.target.value) || 0)
                          )
                        }
                        placeholder="min"
                        type="number"
                        value={form.prepTime ?? ""}
                      />
                    </div>
                    <div className={styles.formGroup}>
                      <label className={styles.formLabel} htmlFor="meal-cook-time-input">
                        Cook Time
                      </label>
                      <input
                        className={styles.formInput}
                        id="meal-cook-time-input"
                        min={0}
                        onChange={(event) =>
                          setField(
                            "cookTime",
                            event.target.value === "" ? null : Math.max(0, Number(event.target.value) || 0)
                          )
                        }
                        placeholder="min"
                        type="number"
                        value={form.cookTime ?? ""}
                      />
                    </div>
                  </div>

                  <div className={styles.formGroup}>
                    <label className={styles.formLabel} htmlFor="meal-notes-input">
                      Notes
                    </label>
                    <textarea
                      className={`${styles.formInput} ${styles.formTextarea}`}
                      id="meal-notes-input"
                      onChange={(event) => setField("notes", event.target.value)}
                      placeholder="Prep tips, variations, substitutions..."
                      value={form.notes}
                    />
                  </div>

                  <div className={styles.formGroup}>
                    <label className={styles.formLabel}>Ingredients</label>
                    <div className={styles.ingredientEditorGrid}>
                      {form.ingredients.length > 0 ? (
                        <>
                          <div className={styles.ingredientEditorHeader}>Qty</div>
                          <div className={styles.ingredientEditorHeader}>Unit</div>
                          <div className={styles.ingredientEditorHeader}>Ingredient</div>
                          <div className={styles.ingredientEditorHeader}>Notes</div>
                          <div className={styles.ingredientEditorHeader} />
                        </>
                      ) : null}
                      {form.ingredients.map((ingredient, index) => (
                        <>
                          <input
                            className={`${styles.formInput} ${styles.ingredientEditorInput}`}
                            key={`ingredient-qty-${index}`}
                            onBlur={(event) => {
                              const trimmed = event.target.value.trim() || null;
                              if (trimmed !== ingredient.quantity) {
                                updateIngredient(index, "quantity", trimmed);
                              }
                            }}
                            onChange={(event) =>
                              updateIngredient(index, "quantity", event.target.value || null)
                            }
                            placeholder="1"
                            value={ingredient.quantity ?? ""}
                          />
                          <select
                            className={`${styles.formInput} ${styles.ingredientEditorInput}`}
                            key={`ingredient-unit-${index}`}
                            onChange={(event) =>
                              updateIngredient(index, "unit", event.target.value || null)
                            }
                            value={ingredient.unit ?? ""}
                          >
                            <option value="">No unit</option>
                            {RECIPE_INGREDIENT_UNITS.map((unit) => (
                              <option key={unit.value} value={unit.value}>
                                {unit.label}
                              </option>
                            ))}
                          </select>
                          <input
                            className={`${styles.formInput} ${styles.ingredientEditorInput}`}
                            key={`ingredient-name-${index}`}
                            onChange={(event) => updateIngredient(index, "name", event.target.value)}
                            placeholder="Ingredient name"
                            value={ingredient.name}
                          />
                          <input
                            className={`${styles.formInput} ${styles.ingredientEditorInput}`}
                            key={`ingredient-notes-${index}`}
                            onBlur={(event) => {
                              const trimmed = event.target.value.trim() || null;
                              if (trimmed !== ingredient.notes) {
                                updateIngredient(index, "notes", trimmed);
                              }
                            }}
                            onChange={(event) =>
                              updateIngredient(index, "notes", event.target.value || null)
                            }
                            placeholder="optional"
                            value={ingredient.notes ?? ""}
                          />
                          <button
                            aria-label={`Remove ingredient ${index + 1}`}
                            className={styles.btnInstructionRemove}
                            key={`ingredient-remove-${index}`}
                            onClick={() => removeIngredient(index)}
                            title="Remove ingredient"
                            type="button"
                          >
                            <X aria-hidden="true" size={16} weight="regular" />
                          </button>
                        </>
                      ))}
                    </div>
                    {form.ingredients.length === 0 ? (
                      <span className={styles.readOnlyEmpty}>No ingredients yet.</span>
                    ) : null}
                    <button
                      className={styles.btnAddStep}
                      onClick={addIngredient}
                      type="button"
                    >
                      + Add Ingredient
                    </button>
                  </div>

                  <div className={styles.formGroup}>
                    <label className={styles.formLabel}>Instructions</label>
                    {form.instructions.length > 0 ? (
                      <ol className={styles.instructionEditorList}>
                        {form.instructions.map((step, index) => (
                          <li className={styles.instructionEditorRow} key={`step-${index}`}>
                            <span className={styles.instructionStepNum}>{index + 1}</span>
                            <input
                              className={`${styles.formInput} ${styles.instructionInput}`}
                              onChange={(e) => updateInstruction(index, e.target.value)}
                              placeholder={`Step ${index + 1}...`}
                              value={step}
                            />
                            <div className={styles.instructionActions}>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <button
                                aria-label={`Move instruction ${index + 1} up`}
                                className={styles.btnInstructionOrder}
                                disabled={index === 0}
                                onClick={() => moveInstruction(index, "up")}
                                title="Move up"
                                type="button"
                                  ><ArrowUp aria-hidden="true" size={16} weight="regular" /></button>
                                </TooltipTrigger>
                                <TooltipContent>Move up</TooltipContent>
                              </Tooltip>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <button
                                aria-label={`Move instruction ${index + 1} down`}
                                className={styles.btnInstructionOrder}
                                disabled={index === form.instructions.length - 1}
                                onClick={() => moveInstruction(index, "down")}
                                title="Move down"
                                type="button"
                                  ><ArrowDown aria-hidden="true" size={16} weight="regular" /></button>
                                </TooltipTrigger>
                                <TooltipContent>Move down</TooltipContent>
                              </Tooltip>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <button
                                aria-label={`Remove instruction ${index + 1}`}
                                className={styles.btnInstructionRemove}
                                onClick={() => removeInstruction(index)}
                                title="Remove step"
                                type="button"
                                  ><X aria-hidden="true" size={16} weight="regular" /></button>
                                </TooltipTrigger>
                                <TooltipContent>Remove step</TooltipContent>
                              </Tooltip>
                            </div>
                          </li>
                        ))}
                      </ol>
                    ) : null}
                    <button
                      className={styles.btnAddStep}
                      onClick={addInstruction}
                      type="button"
                    >
                      + Add Step
                    </button>
                  </div>

                </>
              )}
        </WriteLockFieldset>

      </ModalShell>

      <DeleteConfirmationModal
        error={deleteError}
        isLoading={isDeleting}
        isOpen={showDeleteConfirmation}
        mealName={form.name.trim()}
        onCancel={() => setShowDeleteConfirmation(false)}
        onConfirm={(scope) => void handleDeleteConfirm(scope)}
        run={form.id && form.recurrenceRunId && onDeleteRun ? { runId: form.recurrenceRunId, mealId: form.id } : undefined}
        writesDisabled={readOnly}
      />

      <RecipeSearchModal
        currentMealName={form.name}
        errorMessage={recipeLinkError}
        onClose={() => {
          setShowRecipeSearchModal(false);
          setRecipeLinkError(null);
        }}
        onSelectRecipe={async (recipe, servings, personalNote) => {
          const linkedMeal = buildLinkedMeal(form, recipe, {
            servings,
            personalNote,
          });

          setForm(linkedMeal);
          setRecipeLinkError(null);
          if (!linkedMeal.type.trim()) {
            setShowRecipeSearchModal(false);
            return;
          }
          setIsSaving(true);
          try {
            await onSave(linkedMeal);
            setShowRecipeSearchModal(false);
            onClose();
          } catch (error) {
            setRecipeLinkError(
              error instanceof Error
                ? error.message
                : "Unable to link recipe right now. Please try again."
            );
          } finally {
            setIsSaving(false);
          }
        }}
        open={showRecipeSearchModal}
        writesDisabled={readOnly}
      />
    </>
  );
}
