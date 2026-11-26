import {
  dehydrate,
  hydrate,
  type DehydratedState,
  type QueryClient,
} from "@tanstack/react-query";
import type { OfflineStorage } from "./storage";

interface OfflineSnapshot {
  version: 1;
  savedAt: number;
  lastSyncedAt: number | null;
  state: DehydratedState;
}

export function isSnapshotQueryKey(queryKey: readonly unknown[]): boolean {
  if (queryKey.length === 0) return false;
  const [group, second, third, fourth] = queryKey;

  if (group === "grocery-lists") return queryKey.length === 1;
  if (group === "grocery-list") {
    return (
      queryKey.length === 2 &&
      typeof second === "string" &&
      second !== "current" &&
      !second.startsWith("temp-")
    );
  }
  if (group === "recipes") {
    return (
      queryKey.length === 2 &&
      (second === "all" || (typeof second === "object" && second !== null && !Array.isArray(second)))
    );
  }
  if (group === "recipe") return true;
  if (group === "meals") {
    return (
      (queryKey.length === 2 && second === "unscheduled") ||
      (queryKey.length === 4 &&
        (second === "day" || second === "week" || second === "month") &&
        typeof third === "string" &&
        typeof fourth === "string")
    );
  }
  if (group === "prep-lists" || group === "preferences") return queryKey.length === 1;
  if (group === "prep-list") return queryKey.length === 2 && typeof second === "string";
  return group === "meal-types" || group === "meal-sub-types";
}

function cloneWithoutPhotos<T>(value: T): T {
  if (Array.isArray(value)) return value.map(cloneWithoutPhotos) as T;
  if (value instanceof Date) return new Date(value.getTime()) as T;
  if (value && typeof value === "object") {
    const clone: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value)) {
      clone[key] =
        (key === "photoUrl" || key === "photoDataUrl") && typeof child === "string" && child.startsWith("data:")
          ? null
          : cloneWithoutPhotos(child);
    }
    return clone as T;
  }
  return value;
}

export function buildSnapshotState(queryClient: QueryClient): DehydratedState {
  const state = dehydrate(queryClient, {
    shouldDehydrateQuery: (query) =>
      query.state.status === "success" && isSnapshotQueryKey(query.queryKey),
  });
  return {
    ...state,
    queries: state.queries.map((query) => ({
      ...query,
      state: {
        ...query.state,
        data: cloneWithoutPhotos(query.state.data),
      },
    })),
  };
}

export async function saveSnapshot(
  storage: OfflineStorage,
  scopeKey: string,
  queryClient: QueryClient,
  lastSyncedAt: number | null,
): Promise<void> {
  const snapshot: OfflineSnapshot = {
    version: 1,
    savedAt: Date.now(),
    lastSyncedAt,
    state: buildSnapshotState(queryClient),
  };
  await storage.set(`snapshot:${scopeKey}`, snapshot);
}

export async function restoreSnapshot(
  storage: OfflineStorage,
  scopeKey: string,
  queryClient: QueryClient,
  canApply: () => boolean = () => true,
): Promise<{ restored: boolean; lastSyncedAt: number | null }> {
  const key = `snapshot:${scopeKey}`;
  const snapshot = await storage.get<Partial<OfflineSnapshot>>(key);
  if (!canApply()) return { restored: false, lastSyncedAt: null };
  if (!snapshot) return { restored: false, lastSyncedAt: null };
  if (snapshot.version !== 1 || !snapshot.state || !Array.isArray(snapshot.state.queries)) {
    await storage.delete(key);
    return { restored: false, lastSyncedAt: null };
  }
  hydrate(queryClient, snapshot.state);
  return {
    restored: true,
    lastSyncedAt: typeof snapshot.lastSyncedAt === "number" ? snapshot.lastSyncedAt : null,
  };
}

export function clearAllOfflineRecords(storage: OfflineStorage): Promise<void> {
  return storage.clear();
}
