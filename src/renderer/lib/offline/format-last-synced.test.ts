import { describe, expect, it } from "vitest";
import { formatLastSynced } from "./format-last-synced";

describe("formatLastSynced", () => {
  it("uses today and yesterday with a 24-hour time across midnight", () => {
    const now = new Date(2026, 10, 12, 0, 5);
    expect(formatLastSynced(new Date(2026, 10, 12, 0, 1).getTime(), now)).toBe(
      "today 00:01"
    );
    expect(
      formatLastSynced(new Date(2026, 10, 11, 23, 59).getTime(), now)
    ).toBe("yesterday 23:59");
  });

  it("uses a locale date and time for older syncs and a fallback for null", () => {
    const older = new Date(2026, 10, 10, 13, 7);
    expect(
      formatLastSynced(older.getTime(), new Date(2026, 10, 12, 0, 5))
    ).toBe(
      new Intl.DateTimeFormat(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(older)
    );
    expect(formatLastSynced(null)).toBe("an earlier session");
  });
});
