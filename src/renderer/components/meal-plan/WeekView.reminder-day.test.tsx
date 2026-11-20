// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { WeekView } from "./WeekView";
import type { MealTypeProfilePayload } from "@shared/types";
import type { MealEventSummary } from "@shared/meal-event-types";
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
      id: "default-dinner",
      profileId: "default-profile",
      name: "Dinner",
      slug: "dinner",
      color: "#3B5E45",
      enabled: true,
      sortOrder: 0,
      createdAt: "2026-04-01T00:00:00.000Z",
      updatedAt: "2026-04-01T00:00:00.000Z",
    },
  ],
};

const event: MealEventSummary = {
  id: "e1",
  name: "Feast",
  date: "2026-04-25",
  mealType: "dinner",
  dishes: [],
  doneCount: 0,
  totalCount: 3,
  undoneByOffset: { 1: 2, 3: 1 },
};

describe("WeekView reminder chips", () => {
  afterEach(cleanup);

  it("passes the day each reminder chip sits in", () => {
    const onOpenEvent = vi.fn();
    render(
      <TooltipProvider delayDuration={0}>
        <WeekView
          date={new Date("2026-04-22T12:00:00")}
          events={[event]}
          meals={[]}
          mealTypeProfiles={[profile]}
          onDropPayload={vi.fn().mockResolvedValue(undefined)}
          onEdit={vi.fn()}
          onDuplicateMeal={vi.fn()}
          onOpenEvent={onOpenEvent}
          onOpenSlotManager={vi.fn()}
          setDate={vi.fn()}
          writesDisabled={false}
        />
      </TooltipProvider>
    );
    const chips = screen
      .getAllByRole("button")
      .filter((button) => /^Feast: [0-9]+ steps? to do$/.test(button.getAttribute("aria-label") ?? ""));
    expect(chips).toHaveLength(2);
    for (const chip of chips) fireEvent.click(chip);
    expect(onOpenEvent).toHaveBeenCalledWith("e1", "list", "2026-04-22");
    expect(onOpenEvent).toHaveBeenCalledWith("e1", "list", "2026-04-24");
  });
});
