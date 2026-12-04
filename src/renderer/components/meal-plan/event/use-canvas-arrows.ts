import { useMemo } from "react";
import { isArrowSatisfied } from "@shared/meal-event-graph";
import type { MealEventGraph } from "@shared/meal-event-types";
import {
  arrowPath,
  portPoint,
  screenToWorld,
  type Rect,
  type Viewport,
} from "./canvas-geometry";
import { getArrowMidpoint } from "./EventArrows";
import type { ConnectDrag } from "./use-canvas-gestures";
import type { useCanvasMeasurements } from "./use-canvas-measurements";

/** Default header-row Y offset (world units from node top) before DOM measurement. */
const FALLBACK_HEADER_PORT_OFFSET = 30;
type Options = {
  liveDishes: MealEventGraph["dishes"];
  measurements: ReturnType<typeof useCanvasMeasurements>["measurements"];
  visibleArrows: MealEventGraph["arrows"];
  graph: MealEventGraph;
  selectedArrowId: string | null;
  dishRects: Map<string, Rect>;
  connectDrag: ConnectDrag | null;
  viewport: Viewport;
  readOnly: boolean;
  selectedDishId: string | null;
  hoveredDishId: string | null;
  focusedDishId: string | null;
};
export function useCanvasArrows({
  liveDishes,
  measurements,
  visibleArrows,
  graph,
  selectedArrowId,
  dishRects,
  connectDrag,
  viewport,
  readOnly,
  selectedDishId,
  hoveredDishId,
  focusedDishId,
}: Options) {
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

  return {
    dishHeaderOffsets,
    selectedArrowMidpoint,
    provisionalPath,
    targetLandingPoint,
    ports,
  };
}
