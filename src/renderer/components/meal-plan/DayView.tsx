import {
  createMealSlots,
  createEmptyMealForSlot,
  getMealRenderKey,
  getMealTypeDefinitionsForDate,
  getMealTypeProfileContext,
  isProfileMuted,
  shiftCalendarDays,
  getTypeConfig,
  isSameDay,
  type CalendarMealType,
  type EditableMeal,
  type MealPlanDropAnchor,
  type MealPlanDropTarget,
  type MealPlanDragPayload,
} from "@/lib/calendar";
import type { MealTypeProfilePayload } from "@shared/types";

import { PeriodNavigation } from "./PeriodNavigation";
import { SlotActionsRow, SlotEmpty, SlotMealCard } from "./SlotParts";
import { useSlotDrag } from "./use-slot-drag";
import styles from "./meal-plan.module.css";

type DayViewProps = {
  date: Date;
  meals: EditableMeal[];
  mealTypeProfiles: MealTypeProfilePayload[];
  highlightedProfileId?: string | null;
  dragDisabled?: boolean;
  writesDisabled?: boolean;
  setDate: (date: Date) => void;
  onEdit: (meal: EditableMeal) => void;
  onAddMeal?: (meal: EditableMeal) => void;
  onOpenSlotManager: (date: Date, type: CalendarMealType) => void;
  onDropPayload: (
    payload: MealPlanDragPayload,
    target: MealPlanDropTarget,
    anchor: MealPlanDropAnchor
  ) => Promise<void>;
};

export function DayView({
  date,
  meals,
  mealTypeProfiles,
  highlightedProfileId,
  dragDisabled = false,
  writesDisabled = false,
  setDate,
  onEdit,
  onAddMeal = onEdit,
  onOpenSlotManager,
  onDropPayload,
}: DayViewProps) {
  const profileContext = getMealTypeProfileContext(date, mealTypeProfiles);
  const mealTypes = getMealTypeDefinitionsForDate(date, mealTypeProfiles);
  const daySlots = createMealSlots(meals, date, mealTypes);
  const drag = useSlotDrag({
    dragDisabled,
    onDropPayload,
    dropPayloadSource: "transfer",
    showMealDragPreview: false,
    trackInsertAfter: false,
  });
  const {
    dropTargetKey,
    getSlotContainerDropProps,
  } = drag;

  const prev = () => setDate(shiftCalendarDays(date, -1));

  const next = () => setDate(shiftCalendarDays(date, 1));

  const today = new Date();
  const isMuted = isProfileMuted(highlightedProfileId, profileContext.profile.id);

  return (
    <div className={`${styles.dayView} ${isMuted ? styles.dayProfileMuted : ""}`}>
      <PeriodNavigation
        className={styles.dayNav}
        accentColor={profileContext.accentColor}
        nextLabel="Go to next day"
        onNext={next}
        onPrevious={prev}
        previousLabel="Go to previous day"
      >
        <div className={styles.dayNavTitle}>
          <span className={styles.dayNavWeekday}>
            {date.toLocaleDateString("default", { weekday: "long" })}
          </span>
          <span className={styles.dayNavDate}>
            {date.toLocaleDateString("default", {
              month: "long",
              day: "numeric",
              year: "numeric",
            })}
            {isSameDay(date, today) ? (
              <span className={styles.todayPill}>Today</span>
            ) : null}
          </span>
        </div>
      </PeriodNavigation>

      <div className={styles.dayTimeline}>
        {daySlots.map(({ type, meals: slotMeals }, index) => {
          const typeConfig = getTypeConfig(type, mealTypes);
          const emptyTargetKey = `day-slot-${type}`;

          return (
            <div className={styles.timelineSlot} key={type}>
              <div className={styles.timelineLabelCol}>
                <div
                  className={styles.timelineDot}
                  style={{ background: typeConfig.dot }}
                />
                {index < daySlots.length - 1 ? (
                  <div className={styles.timelineLine} />
                ) : null}
              </div>
              <div className={styles.timelineContent}>
                <div
                  className={styles.timelineTypeLabel}
                  style={{ color: typeConfig.text }}
                >
                  {typeConfig.label}
                </div>
                {slotMeals.length === 0 ? (
                  <SlotEmpty
                    className={styles.timelineEmptySlot}
                    disabled={writesDisabled}
                    drag={drag}
                    onAdd={() =>
                      onAddMeal(createEmptyMealForSlot(date, type, mealTypes))
                    }
                    slotDate={date}
                    slotType={type}
                    targetKey={emptyTargetKey}
                  />
                ) : (
                  <div
                    className={`${styles.slotMealStack} ${dropTargetKey === emptyTargetKey ? styles.slotDropTarget : ""}`}
                    {...getSlotContainerDropProps({
                      targetKey: emptyTargetKey,
                      slotDate: date,
                      slotType: type,
                      clearInsertAfterOnLeave: false,
                    })}
                  >
                    {slotMeals.map((meal) => {
                      const mealTargetKey = `day-meal-${meal.id}`;

                      return (
                        <SlotMealCard
                          className={styles.timelineMealCard}
                          drag={drag}
                          includeMealIdAttribute={false}
                          key={getMealRenderKey(meal)}
                          meal={meal}
                          nameClassName={styles.timelineMealName}
                          notesClassName={styles.timelineMealNotes}
                          onEdit={onEdit}
                          subTypeClassName={styles.timelineMealSubType}
                          targetKey={mealTargetKey}
                          typeColor={typeConfig.dot}
                        />
                      );
                    })}
                    <SlotActionsRow
                      addVariant="day-text"
                      drag={drag}
                      writesDisabled={writesDisabled}
                      onAdd={() =>
                        onAddMeal(createEmptyMealForSlot(date, type, mealTypes))
                      }
                      onOpenSlotManager={onOpenSlotManager}
                      slotDate={date}
                      slotMeals={slotMeals}
                      slotType={type}
                    />
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
