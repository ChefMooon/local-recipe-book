import { useEffect, useMemo, useState } from "react";

import {
  civilFromLocalDate,
  expandRecurrence,
  localDateFromCivil,
  toDateKey,
  validateRecurrenceRule,
  type RecurrenceRule,
} from "@shared/recurrence";
import { fetchJson } from "@/lib/api";
import { normalizeMealDate } from "@/lib/calendar";

type OccupancyMeal = { date: string | null; mealType: string };
type OccupancyResponse = { data: OccupancyMeal[] };
export type OccupancyStatus = "idle" | "pending" | "ready" | "error";

export function useRepeatPreview(
  startDate: Date | null,
  mealType: string,
  rule: RecurrenceRule,
  excludeDateKeys?: Iterable<string>,
) {
  const start = useMemo(() => startDate ? civilFromLocalDate(startDate) : null, [startDate]);
  const excluded = useMemo(() => [...(excludeDateKeys ?? [])].sort(), [excludeDateKeys]);
  const errors = useMemo(() => start ? validateRecurrenceRule(start, rule) : [], [start, rule]);
  const dates = useMemo(() => {
    if (!start || errors.length) return [];
    return expandRecurrence(start, rule, { excludeDateKeys: excluded })
      .map(localDateFromCivil)
      .map(normalizeMealDate);
  }, [start, rule, errors, excluded]);
  const [occupied, setOccupied] = useState(0);
  const [occupancyStatus, setOccupancyStatus] = useState<OccupancyStatus>("idle");

  useEffect(() => {
    let active = true;
    if (!dates.length) {
      setOccupied(0);
      setOccupancyStatus("idle");
      return () => { active = false; };
    }
    const from = toDateKey(civilFromLocalDate(dates[0]));
    const to = toDateKey(civilFromLocalDate(dates[dates.length - 1]));
    setOccupancyStatus("pending");
    Promise.resolve(fetchJson<OccupancyResponse>(`/api/meals?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`))
      .then(({ data }) => {
        if (!active) return;
        const occupiedKeys = new Set(data
          .filter((meal) => meal.mealType === mealType && meal.date)
          .map((meal) => {
            const parsed = new Date(meal.date!);
            return toDateKey({
              year: parsed.getUTCFullYear(),
              month: parsed.getUTCMonth() + 1,
              day: parsed.getUTCDate(),
            });
          }));
        setOccupied(dates.reduce((count, date) => count + Number(occupiedKeys.has(toDateKey(civilFromLocalDate(date)))), 0));
        setOccupancyStatus("ready");
      })
      .catch(() => {
        if (active) setOccupancyStatus("error");
      });
    return () => { active = false; };
  }, [dates, mealType]);

  const summaryText = useMemo(() => {
    if (!startDate) return "Pick a date to repeat this meal.";
    if (errors.length) return "";
    if (!dates.length) return "This pattern creates no meals. Change the end or days.";
    const last = dates[dates.length - 1].toLocaleDateString("en-US", { month: "long", day: "numeric" });
    const count = dates.length;
    const noun = count === 1 ? "meal" : "meals";
    const occupiedText = occupancyStatus === "ready" && occupied > 0
      ? ` ${occupied} of those slots already have ${occupied === 1 ? "a meal" : "meals"}.`
      : "";
    return `Creates ${count} ${noun}, last on ${last}.${occupiedText}`;
  }, [startDate, errors, dates, occupancyStatus, occupied]);

  return { dates, errors, summaryText, occupied, occupancyStatus };
}
