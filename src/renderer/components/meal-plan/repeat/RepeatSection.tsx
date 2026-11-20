import { useEffect, useRef } from "react";
import { Check, Repeat } from "@phosphor-icons/react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { VisualIcon } from "@/components/ui/icon";
import {
  weekdayOf,
  type CivilDate,
  type RecurrenceRule,
  type Weekday,
} from "@shared/recurrence";

import { useRepeatPreview } from "./use-repeat-preview";
import styles from "./RepeatSection.module.css";

const WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

export function defaultRepeatRule(start: Date | null): RecurrenceRule {
  return { frequency: "week", interval: 1, weekdays: start ? [weekdayOf({
    year: start.getFullYear(), month: start.getMonth() + 1, day: start.getDate(),
  })] : [0], count: 4 };
}

type RepeatSectionProps = {
  startDate: Date | null;
  mealType: string;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  /** True once the user has opened Repeat; stays true while collapsed so the summary remains visible. */
  active: boolean;
  onActiveChange: (active: boolean) => void;
  rule: RecurrenceRule;
  onRuleChange: (rule: RecurrenceRule) => void;
  disabled: boolean;
  noun: string;
  excludeDateKeys?: Iterable<string>;
  onPreviewChange: (dates: Date[]) => void;
};

function civilDateInput(date: CivilDate) {
  return `${String(date.year).padStart(4, "0")}-${String(date.month).padStart(2, "0")}-${String(date.day).padStart(2, "0")}`;
}

export function RepeatSection({
  startDate, mealType, expanded, onExpandedChange, active, onActiveChange, rule, onRuleChange, disabled,
  noun, excludeDateKeys, onPreviewChange,
}: RepeatSectionProps) {
  const preview = useRepeatPreview(startDate, mealType, rule, excludeDateKeys);
  const weekdaysEdited = useRef(false);
  const previousStart = useRef<string | null | undefined>(undefined);
  const controlsRef = useRef<HTMLDivElement>(null);
  const intervalError = preview.errors.includes("interval");
  const weekdaysError = preview.errors.includes("weekdays");
  const countError = preview.errors.includes("count");
  const untilError = preview.errors.includes("until-before-start");

  useEffect(() => {
    // Keeps collapsed controls out of the tab order and accessibility tree.
    if (controlsRef.current) controlsRef.current.inert = !expanded;
  }, [expanded]);

  useEffect(() => onPreviewChange(preview.dates), [onPreviewChange, preview.dates]);

  useEffect(() => {
    const nextStart = startDate ? `${startDate.getFullYear()}-${startDate.getMonth()}-${startDate.getDate()}` : null;
    if (nextStart !== previousStart.current && !weekdaysEdited.current && rule.frequency === "week" && startDate) {
      onRuleChange({ ...rule, weekdays: [weekdayOf({ year: startDate.getFullYear(), month: startDate.getMonth() + 1, day: startDate.getDate() })] });
    }
    previousStart.current = nextStart;
  }, [startDate, rule, onRuleChange]);

  const update = (changes: Partial<RecurrenceRule>) => onRuleChange({ ...rule, ...changes } as RecurrenceRule);
  const toggleWeekday = (day: Weekday) => {
    weekdaysEdited.current = true;
    const weekdays = rule.weekdays ?? (startDate ? [weekdayOf({ year: startDate.getFullYear(), month: startDate.getMonth() + 1, day: startDate.getDate() })] : [0]);
    update({ weekdays: weekdays.includes(day) ? weekdays.filter((value) => value !== day) : [...weekdays, day].sort() });
  };

  const summaryText = noun === "copies"
    ? preview.summaryText.replace(/\bmeals?\b/, (match) => match === "meal" ? "copy" : "copies").replace(/\.$/, ". The original joins the run.")
    : preview.summaryText;

  return (
    <section className={styles.section}>
      <div className={styles.header}>
        <Button
          aria-controls="repeat-section-controls"
          aria-expanded={expanded}
          className={styles.disclosure}
          disabled={disabled}
          onClick={() => {
            if (!expanded) onActiveChange(true);
            onExpandedChange(!expanded);
          }}
          type="button"
          variant="ghost"
        >
          <VisualIcon aria-hidden="true" icon={Repeat} size={17} />
          <span>Repeat</span>
          <span className={styles.disclosureHint}>{expanded ? "Hide" : "Show"}</span>
        </Button>
        <p aria-live="polite" className={styles.summary} role="status">{active ? summaryText : ""}</p>
        {active ? (
          <Button className={styles.clearButton} disabled={disabled} onClick={() => { onActiveChange(false); onExpandedChange(false); }} type="button" variant="ghost">
            Remove repeat
          </Button>
        ) : null}
      </div>
      <div className={styles.collapse} data-expanded={expanded}>
        <div className={styles.controls} id="repeat-section-controls" ref={controlsRef}>
          {!startDate ? <p className={styles.noDateHint}>Pick a date to repeat this meal.</p> : null}
          <div className={styles.frequencyRow}>
            <label htmlFor="repeat-interval">Every</label>
            <Input
              aria-describedby={intervalError ? "repeat-interval-error" : undefined}
              aria-invalid={intervalError}
              className={styles.intervalInput}
              disabled={disabled || !startDate}
              id="repeat-interval"
              min={1}
              onChange={(event) => update({ interval: Number(event.target.value) })}
              type="number"
              value={rule.interval}
            />
            <label className={styles.srOnly} htmlFor="repeat-frequency">Repeat unit</label>
            <select
              className={styles.select}
              disabled={disabled || !startDate}
              id="repeat-frequency"
              onChange={(event) => update({ frequency: event.target.value as RecurrenceRule["frequency"] })}
              value={rule.frequency}
            >
              <option value="day">day{rule.interval === 1 ? "" : "s"}</option>
              <option value="week">week{rule.interval === 1 ? "" : "s"}</option>
              <option value="month">month{rule.interval === 1 ? "" : "s"}</option>
            </select>
            {intervalError ? <span className={styles.fieldError} id="repeat-interval-error">Enter an interval of at least 1.</span> : null}
          </div>
          {rule.frequency === "week" ? (
            <div
              aria-describedby={weekdaysError ? "repeat-weekdays-error" : undefined}
              aria-invalid={weekdaysError}
              aria-label="Repeat on weekdays"
              className={styles.weekdayGroup}
              role="group"
            >
              {WEEKDAY_LABELS.map((label, index) => {
                const selected = (rule.weekdays ?? (startDate ? [weekdayOf({ year: startDate.getFullYear(), month: startDate.getMonth() + 1, day: startDate.getDate() })] : [0])).includes(index as Weekday);
                return (
                  <button
                    aria-pressed={selected}
                    className={styles.weekdayChip}
                    disabled={disabled || !startDate}
                    key={label}
                    onClick={() => toggleWeekday(index as Weekday)}
                    type="button"
                  >
                    {selected ? <Check aria-hidden="true" size={14} weight="bold" /> : null}{label}
                  </button>
                );
              })}
            </div>
          ) : null}
          {weekdaysError ? <span className={styles.fieldError} id="repeat-weekdays-error">Choose at least one day.</span> : null}
          {rule.frequency === "month" && startDate?.getDate() === 31 ? (
            <p className={styles.monthHint}>In shorter months, this meal repeats on the last day.</p>
          ) : null}
          <fieldset className={styles.endsFieldset} disabled={disabled || !startDate}>
            <legend>Ends</legend>
            <label className={styles.radioLabel}>
              <input checked={rule.count !== undefined} name="repeat-end" onChange={() => update({ count: 4, until: undefined })} type="radio" />
              After
              <Input
                aria-describedby={countError && rule.count !== undefined ? "repeat-count-error" : undefined}
                aria-invalid={countError && rule.count !== undefined}
                className={styles.countInput}
                disabled={disabled || !startDate || rule.count === undefined}
                min={1}
                onChange={(event) => update({ count: Number(event.target.value), until: undefined })}
                type="number"
                value={rule.count ?? 4}
              />
              times
            </label>
            {countError && rule.count !== undefined ? <span className={styles.fieldError} id="repeat-count-error">Enter at least 1 occurrence.</span> : null}
            <label className={styles.radioLabel}>
              <input checked={rule.until !== undefined} name="repeat-end" onChange={() => update({ count: undefined, until: startDate ? { year: startDate.getFullYear(), month: startDate.getMonth() + 1, day: startDate.getDate() } : undefined })} type="radio" />
              On
              <Input
                aria-describedby={untilError && rule.until !== undefined ? "repeat-until-error" : undefined}
                aria-invalid={untilError && rule.until !== undefined}
                className={styles.untilInput}
                disabled={disabled || !startDate || rule.until === undefined}
                onChange={(event) => {
                  const [year, month, day] = event.target.value.split("-").map(Number);
                  update({ count: undefined, until: { year, month, day } });
                }}
                type="date"
                value={rule.until ? civilDateInput(rule.until) : ""}
              />
            </label>
            {untilError ? <span className={styles.fieldError} id="repeat-until-error">Choose a date on or after the start date.</span> : null}
          </fieldset>
        </div>
      </div>
      {active && preview.occupancyStatus === "error" ? <p className={styles.occupancyError}>Couldn't check occupied slots.</p> : null}
    </section>
  );
}

export type { RepeatSectionProps };
