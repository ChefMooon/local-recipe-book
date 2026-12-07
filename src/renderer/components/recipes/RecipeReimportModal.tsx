import { useCallback, useEffect, useState } from "react";
import type { ReimportPreviewPayload } from "@shared/schemas/recipe-schemas";
import type { RecipePayload } from "@/lib/api";
import { previewRecipeReimport } from "@/lib/api";
import { formatFraction } from "@/lib/fractions";
import { fromGrams } from "@/lib/recipe-units";
import { Button } from "@/components/ui/button";
import { ModalShell } from "@/components/ui/ModalShell";

function ingredientText(item: { quantity: number | null; unit: string | null; packageSizeLabel?: string | null; name: string }) {
  const quantity = item.quantity == null ? "" : formatFraction(item.quantity);
  const packageSize = item.packageSizeLabel ? `(${item.packageSizeLabel})` : "";
  return [quantity, item.unit, packageSize, item.name].filter(Boolean).join(" ");
}

function formatWeight(grams: number) {
  const formatted = fromGrams(grams);
  return `${formatted.quantity} ${formatted.unit}`;
}

export function RecipeReimportModal({ recipe, open, writesLocked, isApplying = false, onClose, onApply }: {
  recipe: RecipePayload; open: boolean; writesLocked: boolean; isApplying?: boolean; onClose: () => void;
  onApply: (preview: ReimportPreviewPayload) => Promise<void>;
}) {
  const [preview, setPreview] = useState<ReimportPreviewPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [controllerKey, setControllerKey] = useState(0);
  const load = useCallback(async (signal: AbortSignal) => {
    setLoading(true); setError(null); setApplyError(null); setPreview(null);
    try {
      const nextPreview = await previewRecipeReimport(recipe.id, { signal });
      if (!signal.aborted) setPreview(nextPreview);
    }
    catch (cause) { if (!signal.aborted) setError(cause instanceof Error ? cause.message : "Could not fetch the source recipe."); }
    finally { if (!signal.aborted) setLoading(false); }
  }, [recipe.id]);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [open, controllerKey, load]);
  const reimported = preview?.ingredients ?? [];
  const empty = Boolean(preview && reimported.length === 0);
  const closeDisabled = isApplying && !writesLocked;
  const confirmApply = async () => {
    if (!preview) return;
    setApplyError(null);
    try { await onApply(preview); }
    catch (cause) { setApplyError(cause instanceof Error ? cause.message : "Could not replace the ingredients. Try again."); }
  };
  return <ModalShell open={open} onClose={onClose} title="Re-import recipe" subtitle={`Review the latest ingredients from ${(() => { try { return new URL(recipe.sourceUrl ?? "").host; } catch { return "the source"; } })()}.`}
    className="w-full max-w-3xl" bodyClassName="max-h-[65dvh] overflow-y-auto"
    closeDisabled={closeDisabled} footerRight={<><Button disabled={closeDisabled} onClick={() => { if (!closeDisabled) onClose(); }} type="button" variant="outline">Cancel</Button>
      <Button disabled={loading || isApplying || empty || Boolean(error) || writesLocked || !preview} onClick={() => void confirmApply()} type="button" variant="accent">{isApplying ? "Replacing..." : "Replace Ingredients"}</Button></>}>
    <div className="min-h-48 space-y-4">
      {loading ? <p className="flex min-h-48 items-center justify-center text-sm text-text-muted" role="status">Fetching latest ingredients...</p> : null}
      {error ? <div className="space-y-3" role="alert"><p>Could not fetch the latest ingredients. {error}</p><Button onClick={() => setControllerKey((key) => key + 1)} type="button" variant="outline">Try Again</Button></div> : null}
      {empty ? <p className="rounded-card border border-[var(--border)] bg-[var(--muted)] p-3 text-sm" role="alert">No ingredients were found on the source page. Your saved recipe has not been changed.</p> : null}
      {applyError ? <p role="alert">Could not replace the ingredients. {applyError}</p> : null}
      {preview && !empty ? <>
        <div className="grid gap-4 md:grid-cols-2">
          <section className="min-w-0 rounded-card border border-[var(--border)] bg-[var(--card)] p-3"><h3 className="font-semibold">Current ingredients</h3><ul className="mt-2 list-disc space-y-1 pl-5 text-sm">{recipe.ingredients.map((item) => <li key={item.id}>{ingredientText(item)}{item.userWeightGrams != null ? <span className="text-text-muted"> · {formatWeight(item.userWeightGrams)} custom</span> : item.parsedWeightGrams != null ? <span className="text-text-muted"> · {formatWeight(item.parsedWeightGrams)} parsed</span> : null}</li>)}</ul></section>
          <section className="min-w-0 rounded-card border border-[var(--border)] bg-[var(--card)] p-3"><h3 className="font-semibold">Re-imported ingredients</h3><ul className="mt-2 list-disc space-y-1 pl-5 text-sm">{reimported.map((item, index) => <li key={`${item.order}-${index}`}>{ingredientText(item)}{item.carriedUserWeight ? <span className="text-text-muted"> · {formatWeight(item.userWeightGrams!)} carried</span> : item.parsedWeightGrams != null ? <span className="text-text-muted"> · {formatWeight(item.parsedWeightGrams)} parsed</span> : null}</li>)}</ul></section>
        </div>
        {(preview.preservedWeights.length > 0 || preview.droppedWeights.length > 0 || preview.warnings.length > 0) ? <div className="space-y-2 rounded-card border border-[var(--border)] bg-[var(--muted)] p-3 text-sm">
          {preview.preservedWeights.length ? <section><h3 className="font-semibold">Kept custom weights</h3><ul>{preview.preservedWeights.map((item, index) => <li key={`${item.order}-${index}`}>{item.name} — {formatWeight(item.userWeightGrams)}</li>)}</ul></section> : null}
          {preview.droppedWeights.length ? <section><h3 className="font-semibold">Custom weights that will be removed</h3><ul>{preview.droppedWeights.map((item, index) => <li key={`${item.order}-${index}`}>{item.name} — {formatWeight(item.userWeightGrams)}</li>)}</ul></section> : null}
          {preview.warnings.map((warning, index) => <p key={index}>{warning}</p>)}
        </div> : null}
        <p className="text-sm text-text-muted">Meal plans, ratings, last-made history, and cook notes will stay unchanged.</p>
      </> : null}
    </div>
  </ModalShell>;
}
