// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { WhatsNewDialog } from "./WhatsNewDialog";

afterEach(() => {
  cleanup();
  document.body.style.overflow = "";
});

const notes = {
  sections: [
    { heading: "Added", items: ["A new planner"] },
    { heading: "Fixed", items: ["Saved lists now load"] },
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

  it("renders XSS-shaped items as text and never as markup", () => {
    const { container } = render(
      <WhatsNewDialog
        open
        onClose={vi.fn()}
        version="1.3.2"
        notes={{
          sections: [
            { heading: "Added", items: ['Literal <img src=x onerror=alert(1)> text'] },
          ],
        }}
        source="update"
        changelogUrl="https://example.com/changelog"
      />
    );

    expect(
      screen.getByText('Literal <img src=x onerror=alert(1)> text')
    ).toBeInTheDocument();
    expect(container.querySelector("img")).toBeNull();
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
