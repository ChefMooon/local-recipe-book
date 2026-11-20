// @vitest-environment jsdom

import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { fetchJson } from "@/lib/api";
import { useRepeatPreview } from "./use-repeat-preview";

vi.mock("@/lib/api", () => ({ fetchJson: vi.fn() }));

describe("useRepeatPreview", () => {
  afterEach(() => {
    vi.resetAllMocks();
    vi.unstubAllEnvs();
  });

  it("expands the rule and reports occupied target slots", async () => {
    vi.mocked(fetchJson).mockResolvedValue({ data: [
      { date: "2026-05-04T16:00:00.000Z", mealType: "breakfast" },
      { date: "2026-05-11T16:00:00.000Z", mealType: "lunch" },
    ] });
    const { result } = renderHook(() => useRepeatPreview(
      new Date(2026, 4, 4, 12),
      "breakfast",
      { frequency: "week", interval: 1, weekdays: [0], count: 3 },
    ));
    await waitFor(() => expect(result.current.occupancyStatus).toBe("ready"));
    expect(result.current.dates.map((date) => date.getDate())).toEqual([4, 11, 18]);
    expect(result.current.occupied).toBe(1);
    expect(result.current.summaryText).toContain("Creates 3 meals, last on May 18.");
    expect(result.current.summaryText).toContain("1 of those slots already have a meal.");
    expect(fetchJson).toHaveBeenCalledWith(expect.stringContaining("/api/meals?from=2026-05-04&to=2026-05-18"));
  });

  it("matches UTC-noon occupancy to the same civil date in UTC+14", async () => {
    vi.stubEnv("TZ", "Pacific/Kiritimati");
    expect(new Date("2026-05-04T12:00:00.000Z").getDate()).toBe(5);
    vi.mocked(fetchJson).mockResolvedValue({ data: [
      { date: "2026-05-04T12:00:00.000Z", mealType: "breakfast" },
    ] });
    const { result } = renderHook(() => useRepeatPreview(
      new Date(2026, 4, 4, 12),
      "breakfast",
      { frequency: "week", interval: 1, weekdays: [0], count: 1 },
    ));

    await waitFor(() => expect(result.current.occupancyStatus).toBe("ready"));
    expect(result.current.dates.map((date) => date.getDate())).toEqual([4]);
    expect(result.current.occupied).toBe(1);
  });

  it("excludes requested source dates and exposes empty and invalid states", async () => {
    vi.mocked(fetchJson).mockResolvedValue({ data: [] });
    const startDate = new Date(2026, 4, 4, 12);
    const rule = { frequency: "week" as const, interval: 1, weekdays: [0] as (0)[], count: 2 };
    const { result, rerender } = renderHook(
      ({ currentRule, excluded }: { currentRule: typeof rule; excluded?: string[] }) =>
        useRepeatPreview(startDate, "dinner", currentRule, excluded),
      { initialProps: { currentRule: rule, excluded: ["2026-05-04"] } },
    );
    expect(result.current.dates.map((date) => date.getDate())).toEqual([11, 18]);
    rerender({ currentRule: { ...rule, count: 0 }, excluded: [] });
    expect(result.current.errors).toContain("count");
    expect(result.current.dates).toEqual([]);
  });

  it("reports an occupancy lookup failure without losing the date summary", async () => {
    vi.mocked(fetchJson).mockRejectedValue(new Error("offline"));
    const { result } = renderHook(() => useRepeatPreview(
      new Date(2026, 4, 4, 12), "breakfast", { frequency: "day", interval: 1, count: 2 },
    ));
    await waitFor(() => expect(result.current.occupancyStatus).toBe("error"));
    expect(result.current.summaryText).toContain("Creates 2 meals, last on May 5.");
  });
});
