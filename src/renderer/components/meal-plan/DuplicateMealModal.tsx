import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";

import {
  getMealTypeDefinitionsForDate,
  getMonday,
  getTypeConfig,
  isSameDay,
  normalizeMealDate,
  toEditableMeal,
  type CalendarMeal,
  type EditableMeal,
} from "@/lib/calendar";
import { fetchJson } from "@/lib/api";
import type { MealTypeProfilePayload } from "@shared/types";
import { ModalShell } from "@/components/ui/ModalShell";
import { PeriodNavigation } from "./PeriodNavigation";
import { RepeatSection, defaultRepeatRule } from "./repeat/RepeatSection";
import type { RecurrenceRule } from "@shared/recurrence";
import { civilFromLocalDate, toDateKey } from "@shared/recurrence";
import { Button } from "@/components/ui/button";

import styles from "./meal-plan.module.css";

type DuplicateTarget = {
  date: Date;
  mealType: string;
  mealTypeDefinitionId: string | null;
};

type DuplicateMealModalProps = {
  meal: EditableMeal;
  referenceDate: Date;
  mealTypeProfiles: MealTypeProfilePayload[];
  isOpen: boolean;
  isDuplicating?: boolean;
  error?: string | null;
  writesDisabled?: boolean;
  onClose: () => void;
  onDuplicate: (target: DuplicateTarget) => void;
  onDuplicateRepeat?: (target: DuplicateTarget, dates: Date[]) => void;
};

type DuplicateTargetDay = {
  date: Date;
  mealTypes: ReturnType<typeof getMealTypeDefinitionsForDate>;
  enabledMealTypes: ReturnType<typeof getMealTypeDefinitionsForDate>;
  isSourceDay: boolean;
};

export function DuplicateMealModal({
  meal,
  referenceDate,
  mealTypeProfiles,
  isOpen,
  isDuplicating = false,
  error,
  writesDisabled = false,
  onClose,
  onDuplicate,
  onDuplicateRepeat,
}: DuplicateMealModalProps) {
  const [displayedWeekStart, setDisplayedWeekStart] = useState(() =>
    getMonday(referenceDate)
  );
  const [repeatExpanded, setRepeatExpanded] = useState(false);
  const [repeatActive, setRepeatActive] = useState(false);
  const [repeatTarget, setRepeatTarget] = useState<DuplicateTarget | null>(null);
  const [repeatRule, setRepeatRule] = useState<RecurrenceRule>(() => defaultRepeatRule(null));
  const [repeatDates, setRepeatDates] = useState<Date[]>([]);
  const [confirmRepeat, setConfirmRepeat] = useState(false);
  const [repeatError, setRepeatError] = useState<string | null>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const repeatConfirmTriggerRef = useRef<HTMLButtonElement | null>(null);
  const restoreRepeatConfirmFocusRef = useRef(false);

  const handlePreviewChange = useCallback((dates: Date[]) => setRepeatDates(dates), []);
  const excludedSourceDates = useMemo(
    () => meal.date ? [toDateKey(civilFromLocalDate(normalizeMealDate(meal.date)))] : [],
    [meal.date]
  );

  useEffect(() => {
    if (isOpen) {
      setDisplayedWeekStart(getMonday(referenceDate));
    }
  }, [isOpen, referenceDate]);

  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);

  useEffect(() => {
    if (!confirmRepeat && restoreRepeatConfirmFocusRef.current) {
      restoreRepeatConfirmFocusRef.current = false;
      repeatConfirmTriggerRef.current?.focus();
    }
  }, [confirmRepeat]);

  const currentWeekStart = getMonday(new Date());
  const canNavigatePrevious =
    displayedWeekStart.getTime() > currentWeekStart.getTime();

  const displayedWeekEnd = new Date(displayedWeekStart);
  displayedWeekEnd.setDate(displayedWeekEnd.getDate() + 6);
  displayedWeekEnd.setHours(23, 59, 59, 999);

  const displayedMealsQuery = useQuery({
    enabled: isOpen,
    placeholderData: keepPreviousData,
    queryKey: [
      "duplicate-meal-counts",
      displayedWeekStart.toISOString(),
      displayedWeekEnd.toISOString(),
    ],
    queryFn: async () => {
      const path = `/api/meals?from=${encodeURIComponent(displayedWeekStart.toISOString())}&to=${encodeURIComponent(displayedWeekEnd.toISOString())}`;
      const response = await fetchJson<{ data: CalendarMeal[] }>(path);
      return response.data.map(toEditableMeal);
    },
  });

  const displayedMeals = displayedMealsQuery.data ?? [];

  const changeDisplayedWeek = (offset: number) => {
    const nextWeekStart = new Date(displayedWeekStart);
    nextWeekStart.setDate(nextWeekStart.getDate() + offset);

    if (offset < 0 && nextWeekStart.getTime() < currentWeekStart.getTime()) {
      return;
    }

    setDisplayedWeekStart(nextWeekStart);
  };

  const duplicateTargets = useMemo(() => {
    const sourceDate = normalizeMealDate(meal.date);

    return Array.from({ length: 7 }, (_, index): DuplicateTargetDay => {
      const date = new Date(displayedWeekStart);
      date.setDate(date.getDate() + index);

      const mealTypes = getMealTypeDefinitionsForDate(date, mealTypeProfiles);
      const isSourceDay = isSameDay(date, sourceDate);

      return {
        date,
        mealTypes,
        enabledMealTypes: mealTypes.filter((definition) => definition.enabled),
        isSourceDay,
      };
    });
  }, [displayedWeekStart, meal.date, mealTypeProfiles]);

  const displayedWeekLabel = `${displayedWeekStart.toLocaleDateString(
    "default",
    {
      month: "short",
      day: "numeric",
    }
  )} - ${displayedWeekEnd.toLocaleDateString("default", {
    month: "short",
    day: "numeric",
    year: "numeric",
  })}`;

  const firstSelectableTarget = duplicateTargets
    .flatMap((target) =>
      target.enabledMealTypes.map((definition) => ({ target, definition }))
    )
    .find(({ target }) => !target.isSourceDay);

  return (
    <ModalShell
      ariaLabel="Duplicate meal"
      className={`${styles.duplicatePanel} max-w-2xl`}
      closeLabel="Close duplicate meal dialog"
      onClose={onClose}
      open={isOpen}
      hideFooter
      eyebrow="Duplicate meal"
      title={meal.name}
      closeDisabled={isDuplicating}
    >
      <p className={styles.duplicateBody}>
        Choose a day and meal type in this week. The duplicate keeps the same
        meal details for the selected target.
      </p>

      {error && !(repeatActive && repeatTarget) ? <p ref={errorRef} className={styles.duplicateError} role="alert" tabIndex={-1}>{error}</p> : null}

      {onDuplicateRepeat ? (
        <RepeatSection
          disabled={writesDisabled || isDuplicating}
          active={repeatActive}
          expanded={repeatExpanded}
          onActiveChange={setRepeatActive}
          excludeDateKeys={excludedSourceDates}
          mealType={repeatTarget?.mealType ?? meal.type}
          noun="copies"
          onExpandedChange={(expanded) => {
            setRepeatExpanded(expanded);
            setConfirmRepeat(false);
            setRepeatError(null);
          }}
          onPreviewChange={handlePreviewChange}
          onRuleChange={setRepeatRule}
          rule={repeatRule}
          startDate={repeatTarget?.date ?? null}
        />
      ) : null}

      <PeriodNavigation
        className={styles.duplicateWeekNav}
        nextLabel="Next week"
        onNext={() => changeDisplayedWeek(7)}
        onPrevious={() => changeDisplayedWeek(-7)}
        previousLabel="Previous week"
        showPrevious={canNavigatePrevious}
      >
        <span className={styles.weekNavLabel}>{displayedWeekLabel}</span>
      </PeriodNavigation>

      <div className={styles.duplicateGrid} role="list">
        {duplicateTargets.map(({ date, enabledMealTypes, isSourceDay }) => {
          const dayLabel = date.toLocaleDateString("default", {
            weekday: "short",
          });
          const dateLabel = date.toLocaleDateString("default", {
            month: "short",
            day: "numeric",
          });
          const isUnavailable = enabledMealTypes.length === 0;
          const isCurrentDay = isSameDay(date, new Date());

          return (
            <div
              className={`${styles.duplicateDayCard} ${isSourceDay || isUnavailable ? styles.duplicateDayCardDisabled : ""}`}
              data-current-day={isCurrentDay ? "true" : "false"}
              data-source-day={isSourceDay ? "true" : "false"}
              data-target-date={date.toISOString()}
              key={date.toISOString()}
              role="listitem"
            >
              <div className={styles.duplicateDayTopRow}>
                <span className={styles.duplicateDayLabel}>{dayLabel}</span>
                <span className={styles.duplicateDayBadges}>
                  {isSourceDay ? (
                    <span className={styles.duplicateDayBadge}>Source day</span>
                  ) : null}
                  {isCurrentDay ? (
                    <span className={styles.duplicateCurrentDayBadge}>
                      Current day
                    </span>
                  ) : null}
                </span>
              </div>
              <span className={styles.duplicateDayDate}>{dateLabel}</span>
              <div
                aria-label={`${dayLabel}, ${dateLabel} meal types`}
                className={styles.duplicateTypeOptions}
                role="group"
              >
                {enabledMealTypes.length > 0 ? (
                  enabledMealTypes.map((definition) => {
                    const typeConfig = getTypeConfig(definition.slug, [
                      definition,
                    ]);
                    const mealCount = displayedMeals.filter(
                      (candidate) =>
                        isSameDay(candidate.date, date) &&
                        candidate.type === definition.slug
                    ).length;
                    const isSourceMealType =
                      definition.id === meal.mealTypeDefinitionId ||
                      definition.slug === meal.type;
                    const isSelectable = definition.enabled && !isSourceDay;
                    const buttonLabel = `${dayLabel}, ${dateLabel}, Duplicate as ${typeConfig.label}, ${mealCount} ${mealCount === 1 ? "meal" : "meals"} scheduled`;

                    return (
                      <button
                        aria-label={buttonLabel}
                        aria-disabled={!isSelectable || isDuplicating || writesDisabled}
                        aria-pressed={repeatActive ? Boolean(repeatTarget && isSameDay(repeatTarget.date, date) && repeatTarget.mealTypeDefinitionId === definition.id) : undefined}
                        className={`${styles.duplicateDayType} ${!isSelectable ? styles.duplicateDayTypeDisabled : ""} ${isSourceMealType ? styles.duplicateDayTypeSource : ""}`}
                        data-autofocus={
                          firstSelectableTarget?.target ===
                            duplicateTargets.find(
                              (target) => target.date === date
                            ) &&
                          firstSelectableTarget?.definition.id === definition.id
                            ? "true"
                            : undefined
                        }
                        data-meal-type-definition-id={definition.id}
                        data-source-day={isSourceDay ? "true" : "false"}
                        data-source-meal-type={isSourceMealType ? "true" : "false"}
                        data-target-date={date.toISOString()}
                        key={definition.id}
                        onClick={() => {
                          if (isDuplicating || writesDisabled || !isSelectable) return;
                          const target = {
                            date,
                            mealType: definition.slug,
                            mealTypeDefinitionId: definition.id,
                          };
                          if (repeatActive && onDuplicateRepeat) {
                            setRepeatTarget(target);
                            setRepeatDates([]);
                            setConfirmRepeat(false);
                            setRepeatError(null);
                          } else onDuplicate(target);
                        }}
                        style={{
                          "--meal-type-color": typeConfig.dot,
                        } as CSSProperties}
                        title={buttonLabel}
                        type="button"
                      >
                        <span
                          aria-hidden="true"
                          className={styles.duplicateDayTypeMarker}
                        />
                        <span className={styles.duplicateDayTypeLabel}>
                          {typeConfig.label}
                        </span>
                        <span
                          aria-hidden="true"
                          className={styles.duplicateDayTypeStatus}
                          data-meal-count={mealCount}
                        >
                          {mealCount}
                        </span>
                      </button>
                    );
                  })
                ) : (
                  <button
                    aria-label={`${dayLabel}, ${dateLabel}, No meal types available`}
                    className={`${styles.duplicateDayType} ${styles.duplicateDayTypeDisabled}`}
                    data-source-day={isSourceDay ? "true" : "false"}
                    data-target-date={date.toISOString()}
                    disabled
                    type="button"
                  >
                    No meal types available
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {repeatActive && repeatTarget ? (
        <div className={styles.duplicateRepeatActions}>
          {repeatError ? <p className={styles.duplicateError} role="alert">{repeatError}</p> : null}
          {error ? <p className={styles.duplicateError} role="alert">Couldn't create the repeated meals. Nothing was added. Try again.</p> : null}
          {confirmRepeat ? (
            <div aria-live="polite" className={styles.duplicateRepeatConfirm}>
              <p>This adds {repeatDates.length} copies, last on {repeatDates.at(-1)?.toLocaleDateString("default", { month: "long", day: "numeric", year: "numeric" })}.</p>
              <Button ref={confirmRef} disabled={isDuplicating || writesDisabled} onClick={() => {
                if (!repeatTarget || !onDuplicateRepeat) return;
                setRepeatError(null);
                onDuplicateRepeat(repeatTarget, repeatDates);
              }} type="button" variant="accent">{isDuplicating ? "Creating…" : `Create ${repeatDates.length} copies`}</Button>
              <Button disabled={isDuplicating} onClick={() => {
                restoreRepeatConfirmFocusRef.current = true;
                setConfirmRepeat(false);
              }} type="button" variant="outline">Back</Button>
            </div>
          ) : (
            <Button
              ref={repeatConfirmTriggerRef}
              disabled={writesDisabled || isDuplicating || !repeatDates.length || !onDuplicateRepeat}
              onClick={() => {
                if (repeatDates.length > 25) {
                  setConfirmRepeat(true);
                  requestAnimationFrame(() => confirmRef.current?.focus());
                } else if (repeatTarget && onDuplicateRepeat) onDuplicateRepeat(repeatTarget, repeatDates);
              }}
              type="button"
              variant="accent"
            >{isDuplicating ? "Creating…" : `Create ${repeatDates.length} copies`}</Button>
          )}
        </div>
      ) : null}
    </ModalShell>
  );
}
