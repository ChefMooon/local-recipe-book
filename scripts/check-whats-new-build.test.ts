import { describe, expect, it } from "vitest";
import { findBundledChangelogEntry } from "./check-whats-new-build.mjs";

const version = "1.3.2";

function bundle(changelog: string): string {
  return `const changelog = ${JSON.stringify(changelog)};`;
}

describe("findBundledChangelogEntry", () => {
  it("finds and parses a JSON-quoted changelog literal", () => {
    const changelog = `## [${version}] - 2026-11-09\n### Added\n\n- Bundled item.`;

    expect(findBundledChangelogEntry(bundle(changelog), version)).toEqual({
      ok: true,
      sections: [
        {
          heading: "Added",
          blocks: [{ type: "list", items: [{ inline: [{ type: "text", value: "Bundled item." }], children: [] }] }],
        },
      ],
    });
  });

  it("rejects a bundle without the target version heading", () => {
    expect(findBundledChangelogEntry(bundle("## [1.3.1] - 2026-11-08\n- Older."), version).ok).toBe(
      false
    );
  });

  it("rejects a malformed target entry", () => {
    const changelog = `## [${version}] - 2026-11-09\n### Added\n\n- <b>Formatted</b>.`;

    expect(findBundledChangelogEntry(bundle(changelog), version)).toMatchObject({
      ok: false,
      reason: expect.stringContaining("raw HTML is not supported"),
    });
  });

  it("rejects an entry with no parsed items", () => {
    const changelog = `## [${version}] - 2026-11-09\n### Added`;

    expect(findBundledChangelogEntry(bundle(changelog), version).ok).toBe(false);
  });

  it("reports a string literal decoding failure", () => {
    const invalidLiteral = `"## [${version}] - 2026-11-09\\xZZ"`;

    expect(findBundledChangelogEntry(invalidLiteral, version)).toMatchObject({
      ok: false,
      reason: expect.stringContaining("could not be decoded"),
    });
  });

  it("skips an undecodable candidate literal and uses a later valid one", () => {
    const changelog = `## [${version}] - 2026-11-09\n\n### Added\n\n- Item.`;
    const candidateBundle = [
      `"## [${version}] - 2026-11-09\\xZZ"`,
      `const changelog = ${JSON.stringify(changelog)};`,
    ].join(";\n");

    expect(findBundledChangelogEntry(candidateBundle, version).ok).toBe(true);
  });

  it("ignores apostrophes in comments before the real literal", () => {
    const changelog = `## [${version}] - 2026-11-09\n\n### Added\n\n- Item.`;
    const commentBundle = `// it's a comment\nconst x = ${JSON.stringify(changelog)};\n// don't`;

    expect(findBundledChangelogEntry(commentBundle, version).ok).toBe(true);
  });
});
