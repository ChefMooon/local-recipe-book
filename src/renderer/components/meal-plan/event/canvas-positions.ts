import { autoLayout } from "@shared/meal-event-graph";
import type { MealEventGraph } from "@shared/meal-event-types";

export function getBasePositions(
  graph: MealEventGraph,
  liveDishes: MealEventGraph["dishes"]
) {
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
}
