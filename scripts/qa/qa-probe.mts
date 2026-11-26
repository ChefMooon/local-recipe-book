/**
 * Page probe for the page QA harness (`npm run qa:pages`).
 *
 * Builds the JS sources that `playwright-cli run-code --filename <file>` runs
 * against the page, and parses/classifies what they return. Values are always
 * embedded with JSON.stringify into the source, never on a command line.
 */

// Mirrors the constants in qa-routes.mts / src/renderer/lib/platform/browser.ts.
// Declared locally so this file has no dependency on the other QA modules.
export const API_URL_KEY = "local-recipe-book.browser.api-url";
export const API_TOKEN_KEY = "local-recipe-book.browser.api-token";
export const THEME_KEY = "local-recipe-book.browser.setting.ui_theme";
export const CAL_VIEW_KEY = "cal_view";

export type ProbeAction = "next-week" | "open-nav";

/** A RegExp serialised as {source, flags}; evaluated in the page with new RegExp. */
export interface RegexDescriptor {
  source: string;
  flags: string;
}

/** A string (substring match) or a regex descriptor. */
export type ReadyMatcher = string | RegexDescriptor;

const MATCHES_READY_SOURCE =
  "(text, m) => typeof m === \"string\" ? text.includes(m) : new RegExp(m.source, m.flags).test(text)";

/** Same predicate the page runs for ready.text/notText; exported for tests. */
export const matchesReady: (text: string, matcher: ReadyMatcher) => boolean = new Function(
  `return ${MATCHES_READY_SOURCE}`
)();

export function toRegexDescriptor(value: string | RegExp): ReadyMatcher {
  return typeof value === "string" ? value : { source: value.source, flags: value.flags };
}

export interface ReadyOptions {
  /** Expected level-1 heading name (string = substring, descriptor = regex). */
  h1?: ReadyMatcher;
  /** Text that must be present on the page. */
  text?: ReadyMatcher;
  /** Text that must be absent (e.g. a skeleton or error message). */
  notText?: ReadyMatcher;
  /** Minimum `main.innerText.length`. */
  minMainChars?: number;
  /** Ready timeout in ms (default 15000). */
  timeoutMs?: number;
}

export interface ProbeCodeOptions {
  url: string;
  ready?: ReadyOptions;
  settleMs?: number;
  /** Origin of the API server, used for the network-idle check. */
  apiOrigin: string;
  action?: ProbeAction;
  expectTheme?: string;
  /** Cap applied to the reported `extra` scroll height. */
  tallCap?: number;
}

export interface Offender {
  desc: string;
  rect: { left: number; right: number; top: number; bottom: number };
}

export interface ErgonomicsOffender {
  desc: string;
  selector: string;
  width?: number;
  height?: number;
  fontSize?: number;
  minimum?: number;
}

export interface ProbeResult {
  finalUrl: string;
  theme: string | null;
  notReady: string | null;
  notes: string[];
  consoleErrors: string[];
  pageErrors: string[];
  stuckLoading: string[];
  errorState: string[];
  mainChars: number;
  extra: number;
  overflow: {
    scroller: { scrollWidth: number; clientWidth: number } | null;
    docScrollWidth: number;
    innerWidth: number;
    offenders: Offender[];
  };
  ergonomics: {
    touchTargetSmall: ErgonomicsOffender[];
    textClipped: ErgonomicsOffender[];
    textTooSmall: ErgonomicsOffender[];
  };
}

export type FindingKind =
  | "console-error"
  | "page-error"
  | "overflow-scroller"
  | "overflow-element"
  | "not-ready"
  | "stuck-loading"
  | "redirect"
  | "error-state"
  | "theme-mismatch"
  | "offline-banner-missing"
  | "offline-content-empty"
  | "touch-target-small"
  | "text-clipped"
  | "text-too-small";

export interface Finding {
  kind: FindingKind;
  message: string;
  selectors?: string[];
  severity?: "warning";
}

/** Console messages matching any of these are dropped. Comment each entry. */
export const IGNORED_CONSOLE_PATTERNS: RegExp[] = [];

const INIT_STYLE =
  "*,*::before,*::after{animation-duration:.001s!important;animation-delay:0s!important;animation-iteration-count:1!important;transition-duration:0s!important;scroll-behavior:auto!important;caret-color:transparent!important}";

/** JS source for the playwright init script (qa-init.js). */
export function buildInitScript(): string {
  return `(() => {
  const inject = () => {
    const style = document.createElement("style");
    style.setAttribute("data-qa-init", "");
    style.textContent = ${JSON.stringify(INIT_STYLE)};
    (document.head || document.documentElement).appendChild(style);
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", inject);
  } else {
    inject();
  }
})();
`;
}

/**
 * playwright-cli config. Kept as one builder because the JSON nesting is
 * unverified against the CLI version.
 */
export function buildClientConfig(options: {
  tz: string;
  initScriptPath?: string;
}) {
  return {
    browser: {
      isolated: true,
      contextOptions: {
        timezoneId: options.tz,
        locale: "en-US",
        reducedMotion: "reduce",
        serviceWorkers: "allow",
      },
      initScript: [options.initScriptPath ?? "<ABS_PATH_TO_QA_INIT_JS>"],
    },
  };
}

/** run-code function source that seeds auth, theme, and calendar view. */
export function buildAuthCode(options: {
  apiUrl: string;
  token: string;
  theme: string;
  calView: string;
}): string {
  const entries: Array<[string, string]> = [
    [API_URL_KEY, options.apiUrl],
    [API_TOKEN_KEY, options.token],
    [THEME_KEY, JSON.stringify(options.theme)],
    [CAL_VIEW_KEY, options.calView],
  ];
  return `async page => {
  const entries = ${JSON.stringify(entries)};
  await page.evaluate(entries => {
    for (const [key, value] of entries) localStorage.setItem(key, value);
  }, entries);
  return JSON.stringify({ ok: true });
}`;
}

const PROBE_TEMPLATE = String.raw`async page => {
  const cfg = __CFG__;
  const ready = cfg.ready || {};
  const notes = [];
  const consoleErrors = [];
  const pageErrors = [];
  let inFlight = 0;
  const tracked = new Set();
  const isApi = req => {
    const u = req.url();
    return u.startsWith(cfg.apiOrigin) && !/\/events(\?|$)/.test(u) && !/\/api\/sync\/revision/.test(u);
  };
  page.on("request", req => { if (isApi(req)) { tracked.add(req); inFlight++; } });
  const done = req => { if (tracked.delete(req)) inFlight = Math.max(0, inFlight - 1); };
  page.on("requestfinished", done);
  page.on("requestfailed", done);
  page.on("console", msg => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", err => pageErrors.push(String((err && err.message) || err)));

  await page.goto(cfg.url);

  let notReady = null;
  try {
    if (cfg.action === "next-week") {
      await page.getByRole("button", { name: "Go to next week" }).click({ timeout: 8000 });
    } else if (cfg.action === "open-nav") {
      await page.getByRole("button", { name: "Open navigation" }).click({ timeout: 8000 });
      await page.waitForFunction(() => !!document.querySelector('[data-qa="mobile-menu"][data-open="true"]'), null, { timeout: 5000 }).catch(() => notes.push("mobile menu did not open"));
    }
  } catch (err) {
    notReady = "action " + cfg.action + " failed: " + String((err && err.message) || err).split("\n")[0];
    notes.push(notReady);
  }

  const timeout = ready.timeoutMs || 15000;
  try {
    if (ready.h1) {
      const name = typeof ready.h1 === "string" ? ready.h1 : new RegExp(ready.h1.source, ready.h1.flags);
      await page.getByRole("heading", { level: 1, name }).first().waitFor({ timeout });
    }
    if (ready.text) {
      await page.waitForFunction(({ m }) => (__MATCHES__)(document.body.innerText, m), { m: ready.text }, { timeout });
    }
    if (ready.notText) {
      await page.waitForFunction(({ m }) => !(__MATCHES__)(document.body.innerText, m), { m: ready.notText }, { timeout });
    }
    if (ready.minMainChars) {
      await page.waitForFunction(n => {
        const m = document.querySelector("main");
        return !!m && m.innerText.length >= n;
      }, ready.minMainChars, { timeout });
    }
  } catch (err) {
    notReady = notReady || String((err && err.message) || err).split("\n")[0];
  }

  await page.evaluate(() => document.fonts.ready).catch(() => {});

  const idleStart = Date.now();
  let quietSince = Date.now();
  let idle = false;
  while (Date.now() - idleStart < 8000) {
    if (inFlight > 0) quietSince = Date.now();
    else if (Date.now() - quietSince >= 500) { idle = true; break; }
    await page.waitForTimeout(50);
  }
  if (!idle) notes.push("network idle cap (8s) hit; " + inFlight + " request(s) in flight");

  if (cfg.settleMs) await page.waitForTimeout(cfg.settleMs);

  const loadingProbe = () => {
    const found = [];
    const seen = new Set();
    const add = (kind, el) => {
      const t = (el.innerText || "").trim().slice(0, 60);
      const key = kind + "|" + t;
      if (!seen.has(key)) { seen.add(key); found.push(kind + (t ? ' "' + t + '"' : "")); }
    };
    for (const el of document.querySelectorAll("body *")) {
      if (el.children.length === 0 && /^loading\b/i.test((el.textContent || "").trim())) add("text", el);
    }
    for (const el of document.querySelectorAll('[aria-busy="true"]')) add("aria-busy", el);
    for (const el of document.querySelectorAll('[role="progressbar"]')) add("progressbar", el);
    for (const el of document.querySelectorAll(".animate-pulse")) add("animate-pulse", el);
    return found;
  };
  let stuckLoading = await page.evaluate(loadingProbe);
  const loadStart = Date.now();
  while (stuckLoading.length > 0 && Date.now() - loadStart < 3000) {
    await page.waitForTimeout(250);
    stuckLoading = await page.evaluate(loadingProbe);
  }

  const metrics = await page.evaluate(({ tallCap }) => {
    const main = document.querySelector("main");
    const errorState = [];
    if (document.querySelector("#needs-connection-title")) errorState.push("needs-connection");
    for (const h of document.querySelectorAll("h1")) {
      if (/not found|something went wrong/i.test(h.textContent || "")) errorState.push("h1: " + h.textContent.trim());
    }
    const mainText = main ? main.innerText : "";
    const m = mainText.match(/Unable to load .* right now/);
    if (m) errorState.push(m[0]);

    let scroller = null;
    for (let el = main && main.parentElement; el; el = el.parentElement) {
      const oy = getComputedStyle(el).overflowY;
      if (oy === "auto" || oy === "scroll") { scroller = el; break; }
    }
    const iw = window.innerWidth;
    const inClosedMenu = el => {
      for (let n = el; n; n = n.parentElement) {
        if (n.getAttribute("data-qa") === "mobile-menu" && n.getAttribute("data-open") !== "true") return true;
      }
      return false;
    };
    const inXScroller = el => {
      for (let n = el.parentElement; n; n = n.parentElement) {
        const ox = getComputedStyle(n).overflowX;
        if (ox === "auto" || ox === "scroll") return true;
      }
      return false;
    };
    const describe = el => {
      const cls = typeof el.className === "string" ? el.className.trim().split(/\s+/).filter(Boolean).join(".") : "";
      const text = (el.innerText || el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 40);
      return el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + (cls ? "." + cls : "") + (text ? ' "' + text + '"' : "");
    };
    const roots = [...new Set([main, document.querySelector('[data-qa="app-shell"]')].filter(Boolean))];
    const inScope = el => roots.some(root => root === el || root.contains(el));
    const isHidden = el => {
      for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
        const style = getComputedStyle(n);
        if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse" || (style.opacity !== "" && Number(style.opacity) === 0) || n.hasAttribute("hidden") || n.hasAttribute("inert") || n.getAttribute("aria-hidden") === "true") return true;
        if (n.getAttribute("data-qa") === "mobile-menu" && n.getAttribute("data-open") !== "true") return true;
      }
      return false;
    };
    const selectorOf = el => el.id ? "#" + el.id : el.tagName.toLowerCase() + (typeof el.className === "string" && el.className.trim() ? "." + el.className.trim().split(/\s+/).join(".") : "");
    const touchTargetSmall = [];
    const textClipped = [];
    const textTooSmall = [];
    const interactive = "button,a,input,select,textarea,[role=button],[role=link],[role=checkbox],[role=radio],[role=switch]";
    for (const el of document.querySelectorAll(interactive)) {
      if (touchTargetSmall.length >= 8) break;
      if (!inScope(el) || isHidden(el)) continue;
      const style = getComputedStyle(el);
      const isInlineLink = el.tagName === "A" && !el.hasAttribute("role") && style.display === "inline";
      if (isInlineLink) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const hasVisibleText = (el.innerText || "").trim().length > 0;
      const compactControl = !hasVisibleText && ["BUTTON", "A"].includes(el.tagName) || ["checkbox", "radio", "switch"].includes(el.getAttribute("role"));
      const minimum = compactControl ? 32 : 40;
      if (r.width < minimum || r.height < minimum) touchTargetSmall.push({ desc: describe(el), selector: selectorOf(el), width: Math.round(r.width), height: Math.round(r.height), minimum });
    }
    for (const el of document.querySelectorAll("main *, [data-qa='app-shell'] *")) {
      if (!inScope(el) || isHidden(el)) continue;
      const text = (el.innerText || el.textContent || "").trim();
      if (!text) continue;
      const style = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const clipped = (style.overflowX === "hidden" || style.overflowX === "clip" || style.overflowY === "hidden" || style.overflowY === "clip" || style.textOverflow === "ellipsis") && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1);
      if (clipped && textClipped.length < 8) textClipped.push({ desc: describe(el), selector: selectorOf(el), width: Math.round(r.width), height: Math.round(r.height) });
      const fontSize = Number.parseFloat(style.fontSize);
      if (fontSize < 14 && textTooSmall.length < 8) textTooSmall.push({ desc: describe(el), selector: selectorOf(el), fontSize });
    }
    const offenders = [];
    for (const el of document.querySelectorAll("body *")) {
      if (offenders.length >= 8) break;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (!(r.right > iw + 1 || r.left < -1)) continue;
      if (getComputedStyle(el).visibility === "hidden") continue;
      if (inClosedMenu(el) || inXScroller(el)) continue;
      offenders.push({ desc: describe(el), rect: { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom) } });
    }
    const scrollerInfo = scroller && scroller.scrollWidth > scroller.clientWidth + 1
      ? { scrollWidth: scroller.scrollWidth, clientWidth: scroller.clientWidth }
      : null;
    const rawExtra = scroller ? scroller.scrollHeight - scroller.clientHeight : 0;
    return {
      theme: document.documentElement.dataset.theme || null,
      errorState,
      mainChars: mainText.length,
      extra: Math.max(0, Math.min(rawExtra, tallCap)),
      overflow: {
        scroller: scrollerInfo,
        docScrollWidth: document.documentElement.scrollWidth,
        innerWidth: iw,
        offenders,
      },
      ergonomics: { touchTargetSmall, textClipped, textTooSmall },
    };
  }, { tallCap: cfg.tallCap == null ? 20000 : cfg.tallCap });

  const result = Object.assign({
    finalUrl: page.url(),
    notReady,
    notes,
    consoleErrors,
    pageErrors,
    stuckLoading,
  }, metrics);
  return JSON.stringify(result);
}`;

/** One async function source for `run-code` that probes a single page. */
export function buildProbeCode(options: ProbeCodeOptions): string {
  return PROBE_TEMPLATE.replace("__CFG__", () => JSON.stringify(options)).replaceAll(
    "__MATCHES__",
    () => MATCHES_READY_SOURCE
  );
}

/** run-code source that waits for the offline / connection-lost banner. */
export function buildOfflineWaitCode(): string {
  return String.raw`async page => {
  let banner = null;
  try {
    const loc = page.locator('[role="alert"]').filter({ hasText: /Offline\.|Server connection lost/ }).first();
    await loc.waitFor({ timeout: 20000 });
    banner = ((await loc.innerText()) || "").trim().slice(0, 200);
  } catch (err) {
    banner = null;
  }
  const info = await page.evaluate(() => {
    const main = document.querySelector("main");
    const h1 = document.querySelector("h1");
    return {
      mainChars: main ? main.innerText.length : 0,
      h1: h1 ? h1.textContent.trim() : null,
      url: location.href,
    };
  });
  return JSON.stringify(Object.assign({ banner }, info));
}`;
}

export interface OfflineResult {
  banner: string | null;
  mainChars: number;
  h1: string | null;
  url: string;
}

export function classifyOffline(
  result: OfflineResult,
  options: { minMainChars: number }
): Finding[] {
  const findings: Finding[] = [];
  if (!result.banner) {
    findings.push({
      kind: "offline-banner-missing",
      message: "No Offline / Server connection lost banner appeared within 20s",
    });
  }
  if (result.mainChars < options.minMainChars) {
    findings.push({
      kind: "offline-content-empty",
      message: `Main content has ${result.mainChars} chars offline (min ${options.minMainChars})`,
    });
  }
  return findings;
}

/**
 * Parses `playwright-cli --raw run-code` stdout. The result may be JSON, or a
 * JSON string containing JSON, so decode up to twice.
 */
export function parseRunCodeResult<T = unknown>(stdout: string): T {
  let value: unknown = stdout.trim();
  try {
    for (let i = 0; i < 2; i++) {
      if (typeof value !== "string") break;
      value = JSON.parse(value);
    }
    if (typeof value === "string") throw new Error("not JSON");
    return value as T;
  } catch {
    throw new Error(`Could not parse run-code output: ${stdout.slice(0, 400)}`);
  }
}

function pathOf(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
}

export function classifyShot(
  probe: ProbeResult,
  options: {
    expectedPath: string;
    expectedTheme?: string;
    mode?: string;
  }
): Finding[] {
  const findings: Finding[] = [];
  for (const text of probe.consoleErrors ?? []) {
    if (IGNORED_CONSOLE_PATTERNS.some(re => re.test(text))) continue;
    findings.push({ kind: "console-error", message: text.slice(0, 300) });
  }
  for (const text of probe.pageErrors ?? []) {
    findings.push({ kind: "page-error", message: text.slice(0, 300) });
  }
  for (const o of probe.ergonomics?.touchTargetSmall ?? []) {
    findings.push({ kind: "touch-target-small", message: `${o.desc} is ${o.width}x${o.height}px (minimum ${o.minimum}px)`, selectors: [o.selector], severity: "warning" });
  }
  for (const o of probe.ergonomics?.textClipped ?? []) {
    findings.push({ kind: "text-clipped", message: `${o.desc} clips overflowing text`, selectors: [o.selector], severity: "warning" });
  }
  for (const o of probe.ergonomics?.textTooSmall ?? []) {
    findings.push({ kind: "text-too-small", message: `${o.desc} uses ${o.fontSize}px text (minimum 14px)`, selectors: [o.selector], severity: "warning" });
  }
  const sc = probe.overflow?.scroller;
  if (sc) {
    findings.push({
      kind: "overflow-scroller",
      message: `Scroller scrollWidth ${sc.scrollWidth} > clientWidth ${sc.clientWidth}`,
    });
  }
  for (const o of probe.overflow?.offenders ?? []) {
    findings.push({
      kind: "overflow-element",
      message: `${o.desc} [left ${o.rect.left}, right ${o.rect.right}] (innerWidth ${probe.overflow.innerWidth})`,
    });
  }
  if (probe.notReady) {
    findings.push({ kind: "not-ready", message: probe.notReady });
  }
  if (probe.stuckLoading?.length) {
    findings.push({
      kind: "stuck-loading",
      message: probe.stuckLoading.join("; "),
    });
  }
  if (pathOf(probe.finalUrl) !== options.expectedPath) {
    findings.push({
      kind: "redirect",
      message: `Expected ${options.expectedPath}, ended at ${pathOf(probe.finalUrl)}`,
    });
  }
  for (const text of probe.errorState ?? []) {
    findings.push({ kind: "error-state", message: text });
  }
  if (options.expectedTheme && probe.theme !== options.expectedTheme) {
    findings.push({
      kind: "theme-mismatch",
      message: `Expected theme ${options.expectedTheme}, got ${probe.theme ?? "none"}${options.mode ? ` (${options.mode})` : ""}`,
    });
  }
  return findings;
}
