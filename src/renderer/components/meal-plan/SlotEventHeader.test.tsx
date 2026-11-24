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
  it("renders a whole-card button with name, progress bar, and step count", () => {
    const onOpen = vi.fn();
    const { rerender } = render(<SlotEventHeader event={event} onOpen={onOpen} />);

    const cardButton = screen.getByRole("button", {
      name: "Open plan for Christmas Dinner",
    });
    expect(cardButton.getAttribute("data-testid")).toBe("slot-event-header");
    expect(screen.getByText("Christmas Dinner")).toBeTruthy();
    expect(screen.getByText("5 of 14 tasks done")).toBeTruthy();
    expect(screen.getByText("5/14").getAttribute("aria-hidden")).toBe("true");

    const track = screen.getByTestId("slot-event-progress-track");
    expect(track.getAttribute("aria-hidden")).toBe("true");
    expect((track.firstElementChild as HTMLElement).style.transform).toBe(
      "scaleX(0.3571)"
    );

    // Increasing and decreasing progress updates scaleX cleanly
    rerender(
      <SlotEventHeader event={{ ...event, doneCount: 10 }} onOpen={onOpen} />
    );
    expect((track.firstElementChild as HTMLElement).style.transform).toBe(
      "scaleX(0.7143)"
    );
    rerender(
      <SlotEventHeader event={{ ...event, doneCount: 2 }} onOpen={onOpen} />
    );
    expect((track.firstElementChild as HTMLElement).style.transform).toBe(
      "scaleX(0.1429)"
    );

    fireEvent.click(screen.getByText("Christmas Dinner"));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("omits the progress track when there are no steps yet", () => {
    render(
      <SlotEventHeader
        event={{ ...event, doneCount: 0, totalCount: 0 }}
        onOpen={vi.fn()}
      />
    );

    expect(screen.queryByTestId("slot-event-progress-track")).toBeNull();
    expect(screen.getByText("0/0").getAttribute("aria-hidden")).toBe("true");
    expect(screen.getByText("0 of 0 tasks done")).toBeTruthy();
  });
});

describe("EventReminderMarker", () => {
  it("renders a non-interactive span with screen reader text", () => {
    render(<EventReminderMarker count={3} eventName="Christmas Dinner" variant="inline-span" />);

    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText("Christmas Dinner: 3 steps to do")).toBeTruthy();
  });

  it("describes the event day with remaining tasks count", () => {
    const { rerender } = render(
      <EventReminderMarker count={0} eventName="Christmas Dinner" kind="event" variant="inline-span" />
    );
    expect(screen.getByText("Christmas Dinner: event day")).toBeTruthy();

    rerender(
      <EventReminderMarker count={1} eventName="Christmas Dinner" kind="event" variant="inline-span" />
    );
    expect(screen.getByText("Christmas Dinner: event day, 1 task left")).toBeTruthy();

    rerender(
      <EventReminderMarker count={3} eventName="Christmas Dinner" kind="event" variant="inline-span" />
    );
    expect(screen.getByText("Christmas Dinner: event day, 3 tasks left")).toBeTruthy();
  });

  it("keeps step wording for explicit reminder markers", () => {
    const { rerender } = render(
      <EventReminderMarker count={1} eventName="Christmas Dinner" kind="reminder" variant="inline-span" />
    );
    expect(screen.getByText("Christmas Dinner: 1 step to do")).toBeTruthy();

    rerender(
      <EventReminderMarker count={2} eventName="Christmas Dinner" kind="reminder" variant="inline-span" />
    );
    expect(screen.getByText("Christmas Dinner: 2 steps to do")).toBeTruthy();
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
