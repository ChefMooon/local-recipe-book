import { useSyncExternalStore } from "react";
import {
  getOfflineState,
  subscribeOfflineState,
  type OfflineState,
} from "./offline-store";

export function selectOfflineLocks(state: Readonly<OfflineState>) {
  const offline = state.reachability === "offline" && state.tier !== "none";
  return {
    writesLocked: offline,
    groceryWritesLocked: offline && state.tier !== "full",
    groceryQueueEnabled: state.tier === "full",
  };
}

export function useOfflineState() {
  const state = useSyncExternalStore(
    subscribeOfflineState,
    getOfflineState,
    getOfflineState
  );
  return state;
}

export function useOfflineLock() {
  const state = useOfflineState();
  return {
    tier: state.tier,
    offline: state.tier !== "none" && state.reachability === "offline",
    ...selectOfflineLocks(state),
    lastSyncedAt: state.lastSyncedAt,
    pendingCount: state.pendingCount,
  };
}
