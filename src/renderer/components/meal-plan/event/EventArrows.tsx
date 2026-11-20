import { isArrowSatisfied } from "@shared/meal-event-graph";
import type {
  MealEventArrow,
  MealEventGraph,
} from "@shared/meal-event-types";
import {
  arrowMidpoint,
  arrowPath,
  portPoint,
  type Point,
  type Rect,
} from "./canvas-geometry";

const MARKER_ID = "event-arrowhead";
const MARKER_ID_SELECTED = "event-arrowhead-selected";
const MARKER_ID_PENDING = "event-arrowhead-pending";
const HIT_STROKE_WIDTH = 16;

/**
 * Y offsets (from the node top, in world units) of each item row, keyed by
 * item id. Arrows anchored to an item start at its row.
 */
type ItemRowOffsets = ReadonlyMap<string, number>;

interface ArrowGeometryInput {
  /** World-space rect of every dish node, keyed by dish id. */
  dishRects: ReadonlyMap<string, Rect>;
  itemRowOffsets?: ItemRowOffsets;
}

export interface EventArrowsProps extends ArrowGeometryInput {
  arrows: readonly MealEventArrow[];
  graph: Pick<MealEventGraph, "dishes" | "items">;
  selectedArrowId: string | null;
  onSelectArrow: (arrowId: string) => void;
}

/** Start (source right port) and end (target left port) of an arrow, or null if a node is missing. */
function getArrowEndpoints(
  arrow: MealEventArrow,
  { dishRects, itemRowOffsets }: ArrowGeometryInput
): { from: Point; to: Point } | null {
  const source = dishRects.get(arrow.sourceDishId);
  const target = dishRects.get(arrow.targetDishId);
  if (!source || !target) return null;
  const rowOffset = arrow.sourceItemId
    ? itemRowOffsets?.get(arrow.sourceItemId)
    : undefined;
  return {
    from: portPoint(source, rowOffset, "right"),
    to: portPoint(target, undefined, "left"),
  };
}

/** Midpoint of an arrow's curve (world space), where the parent places its delete button. */
export function getArrowMidpoint(
  arrow: MealEventArrow,
  input: ArrowGeometryInput
): Point | null {
  const ends = getArrowEndpoints(arrow, input);
  return ends ? arrowMidpoint(ends.from, ends.to) : null;
}

function Marker({ id, color }: { id: string; color: string }) {
  return (
    <marker
      id={id}
      viewBox="0 0 10 10"
      refX="9"
      refY="5"
      markerWidth="8"
      markerHeight="8"
      orient="auto-start-reverse"
      markerUnits="userSpaceOnUse"
    >
      <path d="M 0 0 L 10 5 L 0 10 z" fill={color} />
    </marker>
  );
}

/** World-space arrow layer. Place it inside the transformed world element. */
export function EventArrows({
  arrows,
  graph,
  dishRects,
  itemRowOffsets,
  selectedArrowId,
  onSelectArrow,
}: EventArrowsProps) {
  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute left-0 top-0 overflow-visible"
      width={1}
      height={1}
    >
      <defs>
        <Marker id={MARKER_ID} color="var(--primary)" />
        <Marker id={MARKER_ID_PENDING} color="var(--text-muted)" />
        <Marker id={MARKER_ID_SELECTED} color="var(--accent)" />
      </defs>
      {arrows.map((arrow) => {
        const ends = getArrowEndpoints(arrow, { dishRects, itemRowOffsets });
        if (!ends) return null;
        const d = arrowPath(ends.from, ends.to);
        const selected = arrow.id === selectedArrowId;
        const satisfied = isArrowSatisfied(arrow, graph);
        const stroke = selected
          ? "var(--accent)"
          : satisfied
            ? "var(--primary)"
            : "var(--text-muted)";
        const marker = selected
          ? MARKER_ID_SELECTED
          : satisfied
            ? MARKER_ID
            : MARKER_ID_PENDING;
        return (
          <g key={arrow.id}>
            <path
              d={d}
              fill="none"
              stroke={stroke}
              strokeWidth={selected ? 3 : 2}
              strokeDasharray={satisfied || selected ? undefined : "6 4"}
              markerEnd={`url(#${marker})`}
            />
            <path
              d={d}
              fill="none"
              stroke="transparent"
              strokeWidth={HIT_STROKE_WIDTH}
              className="cursor-pointer"
              style={{ pointerEvents: "stroke" }}
              data-canvas-interactive=""
              onClick={() => onSelectArrow(arrow.id)}
            />
          </g>
        );
      })}
    </svg>
  );
}
