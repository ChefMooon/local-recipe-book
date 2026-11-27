import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  APP_SHELL_HEADER_MEDIA_QUERY,
  APP_SHELL_MOBILE_MEDIA_QUERY,
} from "@/lib/use-media-query";

const shellCss = readFileSync(
  resolve(process.cwd(), "src/renderer/components/layout/app-shell.module.css"),
  "utf8"
);

describe("AppShell page breakpoint", () => {
  it("keeps the 768px JavaScript media query aligned with page CSS", () => {
    const queryMatch =
      APP_SHELL_MOBILE_MEDIA_QUERY.match(/max-width:\s*(\d+)px/);
    const queryWidth = queryMatch ? Number(queryMatch[1]) : undefined;

    expect(queryWidth).toBeDefined();
    expect(shellCss).toContain(`@media (max-width: ${queryWidth}px)`);

    const mobileBlock = shellCss.match(
      new RegExp(
        `@media \\(max-width: ${queryWidth}px\\) \\{([\\s\\S]*?)\\n\\}`
      )
    )?.[1];

    expect(mobileBlock).toBeDefined();
    expect(mobileBlock).toContain(".page");
    expect(mobileBlock).not.toContain(".navDesktop");
    expect(mobileBlock).not.toContain(".hamburger");
    expect(mobileBlock).not.toContain(".settingsButton");
  });

  it("keeps the header query aligned with CSS navigation rules", () => {
    const queryMatch =
      APP_SHELL_HEADER_MEDIA_QUERY.match(/max-width:\s*(\d+)px/);
    const queryWidth = queryMatch ? Number(queryMatch[1]) : undefined;

    expect(queryWidth).toBeDefined();
    expect(shellCss).toContain(`@media (max-width: ${queryWidth}px)`);

    const headerBlock = shellCss.match(
      new RegExp(
        `@media \\(max-width: ${queryWidth}px\\) \\{([\\s\\S]*?)\\n\\}`
      )
    )?.[1];

    expect(headerBlock).toBeDefined();
    expect(headerBlock).toContain(".navDesktop");
    expect(headerBlock).toContain(".hamburger");
    expect(headerBlock).toContain(".mobileMenuOpen");
    expect(headerBlock).toContain(".settingsButton");
  });
});
