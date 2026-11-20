import { Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mealsRoutes } from "./meals";
import { mealService } from "../services.js";

vi.mock("../services.js", () => ({ mealService: { createMealBatch: vi.fn(), deleteMealBatch: vi.fn(), removeRunMealsAfter: vi.fn(), removeRunMeals: vi.fn(), getRunScopeCounts: vi.fn() } }));
function app() { const result = new Hono(); result.route("/api", mealsRoutes); return result; }

describe("meal batch routes", () => {
  beforeEach(() => { vi.clearAllMocks(); });
  it("rejects invalid create batches", async () => {
    const response = await app().request("/api/meals/batch", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ meals: "bad" }) });
    expect(response.status).toBe(400);
    expect(mealService.createMealBatch).not.toHaveBeenCalled();
  });
  it("rejects an invalid meal item before calling the service", async () => {
    const response = await app().request("/api/meals/batch", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ meals: [{ name: "", mealType: "DINNER" }] }) });
    expect(response.status).toBe(400);
    expect(mealService.createMealBatch).not.toHaveBeenCalled();
  });
  it("strips ids, run ids and photos from batch items", async () => {
    vi.mocked(mealService.createMealBatch).mockResolvedValue({ runId: "run", meals: [], taggedMeal: null, sourceTagChanged: false });
    const response = await app().request("/api/meals/batch", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ meals: [{ id: "bad", recurrenceRunId: "bad", photoDataUrl: "bad", name: "Soup", mealType: "DINNER" }] }) });
    expect(response.status).toBe(201);
    expect(mealService.createMealBatch).toHaveBeenCalledWith(expect.objectContaining({ meals: [expect.not.objectContaining({ id: "bad", recurrenceRunId: "bad", photoDataUrl: "bad" })] }));
  });
  it("returns 404 for a missing remove-after anchor", async () => {
    vi.mocked(mealService.removeRunMealsAfter).mockRejectedValue(Object.assign(new Error("Meal not found."), { status: 404 }));
    const response = await app().request("/api/meals/runs/run/remove-after", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mealId: "missing" }) });
    expect(response.status).toBe(404);
  });
  it("returns 400 for a remove-after anchor outside the run", async () => {
    vi.mocked(mealService.removeRunMealsAfter).mockRejectedValue(new Error("Anchor meal must belong to this run and have a date."));
    const response = await app().request("/api/meals/runs/run/remove-after", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mealId: "other" }) });
    expect(response.status).toBe(400);
  });
  it("validates the scope for run removal and passes it to the service", async () => {
    const post = (body: unknown) => app().request("/api/meals/runs/run/remove", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    expect((await post({ mealId: "a", scope: "bogus" })).status).toBe(400);
    vi.mocked(mealService.removeRunMeals).mockResolvedValue({ meals: [], ids: [], deleted: 0, eventDishes: [] });
    expect((await post({ mealId: "a", scope: "following" })).status).toBe(200);
    expect(mealService.removeRunMeals).toHaveBeenCalledWith("run", "a", "following");
  });
  it("returns scope counts and requires a meal id", async () => {
    vi.mocked(mealService.getRunScopeCounts).mockResolvedValue({ all: 3, following: 2, after: 1 });
    expect((await app().request("/api/meals/runs/run/counts")).status).toBe(400);
    const response = await app().request("/api/meals/runs/run/counts?mealId=a");
    expect(await response.json()).toEqual({ data: { all: 3, following: 2, after: 1 } });
  });
});
