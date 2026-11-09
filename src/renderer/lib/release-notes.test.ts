import { describe, expect, it } from "vitest";

import { releaseNotesToDocument } from "./release-notes";

describe("releaseNotesToDocument", () => {
  it("parses markdown headings and bullets into sections", () => {
    expect(
      releaseNotesToDocument("### Added\n- New planner\n\n### Fixed\n- Saved lists")
    ).toEqual({
      sections: [
        { heading: "Added", items: ["New planner"] },
        { heading: "Fixed", items: ["Saved lists"] },
      ],
    });
  });

  it("strips tags and keeps text from HTML Atom-style notes", () => {
    expect(
      releaseNotesToDocument(
        "<ul><li>New planner</li><li>Saved lists</li></ul>"
      )
    ).toEqual({
      sections: [{ heading: null, items: ["New planner", "Saved lists"] }],
    });
  });

  it("accepts string and object array entries, preserving headings and versions", () => {
    expect(
      releaseNotesToDocument([
        { version: "2.0.0", note: "New planner" },
        { note: "### Fixed\n- Accessibility improvements" },
        "### Changed\n- Faster search",
      ])
    ).toEqual({
      sections: [
        { heading: "2.0.0", items: ["New planner"] },
        { heading: "Fixed", items: ["Accessibility improvements"] },
        { heading: "Changed", items: ["Faster search"] },
      ],
    });
  });

  it("rewrites markdown links to their visible text", () => {
    expect(
      releaseNotesToDocument("### Added\n- Read [the guide](https://example.com/guide)")
    ).toEqual({
      sections: [{ heading: "Added", items: ["Read the guide"] }],
    });
  });

  it.each([null, {}, "", [], [42], "<p></p>"])(
    "returns null for unsupported or empty notes: %s",
    (value) => {
      expect(releaseNotesToDocument(value)).toBeNull();
    }
  );

  it("does not preserve HTML from an XSS-shaped note", () => {
    const notes = releaseNotesToDocument(
      "### Added\n- Safe text <img src=x onerror=alert(1)> after"
    );

    expect(notes).toEqual({
      sections: [{ heading: "Added", items: ["Safe text  after"] }],
    });
    expect(JSON.stringify(notes)).not.toContain("<img");
  });
});
