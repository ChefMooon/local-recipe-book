import { afterEach, expect, it } from "vitest";
import {
  createMemoryOfflineStorage,
  getOfflineStorage,
  setOfflineStorageForTests,
} from "./storage";

afterEach(() => setOfflineStorageForTests(null));

it("provides isolated memory storage and supports overriding the shared store", async () => {
  const first = createMemoryOfflineStorage();
  const second = createMemoryOfflineStorage();
  await first.set("key", { items: [1] });
  expect(await second.get("key")).toBeUndefined();
  const value = await first.get<{ items: number[] }>("key");
  value?.items.push(2);
  expect(await first.get("key")).toEqual({ items: [1] });
  setOfflineStorageForTests(first);
  expect(getOfflineStorage()).toBe(first);
  await first.clear();
  expect(await first.get("key")).toBeUndefined();
  setOfflineStorageForTests(null);
  expect(getOfflineStorage()).not.toBe(first);
});
