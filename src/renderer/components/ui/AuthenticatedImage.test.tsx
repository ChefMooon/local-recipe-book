// @vitest-environment jsdom

import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { resetOfflineStoreForTests, setOfflineState } from "@/lib/offline/offline-store";
import { AuthenticatedImage } from "./AuthenticatedImage";

const fetchBlob = vi.hoisted(() => vi.fn(async () => new Blob(["photo"], { type: "image/png" })));
vi.mock("@/lib/api", () => ({ fetchBlob }));

afterEach(() => {
  cleanup();
  resetOfflineStoreForTests();
  fetchBlob.mockClear();
});

describe("AuthenticatedImage offline behavior", () => {
  it("shows a placeholder named after the photo offline without fetching", () => {
    setOfflineState({ tier: "readonly", reachability: "offline" });
    render(<AuthenticatedImage alt="Dinner" src="/api/meals/1/photo" />);
    expect(screen.getByRole("img", { name: "Dinner" })).toHaveTextContent("Photo unavailable offline");
    expect(fetchBlob).not.toHaveBeenCalled();
  });

  it("continues fetching authenticated images online", async () => {
    setOfflineState({ tier: "full", reachability: "online" });
    vi.stubGlobal("URL", { ...URL, createObjectURL: vi.fn(() => "blob:meal"), revokeObjectURL: vi.fn() });
    render(<AuthenticatedImage alt="Dinner" src="/api/meals/1/photo" />);
    await waitFor(() => expect(screen.getByRole("img", { name: "Dinner" })).toHaveAttribute("src", "blob:meal"));
    expect(fetchBlob).toHaveBeenCalledWith("/api/meals/1/photo");
  });

  it("renders nothing for a stripped photo", () => {
    setOfflineState({ tier: "readonly", reachability: "offline" });
    const { container } = render(<AuthenticatedImage alt="Dinner" src={null} />);
    expect(container).toBeEmptyDOMElement();
    expect(fetchBlob).not.toHaveBeenCalled();
  });
});
