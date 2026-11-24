// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  eventCollapseStorageKey,
  readCollapsedDishIds,
  useEventCollapseState,
  writeCollapsedDishIds,
} from "./use-event-collapse";

afterEach(() => {
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe("event collapse storage", () => {
  it("uses an event-scoped key and reads valid non-empty strings only", () => {
    expect(eventCollapseStorageKey("event-1")).toBe(
      "meal-event-plan.collapsed-dishes.event-1"
    );
    window.localStorage.setItem(eventCollapseStorageKey("event-1"), '["dish-a", "", 4, null, "dish-b"]');
    expect(readCollapsedDishIds("event-1")).toEqual(new Set(["dish-a", "dish-b"]));
  });

  it.each([["{", new Set<string>()], ["{}", new Set<string>()], ['["dish", 2, null, ""]', new Set(["dish"])]] as const)
  ("handles corrupt or mixed stored data: %s", (stored, expected) => {
    window.localStorage.setItem(eventCollapseStorageKey("event-1"), stored);
    expect(readCollapsedDishIds("event-1")).toEqual(expected);
  });

  it("removes storage when the set is empty and silently tolerates storage failures", () => {
    writeCollapsedDishIds("event-1", new Set(["dish-a"]));
    expect(window.localStorage.getItem(eventCollapseStorageKey("event-1"))).toBe('["dish-a"]');
    writeCollapsedDishIds("event-1", new Set());
    expect(window.localStorage.getItem(eventCollapseStorageKey("event-1"))).toBeNull();

    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(() => readCollapsedDishIds("event-1")).not.toThrow();
    expect(readCollapsedDishIds("event-1")).toEqual(new Set());
    expect(() => writeCollapsedDishIds("event-1", new Set(["dish-a"]))).not.toThrow();
    expect(() => writeCollapsedDishIds("event-1", new Set())).not.toThrow();
  });
});

describe("useEventCollapseState", () => {
  it("starts expanded for unseen events and persists independently across events and remounts", () => {
    const first = renderHook(({ eventId }) => useEventCollapseState(eventId), {
      initialProps: { eventId: "event-1" },
    });
    expect(first.result.current.collapsedDishIds).toEqual(new Set());
    act(() => first.result.current.toggleDish("dish-a"));
    expect(first.result.current.collapsedDishIds).toEqual(new Set(["dish-a"]));
    first.unmount();

    const second = renderHook(({ eventId }) => useEventCollapseState(eventId), {
      initialProps: { eventId: "event-2" },
    });
    act(() => second.result.current.toggleDish("dish-b"));
    second.unmount();

    const remount = renderHook(() => useEventCollapseState("event-1"));
    expect(remount.result.current.collapsedDishIds).toEqual(new Set(["dish-a"]));
    expect(readCollapsedDishIds("event-2")).toEqual(new Set(["dish-b"]));
  });

  it("reloads when eventId changes and setAllCollapsed adds or removes only supplied ids", () => {
    window.localStorage.setItem(eventCollapseStorageKey("event-1"), '["one"]');
    window.localStorage.setItem(eventCollapseStorageKey("event-2"), '["two"]');
    const { result, rerender } = renderHook(({ eventId }) => useEventCollapseState(eventId), {
      initialProps: { eventId: "event-1" },
    });
    const togglePreviousEvent = result.current.toggleDish;
    expect(result.current.collapsedDishIds).toEqual(new Set(["one"]));
    rerender({ eventId: "event-2" });
    expect(result.current.collapsedDishIds).toEqual(new Set(["two"]));
    act(() => togglePreviousEvent("stale"));
    expect(result.current.collapsedDishIds).toEqual(new Set(["two"]));
    expect(readCollapsedDishIds("event-2")).toEqual(new Set(["two"]));

    act(() => result.current.setAllCollapsed(["two", "three"], true));
    expect(result.current.collapsedDishIds).toEqual(new Set(["two", "three"]));
    expect(readCollapsedDishIds("event-2")).toEqual(new Set(["two", "three"]));
    act(() => result.current.setAllCollapsed(["two"], false));
    expect(result.current.collapsedDishIds).toEqual(new Set(["three"]));
    expect(readCollapsedDishIds("event-2")).toEqual(new Set(["three"]));
  });

  it("reads storage only on mount and eventId change, not on unrelated re-renders", () => {
    const getItem = vi.spyOn(Storage.prototype, "getItem");
    const { rerender } = renderHook(({ eventId }) => useEventCollapseState(eventId), {
      initialProps: { eventId: "event-1" },
    });
    expect(getItem).toHaveBeenCalledTimes(1);

    rerender({ eventId: "event-1" });
    rerender({ eventId: "event-1" });
    expect(getItem).toHaveBeenCalledTimes(1);

    rerender({ eventId: "event-2" });
    expect(getItem).toHaveBeenCalledTimes(2);
    expect(getItem).toHaveBeenLastCalledWith(eventCollapseStorageKey("event-2"));
  });

  it("composes multiple updates in one React batch and persists the final set", () => {
    const { result } = renderHook(() => useEventCollapseState("event-1"));
    act(() => {
      result.current.toggleDish("dish-a");
      result.current.toggleDish("dish-a");
      result.current.toggleDish("dish-b");
      result.current.toggleDish("dish-c");
    });
    expect(result.current.collapsedDishIds).toEqual(new Set(["dish-b", "dish-c"]));
    expect(readCollapsedDishIds("event-1")).toEqual(new Set(["dish-b", "dish-c"]));

    act(() => {
      result.current.setAllCollapsed(["dish-b", "dish-c"], false);
      result.current.setAllCollapsed(["dish-d", "dish-e"], true);
    });
    expect(result.current.collapsedDishIds).toEqual(new Set(["dish-d", "dish-e"]));
    expect(readCollapsedDishIds("event-1")).toEqual(new Set(["dish-d", "dish-e"]));
  });

  it("keeps session state usable when writes throw and removes the final persisted dish", () => {
    const { result } = renderHook(() => useEventCollapseState("event-1"));
    act(() => result.current.toggleDish("dish-a"));
    expect(window.localStorage.getItem(eventCollapseStorageKey("event-1"))).toBe('["dish-a"]');
    act(() => result.current.toggleDish("dish-a"));
    expect(window.localStorage.getItem(eventCollapseStorageKey("event-1"))).toBeNull();

    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    act(() => result.current.toggleDish("dish-b"));
    expect(result.current.collapsedDishIds).toEqual(new Set(["dish-b"]));
  });
});
