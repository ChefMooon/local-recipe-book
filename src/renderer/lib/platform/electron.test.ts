// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";

import { createElectronPlatform } from "./electron";

describe("electron platform archive dialogs", () => {
  const openDataArchive = vi.fn();
  const saveDataArchive = vi.fn();
  const invoke = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    Object.defineProperty(window, "api", {
      configurable: true,
      value: {
        invoke,
        on: vi.fn(),
        off: vi.fn(),
        openDataArchive,
        saveDataArchive,
      },
    });
  });

  it("preserves native open-dialog cancellation", async () => {
    openDataArchive.mockResolvedValue({ status: "canceled" });

    const platform = createElectronPlatform();

    expect(platform.capabilities.dataManagement).toBe(true);
    await expect(platform.openDataArchive()).resolves.toEqual({
      status: "canceled",
    });
  });

  it("forwards archive bytes to the native save dialog", async () => {
    saveDataArchive.mockResolvedValue({
      status: "saved",
      filePath: "C:/Backups/backup.lrb",
    });
    const payload = {
      data: new Uint8Array([1, 2, 3]),
      suggestedFileName: "backup.lrb",
    };

    await expect(createElectronPlatform().saveDataArchive(payload)).resolves.toEqual({
      status: "saved",
      filePath: "C:/Backups/backup.lrb",
    });
    expect(saveDataArchive).toHaveBeenCalledWith(payload);
  });

  it("invokes the release-notes channels with the expected arguments", async () => {
    const payload = {
      version: "1.3.2",
      releaseDate: "2026-11-09",
      sections: [{ heading: "Added", blocks: [{ type: "list", items: [{ inline: [{ type: "text", value: "A feature" }], children: [] }] }] }],
    };
    invoke.mockResolvedValueOnce(payload).mockResolvedValueOnce(undefined);
    const platform = createElectronPlatform();

    await expect(platform.getWhatsNew()).resolves.toEqual(payload);
    await expect(platform.acknowledgeWhatsNew("1.3.2")).resolves.toBeUndefined();

    expect(invoke).toHaveBeenNthCalledWith(1, "updates:get-whats-new");
    expect(invoke).toHaveBeenNthCalledWith(
      2,
      "updates:acknowledge-whats-new",
      "1.3.2"
    );
  });
});
