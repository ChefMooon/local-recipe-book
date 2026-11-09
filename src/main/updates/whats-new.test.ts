import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  app: { getVersion: vi.fn(() => "1.3.2") },
  getSetting: vi.fn(),
  setSetting: vi.fn(),
  isUpdatesSupported: vi.fn(() => true),
  getActiveUpdateSimulation: vi.fn(() => null as { lastSeen: string | null } | null),
}));

vi.mock("electron", () => ({ app: mocks.app }));
vi.mock("../settings/store", () => ({
  getSetting: mocks.getSetting,
  setSetting: mocks.setSetting,
}));
vi.mock("./support", () => ({ isUpdatesSupported: mocks.isUpdatesSupported }));
vi.mock("./simulation", () => ({
  getActiveUpdateSimulation: mocks.getActiveUpdateSimulation,
}));

const { acknowledgeWhatsNew, getWhatsNew } = await import("./whats-new");

describe("what's-new service", () => {
  beforeEach(() => {
    mocks.app.getVersion.mockReturnValue("1.3.2");
    mocks.getSetting.mockReset().mockReturnValue(null);
    mocks.setSetting.mockReset();
    mocks.isUpdatesSupported.mockReset().mockReturnValue(true);
    mocks.getActiveUpdateSimulation.mockReset().mockReturnValue(null);
  });

  it("silently seeds the running version when no valid value is stored", () => {
    expect(getWhatsNew()).toBeNull();
    expect(mocks.setSetting).toHaveBeenCalledWith("updates_last_seen_version", "1.3.2");
  });

  it("returns the running version's notes without writing when a newer release is detected", () => {
    mocks.getSetting.mockReturnValue("1.3.1");

    const payload = getWhatsNew();

    expect(payload?.version).toBe("1.3.2");
    expect(payload?.releaseDate).toBeTruthy();
    expect(payload?.sections.length).toBeGreaterThan(0);
    expect(mocks.setSetting).not.toHaveBeenCalled();
  });

  it("does nothing for the same version", () => {
    mocks.getSetting.mockReturnValue("1.3.2");

    expect(getWhatsNew()).toBeNull();
    expect(mocks.setSetting).not.toHaveBeenCalled();
  });

  it("does not read settings when updates are unsupported", () => {
    mocks.isUpdatesSupported.mockReturnValue(false);

    expect(getWhatsNew()).toBeNull();
    expect(mocks.getSetting).not.toHaveBeenCalled();
    expect(mocks.setSetting).not.toHaveBeenCalled();
  });

  it("acknowledges only the running version on supported builds", () => {
    acknowledgeWhatsNew("1.3.1");
    acknowledgeWhatsNew(null);
    expect(mocks.setSetting).not.toHaveBeenCalled();

    acknowledgeWhatsNew("1.3.2");
    expect(mocks.setSetting).toHaveBeenCalledOnce();
    expect(mocks.setSetting).toHaveBeenCalledWith("updates_last_seen_version", "1.3.2");
  });

  it("does not acknowledge when updates are unsupported", () => {
    mocks.isUpdatesSupported.mockReturnValue(false);

    acknowledgeWhatsNew("1.3.2");

    expect(mocks.setSetting).not.toHaveBeenCalled();
  });

  it("uses a simulated last-seen version and never writes it", () => {
    mocks.getActiveUpdateSimulation.mockReturnValue({ lastSeen: "1.3.1" });

    expect(getWhatsNew()?.version).toBe("1.3.2");
    expect(mocks.getSetting).not.toHaveBeenCalled();
    expect(mocks.setSetting).not.toHaveBeenCalled();

    acknowledgeWhatsNew("1.3.2");
    expect(mocks.setSetting).not.toHaveBeenCalled();
  });
});
