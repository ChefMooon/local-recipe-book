import { ArrowCounterClockwise, Check, PencilSimple, X } from "@phosphor-icons/react";
import { useEffect, useId, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { VisualIcon } from "@/components/ui/icon";

type IngredientRowProps = {
  display: string;
  notes?: string | null;
  isEstimate?: boolean;
  needsWeightPrompt?: boolean;
  canEditWeight?: boolean;
  hasUserWeight?: boolean;
  currentGramsForDisplay?: number | null;
  maxWeightGrams?: number;
  isScaled?: boolean;
  baseServings?: number;
  isEditing?: boolean;
  isSaving?: boolean;
  error?: string | null;
  writesLocked?: boolean;
  name?: string;
  onStartEdit?: () => void;
  onCancelEdit?: () => void;
  onSaveWeight?: (grams: number) => void;
  onClearWeight?: () => void;
};

function IconAction({ label, tooltip, disabledReason, pending, onClick, children }: {
  label: string; tooltip: string; disabledReason?: string; pending?: boolean; onClick: () => void; children: React.ReactNode;
}) {
  const id = useId();
  return <Tooltip>
    <TooltipTrigger asChild>
      <button aria-label={label} aria-busy={pending || undefined} aria-disabled={disabledReason ? true : undefined} aria-describedby={disabledReason ? id : undefined} disabled={pending}
        className="inline-flex min-h-[var(--touch-target-compact)] min-w-[var(--touch-target-compact)] items-center justify-center rounded-btn text-text-muted transition-colors hover:bg-green-pale hover:text-green focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
        onClick={(event) => { event.preventDefault(); if (!disabledReason) onClick(); }} type="button">
        {children}
      </button>
    </TooltipTrigger>
    <TooltipContent id={disabledReason ? id : undefined}>{disabledReason ?? tooltip}</TooltipContent>
  </Tooltip>;
}

export function IngredientRow(props: IngredientRowProps) {
  const { display, notes, isEstimate, needsWeightPrompt, canEditWeight, hasUserWeight, currentGramsForDisplay, maxWeightGrams = 100000,
    isScaled, baseServings, isEditing, isSaving, error, writesLocked, name = display, onStartEdit, onCancelEdit,
    onSaveWeight, onClearWeight } = props;
  const id = useId();
  const [value, setValue] = useState(currentGramsForDisplay == null ? "" : String(Number(currentGramsForDisplay.toFixed(1))));
  const [validationError, setValidationError] = useState<string | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const wasEditingRef = useRef(false);
  useEffect(() => {
    if (isEditing) {
      setValue(currentGramsForDisplay == null ? "" : String(Number(currentGramsForDisplay.toFixed(1))));
      wasEditingRef.current = true;
      inputRef.current?.select();
    } else if (wasEditingRef.current) {
      wasEditingRef.current = false;
      requestAnimationFrame(() => triggerRef.current?.focus());
    }
  }, [currentGramsForDisplay, isEditing]);
  const submit = () => {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed <= 0 || parsed > maxWeightGrams) { setValidationError(`Enter a weight greater than 0 g and no more than ${maxWeightGrams} g.`); return; }
    setValidationError(null);
    onSaveWeight?.(parsed);
  };
  const visibleError = error ?? validationError;
  const lockedReasonId = `${id}-weight-write-locked`;
  const errorId = `${id}-weight-error`;
  return <li className="flex flex-wrap items-center justify-between gap-2 py-2 text-[0.9rem] text-text">
    <span className="min-w-0 flex-1 tabular-nums">{display}</span>
    <span className="flex flex-wrap items-center justify-end gap-2">
      {notes ? <span className="text-sm font-semibold text-text-muted">{notes}</span> : null}
      {isEstimate ? <span className="rounded-chip border border-[var(--border)] bg-[var(--muted)] px-2 py-0.5 text-xs font-semibold text-[var(--muted-foreground)]">Estimate</span> : null}
      {canEditWeight && !isEditing ? needsWeightPrompt ? <Tooltip><TooltipTrigger asChild><Button aria-disabled={writesLocked || undefined} aria-describedby={writesLocked ? lockedReasonId : undefined} className="min-h-[var(--touch-target-compact)]" onClick={() => !writesLocked && onStartEdit?.()} ref={(node) => { if (node) triggerRef.current = node; }} size="sm" type="button" variant="ghost">Add weight</Button></TooltipTrigger>{writesLocked ? <TooltipContent id={lockedReasonId}>Connect to the server to edit weights.</TooltipContent> : null}</Tooltip> : <Tooltip><TooltipTrigger asChild>
        <button aria-label={`${isEstimate ? "Set" : "Edit"} gram weight for ${name}`} aria-disabled={writesLocked || undefined} aria-describedby={writesLocked ? lockedReasonId : undefined}
          className="inline-flex min-h-[var(--touch-target-compact)] min-w-[var(--touch-target-compact)] items-center justify-center rounded-btn text-text-muted transition-colors hover:bg-green-pale hover:text-green focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
          onClick={() => !writesLocked && onStartEdit?.()} ref={(node) => { if (node) triggerRef.current = node; }} type="button"><VisualIcon aria-hidden="true" icon={PencilSimple} size={16} /></button>
      </TooltipTrigger><TooltipContent id={writesLocked ? lockedReasonId : undefined}>{writesLocked ? "Connect to the server to edit weights." : isEstimate ? "Set gram weight" : "Edit gram weight"}</TooltipContent></Tooltip> : null}
      {canEditWeight && isEditing ? <span className="flex w-full flex-wrap items-center justify-end gap-1">
        <Input aria-label={`Weight in grams for ${name}`} aria-invalid={Boolean(visibleError)} aria-describedby={visibleError ? errorId : undefined}
          autoFocus className="h-8 w-24 tabular-nums" disabled={isSaving} inputMode="decimal" onChange={(event) => { setValue(event.target.value); setValidationError(null); }} onKeyDown={(event) => {
            if (event.key === "Enter") { event.preventDefault(); submit(); }
            if (event.key === "Escape") { event.preventDefault(); onCancelEdit?.(); }
          }} ref={inputRef} type="number" min="0.1" step="any" value={value} />
        <span className="text-sm text-text-muted">g</span>
        <IconAction label={`Save gram weight for ${name}`} tooltip="Save weight" pending={isSaving} disabledReason={writesLocked ? "Connect to the server to edit weights." : undefined} onClick={submit}><VisualIcon aria-hidden="true" icon={Check} size={16} /></IconAction>
        <IconAction label="Cancel weight edit" tooltip="Cancel" pending={isSaving} onClick={() => onCancelEdit?.()}><VisualIcon aria-hidden="true" icon={X} size={16} /></IconAction>
        {hasUserWeight ? <IconAction label={`Clear custom weight for ${name}`} tooltip="Clear custom weight" pending={isSaving} disabledReason={writesLocked ? "Connect to the server to edit weights." : undefined} onClick={() => onClearWeight?.()}><VisualIcon aria-hidden="true" icon={ArrowCounterClockwise} size={16} /></IconAction> : null}
        {isScaled ? <span className="w-full text-right text-xs text-text-muted">Saved for {baseServings} servings.</span> : null}
        {visibleError ? <p className="w-full text-right text-sm text-[var(--destructive)]" id={errorId} role="alert">{visibleError}</p> : null}
      </span> : null}
    </span>
  </li>;
}
