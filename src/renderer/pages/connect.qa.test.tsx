// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import ConnectPage from "./connect";
import {
  expectKeyboardFocusable,
  expectMainLandmark,
  expectNamedControl,
  expectPrimaryHeading,
  expectTooltipPolicy,
} from "@/test/qa/browser-baseline";

const mocks = vi.hoisted(() => ({
  metadata: { staleReason: null as string | null },
  importedConnection: null as { apiUrl: string; token: string } | null,
  savedConnection: null as { apiUrl: string; token: string } | null,
  clearCalls: 0,
  savedCalls: 0,
  purgeCalls: 0,
  navigateCalls: [] as string[],
  resetCalls: 0,
  pairingCalls: 0,
  purgeFails: false,
}));

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({
    clear: vi.fn(),
  }),
}));

vi.mock("react-router", async () => {
  const actual =
    await vi.importActual<typeof import("react-router")>("react-router");
  return {
    ...actual,
    useNavigate: () => (path: string) => {
      mocks.navigateCalls.push(path);
    },
  };
});

vi.mock("@/lib/platform", () => ({
  clearBrowserConnection: () => {
    mocks.clearCalls += 1;
  },
  getBrowserConnectionMetadata: () => mocks.metadata,
  getBrowserConnection: () => mocks.savedConnection,
  importBrowserConnectionFromLocation: () => mocks.importedConnection,
  markBrowserConnectionStale: vi.fn(),
  saveBrowserConnection: () => {
    mocks.savedCalls += 1;
  },
  getPlatform: () => ({
    redeemBrowserPairingCode: async (apiUrl: string) => {
      mocks.pairingCalls += 1;
      return { apiUrl, token: "paired-token" };
    },
  }),
}));

vi.mock("@/lib/config", () => ({
  getCachedConfig: () => ({ url: "", token: "", mode: "local" }),
  loadServerConfig: async () => ({
    url: "http://127.0.0.1:3001",
    token: "t",
    mode: "local",
  }),
  resetConfigCache: () => {
    mocks.resetCalls += 1;
  },
}));

vi.mock("@/lib/offline/purge", () => ({
  OfflinePurgeError: class OfflinePurgeError extends Error {},
  purgeOfflineData: async () => {
    mocks.purgeCalls += 1;
    if (mocks.purgeFails) throw new Error("Offline data cleanup could not be verified. Storage unavailable.");
  },
}));

describe("ConnectPage QA baseline", () => {
  beforeEach(() => {
    mocks.metadata = { staleReason: null };
    mocks.importedConnection = null;
    mocks.savedConnection = null;
    mocks.clearCalls = 0;
    mocks.savedCalls = 0;
    mocks.navigateCalls = [];
    mocks.purgeCalls = 0;
    mocks.resetCalls = 0;
    mocks.pairingCalls = 0;
    mocks.purgeFails = false;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.endsWith("/api/health")) {
          return { ok: true, status: 200 } as Response;
        }

        return { ok: true, status: 200 } as Response;
      })
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("renders baseline accessibility landmarks and named controls", () => {
    render(
      <MemoryRouter>
        <ConnectPage />
      </MemoryRouter>
    );

    expectMainLandmark();
    expectPrimaryHeading(/connect local recipe book/i);

    const hostInput = screen.getByLabelText(/server address/i);
    const portInput = screen.getByLabelText(/^port$/i);
    const tokenInput = screen.getByLabelText(/^token$/i);
    const connectButton = screen.getByRole("button", { name: /^connect$/i });

    expectKeyboardFocusable(hostInput as HTMLElement);
    expectKeyboardFocusable(portInput as HTMLElement);
    expectKeyboardFocusable(tokenInput as HTMLElement);
    expectKeyboardFocusable(connectButton as HTMLElement);
    expectNamedControl(hostInput as HTMLElement, /server address/i);
    expectNamedControl(portInput as HTMLElement, /^port$/i);
    expectNamedControl(tokenInput as HTMLElement, /^token$/i);
    expectNamedControl(connectButton as HTMLElement, /^connect$/i);

    const tokenToggle = screen.getByRole("button", { name: /show token/i });
    expectNamedControl(tokenToggle, /show token/i);
    expectTooltipPolicy(tokenToggle);
  });

  it("shows the stale-token reason and warns when offline cleanup was not verified", () => {
    mocks.metadata = { staleReason: "The saved token was rejected. Scan a new connection link." };
    window.history.replaceState(null, "", "/connect?offlineCleanup=unverified");

    render(<MemoryRouter><ConnectPage /></MemoryRouter>);

    expect(screen.getByText(/saved token was rejected/i)).toBeTruthy();
    expect(screen.getByText(/cached data may remain on this device/i)).toBeTruthy();
  });

  it("does not show an offline cleanup warning when cleanup succeeded", () => {
    mocks.metadata = { staleReason: "The saved token was rejected. Scan a new connection link." };
    window.history.replaceState(null, "", "/connect");

    render(<MemoryRouter><ConnectPage /></MemoryRouter>);

    expect(screen.getByText(/saved token was rejected/i)).toBeTruthy();
    expect(screen.queryByText(/cached data may remain on this device/i)).toBeNull();
  });

  it("hydrates host and port from a saved connection URL", () => {
    mocks.savedConnection = { apiUrl: "http://192.168.1.25:8080", token: "t" };

    render(
      <MemoryRouter>
        <ConnectPage />
      </MemoryRouter>
    );

    expect(
      (screen.getByLabelText(/server address/i) as HTMLInputElement).value
    ).toBe("192.168.1.25");
    expect((screen.getByLabelText(/^port$/i) as HTMLInputElement).value).toBe(
      "8080"
    );
  });

  it("blocks connect with a visible message when the host is empty", () => {
    render(
      <MemoryRouter>
        <ConnectPage />
      </MemoryRouter>
    );

    fireEvent.change(screen.getByLabelText(/^token$/i), {
      target: { value: "t" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^connect$/i }));

    expect(
      screen.getByText(/enter the server address and token/i)
    ).toBeTruthy();
  });

  it("distributes a pasted full URL into host and port fields", () => {
    render(
      <MemoryRouter>
        <ConnectPage />
      </MemoryRouter>
    );

    const hostInput = screen.getByLabelText(
      /server address/i
    ) as HTMLInputElement;
    fireEvent.paste(hostInput, {
      clipboardData: { getData: () => "http://192.168.1.25:3001" },
    });

    expect(hostInput.value).toBe("192.168.1.25");
    expect((screen.getByLabelText(/^port$/i) as HTMLInputElement).value).toBe(
      "3001"
    );
  });

  it("accepts a pasted https URL without a port", () => {
    render(<MemoryRouter><ConnectPage /></MemoryRouter>);
    const hostInput = screen.getByLabelText(/server address/i) as HTMLInputElement;
    fireEvent.paste(hostInput, {
      clipboardData: { getData: () => "https://x.ts.net/" },
    });
    expect(hostInput.value).toBe("https://x.ts.net");
    expect((screen.getByLabelText(/^port$/i) as HTMLInputElement).disabled).toBe(true);
  });

  it("connects with a full https URL using its origin", async () => {
    render(<MemoryRouter><ConnectPage /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText(/server address/i), {
      target: { value: "https://x.ts.net" },
    });
    fireEvent.change(screen.getByLabelText(/^token$/i), {
      target: { value: "sample-token" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^connect$/i }));
    await vi.waitFor(() => {
      expect(mocks.savedCalls).toBe(1);
    });
    expect(fetch).toHaveBeenCalledWith(
      "https://x.ts.net/api/health",
      expect.anything()
    );
  });

  it("rejects a full URL that has a path", async () => {
    render(<MemoryRouter><ConnectPage /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText(/server address/i), {
      target: { value: "https://x.ts.net/app" },
    });
    fireEvent.change(screen.getByLabelText(/^token$/i), {
      target: { value: "sample-token" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^connect$/i }));
    expect(await screen.findByText("Enter the address without a path")).toBeTruthy();
    expect(mocks.savedCalls).toBe(0);
  });

  it("shows validation feedback when required fields are empty", () => {
    render(
      <MemoryRouter>
        <ConnectPage />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole("button", { name: /^connect$/i }));

    expect(
      screen.getByText(/enter the server address and token/i)
    ).toBeTruthy();
  });

  it("connect flow saves browser connection and navigates to home", async () => {
    render(
      <MemoryRouter>
        <ConnectPage />
      </MemoryRouter>
    );

    fireEvent.change(screen.getByLabelText(/server address/i), {
      target: { value: "127.0.0.1" },
    });

    fireEvent.change(screen.getByLabelText(/^token$/i), {
      target: { value: "sample-token" },
    });

    fireEvent.click(screen.getByRole("button", { name: /^connect$/i }));

    await vi.waitFor(() => {
      expect(mocks.savedCalls).toBe(1);
      expect(mocks.resetCalls).toBe(1);
      expect(mocks.purgeCalls).toBe(1);
      expect(mocks.navigateCalls).toContain("/");
    });
  });

  it("shows cleanup failure and does not navigate after connection verification", async () => {
    mocks.purgeFails = true;
    render(<MemoryRouter><ConnectPage /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText(/server address/i), { target: { value: "127.0.0.1" } });
    fireEvent.change(screen.getByLabelText(/^token$/i), { target: { value: "sample-token" } });
    fireEvent.click(screen.getByRole("button", { name: /^connect$/i }));
    await vi.waitFor(() => expect(screen.getByText(/cleanup could not be verified/i)).toBeTruthy());
    expect(mocks.navigateCalls).not.toContain("/");
  });

  it("auto-submits pairing when the fourth digit is entered", async () => {
    render(
      <MemoryRouter>
        <ConnectPage />
      </MemoryRouter>
    );

    fireEvent.change(screen.getByLabelText(/server address/i), {
      target: { value: "127.0.0.1" },
    });

    const digits = ["1", "2", "3", "4"];
    for (let i = 0; i < digits.length; i += 1) {
      fireEvent.change(screen.getByLabelText(`Digit ${i + 1} of 4`), {
        target: { value: digits[i] },
      });
    }

    await vi.waitFor(() => {
      expect(mocks.pairingCalls).toBe(1);
    });
  });
});
