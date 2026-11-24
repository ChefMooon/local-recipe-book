import {
  forwardRef,
  useCallback,
  useContext,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";

import { Button } from "@/components/ui/button";
import { VisualIcon } from "@/components/ui/icon";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { MEAL_EVENT_PLAN_ICON_REGISTRY } from "@/lib/icon-registry";
import {
  useAddMealEventArrow,
  useDeleteMealEventArrow,
  useUpdateMealEventDish,
} from "@/lib/meal-events-api";
import {
  autoLayout,
  getDishStates,
  isArrowSatisfied,
  isLiveDish,
  itemsForDish,
  type DishPosition,
} from "@shared/meal-event-graph";
import type { MealEventGraph } from "@shared/meal-event-types";

import {
  arrowPath,
  fitToBounds,
  FIT_PADDING,
  portPoint,
  screenToWorld,
  type Point,
  type Rect,
  type Size,
} from "./canvas-geometry";
import { ConnectMenu, getConnectBlockReason } from "./ConnectMenu";
import { trackEdit } from "./DishChecklist";
import {
  DISH_NODE_WIDTH,
  DishNode,
  DishNodeActionsContext,
  type DishNodeMoveHandlers,
} from "./DishNode";
import { EventArrows, getArrowMidpoint } from "./EventArrows";
import planStyles from "./event-plan.module.css";
import { useCanvasViewport } from "./use-canvas-viewport";

/** Used until a node has been measured (and in jsdom, which has no layout). */
const FALLBACK_NODE_HEIGHT = 160;
/** Default header-row Y offset (world units from node top) before DOM measurement. */
const FALLBACK_HEADER_PORT_OFFSET = 30;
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

interface MoveDrag {
  dishId: string;
  pointerId: number;
  startX: number;
  startY: number;
  origin: Point;
  last: Point;
  moved: boolean;
}

/** An arrow being dragged out of a port. `pointer` is relative to the canvas container. */
interface ConnectDrag {
  dishId: string;
  itemId: string | null;
  pointerId: number;
  pointer: Point;
  targetId: string | null;
  /** Why the hovered target is not allowed, or null when it is valid. */
  reason: string | null;
}

interface ConnectRequest {
  dishId: string;
  itemId: string | null;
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

export interface EventCanvasProps {
  graph: MealEventGraph;
  readOnly: boolean;
  selectedDishId: string | null;
  onSelect: (dishId: string | null) => void;
  onTickItem: (itemId: string, done: boolean) => void;
  onTickDish: (dishId: string, done: boolean) => void;
  pendingItemId?: string | null;
  pendingDishId?: string | null;
  /** Controlled set of collapsed live dish IDs. Omit for local canvas state. */
  collapsedDishIds?: ReadonlySet<string>;
  /** Collapse/expand a dish when collapse state is controlled by the parent. */
  onToggleCollapse?: (dishId: string) => void;
}

export interface EventCanvasHandle {
  zoomIn: () => void;
  zoomOut: () => void;
  fit: (positionsOverride?: readonly DishPosition[]) => void;
  getNodeHeights: () => ReadonlyMap<string, number>;
}

interface Measurements {
  heights: Map<string, number>;
  rowOffsets: Map<string, number>;
  headerOffsets: Map<string, number>;
}

const EMPTY_MEASUREMENTS: Measurements = {
  heights: new Map(),
  rowOffsets: new Map(),
  headerOffsets: new Map(),
};

function sameMap(
  a: ReadonlyMap<string, number>,
  b: ReadonlyMap<string, number>
): boolean {
  if (a.size !== b.size) return false;
  for (const [key, value] of a) if (b.get(key) !== value) return false;
  return true;
}

export const EventCanvas = forwardRef<EventCanvasHandle, EventCanvasProps>(
  function EventCanvas(
    {
      graph,
      readOnly,
      selectedDishId,
      onSelect,
      onTickItem,
      onTickDish,
      pendingItemId = null,
      pendingDishId = null,
      collapsedDishIds,
      onToggleCollapse,
    },
    ref
  ) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const slotRefs = useRef(new Map<string, HTMLElement>());
    const [size, setSize] = useState<Size>({ width: 0, height: 0 });
    const [measurements, setMeasurements] =
      useState<Measurements>(EMPTY_MEASUREMENTS);
    const [selectedArrowId, setSelectedArrowId] = useState<string | null>(null);
    const [uncontrolledCollapsedDishIds, setUncontrolledCollapsedDishIds] =
      useState<ReadonlySet<string>>(() => new Set());
    const effectiveCollapsedDishIds =
      collapsedDishIds ?? uncontrolledCollapsedDishIds;
    const handleToggleCollapse = useCallback(
      (dishId: string) => {
        if (collapsedDishIds === undefined) {
          setUncontrolledCollapsedDishIds((current) => {
            const next = new Set(current);
            if (next.has(dishId)) next.delete(dishId);
            else next.add(dishId);
            return next;
          });
        }
        onToggleCollapse?.(dishId);
      },
      [collapsedDishIds, onToggleCollapse]
    );
    const didInitialFit = useRef(false);

    const {
      viewport,
      setViewport,
      surfaceProps,
      worldStyle,
      zoomIn,
      zoomOut,
      fit,
      reveal,
    } = useCanvasViewport({ size });
    const {
      ref: viewportSurfaceRef,
      style: surfaceStyle,
      ...surfaceHandlers
    } = surfaceProps;
    const canvasSurfaceStyle = {
      ...surfaceStyle,
      "--canvas-x": `${viewport.x}px`,
      "--canvas-y": `${viewport.y}px`,
      "--canvas-grid": `${Math.max(14, Math.min(48, 24 * viewport.scale))}px`,
    } as CSSProperties;
    const { onEditStatus } = useContext(DishNodeActionsContext);
    const updateDish = useUpdateMealEventDish();
    const addArrow = useAddMealEventArrow();
    const deleteArrow = useDeleteMealEventArrow();
    const eventId = graph.event.id;

    // Positions shown while a node is being dragged or nudged, until its save settles.
    const [overrides, setOverrides] = useState<ReadonlyMap<string, Point>>(
      new Map()
    );
    const [draggingId, setDraggingId] = useState<string | null>(null);
    const [hoveredDishId, setHoveredDishId] = useState<string | null>(null);
    const [hoveredPort, setHoveredPort] = useState<{
      dishId: string;
      itemId: string;
    } | null>(null);
    const [focusedDishId, setFocusedDishId] = useState<string | null>(null);
    const [connectDrag, setConnectDrag] = useState<ConnectDrag | null>(null);
    const [connectRequest, setConnectRequest] = useState<ConnectRequest | null>(
      null
    );
    const moveDrag = useRef<MoveDrag | null>(null);
    const connectRef = useRef<ConnectDrag | null>(null);
    const keyMoves = useRef(
      new Map<string, { point: Point; timer: ReturnType<typeof setTimeout> }>()
    );

    const liveDishes = useMemo(
      () =>
        graph.dishes
          .filter(isLiveDish)
          .sort((a, b) => a.sortOrder - b.sortOrder),
      [graph.dishes]
    );
    const states = useMemo(() => getDishStates(graph), [graph]);

    const basePositions = useMemo(() => {
      const auto = new Map(
        autoLayout(graph).map((position) => [position.dishId, position])
      );
      const result = new Map<string, { x: number; y: number }>();
      for (const dish of liveDishes) {
        if (dish.posX !== null && dish.posY !== null) {
          result.set(dish.id, { x: dish.posX, y: dish.posY });
        } else {
          const fallback = auto.get(dish.id);
          result.set(dish.id, {
            x: fallback?.posX ?? 0,
            y: fallback?.posY ?? 0,
          });
        }
      }
      return result;
    }, [graph, liveDishes]);

    const positions = useMemo(() => {
      if (overrides.size === 0) return basePositions;
      const result = new Map(basePositions);
      for (const [dishId, point] of overrides)
        if (result.has(dishId)) result.set(dishId, point);
      return result;
    }, [basePositions, overrides]);

    const dishRects = useMemo(() => {
      const rects = new Map<string, Rect>();
      for (const [dishId, position] of positions) {
        rects.set(dishId, {
          x: position.x,
          y: position.y,
          width: DISH_NODE_WIDTH,
          height: measurements.heights.get(dishId) || FALLBACK_NODE_HEIGHT,
        });
      }
      return rects;
    }, [positions, measurements.heights]);

    const measure = useCallback(() => {
      const heights = new Map<string, number>();
      const rowOffsets = new Map<string, number>();
      const headerOffsets = new Map<string, number>();
      for (const [dishId, element] of slotRefs.current) {
        heights.set(dishId, element.offsetHeight);
        const header = element.querySelector<HTMLElement>(
          "[data-dish-header-anchor]"
        );
        if (header && header.offsetHeight > 0) {
          headerOffsets.set(dishId, header.offsetTop + header.offsetHeight / 2);
        }
        element
          .querySelectorAll<HTMLElement>("[data-item-id]")
          .forEach((row) => {
            const itemId = row.dataset.itemId;
            if (itemId)
              rowOffsets.set(itemId, row.offsetTop + row.offsetHeight / 2);
          });
      }
      setMeasurements((current) =>
        sameMap(current.heights, heights) &&
        sameMap(current.rowOffsets, rowOffsets) &&
        sameMap(current.headerOffsets, headerOffsets)
          ? current
          : { heights, rowOffsets, headerOffsets }
      );
    }, []);

    // Re-measure after every render that can change node content or position.
    useLayoutEffect(() => {
      measure();
    }, [measure, graph, positions, effectiveCollapsedDishIds]);

    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;
      const update = () => {
        const box = container.getBoundingClientRect();
        setSize((current) =>
          current.width === box.width && current.height === box.height
            ? current
            : { width: box.width, height: box.height }
        );
      };
      update();
      if (typeof ResizeObserver === "undefined") return;
      const observer = new ResizeObserver(update);
      observer.observe(container);
      const nodeObserver = new ResizeObserver(measure);
      for (const element of slotRefs.current.values())
        nodeObserver.observe(element);
      return () => {
        observer.disconnect();
        nodeObserver.disconnect();
      };
    }, [measure, liveDishes]);

    const rectList = useMemo(() => [...dishRects.values()], [dishRects]);

    // Fit once, without animation, as soon as the container and nodes have a size.
    useLayoutEffect(() => {
      if (didInitialFit.current || size.width === 0 || size.height === 0)
        return;
      if (rectList.length === 0 || measurements.heights.size === 0) return;
      didInitialFit.current = true;
      setViewport(fitToBounds(rectList, size, FIT_PADDING));
    }, [measurements.heights.size, rectList, setViewport, size]);

    useImperativeHandle(
      ref,
      () => ({
        zoomIn,
        zoomOut,
        fit: (positionsOverride?: readonly DishPosition[]) => {
          if (!positionsOverride) {
            fit(rectList);
            return;
          }
          const rects: Rect[] = positionsOverride.map((position) => ({
            x: position.posX,
            y: position.posY,
            width: DISH_NODE_WIDTH,
            height:
              measurements.heights.get(position.dishId) || FALLBACK_NODE_HEIGHT,
          }));
          fit(rects);
        },
        getNodeHeights: () => measurements.heights,
      }),
      [fit, measurements.heights, rectList, zoomIn, zoomOut]
    );

    const registerSlot = (dishId: string) => (element: HTMLElement | null) => {
      if (element) slotRefs.current.set(dishId, element);
      else slotRefs.current.delete(dishId);
    };

    const visibleArrows = useMemo(
      () =>
        graph.arrows.filter(
          (arrow) =>
            dishRects.has(arrow.sourceDishId) &&
            dishRects.has(arrow.targetDishId)
        ),
      [dishRects, graph.arrows]
    );

    // Latest values for handlers that outlive a render (window listeners, timers).
    const latest = useRef({ viewport, positions, visibleArrows, readOnly });
    latest.current = { viewport, positions, visibleArrows, readOnly };

    useEffect(() => {
      if (!readOnly) return;
      setHoveredPort(null);
      setHoveredDishId(null);
      connectRef.current = null;
      setConnectDrag(null);
    }, [readOnly]);

    useEffect(() => {
      if (!hoveredPort) return;
      if (
        effectiveCollapsedDishIds.has(hoveredPort.dishId) ||
        !graph.items.some((item) => item.id === hoveredPort.itemId)
      ) {
        setHoveredPort(null);
      }
    }, [effectiveCollapsedDishIds, graph.items, hoveredPort]);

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

    const removeArrow = (arrowId: string) => {
      if (readOnly) return;
      setSelectedArrowId(null);
      trackEdit(onEditStatus, deleteArrow.mutateAsync({ eventId, arrowId }));
    };

    const onSurfaceKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
      if (event.target !== event.currentTarget) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (
        (event.key === "Delete" || event.key === "Backspace") &&
        selectedArrowId
      ) {
        event.preventDefault();
        removeArrow(selectedArrowId);
      } else if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        zoomIn();
      } else if (event.key === "-" || event.key === "_") {
        event.preventDefault();
        zoomOut();
      } else if (event.key === "0") {
        event.preventDefault();
        fit(rectList);
      }
    };

    const dishHeaderOffsets = useMemo(() => {
      const offsets = new Map<string, number>();
      for (const dish of liveDishes) {
        offsets.set(
          dish.id,
          measurements.headerOffsets.get(dish.id) ?? FALLBACK_HEADER_PORT_OFFSET
        );
      }
      return offsets;
    }, [liveDishes, measurements.headerOffsets]);

    const portArrowStatus = useMemo(() => {
      const status = new Map<string, "satisfied" | "pending">();
      for (const arrow of visibleArrows) {
        const sourceItemIsVisible =
          arrow.sourceItemId !== null &&
          measurements.rowOffsets.has(arrow.sourceItemId);
        const key = sourceItemIsVisible
          ? (arrow.sourceItemId as string)
          : arrow.sourceDishId;
        const satisfied = isArrowSatisfied(arrow, graph);
        const existing = status.get(key);
        if (!existing) {
          status.set(key, satisfied ? "satisfied" : "pending");
        } else if (!satisfied) {
          status.set(key, "pending");
        }
      }
      return status;
    }, [graph, measurements.rowOffsets, visibleArrows]);

    const selectedArrow = selectedArrowId
      ? visibleArrows.find((arrow) => arrow.id === selectedArrowId)
      : undefined;
    const selectedArrowMidpoint = selectedArrow
      ? getArrowMidpoint(selectedArrow, {
          dishRects,
          itemRowOffsets: measurements.rowOffsets,
          dishHeaderOffsets,
        })
      : null;

    const provisionalPath = (() => {
      if (!connectDrag) return null;
      const source = dishRects.get(connectDrag.dishId);
      if (!source) return null;
      const from = portPoint(
        source,
        connectDrag.itemId
          ? (measurements.rowOffsets.get(connectDrag.itemId) ??
            dishHeaderOffsets.get(connectDrag.dishId))
          : dishHeaderOffsets.get(connectDrag.dishId),
        "right"
      );
      const to = screenToWorld(viewport, connectDrag.pointer);
      return { d: arrowPath(from, to), to };
    })();

    const targetLandingPoint = (() => {
      if (!connectDrag?.targetId || connectDrag.reason) return null;
      const targetRect = dishRects.get(connectDrag.targetId);
      if (!targetRect) return null;
      return portPoint(
        targetRect,
        dishHeaderOffsets.get(connectDrag.targetId),
        "left"
      );
    })();

    const ports = readOnly
      ? []
      : liveDishes.flatMap((dish) => {
          const rect = dishRects.get(dish.id);
          if (!rect) return [];
          const name = dish.name ?? "Untitled dish";
          const dishActive =
            dish.id === selectedDishId ||
            dish.id === hoveredDishId ||
            dish.id === focusedDishId ||
            connectDrag?.dishId === dish.id;
          const entries = [
            {
              key: dish.id,
              itemId: null as string | null,
              label: `Start arrow from ${name}`,
              point: portPoint(rect, dishHeaderOffsets.get(dish.id), "right"),
              visible: true,
              arrowStatus: portArrowStatus.get(dish.id) ?? null,
            },
          ];
          for (const item of graph.items.filter(
            (entry) => entry.dishId === dish.id
          )) {
            const offset = measurements.rowOffsets.get(item.id);
            if (offset === undefined) continue;
            const arrowStatus = portArrowStatus.get(item.id) ?? null;
            entries.push({
              key: item.id,
              itemId: item.id,
              label: `Start arrow from step ${item.text}`,
              point: portPoint(rect, offset, "right"),
              visible: dishActive || arrowStatus !== null,
              arrowStatus,
            });
          }
          return entries.map((entry) => ({ ...entry, dishId: dish.id }));
        });

    return (
      <div className={planStyles.view} ref={containerRef}>
        <div
          {...surfaceHandlers}
          aria-label="Plan canvas"
          className={planStyles.surface}
          data-testid="event-canvas-surface"
          onKeyDown={onSurfaceKeyDown}
          ref={viewportSurfaceRef}
          role="group"
          style={canvasSurfaceStyle}
          tabIndex={0}
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              onSelect(null);
              setSelectedArrowId(null);
            }
          }}
        >
          <div
            className={planStyles.world}
            data-scale={viewport.scale}
            style={worldStyle}
          >
            <EventArrows
              arrows={visibleArrows}
              dishHeaderOffsets={dishHeaderOffsets}
              dishRects={dishRects}
              graph={graph}
              itemRowOffsets={measurements.rowOffsets}
              onSelectArrow={(arrowId) => {
                setSelectedArrowId(arrowId);
                onSelect(null);
              }}
              selectedArrowId={selectedArrowId}
            />
            {liveDishes.map((dish) => {
              const position = positions.get(dish.id) ?? { x: 0, y: 0 };
              const state = states[dish.id];
              if (!state) return null;
              return (
                <div
                  className={planStyles.nodeSlot}
                  data-canvas-interactive=""
                  data-dish-slot={dish.id}
                  key={dish.id}
                  onBlur={(event) => {
                    const next = event.relatedTarget as Node | null;
                    if (next && event.currentTarget.contains(next)) return;
                    setFocusedDishId((current) =>
                      current === dish.id ? null : current
                    );
                  }}
                  onFocus={() => {
                    setFocusedDishId(dish.id);
                    // Pressing the Move handle focuses it; do not pan under the drag.
                    if (moveDrag.current) return;
                    const rect = dishRects.get(dish.id);
                    if (rect) reveal(rect);
                  }}
                  onPointerEnter={() => setHoveredDishId(dish.id)}
                  onPointerLeave={(event) => {
                    const next = event.relatedTarget;
                    if (
                      next instanceof Element &&
                      next.closest(`[data-port-dish="${dish.id}"]`)
                    ) {
                      return;
                    }
                    setHoveredDishId((current) =>
                      current === dish.id ? null : current
                    );
                  }}
                  ref={registerSlot(dish.id)}
                  style={{
                    left: position.x,
                    top: position.y,
                    zIndex: dish.id === draggingId ? 2 : undefined,
                  }}
                >
                  <DishNode
                    connectMenu={
                      <ConnectMenu
                        dish={dish}
                        disabled={readOnly}
                        eventId={eventId}
                        graph={graph}
                        initialItemId={
                          connectRequest?.dishId === dish.id
                            ? connectRequest.itemId
                            : null
                        }
                        onOpenChange={(open) =>
                          setConnectRequest((current) =>
                            open
                              ? { dishId: dish.id, itemId: null }
                              : current?.dishId === dish.id
                                ? null
                                : current
                          )
                        }
                        open={connectRequest?.dishId === dish.id}
                      />
                    }
                    connectState={
                      connectDrag?.targetId === dish.id
                        ? connectDrag.reason
                          ? "invalid"
                          : "valid"
                        : null
                    }
                    dish={dish}
                    dragging={dish.id === draggingId}
                    collapsed={effectiveCollapsedDishIds.has(dish.id)}
                    highlightedItemId={
                      readOnly
                        ? null
                        : connectDrag?.dishId === dish.id
                          ? connectDrag.itemId
                          : hoveredPort?.dishId === dish.id
                            ? hoveredPort.itemId
                            : null
                    }
                    items={itemsForDish(graph.items, dish.id)}
                    move={readOnly ? undefined : moveHandlers(dish.id)}
                    onSelect={(dishId) => {
                      setSelectedArrowId(null);
                      onSelect(dishId);
                    }}
                    onTick={onTickItem}
                    onTickDish={onTickDish}
                    onLayoutChange={measure}
                    onToggleCollapse={handleToggleCollapse}
                    pendingDish={pendingDishId === dish.id}
                    pendingItemId={pendingItemId}
                    readOnly={readOnly}
                    selected={dish.id === selectedDishId}
                    state={state}
                  />
                </div>
              );
            })}
            {provisionalPath ? (
              <svg
                aria-hidden="true"
                className="pointer-events-none absolute left-0 top-0 overflow-visible"
                data-testid="provisional-arrow"
                height={1}
                width={1}
              >
                <path
                  className={
                    connectDrag?.reason
                      ? planStyles.provisionalPathInvalid
                      : planStyles.provisionalPath
                  }
                  d={provisionalPath.d}
                  fill="none"
                  strokeDasharray="6 4"
                  strokeWidth={2}
                />
                <circle
                  className={
                    connectDrag?.reason
                      ? planStyles.provisionalDotInvalid
                      : planStyles.provisionalDot
                  }
                  cx={provisionalPath.to.x}
                  cy={provisionalPath.to.y}
                  r={4}
                />
              </svg>
            ) : null}
            {ports.map((port) => {
              const isStep = port.itemId !== null;
              const isActive =
                connectDrag?.dishId === port.dishId &&
                connectDrag.itemId === port.itemId;
              const portClasses = [
                planStyles.port,
                isStep ? planStyles.portStep : planStyles.portDish,
                !port.visible ? planStyles.portStepHidden : "",
                port.arrowStatus === "satisfied"
                  ? planStyles.portConnectedSatisfied
                  : port.arrowStatus === "pending"
                    ? planStyles.portConnectedPending
                    : "",
                isActive ? planStyles.portActive : "",
              ]
                .filter(Boolean)
                .join(" ");
              return (
                <div
                  aria-label={port.label}
                  className={portClasses}
                  data-canvas-interactive=""
                  data-port=""
                  data-port-dish={port.dishId}
                  data-port-kind={isStep ? "step" : "dish"}
                  data-port-status={port.arrowStatus ?? "idle"}
                  data-port-visible={port.visible ? "true" : "false"}
                  key={port.key}
                  onKeyDown={(event) => {
                    if (event.key !== "Enter") return;
                    event.preventDefault();
                    event.stopPropagation();
                    setConnectRequest({
                      dishId: port.dishId,
                      itemId: port.itemId,
                    });
                  }}
                  onPointerDown={(event) =>
                    startConnect(event, port.dishId, port.itemId)
                  }
                  onPointerEnter={() => {
                    setHoveredDishId(port.dishId);
                    if (port.itemId) {
                      setHoveredPort({
                        dishId: port.dishId,
                        itemId: port.itemId,
                      });
                    }
                  }}
                  onPointerLeave={(event) => {
                    if (port.itemId) {
                      setHoveredPort((current) =>
                        current?.itemId === port.itemId ? null : current
                      );
                    }
                    const next = event.relatedTarget;
                    if (
                      next instanceof Element &&
                      (next.closest(`[data-dish-slot="${port.dishId}"]`) ||
                        next.closest(`[data-port-dish="${port.dishId}"]`))
                    ) {
                      return;
                    }
                    setHoveredDishId((current) =>
                      current === port.dishId ? null : current
                    );
                  }}
                  role="button"
                  style={{ left: port.point.x, top: port.point.y }}
                  tabIndex={-1}
                  title="Drag to another dish to connect, or press Enter"
                />
              );
            })}
            {targetLandingPoint ? (
              <div
                aria-hidden="true"
                className={planStyles.targetPort}
                data-testid="connect-target-port"
                style={{
                  left: targetLandingPoint.x,
                  top: targetLandingPoint.y,
                }}
              />
            ) : null}
            {selectedArrowMidpoint && !readOnly ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    aria-label="Remove arrow"
                    className={planStyles.arrowRemove}
                    data-canvas-interactive=""
                    onClick={() =>
                      selectedArrowId && removeArrow(selectedArrowId)
                    }
                    size="icon"
                    style={{
                      left: selectedArrowMidpoint.x,
                      top: selectedArrowMidpoint.y,
                    }}
                    type="button"
                    variant="outline"
                  >
                    <VisualIcon
                      aria-hidden="true"
                      icon={MEAL_EVENT_PLAN_ICON_REGISTRY.delete}
                      size={18}
                    />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Remove arrow</TooltipContent>
              </Tooltip>
            ) : null}
          </div>
        </div>
        {connectDrag?.reason ? (
          <div
            className={planStyles.connectHint}
            role="status"
            style={{
              left: connectDrag.pointer.x + 14,
              top: connectDrag.pointer.y + 14,
            }}
          >
            {connectDrag.reason}
          </div>
        ) : null}
        {liveDishes.length === 0 ? (
          <div className={planStyles.centered}>
            <p className="m-0">No dishes yet</p>
          </div>
        ) : null}
      </div>
    );
  }
);
