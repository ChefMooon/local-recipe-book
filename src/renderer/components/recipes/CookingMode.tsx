"use client";

import { useEffect, useState } from "react";

import { ModalShell } from "@/components/ui/ModalShell";

type CookingModeProps = {
  steps: string[];
  onClose: () => void;
  stepNumber: number;
  onStepNumberChange: (value: number) => void;
};

export function CookingMode({
  steps,
  onClose,
  stepNumber,
  onStepNumberChange,
}: CookingModeProps) {
  const [index, setIndex] = useState(Math.max(0, stepNumber - 1));

  useEffect(() => {
    setIndex(Math.max(0, stepNumber - 1));
  }, [stepNumber]);

  function setIndexAndStep(nextIndex: number) {
    setIndex(nextIndex);
    onStepNumberChange(nextIndex + 1);
  }

  return (
    <ModalShell
      ariaLabel="Cooking mode"
      bodyClassName="flex min-h-[calc(100dvh-8rem)] flex-col justify-between bg-[var(--overlay)] p-0 text-text"
      closeLabel="Exit cooking mode"
      hideFooter
      onClose={onClose}
      open
    >
      <div
        className="mx-auto flex h-full w-full max-w-3xl flex-1 flex-col justify-between"
        style={{
          paddingTop: "max(1rem, env(safe-area-inset-top))",
          paddingBottom: "max(1rem, env(safe-area-inset-bottom))",
          paddingLeft: "max(1rem, env(safe-area-inset-left))",
          paddingRight: "max(1rem, env(safe-area-inset-right))",
        }}
      >
        <div className="rounded-[18px] border border-[rgba(59,94,69,0.12)] bg-white p-5 shadow-lg md:p-6">
          <button
            className="mb-6 min-h-[var(--touch-target-min)] rounded-[10px] border border-cream-dark bg-cream px-3 py-2 text-sm font-bold text-text-muted transition-colors hover:border-green-light hover:text-green focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
            onClick={onClose}
            type="button"
          >
            Exit cooking mode
          </button>
          <p className="text-sm font-extrabold uppercase tracking-[0.12em] text-text-muted">
            Cooking Mode
          </p>
          <p className="mt-2 text-sm font-semibold text-text-muted">
            Step {index + 1} of {steps.length}
          </p>
          <p className="mt-4 break-words font-serif text-[clamp(1.25rem,5vw,1.9rem)] font-bold leading-[1.25] text-text">
            {steps[index]}
          </p>
        </div>
        <div className="mt-4 flex justify-between gap-3">
          <button
            className="min-h-[var(--touch-target-min)] rounded-[10px] border border-cream-dark bg-white px-4 py-2 text-sm font-bold text-text-muted shadow-card transition-colors hover:border-green-light hover:text-green focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50"
            disabled={index === 0}
            onClick={() => setIndexAndStep(Math.max(0, index - 1))}
            type="button"
          >
            Previous
          </button>
          <button
            className="min-h-[var(--touch-target-min)] rounded-[10px] bg-green px-4 py-2 text-sm font-bold text-white shadow-card transition-colors hover:bg-green-light focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50"
            disabled={index >= steps.length - 1}
            onClick={() =>
              setIndexAndStep(Math.min(steps.length - 1, index + 1))
            }
            type="button"
          >
            Next
          </button>
        </div>
      </div>
    </ModalShell>
  );
}
