import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type {
  MealEventDishView,
  MealEventGraph,
} from "@shared/meal-event-types";
import type { Point, Size } from "./canvas-geometry";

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

export function useCanvasMeasurements(
  graph: MealEventGraph,
  positions: ReadonlyMap<string, Point>,
  effectiveCollapsedDishIds: ReadonlySet<string>,
  liveDishes: readonly MealEventDishView[]
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const slotRefs = useRef(new Map<string, HTMLElement>());
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  const [measurements, setMeasurements] =
    useState<Measurements>(EMPTY_MEASUREMENTS);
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
      element.querySelectorAll<HTMLElement>("[data-item-id]").forEach((row) => {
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

  return { containerRef, slotRefs, size, measurements, measure };
}
