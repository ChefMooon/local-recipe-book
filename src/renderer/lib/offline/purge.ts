import type { QueryClient } from "@tanstack/react-query";
import { getPlatform } from "../platform";
import { getOfflineStorage } from "./storage";

export const OFFLINE_PURGE_MARKER = "offline:purge-pending";
export class OfflinePurgeError extends Error {
  constructor(cause: unknown) {
    const detail = cause instanceof Error ? ` ${cause.message}` : "";
    super(`Offline data cleanup could not be verified.${detail} Browser storage may be unavailable, so cached data could remain on this device.`, { cause });
    this.name = "OfflinePurgeError";
  }
}

let lifecycle: ((queryClient?: QueryClient) => Promise<void>) | null = null;
let serial: Promise<void> = Promise.resolve();
export function registerOfflinePurge(callback: typeof lifecycle): () => void {
  lifecycle = callback;
  return () => { if (lifecycle === callback) lifecycle = null; };
}
export function purgeOfflineData(queryClient?: QueryClient): Promise<void> {
  if (typeof globalThis.window !== "undefined" && getPlatform().runtime === "electron") {
    queryClient?.clear();
    return Promise.resolve();
  }
  const work = serial.then(async () => {
    try {
      if (lifecycle) await lifecycle(queryClient);
      else {
        const storage = getOfflineStorage();
        await storage.set(OFFLINE_PURGE_MARKER, true);
        await storage.clearExcept(OFFLINE_PURGE_MARKER);
        const keys = await storage.keys();
        if (keys.some((key) => key !== OFFLINE_PURGE_MARKER)) throw new Error("Offline data purge could not be verified");
        if (!(await storage.get<boolean>(OFFLINE_PURGE_MARKER))) throw new Error("Offline purge marker could not be verified");
        await storage.delete(OFFLINE_PURGE_MARKER);
      }
    } catch (error) {
      throw error instanceof OfflinePurgeError ? error : new OfflinePurgeError(error);
    } finally {
      queryClient?.clear();
    }
  });
  serial = work.catch(() => {});
  return work;
}
