import { describe, expect, it } from "vitest";
import { acquireOfflineOwnership } from "./ownership";
import { getOfflineState, resetOfflineStoreForTests } from "./offline-store";

describe("offline tab ownership", () => {
  it("acts as sole owner without Web Locks", async () => {
    resetOfflineStoreForTests();
    await acquireOfflineOwnership("scope", undefined);
    expect(getOfflineState().ownership).toBe("owned");
  });
  it("reports another owner and allows a released lock to be taken", async () => {
    resetOfflineStoreForTests();
    let held = false;
    const waiters: Array<() => void> = [];
    const manager = {
      request: async (_name: string, options: { mode: "exclusive"; ifAvailable?: true }, callback: (lock: unknown | null) => Promise<void>) => {
        if (options.ifAvailable && held) return callback(null);
        if (held) await new Promise<void>((resolve) => waiters.push(resolve));
        held = true;
        await callback({});
        held = false;
        waiters.shift()?.();
      },
    };
    const releaseFirst = await acquireOfflineOwnership("scope", manager as never);
    const releaseSecond = await acquireOfflineOwnership("scope", manager as never);
    expect(getOfflineState().ownership).toBe("other-tab");
    releaseFirst();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(getOfflineState().ownership).toBe("owned");
    releaseSecond();
  });
});
