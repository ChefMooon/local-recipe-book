// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";

import type { RecurrenceRule } from "@shared/recurrence";
import { fetchJson } from "@/lib/api";
import { defaultRepeatRule, RepeatSection } from "./RepeatSection";

vi.mock("@/lib/api", () => ({ fetchJson: vi.fn() }));

function Harness({
  startDate = new Date(2026, 4, 4, 12), disabled = false,
}: { startDate?: Date | null; disabled?: boolean }) {
  const rule: RecurrenceRule = startDate
    ? { frequency: "week", interval: 1, weekdays: [0], count: 4 }
    : { frequency: "week", interval: 1, weekdays: [0], count: 4 };
  return (
    <RepeatSection
      disabled={disabled}
      active
      onActiveChange={vi.fn()}
      expanded
      mealType="breakfast"
      noun="meals"
      onExpandedChange={vi.fn()}
      onPreviewChange={vi.fn()}
      onRuleChange={vi.fn()}
      rule={rule}
      startDate={startDate}
    />
  );
}

function WeekdayHarness() {
  const [rule, setRule] = useState<RecurrenceRule>({ frequency: "week", interval: 1, weekdays: [0], count: 4 });
  return <RepeatSection startDate={new Date(2026, 4, 4, 12)} mealType="breakfast" active onActiveChange={vi.fn()} expanded onExpandedChange={vi.fn()} rule={rule} onRuleChange={setRule} disabled={false} noun="meals" onPreviewChange={vi.fn()} />;
}

describe("RepeatSection", () => {
  afterEach(() => {
    cleanup();
    vi.resetAllMocks();
  });

  it("starts collapsed and reveals ordered controls when expanded", () => {
    const onExpandedChange = vi.fn();
    const props = {
      startDate: new Date(2026, 4, 4, 12), mealType: "breakfast", expanded: false, active: false, onActiveChange: vi.fn(),
      onExpandedChange, rule: defaultRepeatRule(new Date(2026, 4, 4, 12)),
      onRuleChange: vi.fn(), disabled: false, noun: "meals", onPreviewChange: vi.fn(),
    };
    const { rerender } = render(<RepeatSection {...props} />);
    expect(screen.getByLabelText("Repeat on weekdays").closest("[id=repeat-section-controls]")).toHaveProperty("inert", true);
    fireEvent.click(screen.getByRole("button", { name: /Repeat/ }));
    expect(onExpandedChange).toHaveBeenCalledWith(true);
    rerender(<RepeatSection {...props} expanded />);
    expect(screen.getByLabelText("Repeat on weekdays")).toBeInTheDocument();
    expect(screen.getByLabelText("Repeat unit")).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Repeat on weekdays" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Repeat on weekdays" }).querySelector("button")).toHaveAttribute("aria-pressed", "true");
  });

  it("keeps an empty status region mounted while collapsed", () => {
    const props = {
      startDate: new Date(2026, 4, 4, 12), mealType: "breakfast", expanded: false, active: false, onActiveChange: vi.fn(),
      onExpandedChange: vi.fn(), rule: defaultRepeatRule(new Date(2026, 4, 4, 12)),
      onRuleChange: vi.fn(), disabled: false, noun: "meals", onPreviewChange: vi.fn(),
    };
    const { rerender } = render(<RepeatSection {...props} />);
    const status = screen.getByRole("status");
    expect(status).toBeEmptyDOMElement();
    rerender(<RepeatSection {...props} expanded />);
    expect(screen.getByRole("status")).toBe(status);
  });

  it("shows month-end guidance and marks an invalid interval", () => {
    vi.mocked(fetchJson).mockResolvedValue({ data: [] });
    render(<RepeatSection
      startDate={new Date(2026, 0, 31, 12)} mealType="dinner" active onActiveChange={vi.fn()} expanded onExpandedChange={vi.fn()}
      rule={{ frequency: "month", interval: 1, count: 3 }} onRuleChange={vi.fn()}
      disabled={false} noun="meals" onPreviewChange={vi.fn()}
    />);
    expect(screen.getByText("In shorter months, this meal repeats on the last day.")).toBeInTheDocument();

    cleanup();
    render(<RepeatSection
      startDate={new Date(2026, 0, 31, 12)} mealType="dinner" active onActiveChange={vi.fn()} expanded onExpandedChange={vi.fn()}
      rule={{ frequency: "month", interval: 0, count: 3 }} onRuleChange={vi.fn()}
      disabled={false} noun="meals" onPreviewChange={vi.fn()}
    />);
    expect(screen.getByText("Enter an interval of at least 1.")).toBeInTheDocument();
    expect(screen.getByLabelText("Every")).toHaveAttribute("aria-invalid", "true");
  });

  it("toggles weekday chips and updates their pressed state", () => {
    render(<WeekdayHarness />);
    const monday = screen.getByRole("button", { name: "Mon" });
    const tuesday = screen.getByRole("button", { name: "Tue" });
    expect(monday).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(tuesday);
    expect(tuesday).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(monday);
    expect(monday).toHaveAttribute("aria-pressed", "false");
  });

  it("shows the no-date hint and disables the repeat controls", () => {
    render(<Harness startDate={null} />);
    expect(screen.getAllByText("Pick a date to repeat this meal.")).toHaveLength(2);
    expect(screen.getByLabelText("Every")).toBeDisabled();
    expect(screen.getByLabelText("Repeat unit")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Mon" })).toBeDisabled();
  });

  it("disables the disclosure, interval, chips and end controls when locked", () => {
    render(<Harness disabled />);
    expect(screen.getByRole("button", { name: /Repeat/ })).toBeDisabled();
    expect(screen.getByLabelText("Every")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Mon" })).toBeDisabled();
    expect(screen.getByRole("radio", { name: /After/ })).toBeDisabled();
  });

  it("summarizes the expanded pattern and forwards dates", async () => {
    vi.mocked(fetchJson).mockResolvedValue({ data: [] });
    const onPreviewChange = vi.fn();
    render(<RepeatSection
      startDate={new Date(2026, 4, 4, 12)} mealType="breakfast" active onActiveChange={vi.fn()} expanded onExpandedChange={vi.fn()}
      rule={{ frequency: "week", interval: 1, weekdays: [0], count: 3 }} onRuleChange={vi.fn()}
      disabled={false} noun="meals" onPreviewChange={onPreviewChange}
    />);
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Creates 3 meals, last on May 18."));
    await waitFor(() => expect(onPreviewChange).toHaveBeenCalledWith(expect.arrayContaining([expect.any(Date)])));
  });
});
