import type { Server } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";

const electronMock = vi.hoisted(() => {
  const userDataPath = process.env.TEMP ?? process.cwd();

  return {
    app: {
      isPackaged: false,
      getPath: (name: string) => {
        if (name !== "userData") {
          throw new Error(`Unsupported Electron path: ${name}`);
        }

        return userDataPath;
      },
    },
  };
});

vi.mock("electron", () => electronMock);

import { closeHttpServer, resolveDevRendererOrigins } from "./start";

describe("closeHttpServer", () => {
  it("waits for the server close callback", async () => {
    let closeCallback!: (error?: Error) => void;
    const server = {
      close: vi.fn((callback?: (error?: Error) => void) => {
        if (callback) {
          closeCallback = callback;
        }
        return server as unknown as Server;
      }),
    };

    let settled = false;
    const closing = closeHttpServer(server).then(() => {
      settled = true;
    });

    expect(server.close).toHaveBeenCalledTimes(1);
    expect(settled).toBe(false);

    closeCallback();
    await closing;

    expect(settled).toBe(true);
  });

  it("rejects when the server reports a close error", async () => {
    const server = {
      close: (callback?: (error?: Error) => void) => {
        callback?.(new Error("close failed"));
        return server as unknown as Server;
      },
    };

    await expect(closeHttpServer(server)).rejects.toThrow("close failed");
  });
});

describe("resolveDevRendererOrigins", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    electronMock.app.isPackaged = false;
  });

  it("allows the dev server origin on whichever port it received", () => {
    vi.stubEnv("ELECTRON_RENDERER_URL", "http://localhost:5319/");

    expect(resolveDevRendererOrigins()).toEqual(["http://localhost:5319"]);
  });

  it("ignores the variable in packaged builds", () => {
    vi.stubEnv("ELECTRON_RENDERER_URL", "http://localhost:5319/");
    electronMock.app.isPackaged = true;

    expect(resolveDevRendererOrigins()).toEqual([]);
  });
});
