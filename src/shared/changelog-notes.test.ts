import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  findVersionSection,
  parseChangelogNotes,
  validateChangelogSubset,
} from "./changelog-notes.mjs";

describe("validateChangelogSubset", () => {
  it("accepts supported headings and bullets, including snake_case", () => {
    expect(
      validateChangelogSubset(
        "### Added\n\n- Supports recipe_imports.\n\n### Fixed\n- Fixed a bug.\n",
        3
      )
    ).toEqual([]);
  });

  it.each([
    ["heading levels", "## Added\n\n- A change.\n", "Heading level not allowed; use \"### \" only"],
    ["nested bullets", "  - A change.\n", "Nested or indented list item not allowed"],
    ["numbered lists", "1. A change.\n", 'Only "- " bullets are allowed'],
    ["asterisk bullets", "* A change.\n", 'Only "- " bullets are allowed'],
    ["inline code", "- A `code` change.\n", "Inline code not allowed"],
    ["bold", "- A **bold** change.\n", "Bold or italic not allowed"],
    ["italic", "- An *italic* change.\n", "Bold or italic not allowed"],
    ["links", "- Read [the guide](guide).\n", "Links not allowed"],
    ["bare URLs", "- Visit https://example.com.\n", "Bare URLs not allowed"],
    ["HTML", "- Use <b>text</b>.\n", "HTML not allowed"],
    [
      "wrapped lines",
      "- A change.\ncontinued text\n",
      "Wrapped or free-text line not allowed; keep each bullet on one line",
    ],
  ])("rejects %s", (_name, body, expectedMessage) => {
    expect(validateChangelogSubset(body, 1).map((violation) => violation.message)).toContain(
      expectedMessage
    );
  });

  it("reports headings without bullets and entries without bullets", () => {
    expect(validateChangelogSubset("### Added\n### Fixed\n\n- A fix.\n", 7)).toContainEqual({
      line: 7,
      message: 'Heading "Added" has no bullets',
    });
    expect(validateChangelogSubset("### Added\n", 12)).toEqual([
      { line: 12, message: 'Heading "Added" has no bullets' },
      { line: 12, message: "Entry contains no bullets" },
    ]);
  });

  it("reports line numbers relative to the complete changelog file", () => {
    const changelog = [
      "## [1.2.0] - 2026-01-01",
      "",
      "- Older change.",
      "",
      "## [1.3.0] - 2026-02-01",
      "",
      "### Added",
      "",
      "- A **malformed** change.",
    ].join("\n");
    const section = findVersionSection(changelog, "1.3.0");
    const violation = validateChangelogSubset(section.body, section.bodyStartLine).find(
      (item) => item.message === "Bold or italic not allowed"
    );

    expect(violation?.line).toBe(9);
  });
});

describe("findVersionSection", () => {
  it("preserves the raw section body and reports the body start line", () => {
    expect(findVersionSection("## [1.3.0] - 2026-02-01\n\n- A change.\n", "1.3.0")).toEqual({
      date: "2026-02-01",
      body: "\n- A change.\n",
      bodyStartLine: 2,
    });
  });

  it("rejects missing, duplicate, and invalid-date entries with existing errors", () => {
    expect(() => findVersionSection("", "1.3.0")).toThrow(
      "CHANGELOG.md has no entry for version 1.3.0."
    );
    const entry = "## [1.3.0] - 2026-02-01\n\n- A change.\n";
    expect(() => findVersionSection(`${entry}\n${entry}`, "1.3.0")).toThrow(
      "CHANGELOG.md has duplicate entries for version 1.3.0."
    );
    expect(() => findVersionSection("## [1.3.0] - 2026-02-30\n\n- A change.\n", "1.3.0")).toThrow(
      "CHANGELOG.md entry for version 1.3.0 must include a valid ISO date."
    );
  });
});

describe("parseChangelogNotes", () => {
  it("parses headings and bullets into sections", () => {
    expect(parseChangelogNotes("### Added\n\n- First.\n- Second.\n\n### Fixed\n- Third.\n")).toEqual({
      sections: [
        { heading: "Added", items: ["First.", "Second."] },
        { heading: "Fixed", items: ["Third."] },
      ],
    });
  });

  it("supports headless bullets and free text", () => {
    expect(parseChangelogNotes("- A change.\nFree-form text.\n")).toEqual({
      sections: [{ heading: null, items: ["A change.", "Free-form text."] }],
    });
  });

  it("returns no sections for empty input and normalizes CRLF", () => {
    expect(parseChangelogNotes(" \r\n\r\n")).toEqual({ sections: [] });
    expect(parseChangelogNotes("### Added\r\n\r\n- A change.\r\n")).toEqual({
      sections: [{ heading: "Added", items: ["A change."] }],
    });
  });

  it("keeps XSS-shaped content as a literal string", () => {
    expect(parseChangelogNotes("- <img src=x onerror=alert(1)>")).toEqual({
      sections: [{ heading: null, items: ["<img src=x onerror=alert(1)>"] }],
    });
  });

  it("accepts the real repository changelog entry for the package version", () => {
    const packageJson = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };
    const changelog = readFileSync("CHANGELOG.md", "utf8");
    const section = findVersionSection(changelog, packageJson.version);

    expect(validateChangelogSubset(section.body, section.bodyStartLine)).toEqual([]);
  });
});
