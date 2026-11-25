import { z } from "zod";

export const MEAL_EVENT_NAME_MAX = 80;
export const MEAL_EVENT_NOTES_MAX = 2000;

const id = z.string().min(1);
const name = z.string().trim().min(1).max(MEAL_EVENT_NAME_MAX);
const text = z.string().trim().min(1).max(500);
const dayOffset = z.number().int().min(0).max(7);
const coordinate = z.number().finite();

export const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export const CreateMealEventSchema = z
  .object({
    date: z.string().regex(DAY_PATTERN),
    mealType: z.string().min(1),
    name,
    mealIds: z.array(id).optional(),
  })
  .strict();

export const UpdateMealEventSchema = z
  .object({
    name: name.optional(),
    notes: z.string().max(MEAL_EVENT_NOTES_MAX).nullable().optional(),
  })
  .strict();

export const AddMealEventDishesSchema = z.object({ mealIds: z.array(id) }).strict();

export const UpdateMealEventDishSchema = z
  .object({
    posX: coordinate.optional(),
    posY: coordinate.optional(),
    detailsVisible: z.boolean().optional(),
    done: z.boolean().optional(),
  })
  .strict();

export const UpdateMealEventLayoutSchema = z
  .object({
    positions: z.array(z.object({ dishId: id, posX: coordinate, posY: coordinate }).strict()),
  })
  .strict();

export const RelinkMealEventDishSchema = z.object({ mealId: id }).strict();

export const AddMealEventItemSchema = z
  .object({
    text,
    dayOffset: dayOffset.optional(),
    afterItemId: id.optional(),
  })
  .strict();

export const ReorderMealEventItemsSchema = z.object({ itemIds: z.array(id) }).strict();

export const UpdateMealEventItemSchema = z
  .object({
    text: text.optional(),
    dayOffset: dayOffset.optional(),
    done: z.boolean().optional(),
  })
  .strict();

export const AddMealEventArrowSchema = z
  .object({
    sourceDishId: id,
    sourceItemId: id.optional(),
    targetDishId: id,
  })
  .strict();

export const UpdateMealEventArrowSchema = z.object({ sourceItemId: id.nullable() }).strict();

export type CreateMealEventInput = z.infer<typeof CreateMealEventSchema>;
export type UpdateMealEventInput = z.infer<typeof UpdateMealEventSchema>;
export type UpdateMealEventDishInput = z.infer<typeof UpdateMealEventDishSchema>;
export type UpdateMealEventLayoutInput = z.infer<typeof UpdateMealEventLayoutSchema>;
export type AddMealEventItemInput = z.infer<typeof AddMealEventItemSchema>;
export type UpdateMealEventItemInput = z.infer<typeof UpdateMealEventItemSchema>;
export type AddMealEventArrowInput = z.infer<typeof AddMealEventArrowSchema>;
export type UpdateMealEventArrowInput = z.infer<typeof UpdateMealEventArrowSchema>;
