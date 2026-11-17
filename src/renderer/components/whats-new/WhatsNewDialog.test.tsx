// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { WhatsNewDialog } from "./WhatsNewDialog";

afterEach(() => {
  cleanup();
  document.body.style.overflow = "";
});

const notes = {
  sections: [
    { heading: "Added", blocks: [{ type: "list" as const, items: [{ inline: [{ type: "text" as const, value: "A new planner" }], children: [] }] }] },
    { heading: "Fixed", blocks: [{ type: "list" as const, items: [{ inline: [{ type: "text" as const, value: "Saved lists now load" }], children: [] }] }] },
  ],
};

describe("WhatsNewDialog", () => {
  it("renders the update title, subtitle, structured notes, and changelog link", () => {
    render(
      <WhatsNewDialog
        open
        onClose={vi.fn()}
        version="1.3.2"
        notes={notes}
        source="update"
        changelogUrl="https://github.com/ChefMooon/local-recipe-book/blob/main/CHANGELOG.md"
      />
    );

    const dialog = screen.getByRole("dialog", { name: "What's new in 1.3.2" });
    expect(dialog).toHaveAccessibleDescription(
      "Review these release notes before downloading or installing the update."
    );
    expect(within(dialog).getByRole("heading", { name: "Added" })).toBeInTheDocument();
    expect(within(dialog).getByRole("heading", { name: "Fixed" })).toBeInTheDocument();
    expect(within(dialog).getByText("A new planner")).toBeInTheDocument();
    expect(within(dialog).getByText("Saved lists now load")).toBeInTheDocument();

    const link = within(dialog).getByRole("link", {
      name: "Read the full changelog on GitHub",
    });
    expect(link).toHaveAttribute(
      "href",
      "https://github.com/ChefMooon/local-recipe-book/blob/main/CHANGELOG.md"
    );
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", expect.stringContaining("noopener"));
  });

  it("renders the launch subtitle and fallback for missing notes", () => {
    render(
      <WhatsNewDialog
        open
        onClose={vi.fn()}
        version="1.3.2"
        notes={null}
        source="launch"
        changelogUrl="https://example.com/changelog"
      />
    );

    const dialog = screen.getByRole("dialog", { name: "What's new in 1.3.2" });
    expect(dialog).toHaveAccessibleDescription(
      "You're now running Local Recipe Book 1.3.2."
    );
    expect(
      within(dialog).getByText("Release notes are not available for this update.")
    ).toBeInTheDocument();
  });

  it("uses a fallback title when the version is empty", () => {
    render(
      <WhatsNewDialog
        open
        onClose={vi.fn()}
        version=""
        notes={{ sections: [] }}
        source="update"
        changelogUrl="https://example.com/changelog"
      />
    );

    expect(screen.getByRole("dialog", { name: "Update details" })).toBeInTheDocument();
  });

  it("renders rich inline notes and fallback text", () => {
    const richNotes = {
      sections: [{ heading: "Added", blocks: [{ type: "paragraph" as const, inline: [
        { type: "bold" as const, children: [{ type: "text" as const, value: "Bold" }] },
        { type: "text" as const, value: " " },
        { type: "italic" as const, children: [{ type: "text" as const, value: "italic" }] },
        { type: "text" as const, value: " " },
        { type: "code" as const, value: "code" },
        { type: "text" as const, value: " " },
        { type: "link" as const, href: "https://example.com", children: [{ type: "text" as const, value: "link" }] },
      ] }] }],
    };
    const { rerender } = render(
      <WhatsNewDialog open onClose={vi.fn()} version="1.3.2" notes={richNotes}
        source="update" changelogUrl="https://example.com/changelog" />
    );
    expect(screen.getByText("Bold").tagName).toBe("STRONG");
    expect(screen.getByText("italic").tagName).toBe("EM");
    expect(screen.getByText("code").tagName).toBe("CODE");
    expect(screen.getByRole("link", { name: "link" })).toHaveAttribute("href", "https://example.com");

    rerender(<WhatsNewDialog open onClose={vi.fn()} version="1.3.2" notes={null}
      fallbackText="Plain fallback" source="update" changelogUrl="https://example.com/changelog" />);
    expect(screen.getByText("Plain fallback")).toBeInTheDocument();
  });

  it("renders markup-shaped source text without creating HTML elements", () => {
    const { container } = render(
      <WhatsNewDialog
        open
        onClose={vi.fn()}
        version="1.3.2"
        notes={null}
        fallbackText={'Literal <img src=x onerror=alert(1)> text'}
        source="update"
        changelogUrl="https://example.com/changelog"
      />
    );

    expect(
      screen.getByText('Literal <img src=x onerror=alert(1)> text')
    ).toBeInTheDocument();
    expect(container.querySelector("img")).toBeNull();
  });

  it("keeps release note rendering free of raw HTML sinks", () => {
    const files = [
      "src/renderer/components/whats-new/ReleaseNotesView.tsx",
      "src/renderer/components/whats-new/WhatsNewDialog.tsx",
      "src/renderer/lib/updater-release-notes.ts",
      "src/renderer/components/providers/update-provider.tsx",
    ];
    const forbidden = /dangerouslySetInnerHTML|\binnerHTML\b|\bouterHTML\b|insertAdjacentHTML/;
    for (const file of files) {
      expect(readFileSync(resolve(process.cwd(), file), "utf8"), file).not.toMatch(forbidden);
    }
  });

  it.each([
    ["Done", (dialog: HTMLElement) => within(dialog).getByRole("button", { name: "Done" }), "click"],
    [
      "close button",
      (dialog: HTMLElement) => within(dialog).getByRole("button", { name: "Close dialog" }),
      "click",
    ],
    ["Escape", () => window, "escape"],
    ["overlay", (dialog: HTMLElement) => dialog.parentElement!, "overlay"],
  ] as const)("closes by %s", (_route, getTarget, event) => {
    const onClose = vi.fn();
    render(
      <WhatsNewDialog
        open
        onClose={onClose}
        version="1.3.2"
        notes={notes}
        source="update"
        changelogUrl="https://example.com/changelog"
      />
    );

    const dialog = screen.getByRole("dialog");
    const target = getTarget(dialog);
    if (event === "click") fireEvent.click(target);
    if (event === "escape") fireEvent.keyDown(target, { key: "Escape" });
    if (event === "overlay") fireEvent.mouseDown(target);

    expect(onClose).toHaveBeenCalledOnce();
  });
});
