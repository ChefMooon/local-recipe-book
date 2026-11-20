import { z } from "zod";
import type { MealPayload } from "../types";

export const mealBatchCreateSchema = z.object({
  runId: z.string().optional(),
  meals: z.array(z.record(z.string(), z.unknown()).superRefine((meal, context) => {
    const name = meal.name ?? meal.title;
    const mealType = meal.mealType ?? meal.type;
    if (typeof name !== "string" || !name.trim()) context.addIssue({ code: "custom", message: "Meal name is required", path: ["name"] });
    if (typeof mealType !== "string" || !mealType.trim()) context.addIssue({ code: "custom", message: "Meal type is required", path: ["mealType"] });
    if (meal.date !== undefined && meal.date !== null && typeof meal.date !== "string") context.addIssue({ code: "custom", message: "Meal date must be a string or null", path: ["date"] });
    if (meal.ingredients !== undefined && !Array.isArray(meal.ingredients)) context.addIssue({ code: "custom", message: "Ingredients must be an array", path: ["ingredients"] });
    if (meal.instructions !== undefined && !Array.isArray(meal.instructions)) context.addIssue({ code: "custom", message: "Instructions must be an array", path: ["instructions"] });
  })),
  tagMealId: z.string().optional(),
});
export const mealBatchDeleteSchema = z.object({
  ids: z.array(z.string()),
  untagMealId: z.string().optional(),
});
export const runDeleteScopeSchema = z.enum(["all", "following", "after"]);
export const removeRunMealsSchema = z.object({ mealId: z.string(), scope: runDeleteScopeSchema });
export type RunDeleteScope = z.infer<typeof runDeleteScopeSchema>;
export const removeRunMealsAfterSchema = z.object({ mealId: z.string() });

export type MealBatchCreateRequest = z.infer<typeof mealBatchCreateSchema>;
export type MealBatchDeleteRequest = z.infer<typeof mealBatchDeleteSchema>;
export type RemoveRunMealsAfterRequest = z.infer<typeof removeRunMealsAfterSchema>;
export type MealBatchCreateResponse = {
  runId: string;
  meals: MealPayload[];
  taggedMeal: MealPayload | null;
  sourceTagChanged: boolean;
};
export type MealBatchDeleteResponse = { ids: string[]; deleted: number };
export type RemoveRunMealsAfterResponse = { meals: MealPayload[]; ids: string[]; deleted: number };
