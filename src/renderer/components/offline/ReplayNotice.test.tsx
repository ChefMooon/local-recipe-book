// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReplayNotice } from "./ReplayNotice";
import * as store from "@/lib/offline/offline-store";

describe("ReplayNotice", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renders up to five explanations and the remaining count", () => {
    const changes = Array.from({ length: 7 }, (_, index) => ({
      label: `item ${index + 1}`,
      reason: index === 0 ? "item 1 was removed" : "no longer available",
    }));
    render(<ReplayNotice changes={changes} />);
    expect(screen.getByRole("status")).toHaveTextContent(
      "Some offline changes were not applied"
    );
    expect(screen.getByText("item 1 was removed")).toBeInTheDocument();
    expect(screen.getByText("item 2: no longer available")).toBeInTheDocument();
    expect(screen.getByText("and 2 more")).toBeInTheDocument();
    expect(
      screen.queryByText("item 6: no longer available")
    ).not.toBeInTheDocument();
  });

  it("dismisses through the offline store action", () => {
    const dismiss = vi.spyOn(store, "dismissSkippedChanges");
    render(<ReplayNotice changes={[{ label: "Milk", reason: "expired" }]} />);
    fireEvent.click(
      screen.getByRole("button", { name: "Dismiss offline change notice" })
    );
    expect(dismiss).toHaveBeenCalledOnce();
  });

  it("renders nothing without skipped changes", () => {
    const { container } = render(<ReplayNotice changes={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
