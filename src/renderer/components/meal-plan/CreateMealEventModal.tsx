import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ModalShell } from "@/components/ui/ModalShell";
import { ApiError } from "@/lib/api";
import { toDayKey } from "@/lib/calendar";
import { useCreateMealEvent } from "@/lib/meal-events-api";
import { MEAL_EVENT_NAME_MAX } from "@shared/schemas/meal-event-schemas";

import eventStyles from "./slot-event.module.css";

const FORM_ID = "create-meal-event-form";

export type CreateMealEventModalProps = {
  onClose: () => void;
  /** Calendar Date or YYYY-MM-DD key of the slot. */
  date: Date | string;
  mealType: string;
  slotMeals: { id: string; name: string }[];
  onCreated: (eventId: string) => void;
};

export function CreateMealEventModal(props: CreateMealEventModalProps) {
  return <CreateMealEventForm {...props} />;
}

function errorMessage(error: unknown): string {
  if (error instanceof ApiError && error.status === 409) {
    return "This meal slot already has an event.";
  }
  return error instanceof Error && error.message
    ? error.message
    : "Could not create the event. Try again.";
}

function CreateMealEventForm({
  onClose,
  date,
  mealType,
  slotMeals,
  onCreated,
}: CreateMealEventModalProps) {
  const [name, setName] = useState("");
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(slotMeals.map((meal) => meal.id))
  );
  const create = useCreateMealEvent();
  const trimmed = name.trim();
  const canSubmit = trimmed.length >= 1 && trimmed.length <= MEAL_EVENT_NAME_MAX && !create.isPending;

  const toggle = (id: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!canSubmit) return;
    create.mutate(
      {
        date: toDayKey(date),
        mealType,
        name: trimmed,
        mealIds: slotMeals.filter((meal) => selected.has(meal.id)).map((meal) => meal.id),
      },
      { onSuccess: (graph) => onCreated(graph.event.id) }
    );
  };

  return (
    <ModalShell
      open
      onClose={onClose}
      title="Plan as event"
      closeDisabled={create.isPending}
      footerRight={
        <>
          <Button disabled={create.isPending} onClick={onClose} type="button" variant="outline">
            Cancel
          </Button>
          <Button disabled={!canSubmit} form={FORM_ID} type="submit" variant="accent">
            Create event
          </Button>
        </>
      }
    >
      <form className={eventStyles.modalForm} id={FORM_ID} onSubmit={submit}>
        <div className={eventStyles.field}>
          <label className={eventStyles.fieldLabel} htmlFor="meal-event-name">
            Event name
          </label>
          <Input
            data-autofocus="true"
            id="meal-event-name"
            maxLength={MEAL_EVENT_NAME_MAX}
            onChange={(event) => setName(event.target.value)}
            placeholder="e.g. Christmas Dinner"
            value={name}
          />
        </div>
        <fieldset className={eventStyles.field}>
          <legend className={eventStyles.fieldLabel}>Dishes</legend>
          {slotMeals.length === 0 ? (
            <p className={eventStyles.helper}>No meals in this slot yet.</p>
          ) : (
            <div className={eventStyles.dishList}>
              {slotMeals.map((meal) => (
                <label className={eventStyles.dishRow} key={meal.id}>
                  <input
                    checked={selected.has(meal.id)}
                    className={eventStyles.dishCheck}
                    onChange={() => toggle(meal.id)}
                    type="checkbox"
                  />
                  <span>{meal.name}</span>
                </label>
              ))}
            </div>
          )}
        </fieldset>
        {create.isError ? (
          <p className={eventStyles.error} role="alert">
            {errorMessage(create.error)}
          </p>
        ) : null}
      </form>
    </ModalShell>
  );
}
