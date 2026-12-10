// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { NetworkSettings, type NetworkSettingsProps } from "./NetworkSettings";

afterEach(cleanup);

it("hides the HTTPS controls while keeping LAN pairing controls available", () => {
  const props = {
    active: true, ariaLabelledBy: "network-tab", id: "network", description: "Network",
    connectionDraft: { mode: "local", serverUrl: "", token: "" },
    platformLanManagement: true, lanEnabledDraft: true, lanWebEnabledDraft: true,
    lanStatus: { publicBaseUrl: "https://book.example", api: { url: "http://lan:3001" }, web: { url: "http://lan:4173" }, candidates: [] },
    lanPublicBaseUrlDraft: "https://book.example", browserConnectionUrl: "http://lan:4173",
    lanQrCodeModal: () => null, onSaveLanSettings: vi.fn(),
  } as unknown as NetworkSettingsProps;
  render(<NetworkSettings {...props} />);
  expect(screen.queryByLabelText(/public https address/i)).toBeNull();
  expect(screen.queryByText(/secure \(https\)/i)).toBeNull();
  expect(screen.queryByText(/offline shopping/i)).toBeNull();
  expect(screen.getByLabelText("Connection URL")).toHaveProperty("value", "http://lan:4173");
  expect(screen.getByRole("button", { name: "Show QR code" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Create PWA pairing code" })).toBeTruthy();
});
