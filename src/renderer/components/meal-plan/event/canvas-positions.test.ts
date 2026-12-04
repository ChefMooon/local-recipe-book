import { expect, it, vi } from "vitest";
import type { MealEventGraph } from "@shared/meal-event-types";

vi.mock("@shared/meal-event-graph", () => ({
  autoLayout: () => [{ dishId: "auto", posX: 80, posY: 90 }],
}));

import { getBasePositions } from "./canvas-positions";

it("uses saved positions and falls back to automatic layout", () => {
  const dishes = [
    { id: "saved", posX: 12, posY: 34 },
    { id: "auto", posX: null, posY: null },
    { id: "missing", posX: null, posY: null },
  ] as MealEventGraph["dishes"];
  const graph = { dishes } as MealEventGraph;
  expect([...getBasePositions(graph, dishes)]).toEqual([
    ["saved", { x: 12, y: 34 }],
    ["auto", { x: 80, y: 90 }],
    ["missing", { x: 0, y: 0 }],
  ]);
});
