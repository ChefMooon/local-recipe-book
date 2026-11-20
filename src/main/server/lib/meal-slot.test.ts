import { describe, expect, it } from "vitest";
import { normalizeMealDateInput, normalizeMealType } from "./meal-slot";

describe("meal slot normalization", () => {
  it("preserves absent dates and normalizes valid dates to UTC noon", () => {
    expect(normalizeMealDateInput(undefined)).toBeUndefined();
    expect(normalizeMealDateInput(null)).toBeNull();
    expect(normalizeMealDateInput("2026-05-10T01:30:00-04:00"))
      .toEqual(new Date("2026-05-10T12:00:00.000Z"));
    expect(normalizeMealDateInput("2026-05-10", "meal event"))
      .toEqual(new Date("2026-05-10T12:00:00.000Z"));
  });

  it("keeps the callers' invalid date messages", () => {
    expect(() => normalizeMealDateInput("invalid")).toThrow("Invalid meal date: invalid");
    expect(() => normalizeMealDateInput("invalid", "meal event"))
      .toThrow("Invalid meal event date: invalid");
  });

  it("normalizes meal type spacing and punctuation and rejects empty keys", () => {
    expect(normalizeMealType("  late-night / brunch  ")).toBe("LATE_NIGHT_BRUNCH");
    expect(normalizeMealType("DINNER")).toBe("DINNER");
    expect(() => normalizeMealType("---")).toThrow("Meal type is required.");
  });
});
