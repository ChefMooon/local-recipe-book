import { Hono, type Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import {
  CreateRecipeInputSchema,
  IngestProgressEventSchema,
  UpdateRecipeInputSchema,
  RecipeExportJsonSchema,
  type RecipeFilters,
} from "../core-index";
import { UpdateIngredientWeightInputSchema } from "../schemas/recipe-schemas";
import { ReimportApplyInputSchema } from "../schemas/recipe-schemas";
import {
  RECIPE_SEARCH_SORT_MODE_VALUES,
  RECIPE_SORT_BY_VALUES,
  RECIPE_SORT_ORDER_VALUES,
  type RecipeSearchSortModeValue,
  type RecipeSortByValue,
  type RecipeSortOrderValue,
} from "@shared/api/constants";
import { z } from "zod";
import { mealService, recipeService } from "../services.js";

export const recipesRoutes = new Hono();

function isRecipeSortByValue(value: string): value is RecipeSortByValue {
  return (RECIPE_SORT_BY_VALUES as readonly string[]).includes(value);
}

function isRecipeSortOrderValue(value: string): value is RecipeSortOrderValue {
  return (RECIPE_SORT_ORDER_VALUES as readonly string[]).includes(value);
}

function isRecipeSearchSortModeValue(
  value: string
): value is RecipeSearchSortModeValue {
  return (RECIPE_SEARCH_SORT_MODE_VALUES as readonly string[]).includes(value);
}

function toRecipeErrorResponse(
  error: unknown,
  fallbackMessage: string,
  fallbackCode: string
): {
  body:
    | {
        error: string;
        code: string;
        reason: string;
        existing: unknown;
      }
    | {
        error: string;
        code: string;
      };
  status: ContentfulStatusCode;
} {
  if (
    error instanceof Error &&
    "code" in error &&
    "reason" in error &&
    "existing" in error &&
    (error as { code?: unknown }).code &&
    (error as { reason?: unknown }).reason &&
    (error as { existing?: unknown }).existing
  ) {
    return {
      body: {
        error: error.message,
        code: (error as { code: string }).code,
        reason: (error as { reason: string }).reason,
        existing: (error as { existing: unknown }).existing,
      },
      status: 409,
    };
  }

  return {
    body: {
      error: error instanceof Error ? error.message : fallbackMessage,
      code: fallbackCode,
    },
    status: 400,
  };
}

function parseFilters(c: Context): RecipeFilters {
  const origin = c.req.query("origin");
  const cuisine = c.req.query("cuisine");
  const difficulty = c.req.query("difficulty");
  const maxCookTime = c.req.query("maxCookTime");
  const favourite = c.req.query("favourite");
  const rating = c.req.query("rating");
  const tags = c.req.query("tags")
    ?.split(",")
    .map((v) => v.trim())
    .filter(Boolean);
  const sortBy = c.req.query("sortBy");
  const sortOrder = c.req.query("sortOrder");
  const searchSortMode = c.req.query("searchSortMode");

  return {
    origin:
      origin === "manual" || origin === "imported"
        ? origin
        : undefined,
    cuisine: cuisine?.trim() || undefined,
    difficulty: difficulty ?? undefined,
    maxCookTime: maxCookTime ? Number.parseInt(maxCookTime, 10) : undefined,
    favourite:
      favourite === "true"
        ? true
        : favourite === "false"
          ? false
          : undefined,
    rating: rating ? Number.parseInt(rating, 10) : undefined,
    tags: tags && tags.length > 0 ? tags : undefined,
    sortBy: sortBy && isRecipeSortByValue(sortBy) ? sortBy : undefined,
    sortOrder:
      sortOrder && isRecipeSortOrderValue(sortOrder) ? sortOrder : undefined,
    searchSortMode:
      searchSortMode && isRecipeSearchSortModeValue(searchSortMode)
        ? searchSortMode
        : undefined,
  };
}

function matchesFilters(
  recipe: Awaited<ReturnType<typeof recipeService.searchRecipes>>[number],
  filters: RecipeFilters
) {
  if (filters.origin && recipe.origin !== filters.origin) {
    return false;
  }
  if (filters.cuisine && recipe.cuisine !== filters.cuisine) {
    return false;
  }
  if (filters.difficulty && recipe.difficulty !== filters.difficulty) {
    return false;
  }
  if (filters.maxCookTime !== undefined) {
    if (recipe.cookTime == null || recipe.cookTime > filters.maxCookTime) {
      return false;
    }
  }
  if (filters.favourite !== undefined && recipe.favourite !== filters.favourite) {
    return false;
  }
  if (filters.rating !== undefined) {
    if (recipe.rating == null || recipe.rating < filters.rating) {
      return false;
    }
  }
  if (filters.tags && filters.tags.length > 0) {
    const recipeTags = new Set(recipe.tags.map((tag) => tag.toLowerCase()));
    return filters.tags.every((tag) => recipeTags.has(tag.toLowerCase()));
  }
  return true;
}

recipesRoutes.get("/recipes", async (c) => {
  try {
    const query = c.req.query("query")?.trim();
    const filters = parseFilters(c);
    const data = await (query
      ? (() => {
          const searched = recipeService
            .searchRecipes(query)
            .then((recipes) => recipes.filter((recipe) => matchesFilters(recipe, filters)));

          return searched.then((recipes) =>
            filters.searchSortMode === "selected"
              ? recipeService.sortRecipes(recipes, filters)
              : recipes
          );
        })()
      : recipeService.listRecipes(filters));
    return c.json({ data });
  } catch (error) {
    return c.json(
      { error: error instanceof Error ? error.message : "Unable to list recipes", code: "RECIPE_LIST_FAILED" },
      400
    );
  }
});

recipesRoutes.post("/recipes", async (c) => {
  try {
    const body = await c.req.json();
    const input = CreateRecipeInputSchema.parse(body);
    const data = await recipeService.createRecipe(input);
    return c.json({ data }, 201);
  } catch (error) {
    const response = toRecipeErrorResponse(
      error,
      "Unable to create recipe",
      "RECIPE_CREATE_FAILED"
    );
    return c.json(response.body, response.status);
  }
});

recipesRoutes.get("/recipes/export", async (c) => {
  try {
    const ids = c.req.query("ids")
      ?.split(",")
      .map((v) => v.trim())
      .filter(Boolean);
    const data = await recipeService.exportRecipes(ids && ids.length > 0 ? ids : undefined);
    return c.json({ data });
  } catch (error) {
    return c.json(
      { error: error instanceof Error ? error.message : "Unable to export recipes", code: "RECIPE_EXPORT_FAILED" },
      400
    );
  }
});

recipesRoutes.post("/recipes/import", async (c) => {
  try {
    const body = await c.req.json();
    const input = RecipeExportJsonSchema.parse(body);
    const data = await recipeService.importRecipes(input);
    return c.json({ data });
  } catch (error) {
    return c.json(
      { error: error instanceof Error ? error.message : "Unable to import recipes", code: "RECIPE_IMPORT_FAILED" },
      400
    );
  }
});

recipesRoutes.post("/recipes/ingest", async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
    const schema = z.object({ url: z.string().trim().min(1) });
    const input = schema.parse(body);

    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        let closed = false;
        const requestSignal = c.req.raw.signal;

        const close = () => {
          if (!closed) {
            closed = true;
            controller.close();
          }
        };

        const send = (event: unknown) => {
          if (closed || requestSignal.aborted) {
            return;
          }

          const parsed = IngestProgressEventSchema.safeParse(event);
          if (!parsed.success) {
            throw new Error("Unable to prepare the recipe import result.");
          }
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(parsed.data)}\n\n`));
        };

        requestSignal.addEventListener("abort", close, { once: true });

        void recipeService
          .ingestFromUrl(input.url, {
            signal: requestSignal,
            onProgress: (event) => send(event),
          })
          .then((data) => {
            send({ type: "result", data });
            close();
          })
          .catch((error: unknown) => {
            if (requestSignal.aborted) {
              close();
              return;
            }

            send({
              type: "error",
              message: error instanceof Error ? error.message : "Unable to ingest recipe",
            });
            close();
          });
      },
    });

    return new Response(stream, {
      headers: {
        "Cache-Control": "no-cache, no-store",
        Connection: "keep-alive",
        "Content-Type": "text/event-stream; charset=utf-8",
        "X-Accel-Buffering": "no",
      },
    });
  } catch (error) {
    return c.json(
      { error: error instanceof Error ? error.message : "Unable to ingest recipe", code: "RECIPE_INGEST_FAILED" },
      400
    );
  }
});

recipesRoutes.post("/recipes/ingest/confirm", async (c) => {
  try {
    const body = await c.req.json();
    const input = CreateRecipeInputSchema.parse(body);
    const data = await recipeService.createRecipe(input);
    return c.json({ data }, 201);
  } catch (error) {
    const response = toRecipeErrorResponse(
      error,
      "Unable to save ingest draft",
      "RECIPE_INGEST_CONFIRM_FAILED"
    );
    return c.json(response.body, response.status);
  }
});

recipesRoutes.post("/recipes/grocery", async (c) => {
  try {
    const body = await c.req.json();
    const schema = z.object({
      recipeIds: z.array(z.string().min(1)).min(1),
      groceryListId: z.string().min(1),
    });
    const input = schema.parse(body);
    await recipeService.addToGroceryList(input.recipeIds, input.groceryListId);
    return c.json({ data: { ok: true } });
  } catch (error) {
    return c.json(
      { error: error instanceof Error ? error.message : "Unable to add recipe ingredients", code: "RECIPE_GROCERY_ADD_FAILED" },
      400
    );
  }
});

recipesRoutes.post("/recipes/grocery/new", async (c) => {
  try {
    const body = await c.req.json();
    const schema = z.object({
      recipeIds: z.array(z.string().min(1)).min(1),
      name: z.string().min(1),
    });
    const input = schema.parse(body);
    const data = await recipeService.generateGroceryList(input.recipeIds, input.name);
    return c.json({ data }, 201);
  } catch (error) {
    return c.json(
      { error: error instanceof Error ? error.message : "Unable to generate grocery list from recipes", code: "RECIPE_GROCERY_GENERATE_FAILED" },
      400
    );
  }
});

recipesRoutes.get("/recipes/:id", async (c) => {
  try {
    const id = c.req.param("id");
    const data = await recipeService.getRecipe(id);
    if (!data) {
      return c.json({ error: "Recipe not found", code: "RECIPE_NOT_FOUND" }, 404);
    }
    return c.json({ data });
  } catch (error) {
    return c.json(
      { error: error instanceof Error ? error.message : "Unable to fetch recipe", code: "RECIPE_GET_FAILED" },
      400
    );
  }
});

recipesRoutes.get("/recipes/:id/made-history", async (c) => {
  try {
    const id = c.req.param("id");
    const data = await mealService.getRecipeMadeHistory(id);

    if (!data) {
      return c.json({ error: "Recipe not found", code: "RECIPE_NOT_FOUND" }, 404);
    }

    return c.json({ data });
  } catch (error) {
    return c.json(
      {
        error: error instanceof Error ? error.message : "Unable to fetch recipe made history",
        code: "RECIPE_MADE_HISTORY_FAILED",
      },
      400
    );
  }
});

recipesRoutes.put("/recipes/:id", async (c) => {
  try {
    const id = c.req.param("id");
    const body = await c.req.json();
    const input = UpdateRecipeInputSchema.parse(body);
    const data = await recipeService.updateRecipe(id, input);
    return c.json({ data });
  } catch (error) {
    const response = toRecipeErrorResponse(
      error,
      "Unable to update recipe",
      "RECIPE_UPDATE_FAILED"
    );
    return c.json(response.body, response.status);
  }
});

recipesRoutes.patch("/recipes/:id/ingredients/:ingredientId/weight", async (c) => {
  try {
    const { userWeightGrams } = UpdateIngredientWeightInputSchema.parse(await c.req.json());
    const data = await recipeService.updateIngredientWeight(
      c.req.param("id"),
      c.req.param("ingredientId"),
      userWeightGrams
    );
    return c.json({ data });
  } catch (error) {
    const notFound = error instanceof Error && error.message === "Recipe ingredient not found";
    return c.json(
      {
        error: error instanceof Error ? error.message : "Unable to update ingredient weight",
        code: notFound ? "RECIPE_INGREDIENT_NOT_FOUND" : "RECIPE_INGREDIENT_WEIGHT_FAILED",
      },
      notFound ? 404 : 400
    );
  }
});

recipesRoutes.post("/recipes/:id/reimport/preview", async (c) => {
  try {
    const data = await recipeService.previewReimportFromUrl(c.req.param("id"), {
      signal: c.req.raw.signal,
    });
    return c.json({ data });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to preview recipe re-import";
    const status = message === "Recipe not found" ? 404 : 400;
    return c.json({ error: message, code: status === 404 ? "RECIPE_NOT_FOUND" : "RECIPE_REIMPORT_PREVIEW_FAILED" }, status);
  }
});

recipesRoutes.post("/recipes/:id/reimport/apply", async (c) => {
  try {
    const input = ReimportApplyInputSchema.parse(await c.req.json());
    const data = await recipeService.applyReimport(c.req.param("id"), input);
    return c.json({ data });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to apply recipe re-import";
    const status = message === "Recipe not found" ? 404 : 400;
    return c.json({ error: message, code: status === 404 ? "RECIPE_NOT_FOUND" : "RECIPE_REIMPORT_APPLY_FAILED" }, status);
  }
});

recipesRoutes.delete("/recipes/:id", async (c) => {
  try {
    const id = c.req.param("id");
    await recipeService.deleteRecipe(id);
    return c.json({ data: { id } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to delete recipe";
    const isConflict = message.toLowerCase().includes("sub-recipe");
    return c.json(
      { error: message, code: isConflict ? "RECIPE_DELETE_BLOCKED" : "RECIPE_DELETE_FAILED" },
      isConflict ? 409 : 400
    );
  }
});

recipesRoutes.put("/recipes/:id/rating", async (c) => {
  try {
    const id = c.req.param("id");
    const body = await c.req.json();
    const schema = z.object({
      rating: z.number().int().min(1).max(5),
      cookNotes: z.string().optional(),
    });
    const input = schema.parse(body);
    const data = await recipeService.updateRating(id, input.rating, input.cookNotes);
    return c.json({ data });
  } catch (error) {
    return c.json(
      { error: error instanceof Error ? error.message : "Unable to update rating", code: "RECIPE_RATING_FAILED" },
      400
    );
  }
});

recipesRoutes.post("/recipes/:id/duplicate", async (c) => {
  try {
    const id = c.req.param("id");
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const data = await recipeService.duplicateRecipe(id, body);
    return c.json({ data }, 201);
  } catch (error) {
    return c.json(
      { error: error instanceof Error ? error.message : "Unable to duplicate recipe", code: "RECIPE_DUPLICATE_FAILED" },
      400
    );
  }
});

recipesRoutes.get("/recipes/:id/iterations", async (c) => {
  try {
    const id = c.req.param("id");
    const data = await recipeService.getRecipeIterations(id);
    return c.json({ data });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to fetch recipe iterations";
    const isNotFound = message.toLowerCase().includes("not found");
    return c.json(
      { error: message, code: isNotFound ? "RECIPE_NOT_FOUND" : "RECIPE_ITERATIONS_FAILED" },
      isNotFound ? 404 : 400
    );
  }
});
