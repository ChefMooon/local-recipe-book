export class GroceryNotFoundError extends Error {}

export class GroceryConflictError extends Error {}

export function groceryErrorStatus(error: unknown): 404 | 409 | 400 {
  if (error instanceof GroceryNotFoundError) return 404;
  if (error instanceof GroceryConflictError) return 409;
  return 400;
}
