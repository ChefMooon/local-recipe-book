import { type UnitMode } from "@/lib/recipe-units";

type UnitToggleProps = {
  value: UnitMode;
  onChange: (value: UnitMode) => void;
};

export function UnitToggle({ value, onChange }: UnitToggleProps) {
  return (
    <div aria-label="Unit view" className="inline-flex rounded-[10px] border border-cream-dark bg-cream p-1" role="group">
      {(["original", "grams"] as const).map((mode) => (
        <button
          key={mode}
          className={`min-h-10 rounded-[8px] px-3 py-2 text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${
            value === mode
              ? "bg-green text-white"
              : "text-text-muted hover:bg-green-pale hover:text-green"
          }`}
          onClick={() => onChange(mode)}
          aria-pressed={value === mode}
          type="button"
        >
          {mode === "original" ? "Original" : "Grams"}
        </button>
      ))}
    </div>
  );
}
