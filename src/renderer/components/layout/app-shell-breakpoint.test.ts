import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { APP_SHELL_MOBILE_MEDIA_QUERY } from "@/lib/use-media-query";

const shellCss = readFileSync(
  resolve(process.cwd(), "src/renderer/components/layout/app-shell.module.css"),
  "utf8"
);

describe("AppShell mobile breakpoint", () => {
  it("keeps the JavaScript media query aligned with the CSS navigation breakpoint", () => {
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
    expect(mobileBlock).toContain(".navDesktop");
    expect(mobileBlock).toContain(".hamburger");
    expect(mobileBlock).toContain(".mobileMenuOpen");
    expect(mobileBlock).toContain(".settingsButton");
  });
});
