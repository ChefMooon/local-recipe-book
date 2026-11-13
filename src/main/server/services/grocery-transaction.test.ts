import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { mkdir, unlink } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const { holder } = vi.hoisted(() => ({ holder: { client: null as unknown as PrismaClient } }));
vi.mock("../lib/prisma", () => ({ prisma: new Proxy({}, { get: (_target, key) => {
  const value = Reflect.get(holder.client, key);
  return typeof value === "function" ? value.bind(holder.client) : value;
} }) }));
vi.mock("../lib/bootstrap", () => ({ bootstrapDatabase: vi.fn() }));
vi.mock("./change-event-bus", () => ({ publishCommittedChange: vi.fn() }));

import { GroceryService } from "./grocery-service";

const path = resolve("tmp", `grocery-transaction-${randomUUID()}.db`);

beforeAll(async () => {
  await mkdir(dirname(path), { recursive: true });
  holder.client = new PrismaClient({ datasourceUrl: `file:${path.replace(/\\/g, "/")}` });
  for (const sql of [
    'CREATE TABLE "GroceryList" ("id" TEXT PRIMARY KEY, "name" TEXT NOT NULL, "date" DATETIME, "favourite" BOOLEAN NOT NULL DEFAULT false, "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" DATETIME NOT NULL)',
    'CREATE TABLE "GroceryItem" ("id" TEXT PRIMARY KEY, "groceryListId" TEXT NOT NULL, "name" TEXT NOT NULL, "qty" TEXT, "unit" TEXT, "category" TEXT NOT NULL DEFAULT \'Other\', "notes" TEXT, "meal" TEXT, "checked" BOOLEAN NOT NULL DEFAULT false, "sortOrder" INTEGER NOT NULL DEFAULT 0)',
    'CREATE TABLE "PantryGroceryLink" ("id" TEXT PRIMARY KEY, "pantryItemId" TEXT NOT NULL, "groceryItemId" TEXT NOT NULL, "status" TEXT NOT NULL, "active" BOOLEAN NOT NULL, "operationIdentity" TEXT NOT NULL UNIQUE, "reviewIdentity" TEXT UNIQUE, "closedAt" DATETIME, "closeReason" TEXT, "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" DATETIME NOT NULL)',
    'CREATE TABLE "PantryAttention" ("id" TEXT PRIMARY KEY, "pantryItemId" TEXT NOT NULL, "source" TEXT NOT NULL, "expiresAt" DATETIME, "groceryLinkId" TEXT, "operationIdentity" TEXT NOT NULL UNIQUE, "reviewIdentity" TEXT UNIQUE, "active" BOOLEAN NOT NULL, "closedAt" DATETIME, "closeReason" TEXT, "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" DATETIME NOT NULL)',
    'INSERT INTO "GroceryList" (id, name, updatedAt) VALUES (\'list\', \'List\', CURRENT_TIMESTAMP)',
    'INSERT INTO "GroceryItem" (id, groceryListId, name) VALUES (\'item\', \'list\', \'Milk\')',
    'INSERT INTO "PantryGroceryLink" (id, pantryItemId, groceryItemId, status, active, operationIdentity, updatedAt) VALUES (\'link\', \'pantry\', \'item\', \'active\', 1, \'initial\', CURRENT_TIMESTAMP)',
    'INSERT INTO "PantryAttention" (id, pantryItemId, source, groceryLinkId, operationIdentity, active, updatedAt) VALUES (\'attention\', \'pantry\', \'grocery-link\', \'link\', \'attention-initial\', 1, CURRENT_TIMESTAMP)',
    'CREATE TRIGGER fail_link BEFORE UPDATE ON "PantryAttention" BEGIN SELECT RAISE(ABORT, \'injected failure\'); END',
  ]) await holder.client.$executeRawUnsafe(sql);
});

afterAll(async () => {
  await holder.client.$disconnect();
  await unlink(path).catch(() => undefined);
});

it("rolls back the item and link together and succeeds on retry", async () => {
  const service = new GroceryService();
  await expect(service.updateGroceryItem("list", "item", { checked: true })).rejects.toThrow();
  expect((await holder.client.groceryItem.findUniqueOrThrow({ where: { id: "item" } })).checked).toBe(false);
  expect((await holder.client.pantryGroceryLink.findUniqueOrThrow({ where: { id: "link" } })).status).toBe("active");
  await holder.client.$executeRawUnsafe('DROP TRIGGER fail_link');
  await service.updateGroceryItem("list", "item", { checked: true });
  expect((await holder.client.groceryItem.findUniqueOrThrow({ where: { id: "item" } })).checked).toBe(true);
  expect((await holder.client.pantryGroceryLink.findUniqueOrThrow({ where: { id: "link" } })).status).toBe("checked");
});

it.each(["completed", "skipped"])("preserves a %s Pantry link when a checked item update is replayed", async (status) => {
  await holder.client.groceryItem.update({ where: { id: "item" }, data: { checked: true } });
  await holder.client.pantryGroceryLink.update({
    where: { id: "link" },
    data: { status, active: false, operationIdentity: `operation-${status}`, reviewIdentity: `review-${status}` },
  });
  const before = await holder.client.pantryGroceryLink.findUniqueOrThrow({ where: { id: "link" } });

  await new GroceryService().updateGroceryItem("list", "item", { checked: true, operationIdentity: "retry" });

  expect(await holder.client.pantryGroceryLink.findUniqueOrThrow({ where: { id: "link" } })).toEqual(before);
});
