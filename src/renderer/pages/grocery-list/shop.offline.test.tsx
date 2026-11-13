// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import GroceryShopPage from "./shop";

const mocks = vi.hoisted(() => ({
  fetchJson: vi.fn(), navigate: vi.fn(), toast: vi.fn(), preference: true,
  list: { id: "g1", name: "List", items: [
    { id: "i1", name: "Milk", qty: null, unit: null, notes: null, meal: null, category: "Dairy", checked: false, sortOrder: 0, pantryLink: null },
    { id: "i2", name: "Bread", qty: null, unit: null, notes: null, meal: null, category: "Bakery", checked: false, sortOrder: 1, pantryLink: null },
  ], groupBy: "none" },
  state: { tier: "none", reachability: "online", ownership: "unsupported", snapshotReady: true, queueReady: true, pendingCount: 0 },
  outbox: null as null | { submit: ReturnType<typeof vi.fn>; flush: ReturnType<typeof vi.fn>; pendingCount: () => number },
}));
vi.mock("@/lib/api", () => ({ fetchJson: mocks.fetchJson }));
vi.mock("@/lib/config", () => ({ isServerConfigReady: () => true }));
vi.mock("@/lib/use-server-config", () => ({ useServerConfig: () => ({}) }));
vi.mock("@/components/providers/toast-provider", () => ({ useToast: () => ({ toast: mocks.toast }) }));
vi.mock("react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-router")>();
  const React = await import("react");
  return { ...actual, Link: ({ children, to, ...props }: { children: React.ReactNode; to: string }) => React.createElement("a", { ...props, href: to }, children), useNavigate: () => mocks.navigate, useParams: () => ({ id: "g1" }) };
});
vi.mock("@tanstack/react-query", () => ({
  useQuery: ({ queryKey }: { queryKey: string[] }) => ({ data: queryKey[0] === "preferences" ? { autoReviewPantry: mocks.preference } : mocks.list, isLoading: false }),
  useQueryClient: () => ({ getQueryData: vi.fn(), setQueryData: vi.fn(), invalidateQueries: vi.fn() }),
}));
vi.mock("@/lib/offline/use-offline", () => ({ useOfflineLock: () => ({ tier: mocks.state.tier, offline: mocks.state.reachability === "offline" && mocks.state.tier !== "none", groceryQueueEnabled: mocks.state.tier === "full" }) }));
vi.mock("@/lib/offline/offline-store", () => ({ getOfflineState: () => mocks.state }));
vi.mock("@/lib/offline/grocery-outbox", () => ({ getGroceryOutbox: () => mocks.outbox }));

const makeOutbox = () => {
  const outbox = { submit: vi.fn().mockResolvedValue(undefined), flush: vi.fn().mockResolvedValue({ drained: true }), pendingCount: vi.fn().mockReturnValue(0) };
  mocks.outbox = outbox;
  return outbox;
};
const setFull = (overrides: Record<string, unknown> = {}) => {
  mocks.state = { ...mocks.state, tier: "full", reachability: "online", ownership: "owned", snapshotReady: true, queueReady: true, pendingCount: 0, ...overrides };
};
beforeEach(() => { mocks.preference = true; mocks.list = { id: "g1", name: "List", items: [
  { id: "i1", name: "Milk", qty: null, unit: null, notes: null, meal: null, category: "Dairy", checked: false, sortOrder: 0, pantryLink: null },
  { id: "i2", name: "Bread", qty: null, unit: null, notes: null, meal: null, category: "Bakery", checked: false, sortOrder: 1, pantryLink: null },
], groupBy: "none" }; mocks.state = { tier: "none", reachability: "online", ownership: "unsupported", snapshotReady: true, queueReady: true, pendingCount: 0 }; mocks.outbox = null; });
afterEach(() => { cleanup(); mocks.fetchJson.mockReset(); mocks.navigate.mockReset(); mocks.toast.mockReset(); });

it("submits a queued item update with the item name as its label", async () => {
  setFull(); const outbox = makeOutbox(); render(<GroceryShopPage />);
  fireEvent.click(screen.getByRole("button", { name: /Milk Needed/ }));
  await waitFor(() => expect(outbox.submit).toHaveBeenCalledWith({ type: "item.update", listId: "g1", itemId: "i1", patch: { checked: true } }, "Milk"));
  expect(mocks.fetchJson).not.toHaveBeenCalled();
});

it("queues full-tier item changes while offline", async () => {
  setFull({ reachability: "offline" }); const outbox = makeOutbox(); render(<GroceryShopPage />);
  fireEvent.click(screen.getByRole("button", { name: /Milk Needed/ }));
  await waitFor(() => expect(outbox.submit).toHaveBeenCalledWith(expect.objectContaining({ type: "item.update", itemId: "i1" }), "Milk"));
  expect(mocks.fetchJson).not.toHaveBeenCalled();
});

it("reports a rejected toggle submission without issuing a direct write", async () => {
  setFull(); const outbox = makeOutbox(); outbox.submit.mockRejectedValue(new Error("storage unavailable")); render(<GroceryShopPage />);
  fireEvent.click(screen.getByRole("button", { name: /Milk Needed/ }));
  await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Could not save grocery change." })));
  expect(mocks.fetchJson).not.toHaveBeenCalled();
});

it("submits mark-all items in list order, drains, then opens the online Pantry review", async () => {
  setFull(); const outbox = makeOutbox(); mocks.fetchJson.mockResolvedValue({ data: [{ groceryItemId: "i1", name: "Milk", quantity: null, unit: null, checked: true, match: { status: "unmatched", item: null, suggestions: [], explanation: null }, explanation: null }] }); render(<GroceryShopPage />);
  fireEvent.click(screen.getByRole("button", { name: "Mark All Complete" }));
  await waitFor(() => expect(mocks.fetchJson).toHaveBeenCalledWith("/api/grocery-lists/g1/pantry-review"));
  expect(outbox.submit.mock.calls.map(([op]) => op.itemId)).toEqual(["i1", "i2"]);
  expect(outbox.flush).toHaveBeenCalledTimes(1);
});

it("reports a Pantry review load failure after queued mark-all changes are saved", async () => {
  setFull(); const outbox = makeOutbox(); mocks.fetchJson.mockRejectedValue(new Error("server unavailable")); render(<GroceryShopPage />);
  fireEvent.click(screen.getByRole("button", { name: "Mark All Complete" }));
  await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({
    title: "Could not load Pantry review.",
    description: "Grocery changes were saved, but Pantry review could not be loaded: server unavailable",
    variant: "error",
  })));
  expect(outbox.submit).toHaveBeenCalledTimes(2);
  expect(outbox.flush).toHaveBeenCalledTimes(1);
  expect(outbox.pendingCount()).toBe(0);
  expect(mocks.navigate).toHaveBeenCalledWith("/grocery-list");
  expect(mocks.toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: "Could not save grocery changes." }));
});

it.each([
  ["offline", { reachability: "offline" }, { drained: true }, 0],
  ["not drained", { reachability: "online" }, { drained: false }, 1],
])("skips Pantry review when the queue is %s", async (_name, state, flushResult, pending) => {
  setFull(state); const outbox = makeOutbox(); outbox.flush.mockResolvedValue(flushResult); outbox.pendingCount.mockReturnValue(pending);
  render(<GroceryShopPage />); fireEvent.click(screen.getByRole("button", { name: "Mark All Complete" }));
  await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith("/grocery-list"));
  expect(mocks.fetchJson).not.toHaveBeenCalled();
  expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Pantry review needs a connection and was skipped" }));
});

it("skips Pantry review when flushing the queued mark-all changes rejects", async () => {
  setFull(); const outbox = makeOutbox(); outbox.flush.mockRejectedValue(new Error("connection lost")); outbox.pendingCount.mockReturnValue(2);
  render(<GroceryShopPage />); fireEvent.click(screen.getByRole("button", { name: "Mark All Complete" }));
  await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith("/grocery-list"));
  expect(outbox.submit).toHaveBeenCalledTimes(2);
  expect(outbox.pendingCount()).toBe(2);
  expect(mocks.fetchJson).not.toHaveBeenCalled();
  expect(mocks.toast).toHaveBeenCalledWith({ title: "Pantry review needs a connection and was skipped" });
  expect(mocks.toast).not.toHaveBeenCalledWith(expect.objectContaining({ description: "No change was saved." }));
});

it.each([
  ["non-owner", { ownership: "other-tab" }, true],
  ["unready", { queueReady: false }, true],
  ["missing queue", {}, false],
])("disables full-tier writes when queue is %s", async (_name, state, withQueue) => {
  setFull(state); if (withQueue) makeOutbox(); render(<GroceryShopPage />);
  expect(screen.getByRole("button", { name: "Mark All Complete" })).toBeDisabled();
  const milk = screen.getByRole("button", { name: /Milk Needed/ });
  expect(milk).toHaveAttribute("aria-disabled", "true");
  fireEvent.click(milk); fireEvent.click(screen.getByRole("button", { name: "Mark All Complete" }));
  expect(mocks.fetchJson).not.toHaveBeenCalled();
});

it("retains queue failures without rolling cached work back or opening Pantry review", async () => {
  setFull(); const outbox = makeOutbox(); outbox.submit.mockRejectedValue(new Error("storage unavailable")); render(<GroceryShopPage />);
  fireEvent.click(screen.getByRole("button", { name: "Mark All Complete" }));
  await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith("/grocery-list"));
  expect(outbox.submit).toHaveBeenCalledTimes(1); expect(outbox.flush).not.toHaveBeenCalled(); expect(mocks.fetchJson).not.toHaveBeenCalled();
});

it("locks readonly offline controls and handlers", () => {
  mocks.state = { ...mocks.state, tier: "readonly", reachability: "offline" }; render(<GroceryShopPage />);
  expect(screen.getByRole("button", { name: "Mark All Complete" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: /Milk Needed/ }));
  expect(mocks.fetchJson).not.toHaveBeenCalled();
});

it("announces unavailable grocery changes once outside item buttons", () => {
  mocks.state = { ...mocks.state, tier: "readonly", reachability: "offline" }; render(<GroceryShopPage />);
  const statuses = screen.getAllByRole("status");
  expect(statuses).toHaveLength(1);
  expect(statuses[0]).toHaveTextContent("Grocery changes are unavailable until this tab can safely save them.");
  expect(statuses[0].closest("button")).toBeNull();
});

it("keeps direct writes for tier none", async () => {
  mocks.fetchJson.mockResolvedValue({ data: mocks.list }); render(<GroceryShopPage />);
  fireEvent.click(screen.getByRole("button", { name: /Milk Needed/ }));
  await waitFor(() => expect(mocks.fetchJson).toHaveBeenCalledWith("/api/grocery-lists/g1/items/i1", expect.objectContaining({ method: "PATCH" })));
});

it("uses direct writes for tier-none mark-all", async () => {
  mocks.fetchJson.mockResolvedValue({ data: mocks.list }); render(<GroceryShopPage />);
  fireEvent.click(screen.getByRole("button", { name: "Mark All Complete" }));
  await waitFor(() => expect(mocks.fetchJson).toHaveBeenCalledWith("/api/grocery-lists/g1/items/i1", expect.objectContaining({ method: "PATCH" })));
  expect(mocks.fetchJson).toHaveBeenCalledWith("/api/grocery-lists/g1/items/i2", expect.objectContaining({ method: "PATCH" }));
  expect(mocks.outbox).toBeNull();
});

it("shows the no-snapshot state while offline instead of loading forever", () => {
  mocks.list = undefined as never; mocks.state = { ...mocks.state, tier: "full", reachability: "offline", snapshotReady: false };
  render(<GroceryShopPage />);
  expect(screen.getByRole("heading", { name: "Not available offline yet" })).toBeInTheDocument();
});

it("honors the cached pantry review preference", async () => {
  mocks.preference = false; mocks.list.items = []; render(<GroceryShopPage />);
  fireEvent.click(screen.getByRole("button", { name: "Mark All Complete" }));
  await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith("/grocery-list"));
  expect(mocks.fetchJson).not.toHaveBeenCalled();
});
