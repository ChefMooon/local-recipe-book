import { describe, expect, it } from "vitest";
import { findVersionSection, validateChangelogSubset } from "./changelog-notes.mjs";

describe("changelog-notes compatibility shim", () => {
  it("re-exports the canonical section finder", () => {
    const result = findVersionSection("## [1.3.0] - 2026-02-01\n\n- A change.\n", "1.3.0");
    expect(result.bodyStartLine).toBe(2);
    expect(result.body).toBe("\n- A change.\n");
  });

  it("delegates validation and reports file-relative lines", () => {
    const body = "### Added\n\n- A <b>malformed</b> change.\n";
    const violations = validateChangelogSubset(body, 7);

    expect(violations).toContainEqual({ line: 9, message: "raw HTML is not supported" });
    expect(violations.some((item) => /Wrapped or free-text|Heading level not allowed/.test(item.message))).toBe(false);
  });
});
