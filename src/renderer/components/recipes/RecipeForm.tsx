"use client";

import { useId, useMemo, useState } from "react";

import { type CreateRecipeInput } from "@shared/types";
import {
  CUISINE_OPTIONS,
  CUISINE_VALUES,
  type CuisineValue,
} from "@shared/api/constants";
import { Button } from "@/components/ui/button";

type RecipeFormProps = {
  initialValue?: Partial<CreateRecipeInput>;
  onSubmit: (value: CreateRecipeInput) => Promise<void>;
};

export function RecipeForm({ initialValue, onSubmit }: RecipeFormProps) {
  const [title, setTitle] = useState(initialValue?.title ?? "");
  const [description, setDescription] = useState(initialValue?.description ?? "");
  const [servings, setServings] = useState(initialValue?.servings ?? 2);
  const [cuisine, setCuisine] = useState<CuisineValue | "">(
    initialValue?.cuisine ?? ""
  );
  const [ingredientsText, setIngredientsText] = useState(
    () =>
      initialValue?.ingredients
        ?.map((item) =>
          [item.quantity ?? "", item.unit ?? "", item.name, item.notes ?? ""]
            .join(" ")
            .trim()
        )
        .join("\n") ?? ""
  );
  const [instructionsText, setInstructionsText] = useState(
    () => initialValue?.instructions?.join("\n") ?? ""
  );
  const [tagsText, setTagsText] = useState(initialValue?.tags?.join(", ") ?? "");
  const [saving, setSaving] = useState(false);
  const idPrefix = useId();
  const titleId = `${idPrefix}-title`;
  const descriptionId = `${idPrefix}-description`;
  const servingsId = `${idPrefix}-servings`;
  const cuisineId = `${idPrefix}-cuisine`;
  const ingredientsId = `${idPrefix}-ingredients`;
  const instructionsId = `${idPrefix}-instructions`;
  const tagsId = `${idPrefix}-tags`;

  const ingredientLines = useMemo(
    () =>
      ingredientsText
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean),
    [ingredientsText]
  );

  const instructionLines = useMemo(
    () =>
      instructionsText
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean),
    [instructionsText]
  );

  async function handleSubmit() {
    setSaving(true);
    try {
      await onSubmit({
        title,
        description,
        servings,
        cuisine: cuisine || null,
        instructions: instructionLines,
        ingredientLines,
        tags: tagsText
          .split(",")
          .map((tag) => tag.trim())
          .filter(Boolean),
        origin: initialValue?.origin ?? "manual",
      });
      setTitle("");
      setDescription("");
      setIngredientsText("");
      setInstructionsText("");
      setTagsText("");
      setCuisine("");
    } finally {
      setSaving(false);
    }
  }

  const fieldClassName =
    "min-h-[var(--touch-target-min)] w-full rounded-md border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-sm text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]";

  return (
    <div className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--card)] p-4 text-[var(--foreground)]">
      <h2 className="text-lg font-semibold">Add Recipe</h2>
      <div>
        <label className="mb-1 block text-sm font-semibold text-[var(--muted-foreground)]" htmlFor={titleId}>
          Recipe title
        </label>
        <input
          className={fieldClassName}
          id={titleId}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="Recipe title"
          value={title}
        />
      </div>
      <div>
        <label className="mb-1 block text-sm font-semibold text-[var(--muted-foreground)]" htmlFor={descriptionId}>
          Description
        </label>
        <textarea
          className={fieldClassName}
          id={descriptionId}
          onChange={(event) => setDescription(event.target.value)}
          placeholder="Description"
          rows={2}
          value={description ?? ""}
        />
      </div>
      <div>
        <label className="mb-1 block text-sm font-semibold text-[var(--muted-foreground)]" htmlFor={servingsId}>
          Servings
        </label>
        <input
          className="min-h-[var(--touch-target-min)] w-28 rounded-md border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-sm text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
          id={servingsId}
          min={1}
          onChange={(event) => setServings(Number(event.target.value) || 1)}
          type="number"
          value={servings}
        />
      </div>
      <div>
        <label className="mb-1 block text-sm font-semibold text-[var(--muted-foreground)]" htmlFor={cuisineId}>
          Cuisine
        </label>
        <select
          className={fieldClassName}
          id={cuisineId}
          onChange={(event) => {
            const value = event.target.value;
            setCuisine(
              (CUISINE_VALUES as readonly string[]).includes(value)
                ? (value as CuisineValue)
                : ""
            );
          }}
          value={cuisine}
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
        <label className="mb-1 block text-sm font-semibold text-[var(--muted-foreground)]" htmlFor={ingredientsId}>
          Ingredients
        </label>
        <textarea
          className={fieldClassName}
          id={ingredientsId}
          onChange={(event) => setIngredientsText(event.target.value)}
          placeholder="Ingredients (one per line)"
          rows={6}
          value={ingredientsText}
        />
      </div>
      <div>
        <label className="mb-1 block text-sm font-semibold text-[var(--muted-foreground)]" htmlFor={instructionsId}>
          Instructions
        </label>
        <textarea
          className={fieldClassName}
          id={instructionsId}
          onChange={(event) => setInstructionsText(event.target.value)}
          placeholder="Instructions (one step per line)"
          rows={6}
          value={instructionsText}
        />
      </div>
      <div>
        <label className="mb-1 block text-sm font-semibold text-[var(--muted-foreground)]" htmlFor={tagsId}>
          Tags
        </label>
        <input
          className={fieldClassName}
          id={tagsId}
          onChange={(event) => setTagsText(event.target.value)}
          placeholder="Tags (comma separated)"
          value={tagsText}
        />
      </div>
      <Button
        className="min-h-[var(--touch-target-min)]"
        disabled={saving || !title || instructionLines.length === 0}
        onClick={() => void handleSubmit()}
        type="button"
        variant="default"
      >
        {saving ? "Saving..." : "Save recipe"}
      </Button>
    </div>
  );
}
