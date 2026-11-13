// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  clearBrowserConnection,
  createBrowserPlatform,
  getBrowserConnectionMetadata,
  getBrowserConnection,
  importBrowserConnectionFromLocation,
  markBrowserConnectionStale,
  saveBrowserConnection,
} from "./browser";

describe("browser platform connection storage", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.history.replaceState(null, "", "/#/connect");
    globalThis.fetch = undefined as typeof fetch;
  });

  it("stores and clears browser connection config", () => {
    saveBrowserConnection({
      apiUrl: "http://192.168.1.25:3001/",
      token: "machine-token",
    });

    expect(getBrowserConnection()).toEqual({
      apiUrl: "http://192.168.1.25:3001",
      token: "machine-token",
    });
    expect(getBrowserConnectionMetadata()).toEqual({
      connectedAt: expect.any(String) as string,
      lastImportedAt: null,
      staleReason: null,
    });

    clearBrowserConnection();
    expect(getBrowserConnection()).toBeNull();
    expect(getBrowserConnectionMetadata()).toEqual({
      connectedAt: null,
      lastImportedAt: null,
      staleReason: null,
    });
  });

  it("does not read legacy browser storage keys", () => {
    window.localStorage.setItem(
      "copilot-chef.browser.api-url",
      "http://192.168.1.25:3001"
    );
    window.localStorage.setItem("copilot-chef.browser.api-token", "old-token");

    expect(getBrowserConnection()).toBeNull();
  });

  it("marks a saved browser connection stale without removing it", () => {
    saveBrowserConnection({
      apiUrl: "http://192.168.1.25:3001",
      token: "machine-token",
    });

    markBrowserConnectionStale("The saved token was rejected.");

    expect(getBrowserConnection()).toEqual({
      apiUrl: "http://192.168.1.25:3001",
      token: "machine-token",
    });
    expect(getBrowserConnectionMetadata().staleReason).toBe(
      "The saved token was rejected."
    );
  });

  it("imports credentials from the hash fragment and clears visible token state", () => {
    window.history.replaceState(
      null,
      "",
      "/connect#api=http%3A%2F%2F192.168.1.25%3A3001&token=machine-token"
    );

    expect(importBrowserConnectionFromLocation()).toEqual({
      apiUrl: "http://192.168.1.25:3001",
      token: "machine-token",
    });
    expect(window.location.hash).toBe("");
    expect(getBrowserConnection()).toEqual({
      apiUrl: "http://192.168.1.25:3001",
      token: "machine-token",
    });
    expect(getBrowserConnectionMetadata()).toEqual({
      connectedAt: expect.any(String) as string,
      lastImportedAt: expect.any(String) as string,
      staleReason: null,
    });
  });

  it("imports credentials from old hash-router connection links", () => {
    window.history.replaceState(
      null,
      "",
      "/#/connect?api=http%3A%2F%2F192.168.1.25%3A3001&token=machine-token"
    );

    expect(importBrowserConnectionFromLocation()).toEqual({
      apiUrl: "http://192.168.1.25:3001",
      token: "machine-token",
    });
    expect(window.location.hash).toBe("");
    expect(getBrowserConnection()).toEqual({
      apiUrl: "http://192.168.1.25:3001",
      token: "machine-token",
    });
  });

  it("uses runtime config apiUrl with the saved token", async () => {
    saveBrowserConnection({
      apiUrl: "http://127.0.0.1:3001",
      token: "machine-token",
    });
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          apiUrl: "http://10.88.111.3:3001",
          webUrl: "http://10.88.111.3:4173",
          version: "0.1.0",
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }
      ) as typeof fetch;

    const config = await createBrowserPlatform().getServerConfig();

    expect(config).toEqual({
      url: "http://10.88.111.3:3001",
      token: "machine-token",
      mode: "local",
    });
    expect(getBrowserConnection()).toEqual({
      apiUrl: "http://10.88.111.3:3001",
      token: "machine-token",
    });
  });

  it("keeps the saved LAN apiUrl stable when runtime apiUrl differs", async () => {
    saveBrowserConnection({
      apiUrl: "http://192.168.1.25:3001",
      token: "machine-token",
    });
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          apiUrl: "http://10.88.111.3:3001",
          webUrl: "http://10.88.111.3:4173",
          version: "0.1.0",
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }
      ) as typeof fetch;

    const config = await createBrowserPlatform().getServerConfig();

    expect(config).toEqual({
      url: "http://192.168.1.25:3001",
      token: "machine-token",
      mode: "local",
    });
    expect(getBrowserConnection()).toEqual({
      apiUrl: "http://192.168.1.25:3001",
      token: "machine-token",
    });
  });

  it("falls back to the saved connection when runtime config is unavailable", async () => {
    saveBrowserConnection({
      apiUrl: "http://192.168.1.25:3001",
      token: "machine-token",
    });
    globalThis.fetch = async () => {
      throw new Error("offline");
    };

    const config = await createBrowserPlatform().getServerConfig();

    expect(config).toEqual({
      url: "http://192.168.1.25:3001",
      token: "machine-token",
      mode: "local",
    });
  });

  it("falls back to the saved connection when runtime config never responds", async () => {
    vi.useFakeTimers();
    saveBrowserConnection({ apiUrl: "http://192.168.1.25:3001", token: "machine-token" });
    globalThis.fetch = vi.fn(() => new Promise<Response>(() => {}));

    const result = createBrowserPlatform().getServerConfig();
    await vi.advanceTimersByTimeAsync(3000);

    await expect(result).resolves.toEqual({
      url: "http://192.168.1.25:3001",
      token: "machine-token",
      mode: "local",
    });
    vi.useRealTimers();
  });

  it("persists per-device Meal Bank settings in browser localStorage", async () => {
    const platform = createBrowserPlatform();

    await platform.setSetting("meal_bank_sidecar_placement", "bottom");
    await platform.setSetting("meal_bank_collapsed", true);

    expect(await platform.getSetting("meal_bank_sidecar_placement")).toBe("bottom");
    expect(await platform.getSetting("meal_bank_collapsed")).toBe(true);
  });

  it("marks archive backup and restore as unsupported in browser mode", async () => {
    const platform = createBrowserPlatform();

    expect(platform.capabilities.dataManagement).toBe(false);
    await expect(platform.openDataArchive()).resolves.toEqual({
      status: "error",
      message: "Data backup and restore is available in the desktop app.",
    });
    await expect(
      platform.saveDataArchive({
        data: new Uint8Array([1]),
        suggestedFileName: "backup.lrb",
      })
    ).resolves.toEqual({
      status: "error",
      message: "Data backup and restore is available in the desktop app.",
    });
  });

  it("keeps release notes unavailable without accessing the Electron bridge", async () => {
    const apiGetter = vi.fn(() => {
      throw new Error("Browser platform must not access the Electron bridge.");
    });
    Object.defineProperty(window, "api", {
      configurable: true,
      get: apiGetter,
    });

    const platform = createBrowserPlatform();

    await expect(platform.getWhatsNew()).resolves.toBeNull();
    await expect(platform.acknowledgeWhatsNew("1.3.2")).resolves.toBeUndefined();
    expect(apiGetter).not.toHaveBeenCalled();

    Reflect.deleteProperty(window, "api");
  });
});

describe("browser runtime config on https pages", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("uses the page origin as apiUrl on an https page", async () => {
    vi.stubGlobal("location", {
      ...window.location,
      protocol: "https:",
      origin: "https://pc.example.ts.net",
    });
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({ apiUrl: "http://10.0.0.2:3001", webUrl: "http://10.0.0.2:4173" }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )) as unknown as typeof fetch;

    try {
      const config = await createBrowserPlatform().getServerConfig();
      expect(config?.url).toBe("https://pc.example.ts.net");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
