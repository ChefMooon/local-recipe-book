// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  rebindMealId,
  useMealUndoRedo,
  redoReversibleAction,
  undoReversibleAction,
  withEventDishRefs,
  type MealUndoAction,
} from "./use-meal-undo-redo";

const mocks = vi.hoisted(() => ({ fetchJson: vi.fn(), invalidateQueries: vi.fn(), toast: vi.fn(), relink: vi.fn() }));

vi.mock("@/lib/api", () => ({ fetchJson: mocks.fetchJson }));
vi.mock("@/lib/meal-events-api", () => ({ relinkMealEventDish: mocks.relink }));
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({ invalidateQueries: mocks.invalidateQueries }) }));
vi.mock("@/components/providers/toast-provider", () => ({ useToast: () => ({ toast: mocks.toast }) }));

describe("useMealUndoRedo helpers", () => {
  beforeEach(() => {
    mocks.fetchJson.mockReset().mockResolvedValue({});
    mocks.relink.mockReset().mockResolvedValue({});
    mocks.toast.mockReset();
    mocks.invalidateQueries.mockReset();
  });

  const eventSnapshot = { name: "Pie", date: "2026-05-02", mealType: "dinner", notes: null, ingredients: [], eventDishId: "dish-1", eventName: "Feast" };

  it("relinks the event dish to the recreated meal on undo of a delete", async () => {
    const { result } = renderHook(() => useMealUndoRedo());
    mocks.fetchJson.mockResolvedValueOnce({ data: { id: "new-meal" } });
    act(() => result.current.recordAction({ type: "delete", mealId: "old", snapshot: eventSnapshot, summary: "d" }));
    await act(async () => { await result.current.undo(); });

    expect(mocks.relink).toHaveBeenCalledWith("dish-1", "new-meal");
    expect(mocks.invalidateQueries).toHaveBeenCalledWith({ queryKey: ["meal-events"] });
    expect(JSON.parse(mocks.fetchJson.mock.calls[0][1].body)).not.toHaveProperty("eventDishId");
  });

  it("relinks each event dish after undoing a batch delete and strips link fields", async () => {
    const { result } = renderHook(() => useMealUndoRedo());
    const plain = { name: "Plain", date: "2026-05-02", mealType: "dinner", notes: null, ingredients: [] };
    mocks.fetchJson.mockResolvedValueOnce({ data: { meals: [{ id: "n1" }, { id: "n2" }], sourceTagChanged: false } });
    act(() => result.current.recordAction({ type: "batch-delete", mealIds: ["o1", "o2"], snapshots: [plain, eventSnapshot], runId: "r", summary: "d" }));
    await act(async () => { await result.current.undo(); });

    expect(mocks.relink).toHaveBeenCalledTimes(1);
    expect(mocks.relink).toHaveBeenCalledWith("dish-1", "n2");
    expect(JSON.parse(mocks.fetchJson.mock.calls[0][1].body).meals[1]).not.toHaveProperty("eventDishId");
  });

  it("relinks every dish of a run delete, including meals outside the visible event range", async () => {
    const { result } = renderHook(() => useMealUndoRedo());
    const mk = (date: string) => ({ name: "Stew", date, mealType: "dinner", notes: null, ingredients: [] });
    const mealIds = ["m-in", "m-out-1", "m-out-2"];
    // Server refs cover all three; the visible-range fallback only knew the first.
    const visible = [{ ...mk("2026-05-02"), eventDishId: "d-in", eventName: "Feast" }, mk("2026-09-02"), mk("2026-09-03")];
    const snapshots = withEventDishRefs(mealIds, visible, [
      { mealId: "m-out-1", dishId: "d-out-1", eventName: "Sept" },
      { mealId: "m-out-2", dishId: "d-out-2", eventName: "Sept" },
    ]);
    mocks.fetchJson.mockResolvedValueOnce({ data: { meals: [{ id: "n1" }, { id: "n2" }, { id: "n3" }], sourceTagChanged: false } });
    act(() => result.current.recordAction({ type: "batch-delete", mealIds, snapshots, runId: "r", summary: "d" }));
    await act(async () => { await result.current.undo(); });

    expect(mocks.relink.mock.calls).toEqual([["d-in", "n1"], ["d-out-1", "n2"], ["d-out-2", "n3"]]);
  });

  it("toasts when relinking fails with a 409", async () => {
    const { result } = renderHook(() => useMealUndoRedo());
    mocks.fetchJson.mockResolvedValueOnce({ data: { id: "new-meal" } });
    mocks.relink.mockRejectedValueOnce(new Error("409"));
    act(() => result.current.recordAction({ type: "delete", mealId: "old", snapshot: eventSnapshot, summary: "d" }));
    await act(async () => { await result.current.undo(); });

    expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Meal restored, but it couldn't rejoin Feast." }));
  });

  it("does not relink snapshots without an event dish", async () => {
    const { result } = renderHook(() => useMealUndoRedo());
    mocks.fetchJson.mockResolvedValueOnce({ data: { id: "new-meal" } });
    act(() => result.current.recordAction({ type: "delete", mealId: "old", snapshot: { name: "Pie", date: null, mealType: "dinner", notes: null, ingredients: [] }, summary: "d" }));
    await act(async () => { await result.current.undo(); });

    expect(mocks.relink).not.toHaveBeenCalled();
    expect(mocks.invalidateQueries).not.toHaveBeenCalledWith({ queryKey: ["meal-events"] });
  });

  it("undoes and redoes a move with its full before/after state", async () => {
    const action: MealUndoAction = {
      type: "move",
      mealId: "meal-1",
      fromDate: "2026-05-25T12:00:00.000Z",
      fromType: "breakfast",
      fromMealTypeDefinitionId: "def-a",
      fromSortOrder: 20,
      toDate: "2026-05-26T12:00:00.000Z",
      toType: "dinner",
      toMealTypeDefinitionId: "def-b",
      toSortOrder: 50,
      summary: "Moved breakfast",
    };

    await undoReversibleAction(action);
    await redoReversibleAction(action);

    expect(mocks.fetchJson.mock.calls).toEqual([
      ["/api/meals/meal-1", {
        method: "PATCH",
        body: JSON.stringify({
          date: action.fromDate,
          mealType: "breakfast",
          mealTypeDefinitionId: "def-a",
          sortOrder: 20,
        }),
      }],
      ["/api/meals/meal-1", {
        method: "PATCH",
        body: JSON.stringify({
          date: action.toDate,
          mealType: "dinner",
          mealTypeDefinitionId: "def-b",
          sortOrder: 50,
        }),
      }],
    ]);
  });

  it("rebinds ids in both batch action types", () => {
    const actions: MealUndoAction[] = [
      { type: "batch-add", mealIds: ["old", "other"], snapshots: [], runId: "run", untagMealId: "old", summary: "added" },
      { type: "batch-delete", mealIds: ["old"], snapshots: [], runId: "run", summary: "deleted" },
    ];
    rebindMealId(actions, "old", "new");
    expect(actions.map((action) => action.type === "batch-add" || action.type === "batch-delete" ? action.mealIds : [])).toEqual([["new", "other"], ["new"]]);
    expect(actions[0]).toMatchObject({ type: "batch-add", untagMealId: "new" });
  });

  it("stops untagging the original after redo finds it already tagged", async () => {
    const { result } = renderHook(() => useMealUndoRedo());
    const action: MealUndoAction = {
      type: "batch-add",
      mealIds: ["copy"],
      snapshots: [{ name: "Repeated", date: "2026-05-02", mealType: "dinner", notes: null, ingredients: [] }],
      runId: "run-1",
      untagMealId: "source",
      summary: "repeated",
    };
    mocks.fetchJson
      .mockResolvedValueOnce({ data: {} })
      .mockResolvedValueOnce({ data: { meals: [{ id: "copy-redone" }], sourceTagChanged: false } })
      .mockResolvedValueOnce({ data: {} });
    act(() => result.current.recordAction(action));
    await act(async () => { await result.current.undo(); });
    await act(async () => { await result.current.redo(); });
    await act(async () => { await result.current.undo(); });

    expect(mocks.fetchJson).toHaveBeenNthCalledWith(2, "/api/meals/batch", {
      method: "POST",
      body: JSON.stringify({ runId: "run-1", meals: action.snapshots, tagMealId: "source" }),
    });
    expect(mocks.fetchJson).toHaveBeenNthCalledWith(3, "/api/meals/batch-delete", {
      method: "POST",
      body: JSON.stringify({ ids: ["copy-redone"] }),
    });
  });

  it("keeps old-shape move PATCH bodies limited to date and mealType", async () => {
    const action: MealUndoAction = {
      type: "move",
      mealId: "meal-1",
      fromDate: "2026-05-25T12:00:00.000Z",
      fromType: "breakfast",
      toDate: "2026-05-26T12:00:00.000Z",
      toType: "dinner",
      summary: "Moved breakfast",
    };

    await undoReversibleAction(action);
    await redoReversibleAction(action);

    expect(mocks.fetchJson.mock.calls).toEqual([
      ["/api/meals/meal-1", {
        method: "PATCH",
        body: JSON.stringify({ date: action.fromDate, mealType: "breakfast" }),
      }],
      ["/api/meals/meal-1", {
        method: "PATCH",
        body: JSON.stringify({ date: action.toDate, mealType: "dinner" }),
      }],
    ]);
  });

  it("preserves explicit null definitions and zero order independently of omitted fields", async () => {
    const action: MealUndoAction = {
      type: "move",
      mealId: "meal-1",
      fromDate: "2026-05-25T12:00:00.000Z",
      fromType: "breakfast",
      fromMealTypeDefinitionId: null,
      toDate: "2026-05-26T12:00:00.000Z",
      toType: "dinner",
      toSortOrder: 0,
      summary: "Moved breakfast",
    };

    await undoReversibleAction(action);
    await redoReversibleAction(action);

    expect(mocks.fetchJson.mock.calls.map(([, init]) => JSON.parse(init.body))).toEqual([
      { date: action.fromDate, mealType: "breakfast", mealTypeDefinitionId: null },
      { date: action.toDate, mealType: "dinner", sortOrder: 0 },
    ]);
  });

  it("undoes a swap to each meal's own state and redoes it to crossed states", async () => {
    const action: MealUndoAction = {
      type: "swap",
      meal1Id: "meal-1",
      meal1Date: "2026-05-25T12:00:00.000Z",
      meal1Type: "breakfast",
      meal1MealTypeDefinitionId: "def-a",
      meal1SortOrder: 20,
      meal2Id: "meal-2",
      meal2Date: "2026-05-26T12:00:00.000Z",
      meal2Type: "dinner",
      meal2MealTypeDefinitionId: null,
      meal2SortOrder: 0,
      summary: "Swapped meals",
    };
    const meal1State = {
      date: action.meal1Date,
      mealType: "breakfast",
      mealTypeDefinitionId: "def-a",
      sortOrder: 20,
    };
    const meal2State = {
      date: action.meal2Date,
      mealType: "dinner",
      mealTypeDefinitionId: null,
      sortOrder: 0,
    };

    await undoReversibleAction(action);
    await redoReversibleAction(action);

    expect(mocks.fetchJson.mock.calls).toEqual([
      ["/api/meals/meal-1", { method: "PATCH", body: JSON.stringify(meal1State) }],
      ["/api/meals/meal-2", { method: "PATCH", body: JSON.stringify(meal2State) }],
      ["/api/meals/meal-1", { method: "PATCH", body: JSON.stringify(meal2State) }],
      ["/api/meals/meal-2", { method: "PATCH", body: JSON.stringify(meal1State) }],
    ]);
  });

  it("keeps old-shape swap PATCH bodies limited to date and mealType", async () => {
    const action: MealUndoAction = {
      type: "swap",
      meal1Id: "meal-1",
      meal1Date: "2026-05-25T12:00:00.000Z",
      meal1Type: "breakfast",
      meal2Id: "meal-2",
      meal2Date: "2026-05-26T12:00:00.000Z",
      meal2Type: "dinner",
      summary: "Swapped meals",
    };
    const meal1State = { date: action.meal1Date, mealType: "breakfast" };
    const meal2State = { date: action.meal2Date, mealType: "dinner" };

    await undoReversibleAction(action);
    await redoReversibleAction(action);

    expect(mocks.fetchJson.mock.calls).toEqual([
      ["/api/meals/meal-1", { method: "PATCH", body: JSON.stringify(meal1State) }],
      ["/api/meals/meal-2", { method: "PATCH", body: JSON.stringify(meal2State) }],
      ["/api/meals/meal-1", { method: "PATCH", body: JSON.stringify(meal2State) }],
      ["/api/meals/meal-2", { method: "PATCH", body: JSON.stringify(meal1State) }],
    ]);
  });

  it("undoes and redoes reorder using the existing endpoint and id lists", async () => {
    const action: MealUndoAction = {
      type: "reorder",
      slotDate: "2026-05-25T12:00:00.000Z",
      slotMealType: "breakfast",
      previousOrderedIds: ["meal-1", "meal-2"],
      nextOrderedIds: ["meal-2", "meal-1"],
      summary: "Reordered breakfast",
    };

    await undoReversibleAction(action);
    await redoReversibleAction(action);

    expect(mocks.fetchJson.mock.calls).toEqual(
      [action.previousOrderedIds, action.nextOrderedIds].map((orderedIds) => [
        "/api/meals/reorder",
        {
          method: "PATCH",
          body: JSON.stringify({
            date: action.slotDate,
            mealType: action.slotMealType,
            orderedIds,
          }),
        },
      ]),
    );
  });

  it.each([false, true])("preserves bank-transfer bodies (defined endpoints: %s)", async (defined) => {
    const action: MealUndoAction = {
      type: "bank-transfer",
      mealId: "meal-1",
      from: { date: null, mealType: "bank" },
      to: {
        date: "2026-05-25T12:00:00.000Z",
        mealType: "dinner",
        ...(defined ? {
          mealTypeDefinitionId: "dinner-def",
          mealSubTypeDefinitionId: "soup-def",
        } : {}),
      },
      summary: "Scheduled dinner",
    };

    await undoReversibleAction(action);
    await redoReversibleAction(action);

    expect(mocks.fetchJson.mock.calls).toEqual(
      [action.from, action.to].map((endpoint) => [
        "/api/meals/meal-1",
        {
          method: "PATCH",
          body: JSON.stringify({
            date: endpoint.date,
            mealType: endpoint.mealType,
            mealTypeDefinitionId: endpoint.mealTypeDefinitionId ?? null,
            mealSubTypeDefinitionId: endpoint.mealSubTypeDefinitionId ?? null,
          }),
        },
      ]),
    );
  });

  it("rebinds meal ids inside Meal Bank transfer actions", () => {
    const stack: MealUndoAction[] = [
      {
        type: "bank-transfer",
        mealId: "old-id",
        from: {
          date: null,
          mealType: "bank",
          mealTypeDefinitionId: null,
          mealSubTypeDefinitionId: null,
        },
        to: {
          date: "2026-05-25T12:00:00.000Z",
          mealType: "dinner",
          mealTypeDefinitionId: "dinner-def",
          mealSubTypeDefinitionId: null,
        },
        summary: "Scheduled Freezer Chili",
      },
    ];

    rebindMealId(stack, "old-id", "new-id");

    expect(stack[0]).toMatchObject({ mealId: "new-id" });
  });

  it("undoes and redoes slot-batch states with sequential PATCHes", async () => {
    const before = [
      {
        mealId: "meal-1",
        date: "2026-05-25T12:00:00.000Z",
        mealType: "breakfast",
        mealTypeDefinitionId: "def-a",
        sortOrder: 10,
      },
      {
        mealId: "meal-2",
        date: "2026-05-25T12:00:00.000Z",
        mealType: "breakfast",
        mealTypeDefinitionId: null,
        sortOrder: 20,
      },
    ];
    const after = [
      {
        mealId: "meal-1",
        date: "2026-05-26T12:00:00.000Z",
        mealType: "dinner",
        mealTypeDefinitionId: "def-b",
        sortOrder: 10,
      },
      {
        mealId: "meal-2",
        date: "2026-05-26T12:00:00.000Z",
        mealType: "dinner",
        mealTypeDefinitionId: "def-b",
        sortOrder: 20,
      },
    ];
    const action = {
      type: "slot-batch",
      before,
      after,
      summary: "Moved 2 meals",
    } as never;
    let resolveFirst!: (value: unknown) => void;
    mocks.fetchJson.mockImplementationOnce(
      () => new Promise((resolve) => { resolveFirst = resolve; }),
    );

    const undoPromise = undoReversibleAction(action);
    expect(mocks.fetchJson).toHaveBeenCalledOnce();
    expect(mocks.fetchJson).toHaveBeenNthCalledWith(
      1,
      "/api/meals/meal-1",
      {
        method: "PATCH",
        body: JSON.stringify({
          date: before[0].date,
          mealType: before[0].mealType,
          mealTypeDefinitionId: before[0].mealTypeDefinitionId,
          sortOrder: before[0].sortOrder,
        }),
      },
    );
    resolveFirst({});
    await undoPromise;
    await redoReversibleAction(action);

    expect(mocks.fetchJson.mock.calls).toEqual([
      ...before.map((state) => [
        `/api/meals/${state.mealId}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            date: state.date,
            mealType: state.mealType,
            mealTypeDefinitionId: state.mealTypeDefinitionId,
            sortOrder: state.sortOrder,
          }),
        },
      ]),
      ...after.map((state) => [
        `/api/meals/${state.mealId}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            date: state.date,
            mealType: state.mealType,
            mealTypeDefinitionId: state.mealTypeDefinitionId,
            sortOrder: state.sortOrder,
          }),
        },
      ]),
    ]);
  });

  it("rebinds meal ids in both slot-batch states", () => {
    const stack: MealUndoAction[] = [
      {
        type: "slot-batch",
        before: [
          {
            mealId: "old-id",
            date: "2026-05-25T12:00:00.000Z",
            mealType: "breakfast",
            mealTypeDefinitionId: null,
            sortOrder: 10,
          },
        ],
        after: [
          {
            mealId: "old-id",
            date: "2026-05-26T12:00:00.000Z",
            mealType: "dinner",
            mealTypeDefinitionId: "def-dinner",
            sortOrder: 20,
          },
        ],
        summary: "Moved 1 meal",
      } as never,
    ];

    rebindMealId(stack, "old-id", "new-id");

    expect(stack[0]).toMatchObject({
      before: [{ mealId: "new-id" }],
      after: [{ mealId: "new-id" }],
    });
  });

  it("undoes composite actions in reverse order and redoes them forward", async () => {
    const moveAction = {
      type: "move",
      mealId: "meal-1",
      fromDate: "2026-05-25T12:00:00.000Z",
      fromType: "breakfast",
      toDate: "2026-05-26T12:00:00.000Z",
      toType: "dinner",
      summary: "Moved meal",
    } as const;
    const reorderAction = {
      type: "reorder",
      slotDate: "2026-05-26T12:00:00.000Z",
      slotMealType: "dinner",
      previousOrderedIds: ["meal-1", "meal-2"],
      nextOrderedIds: ["meal-2", "meal-1"],
      summary: "Reordered dinner",
    } as const;
    const action = {
      type: "composite",
      actions: [moveAction, reorderAction],
      summary: "Inserted meal",
    } as never;

    await undoReversibleAction(action);
    await redoReversibleAction(action);

    expect(mocks.fetchJson.mock.calls).toEqual([
      [
        "/api/meals/reorder",
        {
          method: "PATCH",
          body: JSON.stringify({
            date: reorderAction.slotDate,
            mealType: reorderAction.slotMealType,
            orderedIds: reorderAction.previousOrderedIds,
          }),
        },
      ],
      [
        "/api/meals/meal-1",
        {
          method: "PATCH",
          body: JSON.stringify({
            date: moveAction.fromDate,
            mealType: moveAction.fromType,
          }),
        },
      ],
      [
        "/api/meals/meal-1",
        {
          method: "PATCH",
          body: JSON.stringify({
            date: moveAction.toDate,
            mealType: moveAction.toType,
          }),
        },
      ],
      [
        "/api/meals/reorder",
        {
          method: "PATCH",
          body: JSON.stringify({
            date: reorderAction.slotDate,
            mealType: reorderAction.slotMealType,
            orderedIds: reorderAction.nextOrderedIds,
          }),
        },
      ],
    ]);
  });

  it("rebinds meal ids inside composite members", () => {
    const stack: MealUndoAction[] = [
      {
        type: "composite",
        actions: [
          {
            type: "move",
            mealId: "old-id",
            fromDate: "2026-05-25T12:00:00.000Z",
            fromType: "breakfast",
            toDate: "2026-05-26T12:00:00.000Z",
            toType: "dinner",
            summary: "Moved meal",
          },
          {
            type: "reorder",
            slotDate: "2026-05-26T12:00:00.000Z",
            slotMealType: "dinner",
            previousOrderedIds: ["old-id", "meal-2"],
            nextOrderedIds: ["meal-2", "old-id"],
            summary: "Reordered dinner",
          },
        ],
        summary: "Inserted meal",
      } as never,
    ];

    rebindMealId(stack, "old-id", "new-id");

    expect(stack[0]).toMatchObject({
      actions: [
        { mealId: "new-id" },
        {
          previousOrderedIds: ["new-id", "meal-2"],
          nextOrderedIds: ["meal-2", "new-id"],
        },
      ],
    });
  });

  it("undoes and redoes a composite with the restored id after delete undo", async () => {
    const stack: MealUndoAction[] = [
      {
        type: "composite",
        actions: [
          {
            type: "move",
            mealId: "deleted1",
            fromDate: "2026-05-25T12:00:00.000Z",
            fromType: "breakfast",
            toDate: "2026-05-26T12:00:00.000Z",
            toType: "dinner",
            summary: "Moved meal",
          },
          {
            type: "reorder",
            slotDate: "2026-05-26T12:00:00.000Z",
            slotMealType: "dinner",
            previousOrderedIds: ["deleted1", "meal2"],
            nextOrderedIds: ["meal2", "deleted1"],
            summary: "Reordered dinner",
          },
        ],
        summary: "Inserted meal",
      } as never,
    ];

    rebindMealId(stack, "deleted1", "restored1");
    await undoReversibleAction(stack[0] as Extract<MealUndoAction, { type: "composite" }>);
    await redoReversibleAction(stack[0] as Extract<MealUndoAction, { type: "composite" }>);

    expect(mocks.fetchJson.mock.calls).toEqual([
      [
        "/api/meals/reorder",
        {
          method: "PATCH",
          body: JSON.stringify({
            date: "2026-05-26T12:00:00.000Z",
            mealType: "dinner",
            orderedIds: ["restored1", "meal2"],
          }),
        },
      ],
      [
        "/api/meals/restored1",
        {
          method: "PATCH",
          body: JSON.stringify({
            date: "2026-05-25T12:00:00.000Z",
            mealType: "breakfast",
          }),
        },
      ],
      [
        "/api/meals/restored1",
        {
          method: "PATCH",
          body: JSON.stringify({
            date: "2026-05-26T12:00:00.000Z",
            mealType: "dinner",
          }),
        },
      ],
      [
        "/api/meals/reorder",
        {
          method: "PATCH",
          body: JSON.stringify({
            date: "2026-05-26T12:00:00.000Z",
            mealType: "dinner",
            orderedIds: ["meal2", "restored1"],
          }),
        },
      ],
    ]);
  });
});
