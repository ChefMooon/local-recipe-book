import { useEffect, useState } from "react";

import { ModalShell } from "@/components/ui/ModalShell";
import { Button } from "@/components/ui/button";
import { getRunScopeCounts, type RunDeleteScope } from "@/lib/api";

import styles from "./meal-plan.module.css";

export type DeleteScope = "this" | RunDeleteScope;

type DeleteConfirmationModalProps = {
  mealName: string;
  isOpen: boolean;
  isLoading: boolean;
  writesDisabled?: boolean;
  error?: string;
  /** When set, the meal belongs to a repeat run and the user can pick how much to delete. */
  run?: { runId: string; mealId: string };
  onConfirm: (scope: DeleteScope) => void;
  onCancel: () => void;
};

type Counts = { all: number; following: number; after: number };

function plural(count: number) {
  return `${count} ${count === 1 ? "meal" : "meals"}`;
}

export function DeleteConfirmationModal({
  mealName,
  isOpen,
  isLoading,
  writesDisabled = false,
  error,
  run,
  onConfirm,
  onCancel,
}: DeleteConfirmationModalProps) {
  const [scope, setScope] = useState<DeleteScope>("this");
  const [counts, setCounts] = useState<Counts | null>(null);
  const runId = run?.runId;
  const mealId = run?.mealId;

  useEffect(() => {
    if (!isOpen || !runId || !mealId) return;
    let cancelled = false;
    setScope("this");
    setCounts(null);
    getRunScopeCounts(runId, mealId)
      .then((result) => { if (!cancelled) setCounts(result); })
      .catch(() => { if (!cancelled) setCounts(null); });
    return () => { cancelled = true; };
  }, [isOpen, runId, mealId]);

  const options: Array<{ value: DeleteScope; label: string; detail: string; count: number }> = [
    { value: "this", label: "Only this meal", detail: "The rest of the run stays as it is.", count: 1 },
  ];
  if (counts) {
    if (counts.after > 0) {
      options.push({ value: "following", label: "This and all following meals", detail: `${plural(counts.following)} from this date onward.`, count: counts.following });
      options.push({ value: "after", label: "Only the following meals", detail: `${plural(counts.after)} after this one. This meal stays.`, count: counts.after });
    }
    if (counts.all > counts.following) {
      options.push({ value: "all", label: "Every meal in this run", detail: `${plural(counts.all)}, including earlier and unscheduled ones.`, count: counts.all });
    }
  }
  const showScopes = options.length > 1;
  const selected = options.find((option) => option.value === scope) ?? options[0];
  const confirmLabel = selected.value === "this" ? "Delete Meal" : `Delete ${plural(selected.count)}`;

  return (
    <ModalShell
      ariaLabel="Delete meal confirmation"
      className={styles.confirmationPanel}
      closeDisabled={isLoading}
      closeLabel="Close delete confirmation"
      onClose={onCancel}
      open={isOpen}
      title={showScopes ? "Delete from repeat run?" : "Delete this meal?"}
      footerRight={
        <>
          <Button disabled={isLoading} onClick={onCancel} type="button" variant="outline">
            Keep
          </Button>
          <Button
            data-autofocus="true"
            disabled={isLoading || writesDisabled}
            onClick={() => { if (!writesDisabled) onConfirm(selected.value); }}
            type="button"
            variant="danger"
          >
            {isLoading ? "Deleting..." : confirmLabel}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className={styles.deleteMessageStack}>
          {(["this", "run"] as const).map((kind) => {
            const active = (selected.value === "this") === (kind === "this");
            return (
              <p
                aria-hidden={active ? undefined : true}
                className={`${styles.confirmationBody} ${styles.deleteMessage}`}
                data-active={active}
                key={kind}
              >
                {kind === "this" ? "This will permanently remove" : "This will permanently remove meals from the run starting with"}
                <strong> {mealName || "this meal"}</strong>
                {kind === "this" ? " from your meal plan." : ". Edited and moved meals in the run are included."}
              </p>
            );
          })}
        </div>
        {showScopes ? (
          <fieldset className={styles.deleteScopeGroup} disabled={isLoading}>
            <legend className={styles.deleteScopeLegend}>What should be deleted?</legend>
            {options.map((option) => (
              <label className={styles.deleteScopeOption} data-selected={option.value === selected.value} key={option.value}>
                <input
                  checked={option.value === selected.value}
                  name="delete-scope"
                  onChange={() => setScope(option.value)}
                  type="radio"
                  value={option.value}
                />
                <span>
                  <span className={styles.deleteScopeLabel}>{option.label}</span>
                  <span className={styles.deleteScopeDetail}>{option.detail}</span>
                </span>
              </label>
            ))}
          </fieldset>
        ) : null}
        {error ? <p className={styles.confirmationError}>{error}</p> : null}
      </div>
    </ModalShell>
  );
}
