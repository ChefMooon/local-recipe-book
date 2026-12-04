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
  getDishStates,
  isLiveDish,
  itemsForDish,
  type DishPosition,
} from "@shared/meal-event-graph";

import {
  fitToBounds,
  FIT_PADDING,
  type Point,
  type Rect,
} from "./canvas-geometry";
import { ConnectMenu } from "./ConnectMenu";
import { trackEdit } from "./DishChecklist";
import {
  DISH_NODE_WIDTH,
  DishNode,
  DishNodeActionsContext,
} from "./DishNode";
import { EventArrows } from "./EventArrows";
import planStyles from "./event-plan.module.css";
import type { EventCanvasProps, EventCanvasHandle } from "./event-canvas-types";
import { useCanvasViewport } from "./use-canvas-viewport";
import { useCanvasMeasurements } from "./use-canvas-measurements";
import { getBasePositions } from "./canvas-positions";
import { useCanvasArrows } from "./use-canvas-arrows";
import { useCanvasGestures, type MoveDrag, type ConnectDrag } from "./use-canvas-gestures";

/** Used until a node has been measured (and in jsdom, which has no layout). */
const FALLBACK_NODE_HEIGHT = 160;
interface ConnectRequest {
  dishId: string;
  itemId: string | null;
}

export type { EventCanvasProps, EventCanvasHandle } from "./event-canvas-types";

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


    const liveDishes = useMemo(
      () =>
        graph.dishes
          .filter(isLiveDish)
          .sort((a, b) => a.sortOrder - b.sortOrder),
      [graph.dishes]
    );
    const states = useMemo(() => getDishStates(graph), [graph]);

    const basePositions = useMemo(() => getBasePositions(graph, liveDishes), [graph, liveDishes]);

    const positions = useMemo(() => {
      if (overrides.size === 0) return basePositions;
      const result = new Map(basePositions);
      for (const [dishId, point] of overrides)
        if (result.has(dishId)) result.set(dishId, point);
      return result;
    }, [basePositions, overrides]);

    const { containerRef, slotRefs, size, measurements, measure } = useCanvasMeasurements(
      graph, positions, effectiveCollapsedDishIds, liveDishes
    );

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

    const { moveHandlers, startConnect } = useCanvasGestures({
      latest, moveDrag, connectRef, setOverrides, setDraggingId,
      setConnectDrag, connectDrag, containerRef, readOnly, updateDish,
      addArrow, eventId, onEditStatus,
    });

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

    const { dishHeaderOffsets, selectedArrowMidpoint, provisionalPath,
      targetLandingPoint, ports } = useCanvasArrows({ liveDishes, measurements,
      visibleArrows, graph, selectedArrowId, dishRects, connectDrag, viewport,
      readOnly, selectedDishId, hoveredDishId, focusedDishId });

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
