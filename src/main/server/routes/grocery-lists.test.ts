import { Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { clientIdSchema, groceryListsRoutes } from "./grocery-lists";
import { groceryService } from "../services.js";
import { GroceryConflictError, GroceryNotFoundError } from "../lib/grocery-errors";

vi.mock("../services.js", () => ({
  groceryService: {
    createGroceryList: vi.fn(),
    createGroceryItem: vi.fn(),
    updateGroceryList: vi.fn(),
    deleteGroceryList: vi.fn(),
    updateGroceryItem: vi.fn(),
    deleteGroceryItem: vi.fn(),
    reorderGroceryItems: vi.fn(),
    getPantryCompletionProposals: vi.fn(),
    applyPantryCompletion: vi.fn(),
  },
}));

function createTestApp() {
  const app = new Hono();
  app.route("/api", groceryListsRoutes);
  return app;
}

describe("groceryListsRoutes create", () => {
  beforeEach(() => {
    vi.mocked(groceryService.createGroceryList).mockReset();
    vi.mocked(groceryService.createGroceryItem).mockReset();
    vi.mocked(groceryService.updateGroceryList).mockReset();
    vi.mocked(groceryService.deleteGroceryList).mockReset();
    vi.mocked(groceryService.updateGroceryItem).mockReset();
    vi.mocked(groceryService.deleteGroceryItem).mockReset();
    vi.mocked(groceryService.reorderGroceryItems).mockReset();
    vi.mocked(groceryService.applyPantryCompletion).mockReset();
    vi.mocked(groceryService.getPantryCompletionProposals).mockReset();
    vi.mocked(groceryService.createGroceryList).mockResolvedValue({
      id: "list-1",
      name: "Weekly",
      date: null,
      favourite: false,
      createdAt: "2026-05-25T00:00:00.000Z",
      updatedAt: "2026-05-25T00:00:00.000Z",
      checkedCount: 0,
      totalItems: 0,
      completionPercentage: 0,
      items: [],
    } as never);
  });

  it.each([
    ["PATCH list", "PATCH", "/api/grocery-lists/list-1", {}, "updateGroceryList"],
    ["DELETE list", "DELETE", "/api/grocery-lists/list-1", undefined, "deleteGroceryList"],
    ["POST item", "POST", "/api/grocery-lists/list-1/items", { name: "Milk" }, "createGroceryItem"],
    ["PATCH item", "PATCH", "/api/grocery-lists/list-1/items/item-1", {}, "updateGroceryItem"],
    ["DELETE item", "DELETE", "/api/grocery-lists/list-1/items/item-1", undefined, "deleteGroceryItem"],
    ["reorder", "POST", "/api/grocery-lists/list-1/reorder", { itemIds: ["item-1"] }, "reorderGroceryItems"],
  ] as const)("maps service errors for %s", async (_label, method, path, body, serviceMethod) => {
    for (const [error, status] of [
      [new GroceryNotFoundError("missing"), 404],
      [new GroceryConflictError("conflict"), 409],
      [new Error("invalid"), 400],
    ] as const) {
      vi.mocked(groceryService[serviceMethod]).mockRejectedValueOnce(error);
      const response = await createTestApp().request(path, {
        method,
        headers: { "Content-Type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      expect(response.status).toBe(status);
      expect(await response.json()).toEqual({ error: error.message });
    }
  });

  it("validates and forwards a client list id", async () => {
    const app = createTestApp();
    const post = (id: string) => app.request("/api/grocery-lists", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, name: "Weekly" }),
    });
    expect((await post(" list-1 ")).status).toBe(201);
    expect(groceryService.createGroceryList).toHaveBeenCalledWith(expect.objectContaining({ id: "list-1" }));
    expect((await post("bad/id")).status).toBe(400);
    expect(groceryService.createGroceryList).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["GET", "getPantryCompletionProposals", undefined],
    ["POST", "applyPantryCompletion", { decisions: [] }],
  ] as const)("keeps pantry review %s not-found errors as 400", async (method, serviceMethod, body) => {
    vi.mocked(groceryService[serviceMethod]).mockRejectedValueOnce(new GroceryNotFoundError("missing"));
    const response = await createTestApp().request("/api/grocery-lists/list-1/pantry-review", {
      method, headers: { "Content-Type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "missing" });
  });

  it("validates client IDs and maps missing and conflicting resources", async () => {
    const app = createTestApp();
    const post = (path: string, body: unknown) => app.request(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    expect((await post("/api/grocery-lists", { id: "bad/id", name: "List" })).status).toBe(400);
    const invalidItem = await post("/api/grocery-lists/list-1/items", { id: " ", name: "Milk" });
    expect(invalidItem.status).toBe(400);
    expect(await invalidItem.json()).toEqual({ error: "Invalid grocery item id" });
    expect(groceryService.createGroceryItem).not.toHaveBeenCalled();
    expect(clientIdSchema.parse(" item-1 ")).toBe("item-1");
    vi.mocked(groceryService.createGroceryItem).mockRejectedValueOnce(new GroceryConflictError("conflict"));
    expect((await post("/api/grocery-lists/list-1/items", { id: "item-1", name: "Milk" })).status).toBe(409);
    vi.mocked(groceryService.updateGroceryList).mockRejectedValueOnce(new GroceryNotFoundError("missing"));
    expect((await app.request("/api/grocery-lists/missing", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: "{}" })).status).toBe(404);
  });

  it("accepts an ongoing list payload with null date", async () => {
    const app = createTestApp();
    const response = await app.request("/api/grocery-lists", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "  Weekly  ",
        date: null,
      }),
    });

    expect(response.status).toBe(201);
    expect(groceryService.createGroceryList).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Weekly",
        date: null,
      })
    );
  });

  it("rejects blank names", async () => {
    const app = createTestApp();
    const response = await app.request("/api/grocery-lists", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "   ",
        date: null,
      }),
    });

    expect(response.status).toBe(400);
    expect(groceryService.createGroceryList).not.toHaveBeenCalled();
  });

  it("rejects invalid date strings", async () => {
    const app = createTestApp();
    const response = await app.request("/api/grocery-lists", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Weekly",
        date: "not-a-date",
      }),
    });

    expect(response.status).toBe(400);
    expect(groceryService.createGroceryList).not.toHaveBeenCalled();
  });

  it("validates and forwards a Pantry completion review", async () => {
    vi.mocked(groceryService.applyPantryCompletion).mockResolvedValue([]);
    const app = createTestApp();
    const response = await app.request("/api/grocery-lists/list-1/pantry-review", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        decisions: [{ itemId: "item-1", action: "match", pantryItemId: "pantry-1", purchasedQuantity: 2, unit: "kg" }],
      }),
    });

    expect(response.status).toBe(200);
    expect(groceryService.applyPantryCompletion).toHaveBeenCalledWith("list-1", expect.any(Array));
  });

  it("rejects completion decisions without an explicit action", async () => {
    const app = createTestApp();
    const response = await app.request("/api/grocery-lists/list-1/pantry-review", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decisions: [{ itemId: "item-1" }] }),
    });

    expect(response.status).toBe(400);
    expect(groceryService.applyPantryCompletion).not.toHaveBeenCalled();
  });

  it("accepts blank units for grocery items without units", async () => {
    vi.mocked(groceryService.applyPantryCompletion).mockResolvedValue([]);
    const app = createTestApp();
    const response = await app.request("/api/grocery-lists/list-1/pantry-review", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        decisions: [
          { itemId: "item-1", action: "skip", unit: "" },
          { itemId: "item-2", action: "create", purchasedQuantity: 1, unit: "" },
        ],
      }),
    });

    expect(response.status).toBe(200);
    expect(groceryService.applyPantryCompletion).toHaveBeenCalledWith(
      "list-1",
      expect.arrayContaining([
        expect.objectContaining({ itemId: "item-1", unit: null }),
        expect.objectContaining({ itemId: "item-2", unit: null }),
      ])
    );
  });
});
