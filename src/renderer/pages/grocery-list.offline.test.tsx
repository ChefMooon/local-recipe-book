// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import GroceryListPage from "./grocery-list";
import { setOfflineState } from "@/lib/offline/offline-store";
import { setGroceryOutbox } from "@/lib/offline/grocery-outbox";
import type { GroceryItem, GroceryList } from "@/lib/grocery";
import { LIST_REFETCH_INTERVAL_MS } from "@/lib/query-intervals";

const mocks = vi.hoisted(() => ({
  submit: vi.fn(), fetchJson: vi.fn(), get: vi.fn(), set: vi.fn(),
  lists: undefined as GroceryList[] | undefined,
  queryOptions: [] as Array<{ refetchInterval?: number | false }>,
  state: "full" as "full" | "readonly" | "none",
}));

vi.mock("@tanstack/react-query", () => ({ useQuery: (options: { refetchInterval?: number | false }) => { mocks.queryOptions.push(options); return { data: mocks.lists, isLoading: false }; }, useQueryClient: () => ({ getQueryData: mocks.get, setQueryData: mocks.set, removeQueries: vi.fn(), cancelQueries: vi.fn(), invalidateQueries: vi.fn() }) }));
vi.mock("@/lib/api", () => ({ fetchJson: mocks.fetchJson, isApiError: () => false }));
vi.mock("@/lib/use-server-config", () => ({ useServerConfig: () => ({ url: "http://localhost", token: "token" }) }));
vi.mock("@/lib/config", () => ({ isServerConfigReady: () => true }));
vi.mock("@/components/providers/toast-provider", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("react-router", () => ({ useNavigate: () => vi.fn(), Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a> }));
vi.mock("@/components/ui/PageHeader", () => ({ PageHeader: ({ actions }: { actions: React.ReactNode }) => <>{actions}</> }));
vi.mock("@/components/grocery-list/QuickReference", () => ({ QuickReference: () => null }));
vi.mock("@/components/grocery-list/ListsSidebar", () => ({ ListsSidebar: ({ selectedId }: { selectedId: string | null }) => <output data-testid="selected-list">{selectedId ?? "none"}</output> }));
vi.mock("@/components/grocery-list/NewListModal", () => ({ NewListModal: ({ onCreate }: { onCreate: (payload: { name: string; date: string | null }) => Promise<void> }) => <button onClick={() => void onCreate({ name: "New list", date: null }).catch(() => {})}>Create list fixture</button> }));
vi.mock("@/components/grocery-list/ListEditor", () => ({ ListEditor: (props: { onUpdateList: (id: string, patch: Partial<GroceryList>) => Promise<void>; onUpdateItem: (listId: string, itemId: string, patch: Partial<GroceryItem>) => Promise<void>; onCreateItem: (listId: string, payload: { name: string }) => Promise<void>; onDeleteItem: (listId: string, itemId: string) => Promise<void>; onDeleteList: (id: string) => Promise<void>; onReorder: (id: string, items: string[]) => Promise<void> }) => <div>
  <button onClick={() => void props.onUpdateList("list-1", { name: "Updated" })}>Update list fixture</button>
  <button onClick={() => void props.onUpdateItem("list-1", "item-1", { checked: true })}>Update item fixture</button>
  <button onClick={() => void props.onUpdateItem("list-1", "item-1", { qty: "2" })}>Update item quantity fixture</button>
  <button onClick={() => void props.onCreateItem("list-1", { name: "Bread" })}>Create item fixture</button>
  <button onClick={() => void props.onDeleteItem("list-1", "item-1")}>Delete item fixture</button>
  <button onClick={() => void props.onDeleteList("list-1")}>Delete list fixture</button>
  <button onClick={() => void props.onReorder("list-1", ["item-1"])}>Reorder fixture</button>
</div> }));

const list = { id: "list-1", name: "Groceries", date: null, favourite: false, createdAt: "2026-01-01", updatedAt: "2026-01-01", items: [{ id: "item-1", name: "Milk", qty: null, unit: null, category: "Other", notes: null, meal: null, checked: false, sortOrder: 0 }], checkedCount: 0, totalItems: 1, completionPercentage: 0 };
const secondList = { ...list, id: "list-2", name: "Second list" };

describe("GroceryListPage durable offline writes", () => {
  afterEach(() => { cleanup(); setGroceryOutbox(null); setOfflineState({ tier: "none", reachability: "online", ownership: "unsupported", snapshotReady: true, queueReady: true, pendingCount: 0 }); vi.restoreAllMocks(); });
  const prepare = (tier: "full" | "readonly" | "none", outbox = true) => {
    setOfflineState({ tier, reachability: "offline", ownership: tier === "full" && outbox ? "owned" : "other-tab", snapshotReady: true, queueReady: true, pendingCount: 0 });
    setGroceryOutbox(outbox ? ({ submit: mocks.submit } as never) : null);
    mocks.lists = [list, secondList];
    mocks.queryOptions = [];
    mocks.submit.mockReset().mockImplementation(async (op: { type: string; listId?: string; list?: GroceryList }) => {
      if (op.type === "list.create") mocks.lists = [...(mocks.lists ?? []), { ...list, id: "new-uuid", name: "New list", items: [] }];
      if (op.type === "list.delete") mocks.lists = (mocks.lists ?? []).filter((entry) => entry.id !== op.listId);
    }); mocks.fetchJson.mockReset();
    mocks.get.mockImplementation((key: unknown[]) => key[0] === "grocery-lists" ? mocks.lists : key[1] === "list-1" ? list : undefined);
    mocks.set.mockImplementation((key: unknown[], value: GroceryList[] | ((current: GroceryList[]) => GroceryList[])) => { if (key[0] === "grocery-lists") mocks.lists = typeof value === "function" ? value(mocks.lists ?? []) : value; });
    vi.stubGlobal("crypto", { ...crypto, randomUUID: () => "new-uuid" });
  };

  it("pauses grocery list polling while queued writes are pending", () => {
    prepare("full");
    setOfflineState({ tier: "full", reachability: "online", ownership: "owned", snapshotReady: true, queueReady: true, pendingCount: 2 });
    const { unmount } = render(<GroceryListPage />);
    expect(mocks.queryOptions.at(-1)?.refetchInterval).toBe(false);
    unmount();

    setOfflineState({ tier: "full", reachability: "online", ownership: "owned", snapshotReady: true, queueReady: true, pendingCount: 0 });
    render(<GroceryListPage />);
    expect(mocks.queryOptions.at(-1)?.refetchInterval).toBe(LIST_REFETCH_INTERVAL_MS);
  });

  it("submits each list and item mutation through the outbox without HTTP", async () => {
    prepare("full"); render(<GroceryListPage />);
    fireEvent.click(screen.getByText("Update list fixture"));
    fireEvent.click(screen.getByText("Update item fixture"));
    fireEvent.click(screen.getByText("Update item quantity fixture"));
    fireEvent.click(screen.getByText("Create item fixture"));
    fireEvent.click(screen.getByText("Delete item fixture"));
    fireEvent.click(screen.getByText("Delete list fixture"));
    fireEvent.click(screen.getByText("Reorder fixture"));
    await waitFor(() => expect(mocks.submit).toHaveBeenCalledTimes(7));
    await waitFor(() => expect(screen.getByTestId("selected-list")).toHaveTextContent("list-2"));
    fireEvent.click(screen.getByText("+ New List"));
    fireEvent.click(screen.getByText("Create list fixture"));
    await waitFor(() => expect(mocks.submit).toHaveBeenCalledTimes(8));
    expect(mocks.submit.mock.calls).toEqual([
      [{ type: "list.update", listId: "list-1", patch: { name: "Updated" } }, "Update Groceries"],
      [{ type: "item.update", listId: "list-1", itemId: "item-1", patch: { checked: true } }, "Update Milk"],
      [{ type: "item.update", listId: "list-1", itemId: "item-1", patch: { qty: "2" } }, "Update Milk"],
      [{ type: "item.create", listId: "list-1", itemId: "new-uuid", fields: { name: "Bread", category: "Produce", unit: "", qty: "", notes: "", meal: "", checked: false } }, "Add Bread"],
      [{ type: "item.delete", listId: "list-1", itemId: "item-1" }, "Remove Milk"],
      [{ type: "list.delete", listId: "list-1" }, "Delete Groceries"],
      [{ type: "list.reorder", listId: "list-1", itemIds: ["item-1"] }, "Reorder Groceries"],
      [{ type: "list.create", listId: "new-uuid", name: "New list", date: null }, "Create New list"],
    ]);
    expect(screen.getByTestId("selected-list")).toHaveTextContent("new-uuid");
    expect(mocks.fetchJson).not.toHaveBeenCalled();
  });

  it("fails closed without an owned outbox and keeps readonly offline writes disabled", async () => {
    prepare("full", false); const { rerender } = render(<GroceryListPage />);
    expect(screen.getByRole("button", { name: "+ New List" })).toBeDisabled();
    expect(mocks.get).not.toHaveBeenCalled();
    expect(mocks.fetchJson).not.toHaveBeenCalled();
    prepare("readonly"); rerender(<GroceryListPage />);
    expect(screen.getByRole("button", { name: "+ New List" })).toBeDisabled();
    expect(mocks.fetchJson).not.toHaveBeenCalled();
    expect(mocks.submit).not.toHaveBeenCalled();
  });

  it("uses the no-snapshot connection state when offline data is missing", () => {
    prepare("readonly");
    mocks.lists = undefined;
    render(<GroceryListPage />);
    expect(screen.getByRole("heading", { name: "Not available offline yet" })).toBeInTheDocument();
    expect(screen.getByText("Connect to your server once to save this for offline use.")).toBeInTheDocument();
  });

  it("does not fall back to HTTP or change selection when queue submission is rejected", async () => {
    prepare("full");
    mocks.submit.mockRejectedValue(new Error("storage unavailable"));
    render(<GroceryListPage />);
    fireEvent.click(screen.getByText("Update list fixture"));
    await waitFor(() => expect(mocks.submit).toHaveBeenCalledTimes(1));
    expect(mocks.fetchJson).not.toHaveBeenCalled();
    expect(screen.getByTestId("selected-list")).toHaveTextContent("list-1");
  });

  it("keeps the current list selected when creating a list cannot be queued", async () => {
    prepare("full");
    mocks.submit.mockRejectedValue(new Error("storage unavailable"));
    render(<GroceryListPage />);
    fireEvent.click(screen.getByText("+ New List"));
    fireEvent.click(screen.getByText("Create list fixture"));
    await waitFor(() => expect(mocks.submit).toHaveBeenCalledTimes(1));
    expect(mocks.fetchJson).not.toHaveBeenCalled();
    expect(screen.getByTestId("selected-list")).toHaveTextContent("list-1");
  });

  it("does not enable writes when queue ownership or readiness is missing", async () => {
    prepare("full");
    setOfflineState({ tier: "full", reachability: "offline", ownership: "other-tab", snapshotReady: true, queueReady: true, pendingCount: 0 });
    const { rerender } = render(<GroceryListPage />);
    expect(screen.getByRole("button", { name: "+ New List" })).toBeDisabled();
    setOfflineState({ tier: "full", reachability: "offline", ownership: "owned", snapshotReady: true, queueReady: false, pendingCount: 0 });
    rerender(<GroceryListPage />);
    expect(screen.getByRole("button", { name: "+ New List" })).toBeDisabled();
    expect(mocks.submit).not.toHaveBeenCalled();
    expect(mocks.fetchJson).not.toHaveBeenCalled();
  });

  it("retains direct HTTP writes for desktop tier none", async () => {
    setOfflineState({ tier: "none", reachability: "online", ownership: "unsupported", snapshotReady: true, queueReady: true, pendingCount: 0 });
    setGroceryOutbox(null); mocks.fetchJson.mockResolvedValue({ data: list });
    mocks.get.mockImplementation((key: unknown[]) => key[0] === "grocery-lists" ? [list] : key[1] === "list-1" ? list : undefined);
    render(<GroceryListPage />);
    fireEvent.click(screen.getByText("Update list fixture"));
    await waitFor(() => expect(mocks.fetchJson).toHaveBeenCalledWith("/api/grocery-lists/list-1", expect.objectContaining({ method: "PATCH" })));
    expect(mocks.submit).not.toHaveBeenCalled();
  });

  it("retains direct HTTP writes for readonly tier while online", async () => {
    setOfflineState({ tier: "readonly", reachability: "online", ownership: "other-tab", snapshotReady: true, queueReady: false, pendingCount: 0 });
    setGroceryOutbox(null); mocks.fetchJson.mockResolvedValue({ data: list });
    mocks.get.mockImplementation((key: unknown[]) => key[0] === "grocery-lists" ? [list] : key[1] === "list-1" ? list : undefined);
    render(<GroceryListPage />);
    fireEvent.click(screen.getByText("Update list fixture"));
    await waitFor(() => expect(mocks.fetchJson).toHaveBeenCalledWith("/api/grocery-lists/list-1", expect.objectContaining({ method: "PATCH" })));
    expect(mocks.submit).not.toHaveBeenCalled();
  });
});
