// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import type { ReleaseNotes } from "@shared/release-notes-markdown.mjs";
import { parseReleaseNotes } from "@shared/release-notes-markdown.mjs";
import type { CorpusCase } from "@shared/release-notes-markdown.corpus.mjs";
import { expandCaseInput, runCase } from "@shared/release-notes-markdown.corpus.mjs";

import { ReleaseNotesView } from "./ReleaseNotesView";

const corpus = JSON.parse(
  readFileSync(resolve(process.cwd(), "src/shared/__fixtures__/release-notes-md-v1/cases.json"), "utf8"),
) as { cases: CorpusCase[] };

function notesFor(input: string): ReleaseNotes {
  const result = parseReleaseNotes(input);
  expect(result.valid).toBe(true);
  return result.notes;
}

afterEach(cleanup);

describe("ReleaseNotesView", () => {
  it.each(corpus.cases.filter((testCase) => testCase.valid))(
    "safely renders every valid corpus case: $id",
    (testCase) => {
      expect(runCase(testCase)).toEqual([]);
      const { container } = render(<ReleaseNotesView notes={notesFor(expandCaseInput(testCase))} />);

      expect(container.querySelector("script, img, iframe, style")).toBeNull();
      for (const anchor of container.querySelectorAll("a")) {
        expect(new URL(anchor.href).protocol).toBe("https:");
      }
    },
  );

  it.each(["valid-nested-bullets", "valid-inline-code", "valid-bold-italic", "valid-https-link"])(
    "renders corpus case %s as safe structured content",
    (id) => {
      const testCase = corpus.cases.find((entry) => entry.id === id)!;
      expect(runCase(testCase)).toEqual([]);
      const { container } = render(<ReleaseNotesView notes={notesFor(expandCaseInput(testCase))} />);

      expect(container.querySelector("script, img, iframe, style")).toBeNull();
      for (const anchor of container.querySelectorAll("a")) {
        expect(new URL(anchor.href).protocol).toBe("https:");
      }
      if (id === "valid-nested-bullets") expect(container.querySelectorAll("ul ul li")).toHaveLength(2);
      if (id === "valid-inline-code") expect(container.querySelector("code")).toHaveTextContent("Settings");
      if (id === "valid-bold-italic") {
        expect(container.querySelector("strong")).toHaveTextContent("startup time");
        expect(container.querySelector("em")).toHaveTextContent("memory use");
      }
      if (id === "valid-https-link") {
        const link = screen.getByRole("link", { name: "release page" });
        expect(link).toHaveAttribute("target", "_blank");
        expect(link).toHaveAttribute("rel", "noopener noreferrer");
        expect(link).toHaveAttribute("title", "https://github.com/ChefMooon/example/releases");
      }
    },
  );

  it("keeps HTTPS links in the keyboard tab order", () => {
    render(<ReleaseNotesView notes={notesFor("### Changed\n\n- [Details](https://example.com/notes)")} />);
    const link = screen.getByRole("link", { name: "Details" });
    expect(link.tabIndex).toBe(0);
    link.focus();
    expect(link).toHaveFocus();
  });

  it.each([
    ["javascript", "javascript:alert(1)"],
    ["http", "http://example.com"],
  ])("renders hand-built %s links as text", (_name, href) => {
    const notes: ReleaseNotes = {
      sections: [{
        heading: "Changed",
        blocks: [{
          type: "paragraph",
          inline: [{ type: "link", href, children: [{ type: "text", value: "unsafe destination" }] }],
        }],
      }],
    };
    const { container } = render(<ReleaseNotesView notes={notes} />);
    expect(screen.getByText("unsafe destination")).toBeInTheDocument();
    expect(container.querySelector("a")).toBeNull();
  });

  it.each(["invalid-raw-html", "invalid-script-tag", "invalid-entry-over-limit"])(
    "shows invalid corpus case %s as exact plain fallback text",
    (id) => {
      const testCase = corpus.cases.find((entry) => entry.id === id)!;
      expect(runCase(testCase)).toEqual([]);
      const input = expandCaseInput(testCase);
      const { container } = render(<ReleaseNotesView notes={null} fallbackText={input} />);
      expect(container.querySelector("pre")?.textContent).toBe(input);
      expect(container.querySelectorAll("a")).toHaveLength(0);
      expect(container.querySelector("script, img, iframe, style")).toBeNull();
    },
  );

  it.each(corpus.cases.filter((testCase) => !testCase.valid))(
    "renders every invalid corpus case safely: $id",
    (testCase) => {
      expect(runCase(testCase)).toEqual([]);
      const input = expandCaseInput(testCase);
      const { container } = render(<ReleaseNotesView notes={null} fallbackText={input} />);

      if (input.length > 0) {
        expect(container.querySelectorAll("pre")).toHaveLength(1);
        expect(container.querySelector("pre")?.textContent).toBe(input);
      } else {
        expect(container.querySelectorAll("pre")).toHaveLength(0);
        expect(container.querySelector("p")).toHaveTextContent(
          "Release notes are not available for this update.",
        );
      }
      expect(container.querySelectorAll("a")).toHaveLength(0);
      expect(container.querySelector("script, img, iframe, style")).toBeNull();
    },
  );

  it("shows the unavailable message when notes and nonempty fallback are absent", () => {
    render(<ReleaseNotesView notes={null} fallbackText="  " />);
    expect(screen.getByText("Release notes are not available for this update.")).toBeInTheDocument();
  });
});
