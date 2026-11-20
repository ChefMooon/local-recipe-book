// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api";

import { CreateMealEventModal } from "./CreateMealEventModal";

const mocks = vi.hoisted(() => ({ createMealEvent: vi.fn() }));

vi.mock("@/lib/meal-events-api", async () => {
  const { useMutation } = await import("@tanstack/react-query");
  return {
    useCreateMealEvent: () => useMutation({ mutationFn: mocks.createMealEvent }),
  };
});

const slotMeals = [
  { id: "m1", name: "Roast Turkey" },
  { id: "m2", name: "Gravy" },
];

function renderModal() {
  const onClose = vi.fn();
  const onCreated = vi.fn();
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <CreateMealEventModal
        date="2026-12-25"
        mealType="DINNER"
        onClose={onClose}
        onCreated={onCreated}
        slotMeals={slotMeals}
      />
    </QueryClientProvider>
  );
  return { onClose, onCreated };
}

afterEach(() => {
  cleanup();
  mocks.createMealEvent.mockReset();
});

describe("CreateMealEventModal", () => {
  it("is a labelled dialog with all dishes ticked and Create disabled", () => {
    renderModal();

    expect(screen.getByRole("dialog", { name: "Plan as event" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "Dishes" })).toBeTruthy();
    expect((screen.getByRole("checkbox", { name: "Roast Turkey" }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole("checkbox", { name: "Gravy" }) as HTMLInputElement).checked).toBe(true);
    expect(
      (screen.getByRole("button", { name: "Create event" }) as HTMLButtonElement).disabled
    ).toBe(true);
  });

  it("submits the trimmed name and the ticked dishes", async () => {
    mocks.createMealEvent.mockResolvedValue({ event: { id: "event-9" } });
    const { onCreated } = renderModal();

    fireEvent.change(screen.getByLabelText("Event name"), {
      target: { value: "  Christmas Dinner " },
    });
    fireEvent.click(screen.getByRole("checkbox", { name: "Gravy" }));
    fireEvent.click(screen.getByRole("button", { name: "Create event" }));

    await waitFor(() => expect(onCreated).toHaveBeenCalledWith("event-9"));
    expect(mocks.createMealEvent.mock.calls[0][0]).toEqual({
      date: "2026-12-25",
      mealType: "DINNER",
      name: "Christmas Dinner",
      mealIds: ["m1"],
    });
  });

  it("allows zero dishes and sends an explicit empty list", async () => {
    mocks.createMealEvent.mockResolvedValue({ event: { id: "event-9" } });
    renderModal();

    fireEvent.change(screen.getByLabelText("Event name"), { target: { value: "Party" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Roast Turkey" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Gravy" }));
    fireEvent.click(screen.getByRole("button", { name: "Create event" }));

    await waitFor(() => expect(mocks.createMealEvent).toHaveBeenCalled());
    expect(mocks.createMealEvent.mock.calls[0][0].mealIds).toEqual([]);
  });

  it("shows an inline error when the slot already has an event", async () => {
    mocks.createMealEvent.mockRejectedValue(new ApiError("Conflict", 409));
    const { onCreated } = renderModal();

    fireEvent.change(screen.getByLabelText("Event name"), { target: { value: "Party" } });
    fireEvent.click(screen.getByRole("button", { name: "Create event" }));

    expect((await screen.findByRole("alert")).textContent).toBe(
      "This meal slot already has an event."
    );
    expect(onCreated).not.toHaveBeenCalled();
  });
});
