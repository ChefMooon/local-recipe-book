import {
  useEffect,
  useRef,
  type Dispatch,
  type RefObject,
  type SetStateAction,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type {
  useAddMealEventArrow,
  useUpdateMealEventDish,
} from "@/lib/meal-events-api";
import type { MealEventArrow } from "@shared/meal-event-types";
import type { Point, Viewport } from "./canvas-geometry";
import { getConnectBlockReason } from "./ConnectMenu";
import { trackEdit, type EditStatus } from "./DishChecklist";
import type { DishNodeMoveHandlers } from "./DishNode";

/** Keyboard nudge of a focused Move handle, in world units. */
const KEY_MOVE_STEP = 16;
const KEY_MOVE_STEP_LARGE = 64;
const KEY_MOVE_SAVE_DELAY_MS = 400;
/** Pointer travel (screen px) before a press on the Move handle counts as a drag. */
const DRAG_THRESHOLD = 3;

const ARROW_KEY_DELTAS: Record<string, Point> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
};

export interface MoveDrag {
  dishId: string;
  pointerId: number;
  startX: number;
  startY: number;
  origin: Point;
  last: Point;
  moved: boolean;
}

/** An arrow being dragged out of a port. `pointer` is relative to the canvas container. */
export interface ConnectDrag {
  dishId: string;
  itemId: string | null;
  pointerId: number;
  pointer: Point;
  targetId: string | null;
  /** Why the hovered target is not allowed, or null when it is valid. */
  reason: string | null;
}

/** The dish node under a viewport point; undefined when the browser cannot hit-test. */
function dishIdAtPoint(
  clientX: number,
  clientY: number
): string | null | undefined {
  if (typeof document.elementFromPoint !== "function") return undefined;
  if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) return undefined;
  const element = document.elementFromPoint(clientX, clientY);
  return (
    element?.closest("[data-dish-id]")?.getAttribute("data-dish-id") ?? null
  );
}

type Options = {
  latest: RefObject<{
    viewport: Viewport;
    positions: ReadonlyMap<string, Point>;
    visibleArrows: MealEventArrow[];
    readOnly: boolean;
  }>;
  moveDrag: RefObject<MoveDrag | null>;
  connectRef: RefObject<ConnectDrag | null>;
  setOverrides: Dispatch<SetStateAction<ReadonlyMap<string, Point>>>;
  setDraggingId: Dispatch<SetStateAction<string | null>>;
  setConnectDrag: Dispatch<SetStateAction<ConnectDrag | null>>;
  connectDrag: ConnectDrag | null;
  containerRef: RefObject<HTMLDivElement | null>;
  readOnly: boolean;
  updateDish: ReturnType<typeof useUpdateMealEventDish>;
  addArrow: ReturnType<typeof useAddMealEventArrow>;
  eventId: string;
  onEditStatus?: (status: EditStatus) => void;
};
export function useCanvasGestures({
  latest,
  moveDrag,
  connectRef,
  setOverrides,
  setDraggingId,
  setConnectDrag,
  connectDrag,
  containerRef,
  readOnly,
  updateDish,
  addArrow,
  eventId,
  onEditStatus,
}: Options) {
  const keyMoves = useRef(
    new Map<string, { point: Point; timer: ReturnType<typeof setTimeout> }>()
  );
  const setOverride = (dishId: string, point: Point) =>
    setOverrides((current) => new Map(current).set(dishId, point));
  const clearOverride = (dishId: string) =>
    setOverrides((current) => {
      if (!current.has(dishId)) return current;
      const next = new Map(current);
      next.delete(dishId);
      return next;
    });

  const commitPosition = (dishId: string, point: Point) => {
    const rounded = { x: Math.round(point.x), y: Math.round(point.y) };
    setOverride(dishId, rounded);
    const request = updateDish.mutateAsync({
      eventId,
      dishId,
      input: { posX: rounded.x, posY: rounded.y },
    });
    trackEdit(onEditStatus, request);
    const clear = () => clearOverride(dishId);
    request.then(clear, clear);
  };
  const commitRef = useRef(commitPosition);
  commitRef.current = commitPosition;

  // Save keyboard nudges that are still waiting out their delay when the canvas goes away.
  useEffect(() => {
    const pending = keyMoves.current;
    return () => {
      for (const [dishId, entry] of pending) {
        clearTimeout(entry.timer);
        commitRef.current(dishId, entry.point);
      }
      pending.clear();
    };
  }, []);

  const moveHandlers = (dishId: string): DishNodeMoveHandlers => ({
    onPointerDown: (event) => {
      if (event.button !== 0 || latest.current.readOnly) return;
      event.stopPropagation();
      const origin = latest.current.positions.get(dishId);
      if (!origin) return;
      event.currentTarget.setPointerCapture?.(event.pointerId);
      moveDrag.current = {
        dishId,
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        origin,
        last: origin,
        moved: false,
      };
      setDraggingId(dishId);
    },
    onPointerMove: (event: ReactPointerEvent<HTMLElement>) => {
      const drag = moveDrag.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      const screenDx = event.clientX - drag.startX;
      const screenDy = event.clientY - drag.startY;
      if (!Number.isFinite(screenDx + screenDy)) return;
      if (!drag.moved && Math.hypot(screenDx, screenDy) < DRAG_THRESHOLD)
        return;
      drag.moved = true;
      // Screen deltas become world deltas by dividing out the zoom.
      const { scale } = latest.current.viewport;
      drag.last = {
        x: drag.origin.x + screenDx / scale,
        y: drag.origin.y + screenDy / scale,
      };
      setOverride(drag.dishId, drag.last);
    },
    onPointerEnd: (event) => {
      const drag = moveDrag.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      moveDrag.current = null;
      setDraggingId(null);
      event.currentTarget.releasePointerCapture?.(event.pointerId);
      if (!drag.moved || event.type === "pointercancel")
        clearOverride(drag.dishId);
      else commitPosition(drag.dishId, drag.last);
    },
    onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => {
      const direction = ARROW_KEY_DELTAS[event.key];
      if (!direction || latest.current.readOnly) return;
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      event.stopPropagation();
      const pending = keyMoves.current.get(dishId);
      const current = pending?.point ?? latest.current.positions.get(dishId);
      if (!current) return;
      const step = event.shiftKey ? KEY_MOVE_STEP_LARGE : KEY_MOVE_STEP;
      const point = {
        x: current.x + direction.x * step,
        y: current.y + direction.y * step,
      };
      if (pending) clearTimeout(pending.timer);
      setOverride(dishId, point);
      const timer = setTimeout(() => {
        keyMoves.current.delete(dishId);
        commitRef.current(dishId, point);
      }, KEY_MOVE_SAVE_DELAY_MS);
      keyMoves.current.set(dishId, { point, timer });
    },
  });

  const containerPoint = (
    clientX: number,
    clientY: number,
    fallback: Point
  ): Point => {
    const box = containerRef.current?.getBoundingClientRect();
    if (!box || !Number.isFinite(clientX + clientY)) return fallback;
    return { x: clientX - box.left, y: clientY - box.top };
  };

  const startConnect = (
    event: ReactPointerEvent<HTMLElement>,
    dishId: string,
    itemId: string | null
  ) => {
    if (event.button !== 0 || readOnly) return;
    event.preventDefault();
    event.stopPropagation();
    const next: ConnectDrag = {
      dishId,
      itemId,
      pointerId: event.pointerId,
      pointer: containerPoint(event.clientX, event.clientY, { x: 0, y: 0 }),
      targetId: null,
      reason: null,
    };
    connectRef.current = next;
    setConnectDrag(next);
  };

  const connecting = connectDrag !== null;
  useEffect(() => {
    if (!connecting) return;
    const targetOf = (drag: ConnectDrag, targetId: string | null) => ({
      targetId,
      reason: targetId
        ? getConnectBlockReason(
            latest.current.visibleArrows,
            drag.dishId,
            drag.itemId,
            targetId
          )
        : null,
    });
    const onMove = (event: PointerEvent) => {
      const drag = connectRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      const hit = dishIdAtPoint(event.clientX, event.clientY);
      const next = {
        ...drag,
        pointer: containerPoint(event.clientX, event.clientY, drag.pointer),
        ...targetOf(drag, hit === undefined ? drag.targetId : hit),
      };
      connectRef.current = next;
      setConnectDrag(next);
    };
    const onEnd = (event: PointerEvent) => {
      const drag = connectRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      connectRef.current = null;
      setConnectDrag(null);
      if (event.type === "pointercancel") return;
      const hit = dishIdAtPoint(event.clientX, event.clientY);
      const { targetId, reason } = targetOf(
        drag,
        hit === undefined ? drag.targetId : hit
      );
      if (!targetId || reason) return;
      trackEdit(
        onEditStatus,
        addArrow.mutateAsync({
          eventId,
          input: {
            sourceDishId: drag.dishId,
            ...(drag.itemId ? { sourceItemId: drag.itemId } : {}),
            targetDishId: targetId,
          },
        })
      );
    };
    // Capture phase so Escape cancels the drag without closing the plan behind it.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      connectRef.current = null;
      setConnectDrag(null);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onEnd);
    window.addEventListener("pointercancel", onEnd);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("pointercancel", onEnd);
      window.removeEventListener("keydown", onKeyDown, true);
    };
    // The handlers read everything else through refs; only the drag lifecycle matters.
  }, [connecting]);

  return { moveHandlers, startConnect };
}
