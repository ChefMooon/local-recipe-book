import { useEffect, useRef, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getPlatform } from "@/lib/platform";
import type { ServerConfig } from "@/lib/platform";
import { invalidateDataManagementQueries } from "@/lib/query-invalidation";
import { computeScopeKey, getOfflineStorage } from "./storage";
import { createGroceryOutbox, getGroceryOutbox, setGroceryOutbox } from "./grocery-outbox";
import { acquireOfflineOwnership } from "./ownership";
import { OFFLINE_PURGE_MARKER, registerOfflinePurge } from "./purge";
import { isSnapshotQueryKey, restoreSnapshot, saveSnapshot } from "./snapshot";
import { createSnapshotWarmer } from "./snapshot-warmer";
import { dismissSkippedChanges, getOfflineState, registerRecheck, setLastSyncedAt, setPendingCount, setQueueReady, setReachability, setReplaying, setSnapshotReady, subscribeOfflineState } from "./offline-store";
import type { ConnectionStatus } from "@/lib/connection";

const errorSnapshot = (error: unknown) => {
  console.error("Offline data could not be saved.", error);
};
const noopSubscribe = () => () => {};
/** Owns browser snapshot, outbox, replay, and teardown for one server scope. */
export function useOfflineRuntime(config: ServerConfig, connection: ConnectionStatus, retry: () => void) {
  const queryClient = useQueryClient();
  const tier = getOfflineState().tier;
  const snapshotReady = useSyncExternalStore(tier === "none" ? noopSubscribe : subscribeOfflineState, () => getOfflineState().snapshotReady, () => true);
  const connectionRef = useRef(connection);
  const onlineHandlerRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (getPlatform().runtime !== "browser" || getOfflineState().tier === "none") return;
    const syncWriteLock = () => {
      const { tier, reachability } = getOfflineState();
      if (tier !== "none" && reachability === "offline") {
        document.documentElement.dataset.offlineLocked = "true";
      } else {
        delete document.documentElement.dataset.offlineLocked;
      }
    };
    const unsubscribe = subscribeOfflineState(syncWriteLock);
    syncWriteLock();
    return () => {
      unsubscribe();
      delete document.documentElement.dataset.offlineLocked;
    };
  }, []);
  useEffect(() => {
    if (getOfflineState().tier === "none") return;
    const previous = connectionRef.current;
    connectionRef.current = connection;
    if (connection !== "connecting") {
      setReachability(connection === "connected" ? "online" : "offline");
      if (connection !== previous) onlineHandlerRef.current?.();
    }
  }, [connection]);
  useEffect(() => getOfflineState().tier === "none" ? undefined : registerRecheck(retry), [retry]);
  useEffect(() => {
    if (getOfflineState().tier === "none") return;
    let cancelled = false;
    let generation = 0;
    let scope = "";
    let outbox: ReturnType<typeof createGroceryOutbox> | null = null;
    let releaseOwnership = () => {};
    let saveTimer: ReturnType<typeof setTimeout> | null = null;
    let warmTimer: ReturnType<typeof setTimeout> | null = null;
    let warmer: ReturnType<typeof setInterval> | null = null;
    let firstOnline = true;
    let lifecycle = Promise.resolve();
    const tier = getOfflineState().tier;
    const storage = getOfflineStorage();
    const clearTimers = () => { if (saveTimer) clearTimeout(saveTimer); if (warmTimer) clearTimeout(warmTimer); if (warmer) clearInterval(warmer); saveTimer = warmTimer = warmer = null; };
    const save = (epoch: number) => {
      if (!scope || epoch !== generation || cancelled) return;
      lifecycle = lifecycle.then(async () => {
        if (epoch !== generation || cancelled || getOfflineState().ownership !== "owned") return;
        await saveSnapshot(storage, scope, queryClient, getOfflineState().lastSyncedAt);
      }).catch(errorSnapshot);
    };
    const scheduleSave = () => { if (saveTimer) clearTimeout(saveTimer); const epoch = generation; saveTimer = setTimeout(() => { saveTimer = null; save(epoch); }, 2000); };
    const onVisibility = () => { if (document.visibilityState === "hidden") save(generation); };
    const onPageHide = () => save(generation);
    const onQuery = (event: { type?: string; query?: { queryKey: readonly unknown[] }; action?: { type?: string; manual?: boolean } }) => {
      if (event.type !== "updated" || event.action?.type !== "success" || event.action.manual) return;
      if (connectionRef.current !== "connected" || getOfflineState().reachability !== "online") return;
      if (!event.query || !isSnapshotQueryKey(event.query.queryKey)) return;
      setLastSyncedAt(Date.now());
      if (tier === "full") scheduleSave();
    };
    const unsubscribeQueries = queryClient.getQueryCache().subscribe(onQuery);
    const purge = async (client = queryClient) => {
      if (tier === "none" || getPlatform().runtime !== "browser") return;
      generation++; clearTimers();
      try { await lifecycle.catch(() => {}); } catch { /* Continue purge after pending writes fail. */ }
      await storage.set(OFFLINE_PURGE_MARKER, true);
      const oldOutbox = outbox; outbox = null;
      await oldOutbox?.clear();
      try { await oldOutbox?.dispose(); } catch (error) { errorSnapshot(error); }
      if (getGroceryOutbox() === oldOutbox) setGroceryOutbox(null);
      await storage.clearExcept(OFFLINE_PURGE_MARKER);
      const remainingKeys = await storage.keys();
      if (remainingKeys.some((key) => key !== OFFLINE_PURGE_MARKER)) throw new Error("Offline data purge could not be verified");
      if (!(await storage.get<boolean>(OFFLINE_PURGE_MARKER))) throw new Error("Offline purge marker could not be verified");
      await storage.delete(OFFLINE_PURGE_MARKER);
      client.clear();
      setLastSyncedAt(null); setPendingCount(0); setReplaying(false); dismissSkippedChanges(); setQueueReady(false); setSnapshotReady(true);
    };
    const unregisterPurge = tier === "none" || getPlatform().runtime !== "browser"
      ? () => {}
      : registerOfflinePurge(purge);
    const start = async () => {
      if (tier !== "full") return () => unsubscribeQueries();
      setSnapshotReady(false);
      setQueueReady(false);
      const epoch = ++generation;
      try { scope = await computeScopeKey(config.url, config.token); }
      catch (error) { errorSnapshot(error); setSnapshotReady(true); return; }
      if (cancelled || epoch !== generation) return;
      try {
        if (await storage.get<boolean>(OFFLINE_PURGE_MARKER)) {
          setQueueReady(false); setSnapshotReady(true); return;
        }
      } catch (error) { errorSnapshot(error); setQueueReady(false); setSnapshotReady(true); return; }
      releaseOwnership = await acquireOfflineOwnership(scope);
      if (cancelled || epoch !== generation) { releaseOwnership(); return; }
      outbox = createGroceryOutbox({ storage, scopeKey: scope, queryClient, isOnline: () => connectionRef.current === "connected", canSubmit: () => !cancelled && epoch === generation && getPlatform().runtime === "browser" && awaitOwnershipOwned() && getOfflineState().snapshotReady && getOfflineState().queueReady });
      setGroceryOutbox(outbox);
      const restore = async () => {
        try {
          const saved = await restoreSnapshot(storage, scope, queryClient, () => !cancelled && epoch === generation);
          if (cancelled || epoch !== generation) return;
          await outbox?.load(() => !cancelled && epoch === generation);
          if (cancelled || epoch !== generation) return;
          setLastSyncedAt(saved.lastSyncedAt);
          setQueueReady(true);
        } catch (error) { errorSnapshot(error); }
        if (!cancelled && epoch === generation) setSnapshotReady(true);
      };
      let timedOut = false;
      let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
      const restoration = restore();
      await Promise.race([restoration, new Promise<void>((resolve) => { timeoutHandle = setTimeout(() => { timedOut = true; if (!cancelled && epoch === generation) setSnapshotReady(true); resolve(); }, 1500); })]);
      if (timeoutHandle) clearTimeout(timeoutHandle);
      if (timedOut) void restoration;
      if (cancelled || epoch !== generation) return;
      window.addEventListener("pagehide", onPageHide);
      document.addEventListener("visibilitychange", onVisibility);
      const snapshotWarmer = createSnapshotWarmer(queryClient);
      const warm = async () => {
        if (cancelled || document.visibilityState === "hidden" || !getOfflineState().snapshotReady || !getOfflineState().queueReady || getOfflineState().ownership !== "owned") return;
        const result = await outbox?.flush();
        if (result && !result.drained || outbox?.pendingCount()) return;
        await invalidateDataManagementQueries(queryClient);
        if (!cancelled && epoch === generation && getOfflineState().ownership === "owned") await snapshotWarmer.run();
      };
      const setWarmers = () => {
        if (warmTimer) clearTimeout(warmTimer);
        if (warmer) clearInterval(warmer);
        warmTimer = warmer = null;
        if (connectionRef.current !== "connected") return;
        if (firstOnline) { firstOnline = false; warmTimer = setTimeout(() => { void warm(); }, 3000); }
        else { void warm(); }
        if (!warmer) warmer = setInterval(() => { if (document.visibilityState === "visible") void warm(); }, 30 * 60 * 1000);
      };
      let previousOwnership = getOfflineState().ownership;
      const unsubscribeOwnership = subscribeOfflineState(() => {
        const nextOwnership = getOfflineState().ownership;
        if (nextOwnership === "owned" && previousOwnership !== "owned" && connectionRef.current === "connected") void warm();
        previousOwnership = nextOwnership;
      });
      onlineHandlerRef.current = setWarmers;
      if (connectionRef.current === "connected") setWarmers();
      // Connection prop changes restart the effect; cleanups below remove handlers.
      return () => { unsubscribeOwnership(); if (onlineHandlerRef.current === setWarmers) onlineHandlerRef.current = null; };
    };
    const awaitOwnershipOwned = () => getOwnership() === "owned";
    const getOwnership = () => getOfflineState().ownership;
    let innerCleanup: (() => void) | undefined;
    void start().then((cleanup) => { innerCleanup = cleanup; });
    return () => {
      cancelled = true; generation++; clearTimers(); innerCleanup?.();
      unsubscribeQueries();
      unregisterPurge();
      window.removeEventListener("pagehide", onPageHide); document.removeEventListener("visibilitychange", onVisibility);
      const oldOutbox = outbox;
      void (async () => { await lifecycle.catch(() => {}); await oldOutbox?.dispose(); if (getGroceryOutbox() === oldOutbox) setGroceryOutbox(null); releaseOwnership(); })();
    };
  }, [config.url, config.token, queryClient]);
  return { snapshotReady };
}
