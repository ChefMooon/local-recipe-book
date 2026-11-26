import vm from "node:vm";
// @ts-expect-error jsdom is available at runtime but the project does not install its type package.
import { JSDOM } from "jsdom";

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
    ergonomics: { touchTargetSmall: [], textClipped: [], textTooSmall: [] },
    ...overrides,
  };
}

async function runGeneratedProbe(html: string, setup?: (document: Document) => void) {
  const dom = new JSDOM(html, {
    url: "http://localhost:5173/recipes",
    pretendToBeVisual: true,
    runScripts: "outside-only",
  });
  const { window } = dom;
  window.document.documentElement.dataset.theme = "light";
  Object.defineProperty(window.HTMLElement.prototype, "innerText", {
    configurable: true,
    get() { return this.textContent ?? ""; },
  });
  setup?.(window.document);
  Object.defineProperty(window.document, "fonts", { value: { ready: Promise.resolve() } });
  let now = 1_000;
  window.Date.now = () => (now += 1_000);
  const run = window.eval(`(${buildProbeCode({ url: "http://localhost:5173/recipes", apiOrigin: "http://localhost:4001" })})`) as (page: unknown) => Promise<string>;
  const page = {
    on: () => undefined,
    goto: async () => undefined,
    url: () => "http://localhost:5173/recipes",
    waitForTimeout: async () => undefined,
    evaluate: async (callback: (arg?: unknown) => unknown, arg?: unknown) => callback(arg),
  };
  try {
    return JSON.parse(await run(page)) as ProbeResult;
  } finally {
    window.close();
  }
}

function setGeometry(
  element: Element,
  rect: { width: number; height: number },
  scroll: { width?: number; height?: number } = {},
) {
  Object.defineProperty(element, "getBoundingClientRect", {
    value: () => ({
      left: 0,
      right: rect.width,
      top: 0,
      bottom: rect.height,
      width: rect.width,
      height: rect.height,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }),
  });
  Object.defineProperty(element, "clientWidth", { value: rect.width });
  Object.defineProperty(element, "clientHeight", { value: rect.height });
  Object.defineProperty(element, "scrollWidth", { value: scroll.width ?? rect.width });
  Object.defineProperty(element, "scrollHeight", { value: scroll.height ?? rect.height });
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

  it("probe source limits ergonomics checks to visible main and shell content", () => {
    const src = buildProbeCode({ url: "http://x/", apiOrigin: "http://127.0.0.1:1" });
    expect(src).toContain("touchTargetSmall");
    expect(src).toContain("textClipped");
    expect(src).toContain("textTooSmall");
    expect(src).toContain("aria-hidden");
    expect(src).toContain("data-open=\"true\"");
    expect(src).toContain('style.display === "inline"');
    expect(src).toContain("document.querySelector('[data-qa=\"app-shell\"]");
    expect(src).toContain('n.getAttribute("data-qa") === "mobile-menu"');
    expect(src).not.toContain("[class*='shell']");
    expect(src).toContain("const inScope = el => roots.some");
    expect(src).toContain("style.textOverflow === \"ellipsis\"");
    expect(src).toContain("const minimum = compactControl ? 32 : 40");
  });

  it("executes the probe on the P1 clipped grocery title", async () => {
    const probe = await runGeneratedProbe(`
      <div class="shell">
        <header><button class="primary" style="width:48px;height:48px;font-size:16px">Save</button></header>
        <main>
          <h2 class="editorName" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:22px">QA long names for the grocery list page overflow and wrapping checks</h2>
          <p class="muted" style="font-size:12px">Muted help text</p>
        </main>
      </div>
    `, (document) => {
      setGeometry(document.querySelector(".editorName")!, { width: 140, height: 32 }, { width: 420 });
      setGeometry(document.querySelector(".muted")!, { width: 120, height: 16 });
      setGeometry(document.querySelector(".primary")!, { width: 48, height: 48 });
    });
    expect(classifyShot(probe, opts)).toEqual([
      {
        kind: "text-clipped",
        message: 'h2.editorName "QA long names for the grocery list page " clips overflowing text',
        selectors: ["h2.editorName"],
        severity: "warning",
      },
      {
        kind: "text-too-small",
        message: 'p.muted "Muted help text" uses 12px text (minimum 14px)',
        selectors: ["p.muted"],
        severity: "warning",
      },
    ]);
  });

  it("executes the probe without flagging compliant, hidden, or inline-link controls", async () => {
    const probe = await runGeneratedProbe(`
      <div class="shell">
        <header><button class="compliant wide" style="width:44px;height:44px;font-size:16px">Save</button></header>
        <main>
          <button class="icon compact" aria-label="Open" style="width:36px;height:36px;font-size:16px"><svg></svg></button>
          <button class="hidden-control" hidden style="width:10px;height:10px;font-size:16px">Hidden</button>
          <p style="font-size:16px">More <a class="inline-link" href="#" style="display:inline;font-size:16px">details</a></p>
        </main>
      </div>
    `, (document) => {
      setGeometry(document.querySelector(".compliant")!, { width: 44, height: 44 });
      setGeometry(document.querySelector(".icon")!, { width: 36, height: 36 });
      setGeometry(document.querySelector(".hidden-control")!, { width: 10, height: 10 });
      setGeometry(document.querySelector(".inline-link")!, { width: 18, height: 16 });
    });
    expect(probe.ergonomics).toEqual({ touchTargetSmall: [], textClipped: [], textTooSmall: [] });
  });

  it("checks app-shell controls outside main and skips closed mobile navigation", async () => {
    const probe = await runGeneratedProbe(`
      <div data-qa="app-shell">
        <header><button class="shell-control" style="font-size:16px">Shell action</button></header>
        <nav data-qa="mobile-menu" data-open="false"><a class="menu-link" href="/" style="display:block;font-size:16px">Home</a></nav>
        <main><p>Page content</p></main>
      </div>
    `, (document) => {
      setGeometry(document.querySelector(".shell-control")!, { width: 30, height: 30 });
      setGeometry(document.querySelector(".menu-link")!, { width: 30, height: 30 });
    });

    expect(probe.ergonomics.touchTargetSmall).toEqual([
      expect.objectContaining({ selector: "button.shell-control", minimum: 40 }),
    ]);
  });

  it("includes mobile navigation controls when data-open is true", async () => {
    const probe = await runGeneratedProbe(`
      <div data-qa="app-shell">
        <nav data-qa="mobile-menu" data-open="true"><a class="menu-link" href="/" style="display:block;font-size:16px">Home</a></nav>
        <main><p>Page content</p></main>
      </div>
    `, (document) => {
      setGeometry(document.querySelector(".menu-link")!, { width: 30, height: 30 });
    });

    expect(probe.ergonomics.touchTargetSmall).toEqual([
      expect.objectContaining({ selector: "a.menu-link", minimum: 40 }),
    ]);
  });

  it("builds a valid multi-class selector from the executed probe source", async () => {
    const probe = await runGeneratedProbe(`
      <div class="shell"><main>
        <button class="icon compact" aria-label="Open" style="font-size:16px"><svg></svg></button>
      </main></div>
    `, (document) => {
      setGeometry(document.querySelector(".icon")!, { width: 28, height: 30 });
    });
    expect(probe.ergonomics.touchTargetSmall).toEqual([
      expect.objectContaining({ selector: "button.icon.compact", minimum: 32 }),
    ]);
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
      ergonomics: {
        touchTargetSmall: [{ desc: 'button "Save"', selector: "button.save", width: 36, height: 36, minimum: 40 }],
        textClipped: [{ desc: "h2.title", selector: "h2.title", width: 100, height: 24 }],
        textTooSmall: [{ desc: "span.muted", selector: "span.muted", fontSize: 12 }],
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
        "touch-target-small",
        "text-clipped",
        "text-too-small",
      ].sort()
    );
  });

  it("does not flag redirect when only the query differs", () => {
    const probe = baseProbe({ finalUrl: "http://localhost:5173/recipes?x=1" });
    expect(classifyShot(probe, opts)).toEqual([]);
  });

  it("does not flag ergonomics when the probed controls and text are compliant", () => {
    expect(classifyShot(baseProbe({
      ergonomics: {
        touchTargetSmall: [],
        textClipped: [],
        textTooSmall: [],
      },
    }), opts)).toEqual([]);
  });

  it("classifies the P1 clipped grocery title and an undersized control as warnings", () => {
    const findings = classifyShot(baseProbe({
      ergonomics: {
        touchTargetSmall: [{ desc: 'button "+ Add"', selector: "button.add", width: 36, height: 38, minimum: 40 }],
        textClipped: [{ desc: 'div.editorName "QA long names for the grocery l…"', selector: ".editorName", width: 220, height: 30 }],
        textTooSmall: [],
      },
    }), opts);
    expect(findings).toEqual([
      { kind: "touch-target-small", message: 'button "+ Add" is 36x38px (minimum 40px)', selectors: ["button.add"], severity: "warning" },
      { kind: "text-clipped", message: 'div.editorName "QA long names for the grocery l…" clips overflowing text', selectors: [".editorName"], severity: "warning" },
    ]);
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
