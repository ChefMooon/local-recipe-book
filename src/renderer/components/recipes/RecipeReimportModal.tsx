import { useCallback, useEffect, useState } from "react";
import { CaretDown, CaretUp, CheckCircle } from "@phosphor-icons/react";
import type { ReimportPreviewPayload } from "@shared/schemas/recipe-schemas";
import type { RecipePayload } from "@/lib/api";
import { previewRecipeReimport } from "@/lib/api";
import { formatIngredientText, formatIngredientWeight, ingredientsMatchSource, instructionsMatchSource } from "@/lib/reimport-match";
import { Button } from "@/components/ui/button";
import { VisualIcon } from "@/components/ui/icon";
import { ModalShell } from "@/components/ui/ModalShell";

export type ReimportSelection = { ingredients: boolean; instructions: boolean };

export function RecipeReimportModal({ recipe, open, writesLocked, isApplying = false, onClose, onApply }: {
  recipe: RecipePayload; open: boolean; writesLocked: boolean; isApplying?: boolean; onClose: () => void;
  onApply: (preview: ReimportPreviewPayload, selection: ReimportSelection) => Promise<void>;
}) {
  const [preview, setPreview] = useState<ReimportPreviewPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [selection, setSelection] = useState<ReimportSelection>({ ingredients: true, instructions: true });
  const [expandedComparison, setExpandedComparison] = useState({ ingredients: false, instructions: false });
  const [controllerKey, setControllerKey] = useState(0);
  const load = useCallback(async (signal: AbortSignal) => {
    setLoading(true); setError(null); setApplyError(null); setPreview(null); setExpandedComparison({ ingredients: false, instructions: false });
    try {
      const nextPreview = await previewRecipeReimport(recipe.id, { signal });
      if (!signal.aborted) {
        setPreview(nextPreview);
        setSelection({ ingredients: true, instructions: true });
      }
    } catch (cause) {
      if (!signal.aborted) setError(cause instanceof Error ? cause.message : "Could not fetch the source recipe.");
    } finally { if (!signal.aborted) setLoading(false); }
  }, [recipe.id]);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [open, controllerKey, load]);

  const ingredientsAvailable = Boolean(preview?.ingredients.length);
  const instructionsAvailable = Boolean((preview?.instructions ?? []).length);
  const ingredientsMatch = Boolean(preview && ingredientsMatchSource(recipe.ingredients, preview.ingredients));
  const instructionsMatch = Boolean(preview && instructionsMatchSource(recipe.instructions, preview.instructions));
  const ingredientsReplaceable = ingredientsAvailable && !ingredientsMatch;
  const instructionsReplaceable = instructionsAvailable && !instructionsMatch;
  const anyReplaceable = ingredientsReplaceable || instructionsReplaceable;
  const upToDate = Boolean(preview) && !anyReplaceable && (ingredientsMatch || instructionsMatch);
  const showIngredientsComparison = !ingredientsMatch || expandedComparison.ingredients;
  const showInstructionsComparison = !instructionsMatch || expandedComparison.instructions;
  const ingredientsChecked = ingredientsReplaceable && selection.ingredients;
  const instructionsChecked = instructionsReplaceable && selection.instructions;
  const hasSelection = ingredientsChecked || instructionsChecked;
  const closeDisabled = isApplying;
  const replace = async () => {
    if (!preview || !hasSelection || writesLocked || !anyReplaceable || loading || error || isApplying) return;
    setApplyError(null);
    try { await onApply(preview, { ingredients: ingredientsChecked, instructions: instructionsChecked }); }
    catch (cause) { setApplyError(cause instanceof Error ? cause.message : "Unknown error"); }
  };
  const footerMessage = applyError
    ? <span className="text-[var(--destructive)]" role="alert">Could not replace the selected content. {applyError}</span>
    : !preview ? null
      : upToDate ? "Already matches the source. Nothing to replace."
        : !anyReplaceable ? "Nothing to replace. Your saved recipe has not been changed."
          : writesLocked ? "Connect to the server to replace content."
          : !hasSelection ? "Select at least one section to replace."
            : ingredientsChecked && instructionsChecked ? "Will replace ingredients and instructions."
              : ingredientsChecked ? "Will replace ingredients only." : "Will replace instructions only.";
  const toggle = (key: keyof ReimportSelection) => setSelection((current) => ({ ...current, [key]: !current[key] }));
  const checkbox = (key: keyof ReimportSelection, available: boolean, label: string) => (
    <label className="flex min-h-[var(--touch-target-min)] items-center gap-2 rounded-btn px-2 font-semibold focus-within:ring-2 focus-within:ring-[var(--ring)]">
      <input aria-describedby={!available ? `${key}-availability` : undefined} aria-disabled={!available || isApplying || undefined}
        checked={available && selection[key]} className="h-4 w-4 shrink-0 accent-[var(--primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
        onChange={() => { if (available && !isApplying) toggle(key); }} type="checkbox" />
      {label}
    </label>
  );
  const host = (() => { try { return new URL(recipe.sourceUrl ?? "").host || "the source"; } catch { return "the source"; } })();

  const renderSectionHeader = (key: keyof ReimportSelection, available: boolean, label: string, matches: boolean) => {
    const expanded = expandedComparison[key];
    const comparisonId = `${key}-comparison`;
    return <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-base font-semibold">{matches ? label : checkbox(key, available, label)}</h3>
        {matches ? <span className="flex items-center gap-1 text-sm text-text-muted"><VisualIcon icon={CheckCircle} aria-hidden="true" size={18} /><span>Matches the source.</span></span> : null}
      </div>
      {matches ? <Button aria-label={`${expanded ? "Hide" : "Show"} comparison for ${label}`} aria-controls={comparisonId} aria-expanded={expanded} className="min-h-[var(--touch-target-compact)]" onClick={() => setExpandedComparison((current) => ({ ...current, [key]: !current[key] }))} type="button" variant="ghost" size="sm">
          <span aria-hidden="true">{expanded ? "Hide comparison" : "Show comparison"}</span> <span aria-hidden="true">{expanded ? <VisualIcon icon={CaretUp} size={16} /> : <VisualIcon icon={CaretDown} size={16} />}</span>
        </Button> : null}
    </div>;
  };
  return <ModalShell open={open} onClose={onClose} title="Re-import recipe" subtitle={upToDate ? `Compared with the latest version from ${host}.` : `Choose what to replace with the latest version from ${host}.`}
    className="w-full max-w-3xl" bodyClassName="max-h-[65dvh] overflow-y-auto" closeDisabled={closeDisabled}
    footerLeft={<div className="flex min-h-10 items-center text-sm text-[var(--foreground)]" id="reimport-footer-message">{footerMessage}</div>}
    footerRight={upToDate ? <Button disabled={closeDisabled} onClick={() => { if (!closeDisabled) onClose(); }} type="button" variant="accent">Close</Button> : <><Button disabled={closeDisabled} onClick={() => { if (!closeDisabled) onClose(); }} type="button" variant="outline">Cancel</Button>
      <Button aria-describedby={footerMessage && preview ? "reimport-footer-message" : undefined}
        aria-disabled={Boolean(preview && (writesLocked || !anyReplaceable || !hasSelection)) || undefined}
        className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50 min-w-[10rem]" disabled={loading || Boolean(error) || isApplying || !preview}
        onClick={() => void replace()} type="button" variant="accent">{isApplying ? "Replacing..." : "Replace Selected"}</Button></>}>
    <div className="space-y-4">
      {loading ? <p className="flex min-h-10 items-center text-sm text-text-muted" role="status">Fetching latest recipe...</p> : null}
      {error ? <div className="space-y-3" role="alert"><p>Could not fetch the latest recipe. {error}</p><Button onClick={() => setControllerKey((key) => key + 1)} type="button" variant="outline">Try Again</Button></div> : null}
      {preview ? <>
        <section className="min-w-0 rounded-card border border-[var(--border)] bg-[var(--card)] p-3">
          {renderSectionHeader("ingredients", ingredientsReplaceable, "Ingredients", ingredientsMatch)}
          {showIngredientsComparison ? <div className="grid gap-4 md:grid-cols-2" id="ingredients-comparison">
            <div className="min-w-0"><h4 className="font-semibold">Current ingredients</h4>{recipe.ingredients.length ? <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">{recipe.ingredients.map((item) => <li className="break-words" key={item.id}>{formatIngredientText(item)}{item.userWeightGrams != null ? <span className="text-text-muted"> · {formatIngredientWeight(item.userWeightGrams)} custom</span> : item.parsedWeightGrams != null ? <span className="text-text-muted"> · {formatIngredientWeight(item.parsedWeightGrams)} parsed</span> : null}</li>)}</ul> : <p className="mt-2 text-sm">No saved ingredients.</p>}</div>
            <div className="min-w-0"><h4 className="font-semibold">Re-imported ingredients</h4>{ingredientsAvailable ? <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">{preview.ingredients.map((item, index) => <li className="break-words" key={`${item.order}-${index}`}>{formatIngredientText(item)}{item.carriedUserWeight ? <span className="text-text-muted"> · {formatIngredientWeight(item.userWeightGrams!)} carried</span> : item.parsedWeightGrams != null ? <span className="text-text-muted"> · {formatIngredientWeight(item.parsedWeightGrams)} parsed</span> : null}</li>)}</ul> : <p className="mt-2 text-sm" id="ingredients-availability" role="status">No ingredients were found on the source page. Your saved ingredients will stay.</p>}</div>
          </div> : null}
          {(ingredientsChecked && (preview.preservedWeights.length || preview.droppedWeights.length) || preview.warnings.length) ? <div className="mt-3 space-y-2 rounded-card bg-[var(--muted)] p-3 text-sm">
            {ingredientsChecked && preview.preservedWeights.length ? <section><h4 className="font-semibold">Kept custom weights</h4><ul>{preview.preservedWeights.map((item, index) => <li key={`${item.order}-${index}`}>{item.name} — {formatIngredientWeight(item.userWeightGrams)}</li>)}</ul></section> : null}
            {ingredientsChecked && preview.droppedWeights.length ? <section><h4 className="font-semibold">Custom weights that will be removed</h4><ul>{preview.droppedWeights.map((item, index) => <li key={`${item.order}-${index}`}>{item.name} — {formatIngredientWeight(item.userWeightGrams)}</li>)}</ul></section> : null}
            {preview.warnings.map((warning, index) => <p key={index}>{warning}</p>)}
          </div> : null}
        </section>
        <section className="min-w-0 rounded-card border border-[var(--border)] bg-[var(--card)] p-3">
          {renderSectionHeader("instructions", instructionsReplaceable, "Instructions", instructionsMatch)}
          {showInstructionsComparison ? <div className="grid gap-4 md:grid-cols-2" id="instructions-comparison">
            <div className="min-w-0"><h4 className="font-semibold">Current instructions</h4>{recipe.instructions.length ? <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm">{recipe.instructions.map((step, index) => <li className="break-words" key={`${index}-${step}`}>{step}</li>)}</ol> : <p className="mt-2 text-sm">No saved steps.</p>}</div>
            <div className="min-w-0"><h4 className="font-semibold">Re-imported instructions</h4>{instructionsAvailable ? <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm">{preview.instructions.map((step, index) => <li className="break-words" key={`${index}-${step}`}>{step}</li>)}</ol> : <p className="mt-2 text-sm" id="instructions-availability" role="status">No steps were found on the source page. Your saved steps will stay.</p>}</div>
          </div> : null}
        </section>
        {preview ? <p className="text-sm text-text-muted">Meal plans, ratings, last-made history, and cook notes will stay unchanged.</p> : null}
      </> : null}
    </div>
  </ModalShell>;
}
