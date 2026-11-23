import { describe, expect, it } from "vitest";

import { IPC_CHANNELS, type IpcChannel, type IpcInvokeMap } from "./ipc";

describe("shared IPC contract", () => {
  it("exposes the canonical channel list and typed channel map", () => {
    expect(IPC_CHANNELS).toContain("server:getConfig");
    expect(IPC_CHANNELS).toContain("menu:exportPdf");
    expect(IPC_CHANNELS).toContain("data-management:openArchive");
    expect(IPC_CHANNELS).toContain("data-management:saveArchive");
    expect(IPC_CHANNELS).toContain("updates:check");
    expect(IPC_CHANNELS).toContain("updates:download");

    const channel: IpcChannel = "window:minimize";
    const handler: IpcInvokeMap[typeof channel] = () => Promise.resolve();
    expect(channel).toBe("window:minimize");
    expect(typeof handler).toBe("function");
  });
});
