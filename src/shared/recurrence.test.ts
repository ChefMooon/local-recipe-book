import { describe, expect, it } from "vitest";

import {
  civilFromLocalDate,
  daysInMonth,
  expandRecurrence,
  localDateFromCivil,
  toDateKey,
  validateRecurrenceRule,
  weekdayOf,
  type CivilDate,
  type RecurrenceRule,
} from "./recurrence";

const date = (year: number, month: number, day: number): CivilDate => ({ year, month, day });
const keys = (dates: CivilDate[]) => dates.map(toDateKey);

describe("recurrence date helpers", () => {
  it("converts local dates without changing their calendar date", () => {
    const civil = date(2026, 11, 20);
    expect(civilFromLocalDate(localDateFromCivil(civil))).toEqual(civil);
    expect(toDateKey(civil)).toBe("2026-11-20");
  });

  it("uses Monday as weekday zero and handles leap years", () => {
    expect(weekdayOf(date(2024, 1, 1))).toBe(0);
    expect(daysInMonth(2028, 2)).toBe(29);
    expect(daysInMonth(2027, 2)).toBe(28);
  });
});

describe("expandRecurrence", () => {
  it("expands every two days for the requested count", () => {
    expect(keys(expandRecurrence(date(2026, 1, 1), { frequency: "day", interval: 2, count: 5 })))
      .toEqual(["2026-01-01", "2026-01-03", "2026-01-05", "2026-01-07", "2026-01-09"]);
  });

  it("expands selected weekdays in every second Monday-based week across DST weekends", () => {
    const rule: RecurrenceRule = { frequency: "week", interval: 2, weekdays: [0, 2, 4], count: 6 };
    expect(keys(expandRecurrence(date(2026, 3, 6), rule))).toEqual([
      "2026-03-06", "2026-03-16", "2026-03-18", "2026-03-20", "2026-03-30", "2026-04-01",
    ]);
  });

  it("does not create an unselected start weekday", () => {
    const rule: RecurrenceRule = { frequency: "week", interval: 1, weekdays: [0, 2], count: 3 };
    expect(keys(expandRecurrence(date(2026, 1, 4), rule))).toEqual(["2026-01-05", "2026-01-07", "2026-01-12"]);
  });

  it("clamps monthly occurrences from January 31 and resumes the original day", () => {
    expect(keys(expandRecurrence(date(2028, 1, 31), { frequency: "month", interval: 1, count: 4 })))
      .toEqual(["2028-01-31", "2028-02-29", "2028-03-31", "2028-04-30"]);
  });

  it("supports monthly intervals greater than one", () => {
    expect(keys(expandRecurrence(date(2026, 1, 15), { frequency: "month", interval: 3, count: 4 })))
      .toEqual(["2026-01-15", "2026-04-15", "2026-07-15", "2026-10-15"]);
  });

  it("includes an until date and returns empty when it precedes the start", () => {
    expect(keys(expandRecurrence(date(2026, 12, 30), {
      frequency: "day", interval: 1, until: date(2027, 1, 1),
    }))).toEqual(["2026-12-30", "2026-12-31", "2027-01-01"]);
    expect(expandRecurrence(date(2026, 1, 2), {
      frequency: "day", interval: 1, until: date(2026, 1, 1),
    })).toEqual([]);
  });

  it("skips exclusions before satisfying the requested count", () => {
    expect(keys(expandRecurrence(date(2026, 1, 1), { frequency: "day", interval: 1, count: 3 }, {
      excludeDateKeys: ["2026-01-02", "2026-01-04"],
    }))).toEqual(["2026-01-01", "2026-01-03", "2026-01-05"]);
  });

  it("returns no dates for invalid intervals, weekdays, counts, and until dates", () => {
    const start = date(2026, 1, 1);
    expect(expandRecurrence(start, { frequency: "day", interval: 0, count: 2 })).toEqual([]);
    expect(expandRecurrence(start, { frequency: "week", interval: 1, weekdays: [], count: 2 })).toEqual([]);
    expect(expandRecurrence(start, { frequency: "month", interval: 1, count: 0 })).toEqual([]);
    expect(validateRecurrenceRule(start, { frequency: "day", interval: 1, until: date(2025, 12, 31) }))
      .toContain("until-before-start");
  });
});

describe("validateRecurrenceRule", () => {
  it("returns the documented error codes", () => {
    expect(validateRecurrenceRule(date(2026, 1, 1), {
      frequency: "week", interval: 0, weekdays: [], count: 0,
    })).toEqual(["interval", "weekdays", "count"]);
  });
});
