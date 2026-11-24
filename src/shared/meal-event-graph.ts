import type {
  MealEventArrow,
  MealEventGraph,
  MealEventItem,
  MealEventDishView,
  TaskStatus,
} from "./meal-event-types";

type GraphData = Pick<MealEventGraph, "dishes" | "items" | "arrows">;
type GraphDishesItems = Pick<MealEventGraph, "dishes" | "items">;

export interface BlockedBy {
  sourceDishId: string;
  sourceDishName: string | null;
  sourceItemId: string | null;
  sourceItemText: string | null;
}

export interface DishState {
  locked: boolean;
  blockedBy: BlockedBy[];
  doneCount: number;
  totalCount: number;
}

export interface EventProgress {
  doneCount: number;
  totalCount: number;
  /** 0-1; 0 when there are no tasks. */
  fraction: number;
}

export interface TaskEntry {
  kind: "step" | "dish";
  key: string;
  itemId: string | null;
  dishId: string;
  dishName: string | null;
  text: string;
  dayOffset: number;
  status: TaskStatus;
  blockedBy: BlockedBy | null;
}

export interface DoneTaskEntry {
  kind: "step" | "dish";
  key: string;
  itemId: string | null;
  dishId: string;
  dishName: string | null;
  text: string;
  dayOffset: number;
}

export interface TaskDay {
  /** YYYY-MM-DD */
  date: string;
  isOverdue: boolean;
  isToday: boolean;
  isEventDay: boolean;
  items: TaskEntry[];
  doneItems: DoneTaskEntry[];
}

export interface DishPosition {
  dishId: string;
  posX: number;
  posY: number;
}

export const AUTO_LAYOUT_COLUMN_WIDTH = 340;
export const AUTO_LAYOUT_ROW_HEIGHT = 280;
const AUTO_LAYOUT_FALLBACK_HEIGHT = 240;
const AUTO_LAYOUT_DEFAULT_GAP_Y = 40;

export function isLiveDish(dish: Pick<MealEventDishView, "mealId" | "orphanedAt">): boolean {
  return dish.mealId !== null && dish.orphanedAt === null;
}

export function itemsForDish<T extends MealEventItem>(items: readonly T[], dishId: string): T[] {
  return items.filter((item) => item.dishId === dishId).sort((a, b) => a.sortOrder - b.sortOrder);
}

export function getDishFacts(dish: Pick<MealEventDishView, "servings" | "prepTime" | "cookTime">): [string, string][] {
  const facts: [string, string][] = [];
  if (dish.servings !== null) facts.push(["Servings", String(dish.servings)]);
  if (dish.prepTime !== null) facts.push(["Prep time", `${dish.prepTime} min`]);
  if (dish.cookTime !== null) facts.push(["Cook time", `${dish.cookTime} min`]);
  return facts;
}

const MS_PER_DAY = 86_400_000;

function parseKey(key: string): number {
  const [y, m, d] = key.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

/** Adds (or subtracts) whole days to a YYYY-MM-DD key using UTC maths. */
export function addDaysToKey(key: string, days: number): string {
  const date = new Date(parseKey(key) + days * MS_PER_DAY);
  const y = String(date.getUTCFullYear()).padStart(4, "0");
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function reaches(arrows: readonly MealEventArrow[], from: string, to: string): boolean {
  const seen = new Set<string>();
  const stack = [from];
  while (stack.length > 0) {
    const node = stack.pop() as string;
    if (node === to) return true;
    if (seen.has(node)) continue;
    seen.add(node);
    for (const arrow of arrows) {
      if (arrow.sourceDishId === node) stack.push(arrow.targetDishId);
    }
  }
  return false;
}

/**
 * True when adding sourceDishId -> targetDishId would create a cycle
 * (including a self-arrow). Counts every existing arrow, orphaned dishes included.
 */
export function wouldCreateCycle(
  arrows: readonly Pick<MealEventArrow, "sourceDishId" | "targetDishId">[],
  sourceDishId: string,
  targetDishId: string,
): boolean {
  if (sourceDishId === targetDishId) return true;
  return reaches(arrows as MealEventArrow[], targetDishId, sourceDishId);
}

/** Live (non-orphaned) dish ids that have zero checklist items. */
function steplessLiveDishIds(graph: GraphDishesItems): Set<string> {
  const withItems = new Set(graph.items.map((item) => item.dishId));
  return new Set(
    graph.dishes
      .filter((dish) => dish.mealId !== null && !withItems.has(dish.id))
      .map((dish) => dish.id),
  );
}

/**
 * An anchored arrow is satisfied when its step is done; otherwise every item of
 * the source dish must be done (or, for a live dish with no items, the dish
 * itself must be done). Orphaned or missing sources count as done.
 */
export function isArrowSatisfied(arrow: MealEventArrow, graph: GraphDishesItems): boolean {
  const source = graph.dishes.find((dish) => dish.id === arrow.sourceDishId);
  if (!source || source.mealId === null) return true;
  if (arrow.sourceItemId) {
    const anchor = graph.items.find((item) => item.id === arrow.sourceItemId);
    // A dangling anchor cannot block anything.
    return anchor ? anchor.doneAt !== null : true;
  }
  if (steplessLiveDishIds(graph).has(source.id)) {
    return source.doneAt !== null;
  }
  return graph.items
    .filter((item) => item.dishId === arrow.sourceDishId)
    .every((item) => item.doneAt !== null);
}

/** Arrows between live dishes, minus any arrow that sits on a cycle. */
function effectiveArrows(graph: GraphData): MealEventArrow[] {
  const live = new Set(graph.dishes.filter((dish) => dish.mealId !== null).map((dish) => dish.id));
  const candidates = graph.arrows.filter(
    (arrow) => live.has(arrow.sourceDishId) && live.has(arrow.targetDishId),
  );
  return candidates.filter(
    (arrow) => !reaches(candidates, arrow.targetDishId, arrow.sourceDishId),
  );
}

function blockedByFor(arrow: MealEventArrow, graph: GraphData): BlockedBy {
  const source = graph.dishes.find((dish) => dish.id === arrow.sourceDishId);
  const anchor = arrow.sourceItemId
    ? graph.items.find((item) => item.id === arrow.sourceItemId)
    : undefined;
  return {
    sourceDishId: arrow.sourceDishId,
    sourceDishName: source?.name ?? null,
    sourceItemId: anchor?.id ?? null,
    sourceItemText: anchor?.text ?? null,
  };
}

/** Per live dish: lock state (AND rule over incoming arrows) and task counts. */
export function getDishStates(graph: GraphData): Record<string, DishState> {
  const arrows = effectiveArrows(graph);
  const stepless = steplessLiveDishIds(graph);
  const states: Record<string, DishState> = {};
  for (const dish of graph.dishes) {
    if (dish.mealId === null) continue;
    const items = graph.items.filter((item) => item.dishId === dish.id);
    const blockedBy = arrows
      .filter((arrow) => arrow.targetDishId === dish.id && !isArrowSatisfied(arrow, graph))
      .map((arrow) => blockedByFor(arrow, graph));
    const isStepless = stepless.has(dish.id);
    states[dish.id] = {
      locked: blockedBy.length > 0,
      blockedBy,
      doneCount: isStepless
        ? dish.doneAt !== null
          ? 1
          : 0
        : items.filter((item) => item.doneAt !== null).length,
      totalCount: isStepless ? 1 : items.length,
    };
  }
  return states;
}

function liveItems(graph: GraphData): MealEventItem[] {
  const live = new Set(graph.dishes.filter((dish) => dish.mealId !== null).map((dish) => dish.id));
  return graph.items.filter((item) => live.has(item.dishId));
}

/** Done tasks over all tasks across live dishes (including implicit 0-step dish tasks). */
export function getEventProgress(graph: GraphData): EventProgress {
  const items = liveItems(graph);
  const stepless = steplessLiveDishIds(graph);
  const steplessDishes = graph.dishes.filter((dish) => stepless.has(dish.id));
  const doneCount =
    items.filter((item) => item.doneAt !== null).length +
    steplessDishes.filter((dish) => dish.doneAt !== null).length;
  const totalCount = items.length + steplessDishes.length;
  return { doneCount, totalCount, fraction: totalCount === 0 ? 0 : doneCount / totalCount };
}

const STATUS_ORDER: Record<TaskStatus, number> = { now: 0, next: 1, later: 2 };

interface RawTask {
  kind: "step" | "dish";
  key: string;
  itemId: string | null;
  dishId: string;
  dishName: string | null;
  text: string;
  dayOffset: number;
  date: string;
  doneAt: string | null;
  dishSortOrder: number;
  itemSortOrder: number;
}

/** Builds the day-grouped task list. Dates are YYYY-MM-DD keys. */
export function deriveTaskList(
  graph: GraphData,
  { eventDateKey, todayKey }: { eventDateKey: string; todayKey: string },
): TaskDay[] {
  const states = getDishStates(graph);
  const dishById = new Map(graph.dishes.map((dish) => [dish.id, dish]));
  const items = liveItems(graph);
  const stepless = steplessLiveDishIds(graph);

  const tasks: RawTask[] = [
    ...items.map((item): RawTask => ({
      kind: "step",
      key: `item:${item.id}`,
      itemId: item.id,
      dishId: item.dishId,
      dishName: dishById.get(item.dishId)?.name ?? null,
      text: item.text,
      dayOffset: item.dayOffset,
      date: addDaysToKey(eventDateKey, -item.dayOffset),
      doneAt: item.doneAt,
      dishSortOrder: dishById.get(item.dishId)?.sortOrder ?? 0,
      itemSortOrder: item.sortOrder,
    })),
    ...graph.dishes
      .filter((dish) => stepless.has(dish.id))
      .map((dish): RawTask => ({
        kind: "dish",
        key: `dish:${dish.id}`,
        itemId: null,
        dishId: dish.id,
        dishName: dish.name,
        text: dish.name ?? "Untitled dish",
        dayOffset: 0,
        date: eventDateKey,
        doneAt: dish.doneAt,
        dishSortOrder: dish.sortOrder,
        itemSortOrder: -1,
      })),
  ];

  const undone = tasks.filter((task) => task.doneAt === null);
  const activeDate = undone.length > 0 ? undone.map((task) => task.date).sort()[0] : null;

  const firstUndoneByDish = new Map<string, string>();
  for (const item of [...items]
    .filter((i) => i.doneAt === null)
    .sort((a, b) => a.sortOrder - b.sortOrder)) {
    if (!firstUndoneByDish.has(item.dishId)) firstUndoneByDish.set(item.dishId, item.id);
  }

  const days = new Map<string, TaskDay>();
  const dayFor = (date: string): TaskDay => {
    let day = days.get(date);
    if (!day) {
      day = {
        date,
        isOverdue: date < todayKey,
        isToday: date === todayKey,
        isEventDay: date === eventDateKey,
        items: [],
        doneItems: [],
      };
      days.set(date, day);
    }
    return day;
  };

  const byDishThenItem = (a: RawTask, b: RawTask) =>
    a.dishSortOrder - b.dishSortOrder ||
    (a.kind === "dish" ? 1 : 0) - (b.kind === "dish" ? 1 : 0) ||
    a.itemSortOrder - b.itemSortOrder;

  const entries: { task: RawTask; entry: TaskEntry }[] = [];
  for (const task of undone) {
    const state = states[task.dishId];
    let status: TaskStatus;
    if (state?.locked) status = "later";
    else if (task.date !== activeDate) status = "later";
    else if (task.kind === "dish") status = "now";
    else status = firstUndoneByDish.get(task.dishId) === task.itemId ? "now" : "next";
    entries.push({
      task,
      entry: {
        kind: task.kind,
        key: task.key,
        itemId: task.itemId,
        dishId: task.dishId,
        dishName: task.dishName,
        text: task.text,
        dayOffset: task.dayOffset,
        status,
        blockedBy: state?.locked ? state.blockedBy[0] : null,
      },
    });
  }
  entries.sort(
    (a, b) =>
      STATUS_ORDER[a.entry.status] - STATUS_ORDER[b.entry.status] ||
      byDishThenItem(a.task, b.task),
  );
  for (const { task, entry } of entries) dayFor(task.date).items.push(entry);

  for (const task of tasks.filter((t) => t.doneAt !== null).sort(byDishThenItem)) {
    dayFor(task.date).doneItems.push({
      kind: task.kind,
      key: task.key,
      itemId: task.itemId,
      dishId: task.dishId,
      dishName: task.dishName,
      text: task.text,
      dayOffset: task.dayOffset,
    });
  }

  return [...days.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** Map of dayOffset (> 0) to the count of undone items due at that offset. */
export function getReminderOffsets(graph: GraphData): Record<number, number> {
  const result: Record<number, number> = {};
  for (const item of liveItems(graph)) {
    if (item.doneAt !== null || item.dayOffset <= 0) continue;
    result[item.dayOffset] = (result[item.dayOffset] ?? 0) + 1;
  }
  return result;
}

/**
 * Column = longest-path depth, row = order within the column (by sortOrder).
 * Orphaned dishes and cyclic arrows are ignored.
 */
export function autoLayout(
  graph: GraphData,
  options?: { heights?: ReadonlyMap<string, number>; gapY?: number },
): DishPosition[] {
  const dishes = graph.dishes
    .filter((dish) => dish.mealId !== null)
    .sort((a, b) => a.sortOrder - b.sortOrder);
  const arrows = effectiveArrows(graph);
  const depth = new Map<string, number>();
  const depthOf = (id: string): number => {
    const cached = depth.get(id);
    if (cached !== undefined) return cached;
    const incoming = arrows.filter((arrow) => arrow.targetDishId === id);
    const value = incoming.length === 0 ? 0 : Math.max(...incoming.map((a) => depthOf(a.sourceDishId))) + 1;
    depth.set(id, value);
    return value;
  };

  const heights = options?.heights;
  const hasPositiveHeight = Boolean(
    heights &&
      dishes.some((dish) => {
        const h = heights.get(dish.id);
        return h !== undefined && Number.isFinite(h) && h > 0;
      }),
  );

  if (!hasPositiveHeight) {
    const rows = new Map<number, number>();
    return dishes.map((dish) => {
      const col = depthOf(dish.id);
      const row = rows.get(col) ?? 0;
      rows.set(col, row + 1);
      return {
        dishId: dish.id,
        posX: col * AUTO_LAYOUT_COLUMN_WIDTH,
        posY: row * AUTO_LAYOUT_ROW_HEIGHT,
      };
    });
  }

  const rawGapY = options?.gapY;
  const gapY =
    typeof rawGapY === "number" && Number.isFinite(rawGapY) && rawGapY >= 0
      ? rawGapY
      : AUTO_LAYOUT_DEFAULT_GAP_Y;
  const columnY = new Map<number, number>();
  return dishes.map((dish) => {
    const col = depthOf(dish.id);
    const y = columnY.get(col) ?? 0;
    const measured = heights?.get(dish.id);
    const height =
      measured !== undefined && Number.isFinite(measured) && measured > 0
        ? measured
        : AUTO_LAYOUT_FALLBACK_HEIGHT;
    columnY.set(col, y + Math.round(height) + gapY);
    return {
      dishId: dish.id,
      posX: col * AUTO_LAYOUT_COLUMN_WIDTH,
      posY: y,
    };
  });
}
