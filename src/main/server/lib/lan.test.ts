import { beforeEach, describe, expect, it, vi } from "vitest";

const feature = vi.hoisted(() => ({ enabled: true }));
vi.mock("../../../shared/config/public-base-url", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../../shared/config/public-base-url")>(),
  get HTTPS_SETUP_ENABLED() { return feature.enabled; },
}));

const { mockGetSetting, mockNetworkInterfaces } = vi.hoisted(() => ({
  mockGetSetting: vi.fn<(key: string) => unknown>(),
  mockNetworkInterfaces: vi.fn(),
}));

vi.mock("../../settings/store", () => ({
  getSetting: mockGetSetting,
}));

vi.mock("node:os", () => ({
  networkInterfaces: mockNetworkInterfaces,
}));

import { resolveLanRuntimeSettings } from "./lan";

describe("resolveLanRuntimeSettings", () => {
  beforeEach(() => {
    feature.enabled = true;
    mockGetSetting.mockReset();
    mockNetworkInterfaces.mockReset();

    mockGetSetting.mockImplementation((key: string) => {
      const defaults: Record<string, unknown> = {
        lan_enabled: true,
        lan_web_enabled: true,
        lan_api_port: 3001,
        lan_web_port: 4173,
        server_port: 3001,
        lan_allowed_origins: [],
        lan_public_base_url: "",
      };
      return defaults[key];
    });

    mockNetworkInterfaces.mockReturnValue({
      Ethernet: [
        {
          address: "10.88.111.3",
          family: "IPv4",
          internal: false,
        },
      ],
    });
  });

  it("falls back to the first LAN candidate when a loopback host was saved", () => {
    mockGetSetting.mockImplementation((key: string) => {
      if (key === "lan_advertised_host") {
        return "127.0.0.1";
      }

      const defaults: Record<string, unknown> = {
        lan_enabled: true,
        lan_web_enabled: true,
        lan_api_port: 3001,
        lan_web_port: 4173,
        server_port: 3001,
        lan_allowed_origins: [],
        lan_public_base_url: "",
      };
      return defaults[key];
    });

    const settings = resolveLanRuntimeSettings(3001);

    expect(settings.apiAdvertisedHost).toBe("10.88.111.3");
    expect(settings.webAdvertisedHost).toBe("10.88.111.3");
    expect(settings.apiUrl).toBe("http://10.88.111.3:3001");
    expect(settings.webUrl).toBe("http://10.88.111.3:4173");
  });

  it("preserves a non-loopback advertised host override", () => {
    mockGetSetting.mockImplementation((key: string) => {
      if (key === "lan_advertised_host") {
        return "10.88.111.9";
      }

      const defaults: Record<string, unknown> = {
        lan_enabled: true,
        lan_web_enabled: true,
        lan_api_port: 3001,
        lan_web_port: 4173,
        server_port: 3001,
        lan_allowed_origins: [],
      };
      return defaults[key];
    });

    const settings = resolveLanRuntimeSettings(3001);

    expect(settings.apiAdvertisedHost).toBe("10.88.111.9");
    expect(settings.webAdvertisedHost).toBe("10.88.111.9");
  });

  it("adds a configured public HTTPS origin to allowed origins", () => {
    mockGetSetting.mockImplementation((key: string) => ({
      lan_enabled: true,
      lan_web_enabled: true,
      lan_api_port: 3001,
      lan_web_port: 4173,
      server_port: 3001,
      lan_allowed_origins: ["https://extra.example"],
      lan_public_base_url: "https://book.example/",
    })[key]);

    const settings = resolveLanRuntimeSettings(3001);
    expect(settings.publicBaseUrl).toBe("https://book.example");
    expect(settings.allowedOrigins).toContain("https://book.example");
    expect(settings.allowedOrigins).toContain("https://extra.example");
  });

  it("ignores a saved public URL while the feature is disabled", () => {
    feature.enabled = false;
    mockGetSetting.mockImplementation((key: string) => key === "lan_public_base_url" ? "https://book.example" : undefined);
    const settings = resolveLanRuntimeSettings(3001);
    expect(settings.publicBaseUrl).toBeNull();
    expect(settings.allowedOrigins).not.toContain("https://book.example");
  });

  it("keeps public URL empty for invalid config and preserves LAN feature gates", () => {
    mockGetSetting.mockImplementation((key: string) => ({
      lan_enabled: false,
      lan_web_enabled: false,
      lan_api_port: 3001,
      lan_web_port: 4173,
      server_port: 3001,
      lan_allowed_origins: [],
      lan_public_base_url: "http://book.example",
    })[key]);

    const settings = resolveLanRuntimeSettings(3001);
    expect(settings.publicBaseUrl).toBeNull();
    expect(settings.lanEnabled).toBe(false);
    expect(settings.webEnabled).toBe(false);
    expect(settings.apiUrl).toBe("http://127.0.0.1:3001");
    expect(settings.webUrl).toBe("http://127.0.0.1:4173");
  });
});
