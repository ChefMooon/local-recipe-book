// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import { WeekView } from "./WeekView";
import type { MealTypeProfilePayload } from "@shared/types";
import { TooltipProvider } from "@/components/ui/tooltip";

const profile: MealTypeProfilePayload = {
  id: "default-profile",
  name: "Default",
  color: "#3B5E45",
  description: "Everyday planning",
  isDefault: true,
  priority: 0,
  startDate: null,
  endDate: null,
  createdAt: "2026-04-01T00:00:00.000Z",
  updatedAt: "2026-04-01T00:00:00.000Z",
  mealTypes: [
    {
      id: "default-breakfast",
      profileId: "default-profile",
      name: "Breakfast",
      slug: "breakfast",
      color: "#E8885A",
      enabled: true,
      sortOrder: 0,
      createdAt: "2026-04-01T00:00:00.000Z",
      updatedAt: "2026-04-01T00:00:00.000Z",
    },
    {
      id: "default-dinner",
      profileId: "default-profile",
      name: "Dinner",
      slug: "dinner",
      color: "#3B5E45",
      enabled: true,
      sortOrder: 1,
      createdAt: "2026-04-01T00:00:00.000Z",
      updatedAt: "2026-04-01T00:00:00.000Z",
    },
  ],
};

function renderWeek(writesDisabled: boolean) {
  return render(
    <TooltipProvider delayDuration={0}>
      <WeekView
        date={new Date("2026-04-22T12:00:00")}
        meals={[]}
        mealTypeProfiles={[profile]}
        onDropPayload={vi.fn().mockResolvedValue(undefined)}
        onEdit={vi.fn()}
        onDuplicateMeal={vi.fn()}
        onOpenSlotManager={vi.fn()}
        setDate={vi.fn()}
        writesDisabled={writesDisabled}
      />
    </TooltipProvider>
  );
}

describe("WeekView writesDisabled", () => {
  afterEach(cleanup);

  it("keeps empty-slot add buttons enabled by default", () => {
    renderWeek(false);
    const adds = screen.getAllByRole("button", { name: /\+ add/i });
    expect(adds.length).toBeGreaterThan(0);
    expect(
      adds.every((button) => !(button as HTMLButtonElement).disabled)
    ).toBe(true);
  });

  it("disables empty-slot add buttons when writes are disabled", () => {
    renderWeek(true);
    const adds = screen.getAllByRole("button", { name: /\+ add/i });
    expect(adds.length).toBeGreaterThan(0);
    expect(adds.every((button) => (button as HTMLButtonElement).disabled)).toBe(
      true
    );
  });
});
