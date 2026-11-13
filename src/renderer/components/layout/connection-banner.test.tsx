// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConnectionBanner } from "./connection-banner";

describe("ConnectionBanner", () => {
  afterEach(cleanup);
  it("preserves the existing disconnected banner when offline support is inactive", () => {
    render(<ConnectionBanner status="disconnected" onRetry={() => {}} />);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Server connection lost. Retrying…"
    );
    expect(
      screen.getByRole("button", { name: "Retry now" })
    ).toBeInTheDocument();
  });

  it("preserves the existing banner behavior for the none tier when offline", () => {
    const { rerender } = render(
      <ConnectionBanner
        status="disconnected"
        onRetry={() => {}}
        offline
        offlineTier="none"
      />
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Server connection lost. Retrying…"
    );
    expect(
      screen.getByRole("button", { name: "Retry now" })
    ).toBeInTheDocument();

    rerender(
      <ConnectionBanner
        status="connected"
        onRetry={() => {}}
        offline
        offlineTier="none"
      />
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("shows full offline copy and pending grocery changes with retry", () => {
    const onRetry = vi.fn();
    render(
      <ConnectionBanner
        status="disconnected"
        onRetry={onRetry}
        offline
        offlineTier="full"
        lastSyncedAt={null}
        pendingCount={2}
      />
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Offline. Showing data from an earlier session. Grocery lists can still be edited; other changes need a connection."
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "2 grocery changes waiting to sync."
    );
    fireEvent.click(screen.getByRole("button", { name: "Retry now" }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it("shows read-only HTTPS guidance and online sync status", () => {
    const { rerender } = render(
      <ConnectionBanner
        status="disconnected"
        onRetry={() => {}}
        offline
        offlineTier="readonly"
        lastSyncedAt={null}
      />
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "read-only. Offline shopping needs the HTTPS setup."
    );
    rerender(
      <ConnectionBanner
        status="connected"
        onRetry={() => {}}
        offline
        offlineTier="full"
        pendingCount={3}
      />
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      "Syncing 3 grocery changes…"
    );
  });
});
