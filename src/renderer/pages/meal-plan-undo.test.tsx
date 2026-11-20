// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { ToastProvider } from "@/components/providers/toast-provider";
import { useMealUndoRedo, type MealUndoAction } from "@/components/meal-plan/use-meal-undo-redo";
import { fetchJson } from "@/lib/api";

vi.mock("@/lib/api", () => ({ fetchJson: vi.fn() }));
const snapshot = { name: "A", date: null, mealType: "bank", sortOrder: 10, notes: null, ingredients: [] };
const deleted = (id: string): Extract<MealUndoAction, { type: "delete" }> => ({ type: "delete", mealId: id, snapshot, summary: id });
function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderHook(() => useMealUndoRedo(), { wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}><ToastProvider>{children}</ToastProvider></QueryClientProvider> });
}
beforeEach(() => { vi.resetAllMocks(); vi.mocked(fetchJson).mockResolvedValue({ data: { id: "restored" } }); });
describe("delete undo arbitration", () => {
  it("restores the first delete without discarding the second", async () => {
    const { result } = setup(); const a = deleted("a"), b = deleted("b");
    act(() => { result.current.recordAction(a); result.current.recordAction(b); });
    const restore = vi.fn().mockResolvedValue("restored");
    await act(async () => { expect(await result.current.restoreDelete(a, restore)).toBe(true); });
    await act(async () => { await result.current.undo(); });
    expect(restore).toHaveBeenCalledOnce(); expect(fetchJson).toHaveBeenCalledOnce();
  });
  it("makes toast and Ctrl+Z mutually exclusive in either order", async () => {
    const { result } = setup(); const a = deleted("a"); const restore = vi.fn().mockResolvedValue("restored");
    act(() => { result.current.recordAction(a); });
    await act(async () => { await result.current.restoreDelete(a, restore); await result.current.undo(); });
    expect(restore).toHaveBeenCalledOnce(); expect(fetchJson).not.toHaveBeenCalled();
    const b = deleted("b"); b.onRestored = vi.fn(); act(() => { result.current.recordAction(b); });
    await act(async () => { await result.current.undo(); expect(await result.current.restoreDelete(b, restore)).toBe(false); });
    expect(fetchJson).toHaveBeenCalledOnce(); expect(restore).toHaveBeenCalledOnce(); expect(b.onRestored).toHaveBeenCalledOnce();
  });
  it("retains a failed delete and lets Ctrl+Z retry", async () => {
    const { result } = setup(); const a = deleted("a"); act(() => { result.current.recordAction(a); });
    await act(async () => { await expect(result.current.restoreDelete(a, async () => { throw new Error("failed"); })).rejects.toThrow(); });
    await waitFor(() => expect(result.current.canUndo).toBe(true));
    await act(async () => { await result.current.undo(); });
    expect(fetchJson).toHaveBeenCalledOnce();
  });
  it("lets the server assign a fresh position for bank Ctrl+Z", async () => {
    const { result } = setup(); act(() => { result.current.recordAction(deleted("a")); });
    await act(async () => { await result.current.undo(); });
    const call = vi.mocked(fetchJson).mock.calls[0];
    expect(JSON.parse((call[1] as RequestInit).body as string)).not.toHaveProperty("sortOrder");
  });
  it("includes preserved photo data and filename in Ctrl+Z restoration", async () => {
    const { result } = setup();
    const photoSnapshot = { ...snapshot, photoDataUrl: "data:image/png;base64,AQID", photoFileName: "original.png" };
    act(() => { result.current.recordAction({ ...deleted("photo-meal"), snapshot: photoSnapshot }); });
    await act(async () => { await result.current.undo(); });
    const call = vi.mocked(fetchJson).mock.calls[0];
    const payload = JSON.parse((call[1] as RequestInit).body as string);
    expect(payload.photoDataUrl).toBe(photoSnapshot.photoDataUrl);
    expect(payload.photoFileName).toBe(photoSnapshot.photoFileName);
  });
  it("keeps a recurring tag when restoring a single deleted meal", async () => {
    const { result } = setup();
    const recurring = { ...snapshot, recurrenceRunId: "run-1" };
    act(() => { result.current.recordAction({ ...deleted("tagged"), snapshot: recurring }); });
    await act(async () => { await result.current.undo(); });
    const payload = JSON.parse((vi.mocked(fetchJson).mock.calls[0][1] as RequestInit).body as string);
    expect(payload.recurrenceRunId).toBe("run-1");
  });
  it("undoes a batch add with one delete request including source untagging", async () => {
    const { result } = setup();
    act(() => { result.current.recordAction({ type: "batch-add", mealIds: ["a", "b"], snapshots: [], runId: "run-1", untagMealId: "source", summary: "repeated" }); });
    await act(async () => { await result.current.undo(); });
    expect(fetchJson).toHaveBeenCalledWith("/api/meals/batch-delete", { method: "POST", body: JSON.stringify({ ids: ["a", "b"], untagMealId: "source" }) });
  });
  it("rebinds batch-add ids pairwise after redo", async () => {
    const { result } = setup();
    const action: MealUndoAction = {
      type: "batch-add",
      mealIds: ["old-a", "old-b"],
      snapshots: [snapshot, snapshot],
      runId: "run-1",
      summary: "repeated",
    };
    vi.mocked(fetchJson)
      .mockResolvedValueOnce({ data: {} })
      .mockResolvedValueOnce({ data: { runId: "run-1", meals: [{ id: "new-a" }, { id: "new-b" }], taggedMeal: null, sourceTagChanged: false } });
    act(() => { result.current.recordAction(action); });
    await act(async () => { await result.current.undo(); });
    await act(async () => { await result.current.redo(); });
    await act(async () => { await result.current.undo(); });
    expect(fetchJson).toHaveBeenLastCalledWith("/api/meals/batch-delete", { method: "POST", body: JSON.stringify({ ids: ["new-a", "new-b"] }) });
  });
  it("restores and rebinds a batch delete with one batch request", async () => {
    const { result } = setup();
    const mealSnapshot = { ...snapshot, date: "2026-05-01", sortOrder: 30, recurrenceRunId: "run-1" };
    vi.mocked(fetchJson).mockResolvedValueOnce({ data: { runId: "run-1", meals: [{ id: "new" }], taggedMeal: null, sourceTagChanged: false } });
    act(() => { result.current.recordAction({ type: "batch-delete", mealIds: ["old"], snapshots: [mealSnapshot], runId: "run-1", summary: "removed" }); });
    await act(async () => { await result.current.undo(); });
    const restoreCall = vi.mocked(fetchJson).mock.calls[0];
    expect(restoreCall[0]).toBe("/api/meals/batch");
    expect(JSON.parse((restoreCall[1] as RequestInit).body as string)).toMatchObject({ runId: "run-1", meals: [{ sortOrder: 30, recurrenceRunId: "run-1" }] });
    await act(async () => { await result.current.redo(); });
    expect(fetchJson).toHaveBeenLastCalledWith("/api/meals/batch-delete", { method: "POST", body: JSON.stringify({ ids: ["new"] }) });
  });
  it("rebinds an earlier add undo after toast restoration creates a new ID", async () => {
    const { result } = setup();
    const add: MealUndoAction = { type: "add", mealId: "old", snapshot, summary: "added" };
    const del = deleted("old");
    act(() => { result.current.recordAction(add); result.current.recordAction(del); });
    await act(async () => { await result.current.restoreDelete(del, async () => "new-id"); });
    await act(async () => { await result.current.undo(); });
    expect(fetchJson).toHaveBeenCalledWith("/api/meals/new-id", { method: "DELETE" });
  });
  it("waits for an active undo before processing queued toast restores", async () => {
    const { result } = setup();
    let finishDelete!: () => void;
    vi.mocked(fetchJson).mockImplementationOnce(() => new Promise((resolve) => { finishDelete = () => resolve({ data: { id: "x" } }); }));
    const first = deleted("first"), second = deleted("second");
    const unrelatedAdd: MealUndoAction = { type: "add", mealId: "unrelated", snapshot, summary: "unrelated" };
    act(() => { result.current.recordAction(first); result.current.recordAction(second); result.current.recordAction(unrelatedAdd); });
    let undoPromise!: Promise<void>;
    act(() => { undoPromise = result.current.undo(); });
    const restoreFirst = vi.fn().mockResolvedValue("first-new");
    const restoreSecond = vi.fn().mockResolvedValue("second-new");
    let firstPromise!: Promise<boolean>, secondPromise!: Promise<boolean>;
    act(() => { firstPromise = result.current.restoreDelete(first, restoreFirst); secondPromise = result.current.restoreDelete(second, restoreSecond); });
    finishDelete();
    await act(async () => { await undoPromise; await firstPromise; await secondPromise; });
    expect(restoreFirst).toHaveBeenCalledOnce(); expect(restoreSecond).toHaveBeenCalledOnce();
  });
});

describe("locked undo/redo", () => {
  it("disables undo and redo and makes them no-ops when locked", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(() => useMealUndoRedo(true), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}><ToastProvider>{children}</ToastProvider></QueryClientProvider>
      ),
    });
    act(() => { result.current.recordAction(deleted("a")); });
    expect(result.current.canUndo).toBe(false);
    expect(result.current.canRedo).toBe(false);
    await act(async () => { await result.current.undo(); await result.current.redo(); });
    expect(fetchJson).not.toHaveBeenCalled();
  });
});
