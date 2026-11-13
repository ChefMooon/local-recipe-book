// @vitest-environment jsdom

import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useServerConnection } from "./connection";

function ConnectionProbe() {
  const { status, retry } = useServerConnection("http://127.0.0.1:3001");
  return <><output data-testid="status">{status}</output><button onClick={retry}>Retry</button></>;
}

describe("useServerConnection", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    Reflect.deleteProperty(window, "api");
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("stays connected after a successful health response", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true }) as Response));

    render(<ConnectionProbe />);
    await act(async () => {});

    expect(screen.getByTestId("status").textContent).toBe("connected");
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not retry an aborted health request", async () => {
    let rejectFetch!: (error: unknown) => void;
    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise((_resolve, reject) => {
            rejectFetch = reject;
          })
      )
    );

    const view = render(<ConnectionProbe />);
    view.unmount();
    rejectFetch(new DOMException("The operation was aborted.", "AbortError"));
    await act(async () => {});

    expect(vi.getTimerCount()).toBe(0);
  });

  it("ignores an older response after a retry succeeds", async () => {
    const responses: Array<(response: Response) => void> = [];
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((resolve) => responses.push(resolve))));
    render(<ConnectionProbe />);
    act(() => screen.getByRole("button", { name: "Retry" }).click());
    await act(async () => responses[1]({ ok: true } as Response));
    await act(async () => responses[0]({ ok: false } as Response));
    expect(screen.getByTestId("status").textContent).toBe("connected");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("marks a health check disconnected when fetch never settles", async () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => {})));
    const view = render(<ConnectionProbe />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("status").textContent).toBe("disconnected");
    expect((fetch as ReturnType<typeof vi.fn>).mock.calls[0]?.[1]?.signal.aborted).toBe(true);
    view.unmount();
  });

  it("does not time out desktop health requests", async () => {
    Object.defineProperty(window, "api", { configurable: true, value: {} });
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => {})));
    const view = render(<ConnectionProbe />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5001);
    });

    expect(screen.getByTestId("status").textContent).toBe("connecting");
    expect((fetch as ReturnType<typeof vi.fn>).mock.calls[0]?.[1]?.signal.aborted).toBe(false);
    view.unmount();
  });
});
