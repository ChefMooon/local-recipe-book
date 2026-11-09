import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  app: { isPackaged: false },
  handle: vi.fn(),
}));

vi.mock("electron", () => ({
  app: mocks.app,
  ipcMain: { handle: mocks.handle },
}));

const { resolveUpdateSimulation, setupSimulatedUpdates } = await import("./simulation");

describe("resolveUpdateSimulation", () => {
  it("ignores simulation variables in packaged builds", () => {
    expect(
      resolveUpdateSimulation(
        { LRB_SIMULATE_UPDATE: "available", LRB_SIMULATE_LAST_SEEN: "1.3.1" },
        true
      )
    ).toBeNull();
  });

  it("returns valid update and last-seen simulation values when unpackaged", () => {
    expect(
      resolveUpdateSimulation(
        { LRB_SIMULATE_UPDATE: "downloaded", LRB_SIMULATE_LAST_SEEN: "1.3.1" },
        false
      )
    ).toEqual({ update: "downloaded", lastSeen: "1.3.1" });
    expect(resolveUpdateSimulation({ LRB_SIMULATE_UPDATE: "available" }, false)).toEqual({
      update: "available",
      lastSeen: null,
    });
    expect(resolveUpdateSimulation({ LRB_SIMULATE_LAST_SEEN: "1.3.1" }, false)).toEqual({
      update: null,
      lastSeen: "1.3.1",
    });
  });

  it("ignores invalid values and returns null when neither variable is valid", () => {
    expect(
      resolveUpdateSimulation(
        { LRB_SIMULATE_UPDATE: "idle", LRB_SIMULATE_LAST_SEEN: "v1.3.1" },
        false
      )
    ).toBeNull();
  });
});

describe("setupSimulatedUpdates", () => {
  beforeEach(() => {
    mocks.app.isPackaged = false;
    mocks.handle.mockReset();
  });

  it("registers no update handlers when packaged", () => {
    mocks.app.isPackaged = true;

    setupSimulatedUpdates(() => null, { update: "available", lastSeen: null });

    expect(mocks.handle).not.toHaveBeenCalled();
  });

  it("registers the four simulated update channels when unpackaged", () => {
    setupSimulatedUpdates(() => null, { update: null, lastSeen: null });

    expect(mocks.handle.mock.calls.map(([channel]) => channel)).toEqual([
      "updates:check",
      "updates:download",
      "updates:get-state",
      "updates:install",
    ]);
  });

  it("downloads the fixture and sends updates:downloaded", async () => {
    const send = vi.fn();
    const handlers = new Map(
      mocks.handle.mock.calls.map(([channel, handler]) => [channel, handler as () => unknown])
    );
    mocks.handle.mockImplementation((channel, handler) => {
      handlers.set(channel, handler as () => unknown);
    });
    const win = {
      isDestroyed: () => false,
      webContents: { send },
    } as never;
    setupSimulatedUpdates(() => win, { update: "available", lastSeen: null });

    const result = await handlers.get("updates:download")?.();

    expect(result).toMatchObject({ status: "downloaded", info: { version: "99.0.0" } });
    expect(send).toHaveBeenCalledWith(
      "updates:downloaded",
      expect.objectContaining({ version: "99.0.0" })
    );
  });
});
