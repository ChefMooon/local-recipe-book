// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import PrepListsPage from "./prep-lists";
import PrepViewPage from "./prep-lists/prep";
import { setOfflineState } from "@/lib/offline/offline-store";
import type { PrepList } from "@/lib/prep-lists";

const mocks = vi.hoisted(() => ({
  fetchJson: vi.fn(), lists: undefined as PrepList[] | undefined,
  options: [] as Array<{ queryKey: unknown[]; enabled?: boolean; queryFn?: () => unknown }>,
  refetch: vi.fn(), navigate: vi.fn(),
}));

vi.mock("@tanstack/react-query", () => ({
  useQuery: (options: { queryKey: unknown[]; enabled?: boolean; queryFn?: () => unknown }) => {
    mocks.options.push(options);
    const isList = options.queryKey[0] === "prep-lists";
    const data = isList ? mocks.lists : options.queryKey[0] === "prep-list" ? mocks.lists?.[0] : undefined;
    return { data, isLoading: false, refetch: mocks.refetch };
  },
  useQueryClient: () => ({
    getQueryData: vi.fn(), setQueryData: vi.fn(), removeQueries: vi.fn(),
  }),
}));
vi.mock("@/lib/api", () => ({ fetchJson: mocks.fetchJson, isApiError: () => false }));
vi.mock("@/lib/use-server-config", () => ({ useServerConfig: () => ({ url: "http://localhost", token: "token" }) }));
vi.mock("@/lib/config", () => ({ isServerConfigReady: () => true }));
vi.mock("@/components/providers/toast-provider", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("react-router", () => ({ useNavigate: () => mocks.navigate, useParams: () => ({ id: "prep-1" }), Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a> }));
vi.mock("@/components/ui/PageHeader", () => ({ PageHeader: ({ actions }: { actions: React.ReactNode }) => <>{actions}</> }));
vi.mock("@/components/ui/tooltip", () => ({ Tooltip: ({ children }: { children: React.ReactNode }) => <>{children}</>, TooltipTrigger: ({ children }: { children: React.ReactNode }) => <>{children}</>, TooltipContent: () => null }));
vi.mock("@/components/ui/ModalShell", () => ({ ModalShell: ({ children, title, footerRight }: { children: React.ReactNode; title: string; footerRight?: React.ReactNode }) => <section aria-label={title}>{children}{footerRight}</section> }));

const prepList = {
  id: "prep-1", name: "Dinner prep", date: null, favourite: false,
  sourceMode: "manual", sourceMealIds: [], sourceLabel: null, fromDate: null, toDate: null,
  createdAt: "2026-01-01T12:00:00.000Z", updatedAt: "2026-01-01T12:00:00.000Z",
  notes: "Remember herbs", sortMode: "manual", groupBy: "category",
  items: [{ id: "item-1", name: "Chop onions", kind: "task", checked: false, qty: null, unit: null, dish: null, ingredientType: null, prepGroup: null, notes: null, sortOrder: 0 }],
  checkedCount: 0, totalItems: 1, completionPercentage: 0,
} as unknown as PrepList;

function setOffline(offline: boolean) {
  setOfflineState({ tier: "readonly", reachability: offline ? "offline" : "online", ownership: "other-tab", snapshotReady: true, queueReady: true });
}

describe("prep lists offline behavior", () => {
  afterEach(() => {
    cleanup();
    setOfflineState({ tier: "none", reachability: "online", ownership: "unsupported", snapshotReady: true, queueReady: true, pendingCount: 0 });
    mocks.options = [];
    mocks.fetchJson.mockReset();
    mocks.navigate.mockReset();
  });

  it("shows cached lists read-only and keeps selection and Prep navigation available", () => {
    setOffline(true); mocks.lists = [prepList];
    render(<PrepListsPage />);
    expect(screen.getByRole("textbox", { name: "Prep list name" })).toHaveValue("Dinner prep");
    expect(screen.getByRole("button", { name: "+ New Prep List" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Add Dinner prep to favourites" })).toBeDisabled();
    expect(screen.getByRole("textbox", { name: "Prep list name" })).toBeDisabled();
    expect(screen.getByRole("textbox", { name: "List notes" })).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: "Mark Chop onions complete" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Remove Chop onions" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Prep" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Prep" }));
    expect(mocks.navigate).toHaveBeenCalledWith("/prep-lists/prep/prep-1");
    expect(mocks.options.every((option) => !option.enabled)).toBe(true);
    expect(mocks.fetchJson).not.toHaveBeenCalled();
  });

  it("shows the connection state when no cached list is available", () => {
    setOffline(true); mocks.lists = undefined;
    render(<PrepListsPage />);
    expect(screen.getByRole("heading", { name: "Not available offline yet" })).toBeInTheDocument();
    expect(mocks.fetchJson).not.toHaveBeenCalled();
  });

  it("keeps cached prep view readable while disabling item toggles and Mark All", () => {
    setOffline(true); mocks.lists = [prepList];
    render(<PrepViewPage />);
    expect(screen.getByText("Chop onions")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mark All Complete" })).toBeDisabled();
    const itemButton = screen.getByRole("button", { name: /Chop onions/ });
    expect(itemButton).toBeDisabled();
    expect(mocks.options.at(-1)?.enabled).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(mocks.navigate).toHaveBeenCalledWith("/prep-lists");
    expect(mocks.fetchJson).not.toHaveBeenCalled();
  });

  it("uses the no-snapshot state in prep view when offline data is absent", () => {
    setOffline(true); mocks.lists = undefined;
    render(<PrepViewPage />);
    expect(screen.getByRole("heading", { name: "Not available offline yet" })).toBeInTheDocument();
    expect(screen.queryByText("Loading prep view...")).not.toBeInTheDocument();
  });

  it("preserves online list and prep-view query behavior", () => {
    setOffline(false); mocks.lists = [prepList];
    const { unmount } = render(<PrepListsPage />);
    expect(mocks.options.find((option) => option.queryKey[0] === "prep-lists")?.enabled).toBe(true);
    unmount(); mocks.options = [];
    render(<PrepViewPage />);
    expect(mocks.options.at(-1)?.enabled).toBe(true);
  });

  it("preserves direct online mutations in the prep view", async () => {
    setOffline(false); mocks.lists = [prepList];
    mocks.fetchJson.mockResolvedValue({ data: prepList });
    render(<PrepViewPage />);
    fireEvent.click(screen.getByRole("button", { name: /Chop onions/ }));
    await waitFor(() => expect(mocks.fetchJson).toHaveBeenCalledWith(
      "/api/prep-lists/prep-1/items/item-1",
      { method: "PATCH", body: JSON.stringify({ checked: true }) },
    ));
  });

  it("drops a debounced notes save when the connection goes offline", () => {
    vi.useFakeTimers();
    setOffline(false); mocks.lists = [prepList];
    render(<PrepListsPage />);
    fireEvent.change(screen.getByRole("textbox", { name: "List notes" }), { target: { value: "New notes" } });

    act(() => setOffline(true));
    act(() => { vi.advanceTimersByTime(500); });

    expect(mocks.fetchJson).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it("keeps online notes saves working and leaves delete cancel available offline", async () => {
    vi.useFakeTimers();
    setOffline(false); mocks.lists = [prepList];
    mocks.fetchJson.mockResolvedValue({ data: prepList });
    render(<PrepListsPage />);
    fireEvent.change(screen.getByRole("textbox", { name: "List notes" }), { target: { value: "Updated notes" } });
    await act(async () => { vi.advanceTimersByTime(500); });
    expect(mocks.fetchJson).toHaveBeenCalledWith("/api/prep-lists/prep-1", {
      method: "PATCH", body: JSON.stringify({ notes: "Updated notes" }),
    });
    vi.useRealTimers();

    act(() => setOffline(false));
    fireEvent.click(screen.getByRole("button", { name: "Delete list Dinner prep" }));
    act(() => setOffline(true));
    const cancel = screen.getByRole("button", { name: "Cancel" });
    expect(cancel).toBeEnabled();
    fireEvent.click(cancel);
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Delete List" })).not.toBeInTheDocument());
  });
});


