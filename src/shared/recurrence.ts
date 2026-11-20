export interface CivilDate {
  year: number;
  month: number;
  day: number;
}

export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export type RecurrenceFrequency = "day" | "week" | "month";

export type RecurrenceRule = {
  frequency: RecurrenceFrequency;
  interval: number;
  weekdays?: Weekday[];
} & (
  | { count: number; until?: never }
  | { until: CivilDate; count?: never }
);

export type RecurrenceRuleErrorCode = "interval" | "weekdays" | "count" | "until-before-start";

const WEEKDAYS: Weekday[] = [0, 1, 2, 3, 4, 5, 6];

function isCivilDate(value: CivilDate): boolean {
  return Number.isInteger(value.year) && Number.isInteger(value.month) && Number.isInteger(value.day)
    && value.month >= 1 && value.month <= 12
    && value.day >= 1 && value.day <= daysInMonth(value.year, value.month);
}

function utcDate(date: CivilDate): Date {
  const result = new Date(0);
  result.setUTCHours(0, 0, 0, 0);
  result.setUTCFullYear(date.year, date.month - 1, date.day);
  return result;
}

function civilFromOrdinal(ordinal: number): CivilDate {
  const date = new Date(ordinal * 86_400_000);
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
}

function ordinal(date: CivilDate): number {
  return Math.floor(utcDate(date).getTime() / 86_400_000);
}

export function toDateKey(date: CivilDate): string {
  return `${String(date.year).padStart(4, "0")}-${String(date.month).padStart(2, "0")}-${String(date.day).padStart(2, "0")}`;
}

export function civilFromLocalDate(date: Date): CivilDate {
  return { year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate() };
}

export function localDateFromCivil(date: CivilDate): Date {
  const result = new Date(0);
  result.setHours(0, 0, 0, 0);
  result.setFullYear(date.year, date.month - 1, date.day);
  return result;
}

export function weekdayOf(date: CivilDate): Weekday {
  return ((utcDate(date).getUTCDay() + 6) % 7) as Weekday;
}

export function daysInMonth(year: number, month: number): number {
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) return 0;
  const date = new Date(0);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCFullYear(year, month, 0);
  return date.getUTCDate();
}

export function validateRecurrenceRule(start: CivilDate, rule: RecurrenceRule): RecurrenceRuleErrorCode[] {
  const errors: RecurrenceRuleErrorCode[] = [];
  if (!Number.isInteger(rule.interval) || rule.interval < 1) errors.push("interval");
  if (rule.frequency === "week" && rule.weekdays !== undefined
    && (rule.weekdays.length === 0 || rule.weekdays.some((day) => !WEEKDAYS.includes(day)))) {
    errors.push("weekdays");
  }
  if (typeof rule.count === "number" && (!Number.isInteger(rule.count) || rule.count < 1)) errors.push("count");
  if (rule.count === undefined && rule.until === undefined) errors.push("count");
  if (rule.until !== undefined && (!isCivilDate(rule.until) || !isCivilDate(start) || ordinal(rule.until) < ordinal(start))) {
    errors.push("until-before-start");
  }
  return errors;
}

export function expandRecurrence(
  start: CivilDate,
  rule: RecurrenceRule,
  options: { excludeDateKeys?: Iterable<string> } = {}
): CivilDate[] {
  if (!isCivilDate(start) || validateRecurrenceRule(start, rule).length > 0) return [];

  const excluded = new Set(options.excludeDateKeys ?? []);
  const results: CivilDate[] = [];
  const startOrdinal = ordinal(start);
  const startWeekday = weekdayOf(start);
  const selectedWeekdays = rule.frequency === "week"
    ? new Set(rule.weekdays ?? [startWeekday])
    : undefined;
  const startMonday = startOrdinal - startWeekday;
  const startMonth = start.year * 12 + start.month - 1;

  // Count-based rules end once enough non-excluded dates have been collected.
  // Until-based rules are bounded by the inclusive date, including when it is
  // before the start (which validation rejects above).
  for (let dayOrdinal = startOrdinal; ; dayOrdinal += 1) {
    const date = civilFromOrdinal(dayOrdinal);
    if (rule.until !== undefined && dayOrdinal > ordinal(rule.until)) break;

    let matches = false;
    if (rule.frequency === "day") {
      matches = (dayOrdinal - startOrdinal) % rule.interval === 0;
    } else if (rule.frequency === "week") {
      const weekIndex = Math.floor((dayOrdinal - startMonday) / 7);
      matches = weekIndex % rule.interval === 0 && selectedWeekdays!.has(weekdayOf(date));
    } else {
      const monthOffset = date.year * 12 + date.month - 1 - startMonth;
      matches = monthOffset % rule.interval === 0
        && date.day === Math.min(start.day, daysInMonth(date.year, date.month));
    }

    if (matches && !excluded.has(toDateKey(date))) {
      results.push(date);
      if (rule.count !== undefined && results.length >= rule.count) break;
    }

    // Guard Date's representable range rather than risking a runaway loop for
    // an unrepresentable until date.
    if (dayOrdinal >= 100_000_000) break;
  }

  return results;
}
