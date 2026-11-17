import vm from "node:vm";

import { describe, expect, it } from "vitest";

import {
  buildAuthCode,
  buildClientConfig,
  buildInitScript,
  buildOfflineWaitCode,
  buildProbeCode,
  classifyOffline,
  classifyShot,
  matchesReady,
  parseRunCodeResult,
  toRegexDescriptor,
  type ProbeResult,
} from "./qa-probe.mjs";

function parses(src: string) {
  expect(() => new vm.Script(`(${src})`)).not.toThrow();
}

function baseProbe(overrides: Partial<ProbeResult> = {}): ProbeResult {
  return {
    finalUrl: "http://localhost:5173/recipes",
    theme: "light",
    notReady: null,
    notes: [],
    consoleErrors: [],
    pageErrors: [],
    stuckLoading: [],
    errorState: [],
    mainChars: 500,
    extra: 0,
    overflow: {
      scroller: null,
      docScrollWidth: 390,
      innerWidth: 390,
      offenders: [],
    },
    ...overrides,
  };
}

const opts = {
  expectedPath: "/recipes",
  expectedTheme: "light",
  mode: "light",
};

describe("generated sources", () => {
  it("init script parses and uses short animation duration", () => {
    const src = buildInitScript();
    expect(() => new vm.Script(src)).not.toThrow();
    expect(src).toContain("animation-duration:.001s!important");
    expect(src).not.toContain("animation:none");
  });

  it("client config nests context options and init script", () => {
    const cfg = buildClientConfig({
      tz: "UTC",
      initScriptPath: "/x/qa-init.js",
    });
    expect(cfg.browser.isolated).toBe(true);
    expect(cfg.browser.contextOptions.timezoneId).toBe("UTC");
    expect(cfg.browser.initScript).toEqual(["/x/qa-init.js"]);
  });

  it("auth code parses and embeds values safely", () => {
    const src = buildAuthCode({
      apiUrl: "http://127.0.0.1:1/",
      token: 'to"k`en${x}',
      theme: "dark",
      calView: "week",
    });
    parses(src);
    expect(src).toContain(JSON.stringify('"dark"'));
  });

  it("probe code parses for every action", () => {
    for (const action of [undefined, "next-week", "open-nav"] as const) {
      parses(
        buildProbeCode({
          url: "http://x/recipes?q=\"'`${y}",
          ready: { h1: "Recipes", text: "a", notText: "b", minMainChars: 10 },
          settleMs: 100,
          apiOrigin: "http://127.0.0.1:1",
          action,
          expectTheme: "dark",
          tallCap: 5000,
        })
      );
    }
  });

  it("probe code embeds regex descriptors and still parses", () => {
    const src = buildProbeCode({
      url: "http://x/",
      ready: {
        h1: toRegexDescriptor(/, Chef!$/),
        text: toRegexDescriptor(/[1-9]\d* of [1-9]\d* collected/),
        notText: "Loading",
      },
      apiOrigin: "http://127.0.0.1:1",
    });
    parses(src);
    expect(src).not.toContain("__MATCHES__");
    expect(src).toContain(JSON.stringify({ source: "[1-9]\\d* of [1-9]\\d* collected", flags: "" }));
  });

  it("offline wait code parses", () => {
    parses(buildOfflineWaitCode());
  });
});

describe("matchesReady", () => {
  const signal = toRegexDescriptor(/[1-9]\d* of [1-9]\d* collected/);

  it("rejects a stuck 0 of 0 and accepts real counts for regex signals", () => {
    expect(matchesReady("0 of 0 collected", signal)).toBe(false);
    expect(matchesReady("3 of 7 collected", signal)).toBe(true);
    expect(matchesReady("Hi, Chef!", toRegexDescriptor(/, Chef!$/))).toBe(true);
    expect(matchesReady("Hi, Chef! more", toRegexDescriptor(/, Chef!$/))).toBe(false);
  });

  it("keeps substring semantics for strings", () => {
    expect(matchesReady("Loading preferences…", "Loading")).toBe(true);
    expect(matchesReady("Done", "Loading")).toBe(false);
  });
});

describe("parseRunCodeResult", () => {
  it("parses plain JSON", () => {
    expect(parseRunCodeResult('{"a":1}\n')).toEqual({ a: 1 });
  });

  it("parses double-encoded JSON", () => {
    expect(
      parseRunCodeResult(JSON.stringify(JSON.stringify({ a: 1 })))
    ).toEqual({ a: 1 });
  });

  it("throws with truncated output on garbage", () => {
    const garbage = "x".repeat(1000);
    let message = "";
    try {
      parseRunCodeResult(garbage);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain("x".repeat(400));
    expect(message).not.toContain("x".repeat(401));
  });

  it("parses a recorded real --raw run-code sample", () => {
    // Captured from `playwright-cli -s=<s> --raw run-code --filename=p.js` (0.1.24);
    // the CLI prints the returned JSON string as a JSON-encoded string literal.
    const recorded = String.raw`"{\"a\":1,\"s\":\"x\\\"y\",\"tz\":\"UTC\"}"` + "\n";
    expect(parseRunCodeResult(recorded)).toEqual({ a: 1, s: 'x"y', tz: "UTC" });
  });
});

describe("classifyShot", () => {
  it("returns nothing for a clean probe", () => {
    expect(classifyShot(baseProbe(), opts)).toEqual([]);
  });

  it("flags each kind", () => {
    const probe = baseProbe({
      finalUrl: "http://localhost:5173/login",
      theme: "dark",
      notReady: "timeout",
      consoleErrors: ["boom"],
      pageErrors: ["oops"],
      stuckLoading: ['text "Loading"'],
      errorState: ["needs-connection"],
      overflow: {
        scroller: { scrollWidth: 500, clientWidth: 390 },
        docScrollWidth: 390,
        innerWidth: 390,
        offenders: [
          { desc: "div.x", rect: { left: 0, right: 500, top: 0, bottom: 10 } },
        ],
      },
    });
    const kinds = classifyShot(probe, opts)
      .map(f => f.kind)
      .sort();
    expect(kinds).toEqual(
      [
        "console-error",
        "page-error",
        "overflow-scroller",
        "overflow-element",
        "not-ready",
        "stuck-loading",
        "redirect",
        "error-state",
        "theme-mismatch",
      ].sort()
    );
  });

  it("does not flag redirect when only the query differs", () => {
    const probe = baseProbe({ finalUrl: "http://localhost:5173/recipes?x=1" });
    expect(classifyShot(probe, opts)).toEqual([]);
  });
});

describe("classifyOffline", () => {
  it("passes with banner and content", () => {
    const r = {
      banner: "Offline. Showing data",
      mainChars: 200,
      h1: "A",
      url: "u",
    };
    expect(classifyOffline(r, { minMainChars: 50 })).toEqual([]);
  });

  it("flags missing banner and empty content", () => {
    const r = { banner: null, mainChars: 3, h1: null, url: "u" };
    expect(classifyOffline(r, { minMainChars: 50 }).map(f => f.kind)).toEqual([
      "offline-banner-missing",
      "offline-content-empty",
    ]);
  });
});
