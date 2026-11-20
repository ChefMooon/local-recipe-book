// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";
import type { MealEventSummary } from "@shared/meal-event-types";

import { EventReminderMarker, SlotEventHeader } from "./SlotEventHeader";

const event: MealEventSummary = {
  id: "event-1",
  name: "Christmas Dinner",
  date: "2026-12-25",
  mealType: "DINNER",
  dishes: [],
  doneCount: 5,
  totalCount: 14,
  undoneByOffset: {},
};

afterEach(cleanup);

describe("SlotEventHeader", () => {
  it("shows the name, progress and open button", () => {
    const onOpen = vi.fn();
    render(<SlotEventHeader event={event} onOpen={onOpen} />);

    expect(screen.getByText("Christmas Dinner")).toBeTruthy();
    expect(screen.getByText("5 of 14 steps done")).toBeTruthy();
    expect(screen.getByText("5/14").getAttribute("aria-hidden")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: "Open plan for Christmas Dinner" }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});

describe("EventReminderMarker", () => {
  it("renders a non-interactive span with screen reader text", () => {
    render(<EventReminderMarker count={3} eventName="Christmas Dinner" variant="inline-span" />);

    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText("Christmas Dinner: 3 steps to do")).toBeTruthy();
  });

  it("describes the event day", () => {
    render(
      <EventReminderMarker count={0} eventName="Christmas Dinner" kind="event" variant="inline-span" />
    );
    expect(screen.getByText("Christmas Dinner: event day")).toBeTruthy();
  });

  it("opens the plan from the button variant", () => {
    const onOpen = vi.fn();
    render(
      <TooltipProvider>
        <EventReminderMarker
          count={1}
          eventName="Christmas Dinner"
          onOpen={onOpen}
          variant="button"
        />
      </TooltipProvider>
    );

    fireEvent.click(screen.getByRole("button", { name: "Christmas Dinner: 1 step to do" }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});
