import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { clearAllOfflineRecords, isSnapshotQueryKey, restoreSnapshot, saveSnapshot } from "./snapshot";
import { createMemoryOfflineStorage } from "./storage";

describe("isSnapshotQueryKey", () => {
  it.each([
    [["grocery-lists"], true],
    [["grocery-lists", "extra"], false],
    [["grocery-list", "list-1"], true],
    [["grocery-list", "current"], false],
    [["grocery-list", "temp-list-1"], false],
    [["grocery-list", "list-1", "extra"], false],
    [["recipes", "all"], true],
    [["recipes", { search: "soup" }], true],
    [["recipes", "popular"], false],
    [["recipe", "r-1"], true],
    [["recipe", "r-1", "iterations"], true],
    [["meals", "unscheduled"], true],
    [["meals", "day", "2026-11-12", "2026-11-13"], true],
    [["meals", "week", "from", "to"], true],
    [["meals", "month", "from", "to"], true],
    [["meals", "upcoming"], false],
    [["meals", "heatmap", 13], false],
    [["meals", "day", "from"], false],
    [["prep-lists"], true],
    [["prep-list", "prep-1"], true],
    [["preferences"], true],
    [["meal-types"], true],
    [["meal-sub-types", "extra"], true],
    [["pantry", { search: "milk" }], false],
    [["dashboard"], false],
    [["stats", "month"], false],
    [["menu-export-preview", "from", "to"], false],
  ] as const)("%j -> %s", (key, expected) => {
    expect(isSnapshotQueryKey(key)).toBe(expected);
  });
});

describe("offline snapshots", () => {
  it("saves successful scoped queries, strips inline photos in a deep copy, and restores them", async () => {
    const storage = createMemoryOfflineStorage();
    const source = new QueryClient();
    const live = {
      id: "r-1",
      photoUrl: "https://example.test/photo.png",
      photoDataUrl: "data:image/png;base64,abc",
      nested: [{ photoUrl: "data:image/png;base64,nested-url", photoDataUrl: "data:image/png;base64,nested", title: "data: Soup" }],
    };
    source.setQueryData(["recipes", "all"], [live]);
    source.setQueryData(["meals", "week", "2026-11-23", "2026-11-30"], [
      { id: "meal-1", date: new Date("2026-11-25T12:00:00.000Z"), name: "Soup" },
    ]);
    source.setQueryData(["pantry", "all"], ["not saved"]);
    source.setQueryData(["grocery-lists"], ["lists"]);
    source.getQueryCache().build(source, { queryKey: ["prep-lists"] });
    const failedKey = ["preferences"] as const;
    source.setQueryDefaults(failedKey, { staleTime: 0 });
    source.setQueryData(failedKey, { theme: "dark" });
    source.getQueryCache().find({ queryKey: failedKey })!.setState({ status: "error", error: new Error("offline") });

    await saveSnapshot(storage, "scope-a", source, 1234);

    expect(live.photoUrl).toBe("https://example.test/photo.png");
    expect(live.photoDataUrl).toBe("data:image/png;base64,abc");
    expect(live.nested[0].photoDataUrl).toBe("data:image/png;base64,nested");
    expect(live.nested[0].photoUrl).toBe("data:image/png;base64,nested-url");
    const stored = await storage.get<{ state: { queries: Array<{ queryKey: unknown[]; state: { data: unknown } }> } }>("snapshot:scope-a");
    expect(stored?.state.queries.map((query) => query.queryKey)).toEqual([
      ["recipes", "all"],
      ["meals", "week", "2026-11-23", "2026-11-30"],
      ["grocery-lists"],
    ]);
    expect(stored?.state.queries.find((query) => query.queryKey[0] === "recipes")?.state.data).toEqual([
      {
        id: "r-1",
        photoUrl: "https://example.test/photo.png",
        photoDataUrl: null,
        nested: [{ photoUrl: null, photoDataUrl: null, title: "data: Soup" }],
      },
    ]);
    const storedMeals = stored?.state.queries.find((query) => query.queryKey[0] === "meals")?.state.data as Array<{ date: Date }>;
    expect(storedMeals[0]?.date).toBeInstanceOf(Date);
    expect(storedMeals[0]?.date.getFullYear()).toBe(2026);

    const restoredClient = new QueryClient();
    expect(await restoreSnapshot(storage, "scope-b", restoredClient)).toEqual({ restored: false, lastSyncedAt: null });
    expect(await restoreSnapshot(storage, "scope-a", restoredClient)).toEqual({ restored: true, lastSyncedAt: 1234 });
    expect(restoredClient.getQueryData(["recipes", "all"])).toEqual(
      stored?.state.queries.find((query) => query.queryKey[0] === "recipes")?.state.data,
    );
    const restoredMeals = restoredClient.getQueryData<Array<{ date: Date }>>([
      "meals",
      "week",
      "2026-11-23",
      "2026-11-30",
    ]);
    expect(restoredMeals?.[0]?.date).toBeInstanceOf(Date);
    expect(restoredMeals?.[0]?.date.getFullYear()).toBe(2026);
  });

  it("deletes unsupported snapshots and clears all records", async () => {
    const storage = createMemoryOfflineStorage();
    await storage.set("snapshot:bad", { version: 2, state: { queries: [] } });
    expect(await restoreSnapshot(storage, "bad", new QueryClient())).toEqual({ restored: false, lastSyncedAt: null });
    expect(await storage.get("snapshot:bad")).toBeUndefined();
    await storage.set("other", { value: true });
    await clearAllOfflineRecords(storage);
    expect(await storage.get("other")).toBeUndefined();
  });
});
