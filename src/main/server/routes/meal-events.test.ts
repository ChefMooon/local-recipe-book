import { Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { mealEventsRoutes } from "./meal-events";
import { mealEventService } from "../services.js";
import {
  MealEventConflictError,
  MealEventNotFoundError,
} from "../services/meal-event-service.js";

vi.mock("../services.js", () => ({
  mealEventService: {
    listEventsInRange: vi.fn(),
    getEventGraph: vi.fn(),
    createEvent: vi.fn(),
    updateEvent: vi.fn(),
    deleteEvent: vi.fn(),
    addDishes: vi.fn(),
    removeDish: vi.fn(),
    updateDish: vi.fn(),
    updateLayout: vi.fn(),
    resetDishChecklist: vi.fn(),
    relinkDish: vi.fn(),
    addItem: vi.fn(),
    reorderItems: vi.fn(),
    updateItem: vi.fn(),
    deleteItem: vi.fn(),
    addArrow: vi.fn(),
    updateArrow: vi.fn(),
    deleteArrow: vi.fn(),
  },
}));

function createTestApp() {
  const app = new Hono();
  app.route("/api", mealEventsRoutes);
  return app;
}

function send(method: string, path: string, body?: unknown) {
  return createTestApp().request(`/api${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

describe("mealEventsRoutes", () => {
  beforeEach(() => {
    for (const fn of Object.values(mealEventService)) vi.mocked(fn).mockReset();
  });

  describe("POST /meal-events", () => {
    const payload = { date: "2026-04-03", mealType: "DINNER", name: "Feast" };

    it("creates an event", async () => {
      vi.mocked(mealEventService.createEvent).mockResolvedValue({ event: { id: "e1" } } as never);
      const response = await send("POST", "/meal-events", payload);
      expect(response.status).toBe(200);
      expect(mealEventService.createEvent).toHaveBeenCalledWith(payload);
      await expect(response.json()).resolves.toEqual({ data: { event: { id: "e1" } } });
    });

    it("rejects an invalid payload", async () => {
      const response = await send("POST", "/meal-events", { ...payload, date: "tomorrow" });
      expect(response.status).toBe(400);
      expect(mealEventService.createEvent).not.toHaveBeenCalled();
    });

    it("maps a missing meal to 404", async () => {
      vi.mocked(mealEventService.createEvent).mockRejectedValue(
        new MealEventNotFoundError("Meal not found.")
      );
      const response = await send("POST", "/meal-events", payload);
      expect(response.status).toBe(404);
      await expect(response.json()).resolves.toEqual({ error: "Meal not found." });
    });

    it("maps an occupied slot to 409", async () => {
      vi.mocked(mealEventService.createEvent).mockRejectedValue(
        new MealEventConflictError("That slot already has an event.")
      );
      const response = await send("POST", "/meal-events", payload);
      expect(response.status).toBe(409);
      await expect(response.json()).resolves.toEqual({ error: "That slot already has an event." });
    });
  });

  describe("PATCH /meal-events/:id/items/:itemId (tick)", () => {
    it("ticks an item", async () => {
      vi.mocked(mealEventService.updateItem).mockResolvedValue({ id: "i1" } as never);
      const response = await send("PATCH", "/meal-events/e1/items/i1", { done: true });
      expect(response.status).toBe(200);
      expect(mealEventService.updateItem).toHaveBeenCalledWith("e1", "i1", { done: true });
      await expect(response.json()).resolves.toEqual({ data: { id: "i1" } });
    });

    it("rejects an invalid payload", async () => {
      const response = await send("PATCH", "/meal-events/e1/items/i1", { done: "yes" });
      expect(response.status).toBe(400);
      expect(mealEventService.updateItem).not.toHaveBeenCalled();
    });

    it("maps a missing item to 404", async () => {
      vi.mocked(mealEventService.updateItem).mockRejectedValue(
        new MealEventNotFoundError("Meal event item not found.")
      );
      const response = await send("PATCH", "/meal-events/e1/items/i1", { done: true });
      expect(response.status).toBe(404);
    });

    it("maps a conflict to 409", async () => {
      vi.mocked(mealEventService.updateItem).mockRejectedValue(new MealEventConflictError("No."));
      const response = await send("PATCH", "/meal-events/e1/items/i1", { done: true });
      expect(response.status).toBe(409);
    });
  });

  describe("POST /meal-events/:id/arrows (addArrow)", () => {
    const payload = { sourceDishId: "d1", targetDishId: "d2" };

    it("adds an arrow", async () => {
      vi.mocked(mealEventService.addArrow).mockResolvedValue({ id: "a1" } as never);
      const response = await send("POST", "/meal-events/e1/arrows", payload);
      expect(response.status).toBe(200);
      expect(mealEventService.addArrow).toHaveBeenCalledWith("e1", payload);
      await expect(response.json()).resolves.toEqual({ data: { id: "a1" } });
    });

    it("rejects an invalid payload", async () => {
      const response = await send("POST", "/meal-events/e1/arrows", { sourceDishId: "d1" });
      expect(response.status).toBe(400);
      expect(mealEventService.addArrow).not.toHaveBeenCalled();
    });

    it("maps a missing dish to 404", async () => {
      vi.mocked(mealEventService.addArrow).mockRejectedValue(
        new MealEventNotFoundError("Meal event dish not found.")
      );
      const response = await send("POST", "/meal-events/e1/arrows", payload);
      expect(response.status).toBe(404);
    });

    it("maps a cycle to 409", async () => {
      vi.mocked(mealEventService.addArrow).mockRejectedValue(
        new MealEventConflictError("That arrow would create a cycle.")
      );
      const response = await send("POST", "/meal-events/e1/arrows", payload);
      expect(response.status).toBe(409);
    });
  });

  describe("POST /meal-events/dishes/:dishId/relink", () => {
    it("relinks a dish and is not shadowed by param routes", async () => {
      vi.mocked(mealEventService.relinkDish).mockResolvedValue({ id: "d1" } as never);
      const response = await send("POST", "/meal-events/dishes/d1/relink", { mealId: "m1" });
      expect(response.status).toBe(200);
      expect(mealEventService.relinkDish).toHaveBeenCalledWith("d1", "m1");
      await expect(response.json()).resolves.toEqual({ data: { id: "d1" } });
    });

    it("rejects an invalid payload", async () => {
      const response = await send("POST", "/meal-events/dishes/d1/relink", {});
      expect(response.status).toBe(400);
      expect(mealEventService.relinkDish).not.toHaveBeenCalled();
    });

    it("maps a missing dish to 404", async () => {
      vi.mocked(mealEventService.relinkDish).mockRejectedValue(
        new MealEventNotFoundError("Meal event dish not found.")
      );
      const response = await send("POST", "/meal-events/dishes/d1/relink", { mealId: "m1" });
      expect(response.status).toBe(404);
    });

    it("maps a taken meal to 409", async () => {
      vi.mocked(mealEventService.relinkDish).mockRejectedValue(
        new MealEventConflictError("A meal already belongs to an event.")
      );
      const response = await send("POST", "/meal-events/dishes/d1/relink", { mealId: "m1" });
      expect(response.status).toBe(409);
    });
  });

  describe("other routes", () => {
    it("lists events in a range and validates the query", async () => {
      vi.mocked(mealEventService.listEventsInRange).mockResolvedValue([] as never);
      const ok = await send("GET", "/meal-events?from=2026-04-01&to=2026-04-30");
      expect(ok.status).toBe(200);
      expect(mealEventService.listEventsInRange).toHaveBeenCalledWith("2026-04-01", "2026-04-30");

      const bad = await send("GET", "/meal-events?from=2026-04-01");
      expect(bad.status).toBe(400);
    });

    it("gets an event graph and maps 404", async () => {
      vi.mocked(mealEventService.getEventGraph).mockRejectedValue(
        new MealEventNotFoundError("Meal event not found.")
      );
      const response = await send("GET", "/meal-events/e1");
      expect(response.status).toBe(404);
    });

    it("reorders items without the item route shadowing it", async () => {
      vi.mocked(mealEventService.reorderItems).mockResolvedValue([] as never);
      const response = await send("PATCH", "/meal-events/e1/dishes/d1/items/reorder", {
        itemIds: ["i2", "i1"],
      });
      expect(response.status).toBe(200);
      expect(mealEventService.reorderItems).toHaveBeenCalledWith("e1", "d1", ["i2", "i1"]);
    });

    it("adds an item to a dish", async () => {
      vi.mocked(mealEventService.addItem).mockResolvedValue({ id: "i1" } as never);
      const response = await send("POST", "/meal-events/e1/dishes/d1/items", { text: "Chop" });
      expect(response.status).toBe(200);
      expect(mealEventService.addItem).toHaveBeenCalledWith("e1", "d1", { text: "Chop" });
    });

    it("updates an arrow anchor to null", async () => {
      vi.mocked(mealEventService.updateArrow).mockResolvedValue({ id: "a1" } as never);
      const response = await send("PATCH", "/meal-events/e1/arrows/a1", { sourceItemId: null });
      expect(response.status).toBe(200);
      expect(mealEventService.updateArrow).toHaveBeenCalledWith("e1", "a1", { sourceItemId: null });
    });

    it("deletes an event, dish, item and arrow", async () => {
      expect((await send("DELETE", "/meal-events/e1")).status).toBe(200);
      expect(mealEventService.deleteEvent).toHaveBeenCalledWith("e1");
      expect((await send("DELETE", "/meal-events/e1/dishes/d1")).status).toBe(200);
      expect(mealEventService.removeDish).toHaveBeenCalledWith("e1", "d1");
      expect((await send("DELETE", "/meal-events/e1/items/i1")).status).toBe(200);
      expect(mealEventService.deleteItem).toHaveBeenCalledWith("e1", "i1");
      expect((await send("DELETE", "/meal-events/e1/arrows/a1")).status).toBe(200);
      expect(mealEventService.deleteArrow).toHaveBeenCalledWith("e1", "a1");
    });

    it("maps a child of another event to 404 on the nested routes", async () => {
      const notFound = () => new MealEventNotFoundError("Meal event dish not found.");
      for (const name of [
        "removeDish",
        "updateDish",
        "resetDishChecklist",
        "addItem",
        "reorderItems",
        "updateItem",
        "deleteItem",
        "updateArrow",
        "deleteArrow",
      ] as const) {
        vi.mocked(mealEventService[name] as (...args: never[]) => Promise<unknown>).mockRejectedValue(notFound());
      }
      expect((await send("DELETE", "/meal-events/e1/dishes/foreign")).status).toBe(404);
      expect((await send("PATCH", "/meal-events/e1/dishes/foreign", { posX: 1 })).status).toBe(404);
      expect((await send("POST", "/meal-events/e1/dishes/foreign/reset-checklist")).status).toBe(404);
      expect((await send("POST", "/meal-events/e1/dishes/foreign/items", { text: "x" })).status).toBe(404);
      expect(
        (await send("PATCH", "/meal-events/e1/dishes/foreign/items/reorder", { itemIds: ["i1"] })).status
      ).toBe(404);
      expect((await send("PATCH", "/meal-events/e1/items/foreign", { done: true })).status).toBe(404);
      expect((await send("DELETE", "/meal-events/e1/items/foreign")).status).toBe(404);
      expect((await send("PATCH", "/meal-events/e1/arrows/foreign", { sourceItemId: null })).status).toBe(404);
      expect((await send("DELETE", "/meal-events/e1/arrows/foreign")).status).toBe(404);
    });

    it("updates layout and resets a checklist", async () => {
      const layout = await send("PATCH", "/meal-events/e1/layout", {
        positions: [{ dishId: "d1", posX: 1, posY: 2 }],
      });
      expect(layout.status).toBe(200);
      vi.mocked(mealEventService.resetDishChecklist).mockResolvedValue([] as never);
      const reset = await send("POST", "/meal-events/e1/dishes/d1/reset-checklist");
      expect(reset.status).toBe(200);
      expect(mealEventService.resetDishChecklist).toHaveBeenCalledWith("e1", "d1");
    });
  });
});
