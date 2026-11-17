import { describe, expect, it } from "vitest";

import { clampUpdateProgress } from "./update-provider";

describe("update provider helpers", () => {
  it("clamps progress and uses indeterminate mode for invalid values", () => {
    expect(clampUpdateProgress(-2)).toBe(0);
    expect(clampUpdateProgress(42.4)).toBe(42.4);
    expect(clampUpdateProgress(120)).toBe(100);
    expect(clampUpdateProgress(undefined)).toBeNull();
  });
});
