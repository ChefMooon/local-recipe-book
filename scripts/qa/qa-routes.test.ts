import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  ROUTES,
  SIZES,
  UsageError,
  buildShotPlan,
  extractRouterPaths,
  parseArgs,
  resolveSelection,
  resolveSize,
} from "./qa-routes.mjs";

const IDS = {
  recipeId: "r1",
  groceryListId: "g1",
  longGroceryListId: "g2",
  prepListId: "p1",
  longRecipeId: "r2",
};

function plan(argv: string[], ids: Record<string, string> = IDS) {
  return buildShotPlan(resolveSelection(parseArgs(argv)), ids);
}

describe("registry", () => {
  it("has 12 base routes and 5 extras with unique slugs", () => {
    expect(ROUTES.filter((r) => !r.extra)).toHaveLength(12);
    expect(ROUTES.filter((r) => r.extra)).toHaveLength(5);
    expect(new Set(ROUTES.map((r) => r.slug)).size).toBe(ROUTES.length);
    expect(SIZES.map((s) => s.name)).toEqual(["desktop", "phone", "small", "tablet"]);
  });
});

describe("sizes", () => {
  it("resolves aliases and raw WxH", () => {
    expect(resolveSize("phone")).toBe("390x844");
    expect(resolveSize("DESKTOP")).toBe("1440x900");
    expect(resolveSize("800x600")).toBe("800x600");
    expect(() => resolveSize("huge")).toThrow(UsageError);
  });
});

describe("shot counts", () => {
  it("full light = 66", () => {
    const { shots, skipped } = plan([]);
    expect(shots).toHaveLength(66);
    expect(skipped).toHaveLength(0);
  });

  it("--theme both = 132, extras once per theme", () => {
    const { shots } = plan(["--theme", "both"]);
    expect(shots).toHaveLength(132);
    expect(shots.filter((s) => s.slug === "home-menu" && s.theme === "dark")).toHaveLength(3);
  });

  it("quick = 24 base shots at desktop and phone, light", () => {
    const { shots } = plan(["--preset", "quick"]);
    expect(shots).toHaveLength(24);
    expect(new Set(shots.map((s) => s.size))).toEqual(new Set(["1440x900", "390x844"]));
    expect(new Set(shots.map((s) => s.theme))).toEqual(new Set(["light"]));
  });

  it("quick honours --theme", () => {
    expect(plan(["--preset=quick", "--theme=dark"]).shots).toHaveLength(24);
  });

  it("--empty = 36 with dynamic routes expected-skipped", () => {
    const { shots, skipped } = plan(["--empty"], {});
    expect(shots).toHaveLength(36);
    expect(skipped).toHaveLength(12);
    expect(skipped.every((s) => s.expected)).toBe(true);
    expect(shots.every((s) => s.file.startsWith("screenshots/qa/empty/"))).toBe(true);
    expect(shots.every((s) => s.mode === "empty")).toBe(true);
  });

  it("single route + size = 1", () => {
    const { shots } = plan(["--routes", "home", "--sizes", "phone"]);
    expect(shots).toHaveLength(1);
  });

  it("--routes accepts extras and respects their size limits", () => {
    expect(plan(["--routes", "home-menu"]).shots).toHaveLength(3);
    expect(plan(["--routes", "grocery-list-offline"]).shots).toHaveLength(3);
    expect(plan(["--routes", "meal-plan-next"]).shots).toHaveLength(4);
    expect(plan(["--routes", "home-menu", "--sizes", "desktop"]).shots).toHaveLength(0);
  });
});

describe("shot details", () => {
  it("orders by theme, then size, then route; builds keys and files", () => {
    const { shots } = plan(["--routes", "home,stats", "--sizes", "desktop,phone", "--theme", "both"]);
    expect(shots.map((s) => s.key)).toEqual([
      "seeded|light|home|1440x900",
      "seeded|light|stats|1440x900",
      "seeded|light|home|390x844",
      "seeded|light|stats|390x844",
      "seeded|dark|home|1440x900",
      "seeded|dark|stats|1440x900",
      "seeded|dark|home|390x844",
      "seeded|dark|stats|390x844",
    ]);
    expect(shots[0].file).toBe("screenshots/qa/home-1440x900.png");
    expect(shots[4].file).toBe("screenshots/qa/home-1440x900-dark.png");
  });

  it("substitutes ids into dynamic urls", () => {
    const { shots } = plan(["--routes", "recipes-detail,grocery-list-shop-long", "--sizes", "phone"]);
    expect(shots.map((s) => s.url)).toEqual(["/recipes/r1", "/grocery-list/shop/g2"]);
  });
});

describe("skipped handling", () => {
  it("seeded mode with a missing id is a non-expected skip", () => {
    const { shots, skipped } = plan(
      ["--routes", "recipes-detail,home", "--sizes", "phone"],
      { groceryListId: "g1" }
    );
    expect(shots.map((s) => s.slug)).toEqual(["home"]);
    expect(skipped).toHaveLength(1);
    expect(skipped[0]).toMatchObject({ slug: "recipes-detail", expected: false });
  });

  it("empty mode skips dynamic routes as expected", () => {
    const { skipped } = plan(["--empty", "--routes", "recipes-detail", "--sizes", "phone"], {});
    expect(skipped).toHaveLength(1);
    expect(skipped[0]).toMatchObject({ expected: true, reason: "skipped (empty mode)" });
  });
});

describe("usage errors", () => {
  it("rejects unknown flags, slugs, sizes, values", () => {
    expect(() => parseArgs(["--bogus"])).toThrow(UsageError);
    expect(() => parseArgs(["--routes", "nope"])).toThrow(UsageError);
    expect(() => parseArgs(["--sizes", "huge"])).toThrow(UsageError);
    expect(() => parseArgs(["--preset", "x"])).toThrow(UsageError);
    expect(() => parseArgs(["--theme", "x"])).toThrow(UsageError);
    expect(() => parseArgs(["--routes"])).toThrow(UsageError);
  });

  it("rejects combining --serve, --attach, --stop", () => {
    expect(() => parseArgs(["--serve", "--attach"])).toThrow(UsageError);
    expect(() => parseArgs(["--attach", "--stop"])).toThrow(UsageError);
    expect(parseArgs(["--serve"]).serve).toBe(true);
  });

  it("parses the remaining flags", () => {
    const o = parseArgs([
      "--no-screenshot", "--full-page", "--dev", "--rebuild", "--keep-tmp",
      "--tz", "UTC", "--browser", "chrome", "--out", "x",
    ]);
    expect(o).toMatchObject({
      screenshot: false, fullPage: true, dev: true, rebuild: true, keepTmp: true,
      tz: "UTC", browser: "chrome", out: "x",
    });
  });
});

describe("router rot guard", () => {
  const source = readFileSync(
    path.resolve(import.meta.dirname, "../../src/renderer/router.tsx"),
    "utf8"
  );

  it("extracts paths from router source", () => {
    expect(extractRouterPaths(`{ path: "/", children: [{ index: true }, { path: "a/:id" }] }, { path: "/connect" }`))
      .toEqual(["/", "/a/:id", "/connect"]);
  });

  it("every router path has a registry pattern", () => {
    const patterns = new Set(ROUTES.map((r) => r.pattern));
    const missing = extractRouterPaths(source).filter((p) => !patterns.has(p));
    expect(missing).toEqual([]);
  });

  it("every registry pattern exists in the router", () => {
    const paths = new Set(extractRouterPaths(source));
    const stale = [...new Set(ROUTES.map((r) => r.pattern))].filter((p) => !paths.has(p));
    expect(stale).toEqual([]);
  });
});
