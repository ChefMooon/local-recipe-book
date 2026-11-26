// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ActivityHeatmap } from "./ActivityHeatmap";

const weeks = Array.from({ length: 52 }, (_, weekIndex) =>
  Array.from({ length: 7 }, (_, dayIndex) => ({
    date: `2026-01-${String((weekIndex * 7 + dayIndex) % 28 + 1).padStart(2, "0")}`,
    meals: 0,
    isFuture: false,
  }))
);

describe("ActivityHeatmap month labels", () => {
  it("keeps crowded month labels abbreviated and exposes full names as titles", () => {
    render(
      <ActivityHeatmap
        monthStarts={{ Nov: 0, Dec: 1, Jan: 6, Feb: 10 }}
        weeks={weeks}
      />
    );

    expect(screen.getByTitle("Nov").textContent).toBe("N");
    expect(screen.getByTitle("Dec").textContent).toBe("Dec");
    expect(screen.getByTitle("Jan").textContent).toBe("Jan");
    expect(screen.getByTitle("Feb").textContent).toBe("Feb");
  });
});
