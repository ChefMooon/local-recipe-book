import { HTTPS_SETUP_ENABLED } from "@shared/config/public-base-url";

export type OfflineTier = "none" | "readonly" | "full";
export type Reachability = "online" | "offline";
export type OfflineOwnership = "acquiring" | "owned" | "other-tab" | "unsupported";

export interface SkippedChange {
  readonly label: string;
  readonly reason: string;
}

export interface OfflineState {
  tier: OfflineTier;
  reachability: Reachability;
  lastSyncedAt: number | null;
  pendingCount: number;
  replaying: boolean;
  skipped: readonly SkippedChange[];
  snapshotReady: boolean;
  ownership: OfflineOwnership;
  queueReady: boolean;
}

const initialState: OfflineState = {
  tier: "none",
  reachability: "online",
  lastSyncedAt: null,
  pendingCount: 0,
  replaying: false,
  skipped: Object.freeze([]),
  snapshotReady: true,
  ownership: "unsupported",
  queueReady: true,
};
let state: Readonly<OfflineState> = Object.freeze({ ...initialState });
const listeners = new Set<() => void>();
let recheck: (() => void | Promise<void>) | null = null;
let recheckTimer: ReturnType<typeof setTimeout> | null = null;
let drainer: (() => void | Promise<void>) | null = null;
let drainPromise: Promise<void> | null = null;

export function getOfflineState(): Readonly<OfflineState> {
  return state;
}
export function subscribeOfflineState(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
export function setOfflineState(update: Partial<OfflineState>): void {
  if (
    Object.entries(update).every(
      ([key, value]) =>
        key === "skipped" && Array.isArray(value)
          ? value.length === state.skipped.length &&
            value.every(
              (change, index) =>
                change.label === state.skipped[index].label &&
                change.reason === state.skipped[index].reason
            )
          : state[key as keyof OfflineState] === value
    )
  )
    return;
  state = Object.freeze({
    ...state,
    ...update,
    skipped: update.skipped
      ? Object.freeze(
          update.skipped.map((change) => Object.freeze({ ...change }))
        )
      : state.skipped,
  });
  listeners.forEach((listener) => listener());
}
export function detectOfflineTier({
  runtime,
  isSecureContext,
  hasIndexedDb,
  hasServiceWorker,
}: {
  runtime: "electron" | "browser";
  isSecureContext: boolean;
  hasIndexedDb: boolean;
  hasServiceWorker: boolean;
}): OfflineTier {
  if (runtime === "electron") return "none";
  return HTTPS_SETUP_ENABLED && isSecureContext && hasIndexedDb && hasServiceWorker
    ? "full"
    : "readonly";
}
export function initOfflineStore({
  tier,
  initialReachability,
}: {
  tier: OfflineTier;
  initialReachability: Reachability;
}): void {
  setOfflineState({ tier, reachability: initialReachability });
}
export const setReachability = (reachability: Reachability): void =>
  setOfflineState({ reachability });
export const setLastSyncedAt = (lastSyncedAt: number | null): void =>
  setOfflineState({ lastSyncedAt });
export const setPendingCount = (pendingCount: number): void =>
  setOfflineState({ pendingCount });
export const setReplaying = (replaying: boolean): void =>
  setOfflineState({ replaying });
export const setSkippedChanges = (changes: SkippedChange[]): void => {
  if (changes.length) setOfflineState({ skipped: [...state.skipped, ...changes] });
};
export const dismissSkippedChanges = (): void => {
  if (state.skipped.length) setOfflineState({ skipped: [] });
};
export const setSnapshotReady = (snapshotReady: boolean): void =>
  setOfflineState({ snapshotReady });
export const setQueueReady = (queueReady: boolean): void => setOfflineState({ queueReady });
export function waitForSnapshotReady(timeoutMs = 1500): Promise<void> {
  if (state.tier === "none" || state.snapshotReady) return Promise.resolve();
  return new Promise((resolve) => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = subscribeOfflineState(() => {
      if (!state.snapshotReady) return;
      if (timer) clearTimeout(timer);
      unsubscribe();
      resolve();
    });
    timer = setTimeout(() => { unsubscribe(); resolve(); }, timeoutMs);
  });
}
export const setOfflineOwnership = (ownership: OfflineOwnership): void =>
  setOfflineState({ ownership });
export const isServerUnreachable = (): boolean =>
  state.tier !== "none" && state.reachability === "offline";

export function registerRecheck(
  callback: (() => void | Promise<void>) | null
): () => void {
  recheck = callback;
  return () => {
    if (recheck === callback) recheck = null;
  };
}
export function requestConnectionRecheck(delay = 1000): void {
  if (state.tier === "none" || !recheck) return;
  if (recheckTimer) clearTimeout(recheckTimer);
  recheckTimer = setTimeout(() => {
    recheckTimer = null;
    try {
      void Promise.resolve(recheck?.()).catch(() => {});
    } catch {
      /* Rechecks are best effort. */
    }
  }, delay);
}
export function registerQueueDrainer(
  callback: (() => void | Promise<void>) | null
): () => void {
  drainer = callback;
  return () => {
    if (drainer === callback) drainer = null;
  };
}
export function waitForQueueDrain(): Promise<void> {
  if (state.tier === "none" || !state.pendingCount || !drainer)
    return Promise.resolve();
  if (!drainPromise) {
    const callback = drainer;
    drainPromise = Promise.resolve()
      .then(callback)
      .then(
        () => {},
        () => {}
      )
      .finally(() => {
        drainPromise = null;
      });
  }
  return drainPromise;
}
export function runAfterQueueDrain(callback: () => void): void {
  if (state.tier === "none" || !state.pendingCount || !drainer) {
    callback();
    return;
  }
  void waitForQueueDrain().then(callback);
}
export function resetOfflineStoreForTests(): void {
  if (recheckTimer) clearTimeout(recheckTimer);
  recheckTimer = null;
  recheck = null;
  drainer = null;
  drainPromise = null;
  state = Object.freeze({ ...initialState });
  listeners.clear();
}
