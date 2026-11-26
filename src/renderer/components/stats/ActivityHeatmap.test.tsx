// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { ActivityHeatmap } from "./ActivityHeatmap";

const weeks = Array.from({ length: 52 }, (_, weekIndex) =>
  Array.from({ length: 7 }, (_, dayIndex) => ({
    date: `2026-01-${String(((weekIndex * 7 + dayIndex) % 28) + 1).padStart(2, "0")}`,
    meals: weekIndex === 0 && dayIndex === 0 ? 2 : 0,
    isFuture: false,
  }))
);

afterEach(() => {
  cleanup();
});

describe("ActivityHeatmap", () => {
  it("omits cramped month labels instead of collapsing to hover-only abbr elements", () => {
    const { container } = render(
      <ActivityHeatmap
        monthStarts={{ Nov: 0, Dec: 1, Jan: 6, Feb: 10 }}
        weeks={weeks}
      />
    );

    expect(container.querySelector("abbr")).toBeNull();
    expect(screen.queryByLabelText("Nov")).toBeNull();
    expect(screen.getByLabelText("Dec").textContent).toBe("Dec");
    expect(screen.getByLabelText("Jan").textContent).toBe("Jan");
    expect(screen.getByLabelText("Feb").textContent).toBe("Feb");
  });

  it("announces inspected day details in a live status readout on focus and click", () => {
    render(
      <ActivityHeatmap
        monthStarts={{ Jan: 0, Feb: 4 }}
        weeks={weeks}
      />
    );

    const status = screen.getByRole("status");
    expect(status.textContent).toBe("");

    const firstCell = screen.getByRole("button", { name: "Jan 1, 2026: 2 meals" });
    fireEvent.focus(firstCell);
    expect(status.textContent).toBe("Jan 1, 2026 — 2 meals");

    fireEvent.blur(firstCell);
    expect(status.textContent).toBe("");

    fireEvent.click(firstCell);
    expect(status.textContent).toBe("Jan 1, 2026 — 2 meals");
  });
});
