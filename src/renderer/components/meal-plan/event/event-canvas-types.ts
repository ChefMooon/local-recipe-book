import type { MealEventGraph } from "@shared/meal-event-types";
import type { DishPosition } from "@shared/meal-event-graph";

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
