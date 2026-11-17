import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { findVersionSection, formatViolations, parseReleaseNotes } from "./release-notes-markdown.mjs";
import { runCase, type CorpusCase } from "./release-notes-markdown.corpus.mjs";

const corpusPath = fileURLToPath(new URL("./__fixtures__/release-notes-md-v1/cases.json", import.meta.url));
const corpus = JSON.parse(readFileSync(corpusPath, "utf8")) as { cases: CorpusCase[] };

describe("release notes markdown v1 corpus", () => {
  it("passes every shared conformance case", () => {
    const ids = corpus.cases.map((testCase) => testCase.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(69);
    for (const testCase of corpus.cases) {
      expect(runCase(testCase), testCase.id).toEqual([]);
    }
  });

  it("rejects pathological delimiter runs quickly without throwing", () => {
    for (const character of ["*", "[", "`", "<"]) {
      const input = character.repeat(character === "*" ? 100_000 : 50_000);
      const start = performance.now();
      expect(() => parseReleaseNotes(input)).not.toThrow();
      expect(parseReleaseNotes(input).valid).toBe(false);
      expect(performance.now() - start).toBeLessThan(2_000);
    }
  });

  it("reports violation lines as CHANGELOG file lines", () => {
    const changelog = ["## [1.0.0] - 2024-01-01", "### Added", "", "", "", "", "<b>"].join("\n");
    const section = findVersionSection(changelog, "1.0.0");
    const result = parseReleaseNotes(section.body, { lineOffset: section.bodyStartLine - 1 });
    expect(formatViolations(result.violations, "CHANGELOG.md").some((line) => line.startsWith("CHANGELOG.md:7:"))).toBe(true);
  });

  it("finds and validates the requested changelog version", () => {
    expect(() => findVersionSection("## [1.0.0] - 2024-01-01\nbody", "1.1.0")).toThrow(/no entry/);
    expect(() => findVersionSection("## [1.0.0] - 2024-01-01\na\n## [1.0.0] - 2024-01-02\nb", "1.0.0")).toThrow(/2 entries/);
    expect(() => findVersionSection("## [1.0.0] - 2024-02-31\nbody", "1.0.0")).toThrow(/not a real/);

    const changelog = readFileSync(fileURLToPath(new URL("../../CHANGELOG.md", import.meta.url)), "utf8");
    const packageJson = JSON.parse(readFileSync(fileURLToPath(new URL("../../package.json", import.meta.url)), "utf8")) as { version: string };
    const { body, bodyStartLine } = findVersionSection(changelog, packageJson.version);
    const result = parseReleaseNotes(body, { lineOffset: bodyStartLine - 1 });
    expect(result.valid, JSON.stringify(result.violations)).toBe(true);
  });
});
