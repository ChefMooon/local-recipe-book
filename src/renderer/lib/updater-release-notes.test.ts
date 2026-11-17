// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { releaseNotesToDocument } from "./updater-release-notes";

describe("releaseNotesToDocument", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("parses valid markdown into a document tree", () => {
    const result = releaseNotesToDocument("### Added\n\n- **Bold** and *italic* with `code`\n- [Guide](https://example.com)");
    expect(result.notes?.sections[0]?.heading).toBe("Added");
    expect(result.fallbackText).toBeNull();
  });

  it("returns legacy plain text as fallback", () => {
    expect(releaseNotesToDocument("A legacy release note")).toEqual({ notes: null, fallbackText: "A legacy release note" });
  });

  it.each(["", "  \n ", null, {}, 42, []])("returns empty fields for empty or unsupported input: %s", (value) => {
    expect(releaseNotesToDocument(value)).toEqual({ notes: null, fallbackText: null });
  });

  it("converts rich nested HTML to markdown structure", () => {
    const result = releaseNotesToDocument("<h2>Added</h2><p>A <strong>bold</strong> <em>note</em> with <code>code</code> and <a href='https://example.com'>link</a>.</p><ol><li>One<ul><li>Nested</li></ul></li><li>Two</li></ol>");
    expect(result).toEqual({
      notes: {
        sections: [{
          heading: "Added",
          blocks: [
            { type: "paragraph", inline: [
              { type: "text", value: "A " },
              { type: "bold", children: [{ type: "text", value: "bold" }] },
              { type: "text", value: " " },
              { type: "italic", children: [{ type: "text", value: "note" }] },
              { type: "text", value: " with " },
              { type: "code", value: "code" },
              { type: "text", value: " and " },
              { type: "link", href: "https://example.com", children: [{ type: "text", value: "link" }] },
              { type: "text", value: "." },
            ] },
            { type: "list", items: [
              { inline: [{ type: "text", value: "One" }], children: [{ inline: [{ type: "text", value: "Nested" }] }] },
              { inline: [{ type: "text", value: "Two" }], children: [] },
            ] },
          ],
        }],
      },
      fallbackText: null,
    });
  });

  it("decodes HTML entities and converts ordered list items to hyphen bullets", () => {
    const result = releaseNotesToDocument("<h3>Changes</h3><p>Fish &amp; chips</p><ol><li>First</li><li>Second</li></ol>");
    expect(result.notes?.sections[0]?.blocks).toEqual([
      { type: "paragraph", inline: [{ type: "text", value: "Fish & chips" }] },
      { type: "list", items: [
        { inline: [{ type: "text", value: "First" }], children: [] },
        { inline: [{ type: "text", value: "Second" }], children: [] },
      ] },
    ]);
  });

  it("flattens unsafe links and drops script and image content", () => {
    const result = releaseNotesToDocument("<h3>Safe</h3><p><a href='javascript:alert(1)'>bad</a> <a href='http://example.com'>plain</a></p><script>steal()</script><img src=x onerror=run()>");
    const serialized = JSON.stringify(result);
    expect(serialized).toContain("bad");
    expect(serialized).toContain("plain");
    expect(serialized).not.toContain("javascript:");
    expect(serialized).not.toContain("steal");
    expect(serialized).not.toContain("<img");
  });

  it("parses arrays independently and keeps version headings", () => {
    const result = releaseNotesToDocument([{ version: "2.0.0", note: "- Added feature" }, { version: "1.9.0", note: "### Fixed\n\n- Existing heading" }, 42]);
    expect(result.notes?.sections.map((section) => section.heading)).toEqual(["2.0.0", "Fixed"]);
    expect(result.fallbackText).toBeNull();
  });

  it("adds a version heading when the only existing heading is not level three", () => {
    const result = releaseNotesToDocument([{ version: "2.0.0", note: "## Notes\n\n- Added feature" }]);
    expect(result.notes).toBeNull();
    expect(result.fallbackText).toBe("### 2.0.0\n## Notes\n\n- Added feature");
  });

  it("returns tag-stripped fallback without attempting to parse when DOMParser is missing", () => {
    vi.stubGlobal("DOMParser", undefined);
    expect(releaseNotesToDocument("<p>Legacy &amp; notes</p>")).toEqual({
      notes: null,
      fallbackText: "Legacy &amp; notes",
    });
  });

  it("returns combined fallback if any array entry is invalid", () => {
    expect(releaseNotesToDocument(["### Good\n\n- Valid", "legacy note"])).toEqual({ notes: null, fallbackText: "### Good\n\n- Valid\n\nlegacy note" });
  });

  it("bounds invalid fallback text", () => {
    expect(releaseNotesToDocument("x".repeat(20000)).fallbackText).toHaveLength(8000);
  });

  it("never throws for arbitrary values", () => {
    expect(() => releaseNotesToDocument({ toString: null })).not.toThrow();
  });
});
