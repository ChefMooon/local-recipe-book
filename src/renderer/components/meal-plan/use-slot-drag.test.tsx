// @vitest-environment jsdom

import { act, cleanup, render } from "@testing-library/react";
import type { DragEvent as ReactDragEvent } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  useSlotDrag,
  type UseSlotDragOptions,
} from "./use-slot-drag";
import type {
  MealPlanDragPayload,
  MealPlanDropTarget,
} from "@/lib/calendar";

type SlotDrag = ReturnType<typeof useSlotDrag>;

function HookHarness({
  options,
  onRender,
}: {
  options: UseSlotDragOptions;
  onRender: (drag: SlotDrag) => void;
}) {
  onRender(useSlotDrag(options));
  return null;
}

function createDataTransfer() {
  const values = new Map<string, string>();

  return {
    types: [],
    getData: (type: string) => values.get(type) ?? "",
    setData: (type: string, value: string) => values.set(type, value),
    effectAllowed: "",
    dropEffect: "",
  } as unknown as DataTransfer;
}

function options(
  onDropPayload: UseSlotDragOptions["onDropPayload"] = vi.fn().mockResolvedValue(undefined),
  dropPayloadSource: UseSlotDragOptions["dropPayloadSource"] = "transfer"
): UseSlotDragOptions {
  return {
    dragDisabled: false,
    onDropPayload,
    dropPayloadSource,
    showMealDragPreview: false,
    trackInsertAfter: false,
  };
}

describe("useSlotDrag", () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("clears drag state after two animation frames", () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "requestAnimationFrame",
      (callback: FrameRequestCallback) =>
        window.setTimeout(() => callback(performance.now()), 16)
    );

    const drag: { current: SlotDrag | null } = { current: null };
    render(
      <HookHarness
        options={options()}
        onRender={(current) => {
          drag.current = current;
        }}
      />
    );

    act(() => {
      drag.current?.setDraggedPayload({ kind: "meal", mealId: "meal-1" });
      drag.current?.setDropTargetKey("slot-breakfast");
    });
    act(() => drag.current?.scheduleClearDragState());

    act(() => {
      vi.advanceTimersByTime(16);
    });
    expect(drag.current?.draggedPayload).toEqual({
      kind: "meal",
      mealId: "meal-1",
    });
    expect(drag.current?.dropTargetKey).toBe("slot-breakfast");

    act(() => {
      vi.advanceTimersByTime(16);
    });
    expect(drag.current?.draggedPayload).toBeNull();
    expect(drag.current?.dropTargetKey).toBeNull();
  });

  it("ignores a second apply while a drop is in progress", async () => {
    let resolveDrop: (() => void) | null = null;
    const onDropPayload = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveDrop = resolve;
        })
    );
    const drag: { current: SlotDrag | null } = { current: null };
    render(
      <HookHarness
        options={options(onDropPayload)}
        onRender={(current) => {
          drag.current = current;
        }}
      />
    );
    const payload: MealPlanDragPayload = { kind: "meal", mealId: "meal-1" };
    const target: MealPlanDropTarget = {
      kind: "slot",
      slotDate: "2026-04-22T12:00:00.000Z",
      slotType: "dinner",
    };

    act(() => {
      void drag.current?.applyDropTarget(payload, target, { x: 0, y: 0 });
    });
    expect(drag.current?.isApplyingDrop).toBe(true);

    await act(async () => {
      await drag.current?.applyDropTarget(payload, target, { x: 1, y: 1 });
    });
    expect(onDropPayload).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveDrop?.();
    });
    expect(drag.current?.isApplyingDrop).toBe(false);
  });

  it("uses the configured transfer-versus-state payload precedence", () => {
    const statePayload: MealPlanDragPayload = {
      kind: "meal",
      mealId: "meal-1",
    };
    const event = {
      dataTransfer: createDataTransfer(),
    } as ReactDragEvent<HTMLElement>;
    const transferDrag: { current: SlotDrag | null } = { current: null };
    const transferRender = render(
      <HookHarness
        options={options()}
        onRender={(current) => {
          transferDrag.current = current;
        }}
      />
    );
    act(() => transferDrag.current?.setDraggedPayload(statePayload));
    expect(transferDrag.current?.getDropPayload(event)).toBeNull();

    transferRender.unmount();
    const fallbackDrag: { current: SlotDrag | null } = { current: null };
    render(
      <HookHarness
        options={options(vi.fn().mockResolvedValue(undefined), "transfer-then-state")}
        onRender={(current) => {
          fallbackDrag.current = current;
        }}
      />
    );
    act(() => fallbackDrag.current?.setDraggedPayload(statePayload));
    expect(fallbackDrag.current?.getDropPayload(event)).toEqual(statePayload);
  });
});
