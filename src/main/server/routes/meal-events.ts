import { Hono, type Context } from "hono";
import type { z } from "zod";
import {
  AddMealEventArrowSchema,
  AddMealEventDishesSchema,
  AddMealEventItemSchema,
  CreateMealEventSchema,
  RelinkMealEventDishSchema,
  ReorderMealEventItemsSchema,
  UpdateMealEventArrowSchema,
  UpdateMealEventDishSchema,
  UpdateMealEventItemSchema,
  UpdateMealEventLayoutSchema,
  UpdateMealEventSchema,
} from "@shared/schemas/meal-event-schemas";
import { mealEventService } from "../services.js";
import { MealEventConflictError, MealEventNotFoundError } from "../services/meal-event-service.js";
import { DAY_PATTERN } from "@shared/schemas/meal-event-schemas";

export const mealEventsRoutes = new Hono();


function validationError(c: Context, error: z.ZodError) {
  return c.json({ error: "Invalid meal event payload", issues: error.flatten() }, 400);
}

/** Runs a service call and maps the typed service errors to 404 / 409. Anything else is rethrown. */
async function respond<T>(c: Context, run: () => Promise<T>) {
  try {
    return c.json({ data: await run() });
  } catch (error) {
    if (error instanceof MealEventNotFoundError) return c.json({ error: error.message }, 404);
    if (error instanceof MealEventConflictError) return c.json({ error: error.message }, 409);
    throw error;
  }
}

/** Parses the JSON body with a zod schema and runs the handler, or answers 400. */
async function withBody<S extends z.ZodTypeAny>(
  c: Context,
  schema: S,
  run: (input: z.infer<S>) => Promise<unknown>
) {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON body" }, 400);
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return validationError(c, parsed.error);
  return respond(c, () => run(parsed.data));
}

mealEventsRoutes.get("/meal-events", async (c) => {
  const from = c.req.query("from");
  const to = c.req.query("to");
  if (!from || !to || !DAY_PATTERN.test(from) || !DAY_PATTERN.test(to)) {
    return c.json({ error: "from and to must be YYYY-MM-DD dates" }, 400);
  }
  return respond(c, () => mealEventService.listEventsInRange(from, to));
});

mealEventsRoutes.post("/meal-events", (c) =>
  withBody(c, CreateMealEventSchema, (input) => mealEventService.createEvent(input))
);

// Registered before the "/meal-events/:id/..." routes so "dishes" is never read as an event id.
mealEventsRoutes.post("/meal-events/dishes/:dishId/relink", (c) =>
  withBody(c, RelinkMealEventDishSchema, (input) =>
    mealEventService.relinkDish(c.req.param("dishId"), input.mealId)
  )
);

mealEventsRoutes.get("/meal-events/:id", (c) =>
  respond(c, () => mealEventService.getEventGraph(c.req.param("id")))
);

mealEventsRoutes.patch("/meal-events/:id", (c) =>
  withBody(c, UpdateMealEventSchema, (input) =>
    mealEventService.updateEvent(c.req.param("id"), input)
  )
);

mealEventsRoutes.delete("/meal-events/:id", (c) =>
  respond(c, async () => {
    await mealEventService.deleteEvent(c.req.param("id"));
    return { deleted: true };
  })
);

mealEventsRoutes.post("/meal-events/:id/dishes", (c) =>
  withBody(c, AddMealEventDishesSchema, (input) =>
    mealEventService.addDishes(c.req.param("id"), input.mealIds)
  )
);

mealEventsRoutes.patch("/meal-events/:id/layout", (c) =>
  withBody(c, UpdateMealEventLayoutSchema, async (input) => {
    await mealEventService.updateLayout(c.req.param("id"), input);
    return { updated: input.positions.length };
  })
);

mealEventsRoutes.delete("/meal-events/:id/dishes/:dishId", (c) =>
  respond(c, async () => {
    await mealEventService.removeDish(c.req.param("id"), c.req.param("dishId"));
    return { deleted: true };
  })
);

mealEventsRoutes.patch("/meal-events/:id/dishes/:dishId", (c) =>
  withBody(c, UpdateMealEventDishSchema, (input) =>
    mealEventService.updateDish(c.req.param("id"), c.req.param("dishId"), input)
  )
);

mealEventsRoutes.post("/meal-events/:id/dishes/:dishId/reset-checklist", (c) =>
  respond(c, () => mealEventService.resetDishChecklist(c.req.param("id"), c.req.param("dishId")))
);

mealEventsRoutes.post("/meal-events/:id/dishes/:dishId/items", (c) =>
  withBody(c, AddMealEventItemSchema, (input) =>
    mealEventService.addItem(c.req.param("id"), c.req.param("dishId"), input)
  )
);

mealEventsRoutes.patch("/meal-events/:id/dishes/:dishId/items/reorder", (c) =>
  withBody(c, ReorderMealEventItemsSchema, (input) =>
    mealEventService.reorderItems(c.req.param("id"), c.req.param("dishId"), input.itemIds)
  )
);

mealEventsRoutes.patch("/meal-events/:id/items/:itemId", (c) =>
  withBody(c, UpdateMealEventItemSchema, (input) =>
    mealEventService.updateItem(c.req.param("id"), c.req.param("itemId"), input)
  )
);

mealEventsRoutes.delete("/meal-events/:id/items/:itemId", (c) =>
  respond(c, async () => {
    await mealEventService.deleteItem(c.req.param("id"), c.req.param("itemId"));
    return { deleted: true };
  })
);

mealEventsRoutes.post("/meal-events/:id/arrows", (c) =>
  withBody(c, AddMealEventArrowSchema, (input) =>
    mealEventService.addArrow(c.req.param("id"), input)
  )
);

mealEventsRoutes.patch("/meal-events/:id/arrows/:arrowId", (c) =>
  withBody(c, UpdateMealEventArrowSchema, (input) =>
    mealEventService.updateArrow(c.req.param("id"), c.req.param("arrowId"), input)
  )
);

mealEventsRoutes.delete("/meal-events/:id/arrows/:arrowId", (c) =>
  respond(c, async () => {
    await mealEventService.deleteArrow(c.req.param("id"), c.req.param("arrowId"));
    return { deleted: true };
  })
);
