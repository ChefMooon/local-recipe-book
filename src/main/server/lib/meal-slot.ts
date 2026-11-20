/** Normalize an optional meal date to the UTC-noon value used for a day slot. */
export function normalizeMealDateInput(
  input: string | null | undefined,
  subject = "meal"
): Date | null | undefined {
  if (input === undefined || input === null) return input;

  const parsed = new Date(input);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`Invalid ${subject} date: ${input}`);
  }

  return new Date(
    Date.UTC(
      parsed.getUTCFullYear(),
      parsed.getUTCMonth(),
      parsed.getUTCDate(),
      12,
      0,
      0,
      0
    )
  );
}

/** Normalize a meal type into the canonical uppercase slot key. */
export function normalizeMealType(value: string): string {
  const normalized = value
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/_+/g, "_")
    .toUpperCase();

  if (!normalized) {
    throw new Error("Meal type is required.");
  }

  return normalized;
}
