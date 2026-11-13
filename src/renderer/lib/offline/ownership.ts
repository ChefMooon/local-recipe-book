import { setOfflineOwnership } from "./offline-store";

type LockManagerLike = {
  request<T>(name: string, options: { mode: "exclusive"; ifAvailable?: true }, callback: (lock: unknown | null) => Promise<T>): Promise<T>;
};

/** Holds an exclusive browser lock for the lifetime of the active offline runtime. */
export async function acquireOfflineOwnership(
  scope: string,
  manager: LockManagerLike | undefined = typeof navigator === "undefined" ? undefined : (navigator as Navigator & { locks?: LockManagerLike }).locks
): Promise<() => void> {
  if (!manager) {
    // Without Web Locks there is nothing to coordinate; behave as the sole owner.
    setOfflineOwnership("owned");
    return () => {};
  }
  setOfflineOwnership("acquiring");
  let finish!: () => void;
  let acquired!: (owned: boolean) => void;
  let active = true;
  const acquiredPromise = new Promise<boolean>((resolve) => { acquired = resolve; });
  const hold = new Promise<void>((resolve) => { finish = resolve; });
  const name = `local-recipe-book-offline:${scope}`;
  const holdLock = async (lock: unknown | null) => {
    if (!lock || !active) return;
    setOfflineOwnership("owned");
    await hold;
  };
  void manager.request(name, { mode: "exclusive", ifAvailable: true }, async (lock) => {
    acquired(Boolean(lock));
    await holdLock(lock);
  }).catch(() => { acquired(false); setOfflineOwnership("owned"); });
  if (!(await acquiredPromise)) {
    if (!active) return () => {};
    setOfflineOwnership("other-tab");
    // Queue behind the current owner so this tab can take over safely when it releases.
    void manager.request(name, { mode: "exclusive" }, holdLock).catch(() => {
      if (active) setOfflineOwnership("owned");
    });
  }
  let released = false;
  return () => { if (!released) { released = true; active = false; finish(); } };
}
