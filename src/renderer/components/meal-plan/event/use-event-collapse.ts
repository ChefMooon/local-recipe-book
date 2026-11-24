import { useRef, useState } from "react";

export function eventCollapseStorageKey(eventId: string): string {
  return `meal-event-plan.collapsed-dishes.${eventId}`;
}

export function readCollapsedDishIds(eventId: string): Set<string> {
  try {
    const stored = window.localStorage.getItem(eventCollapseStorageKey(eventId));
    if (stored === null) {
      return new Set();
    }

    const parsed: unknown = JSON.parse(stored);
    if (!Array.isArray(parsed)) {
      return new Set();
    }

    return new Set(parsed.filter((id): id is string => typeof id === "string" && id.length > 0));
  } catch {
    return new Set();
  }
}

export function writeCollapsedDishIds(eventId: string, dishIds: ReadonlySet<string>): void {
  try {
    const key = eventCollapseStorageKey(eventId);
    if (dishIds.size === 0) {
      window.localStorage.removeItem(key);
      return;
    }

    window.localStorage.setItem(key, JSON.stringify([...dishIds]));
  } catch {
    // Ignore storage failures; in-memory collapse state remains usable.
  }
}

export function useEventCollapseState(eventId: string): {
  collapsedDishIds: ReadonlySet<string>;
  toggleDish: (dishId: string) => void;
  setAllCollapsed: (dishIds: readonly string[], collapsed: boolean) => void;
} {
  // Lazily initialized: storage is read only on first render and when eventId changes.
  const stateRef = useRef<{ eventId: string; dishIds: Set<string> } | null>(null);
  const [, forceRender] = useState(0);

  if (stateRef.current === null || stateRef.current.eventId !== eventId) {
    stateRef.current = { eventId, dishIds: readCollapsedDishIds(eventId) };
  }
  const current = stateRef.current;

  const update = (next: Set<string>) => {
    stateRef.current = { eventId, dishIds: next };
    writeCollapsedDishIds(eventId, next);
    forceRender((revision) => revision + 1);
  };

  const toggleDish = (dishId: string) => {
    const state = stateRef.current;
    if (!dishId || !state || state.eventId !== eventId) return;
    const next = new Set(state.dishIds);
    if (next.has(dishId)) {
      next.delete(dishId);
    } else {
      next.add(dishId);
    }
    update(next);
  };

  const setAllCollapsed = (dishIds: readonly string[], collapsed: boolean) => {
    const state = stateRef.current;
    if (!state || state.eventId !== eventId) return;
    const next = new Set(state.dishIds);
    for (const dishId of dishIds) {
      if (!dishId) continue;
      if (collapsed) {
        next.add(dishId);
      } else {
        next.delete(dishId);
      }
    }
    update(next);
  };

  return { collapsedDishIds: current.dishIds, toggleDish, setAllCollapsed };
}
