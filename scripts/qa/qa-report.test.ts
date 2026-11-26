import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  checkPng,
  collectIndexEntries,
  compareAfterWrite,
  computeVerdict,
  formatSummary,
  isFullRun,
  mergeReport,
  renderIndexHtml,
  rotateToPrev,
  type QaRun,
  type ShotResult,
  type ShotStatus,
} from "./qa-report.mjs";

function shot(
  slug: string,
  size: string,
  status: ShotStatus,
  extra: Partial<ShotResult> = {},
): ShotResult {
  return {
    key: `seeded|light|${slug}|${size}`,
    mode: "seeded",
    theme: "light",
    slug,
    size,
    status,
    findings: [],
    screenshot: `${slug}-${size}.png`,
    ...extra,
  };
}

function makeRun(results: ShotResult[], extra: Partial<QaRun> = {}): QaRun {
  return {
    startedAt: "2026-11-17T10:00:00.000Z",
    durationMs: 12_300,
    gitSha: "abc1234",
    dirty: true,
    build: { kind: "rebuilt", seconds: 42 },
    seedAnchor: {
      capturedAt: "2026-11-17",
      tz: "UTC",
      weekStartMonday: "2026-11-16",
      nextWeekStart: "2026-11-23",
      mode: "seeded",
    },
    results,
    harness: {},
    ...extra,
  };
}

describe("computeVerdict", () => {
  it("is CLEAN/0 with only OK and expected skips", () => {
    expect(computeVerdict([shot("a", "phone", "OK"), shot("b", "phone", "skip")], {})).toEqual({
      verdict: "CLEAN",
      exitCode: 0,
    });
  });

  it("is FINDINGS/2 for findings only", () => {
    const r = shot("a", "phone", "FIND", { findings: [{ kind: "redirect" }] });
    expect(computeVerdict([r], {})).toEqual({ verdict: "FINDINGS", exitCode: 2 });
  });

  it("keeps warning-only shots at OK and a warning-only run CLEAN", () => {
    const r = shot("a", "phone", "OK", {
      findings: [
        { kind: "touch-target-small", severity: "warning" },
        { kind: "text-clipped", severity: "warning" },
        { kind: "text-too-small", severity: "warning" },
      ],
    });
    expect(r.status).toBe("OK");
    expect(computeVerdict([r], {})).toEqual({ verdict: "CLEAN", exitCode: 0 });
    expect(computeVerdict([
      { ...r, findings: [...r.findings, { kind: "redirect" }] },
    ], {})).toEqual({ verdict: "FINDINGS", exitCode: 2 });
  });

  it("is FAILED/1 for FAIL, unexpected seeded skip, and harness flags", () => {
    expect(computeVerdict([shot("a", "phone", "FAIL")], {}).exitCode).toBe(1);
    expect(computeVerdict([shot("a", "phone", "skip", { expectedSkip: false })], {}).verdict).toBe(
      "FAILED",
    );
    expect(computeVerdict([], { fixturePostFailed: true }).exitCode).toBe(1);
    expect(computeVerdict([], { staleAttach: true }).exitCode).toBe(1);
    expect(computeVerdict([], { usageError: true }).exitCode).toBe(1);
    expect(computeVerdict([], { missingCli: true }).exitCode).toBe(1);
  });

  it("failure outranks findings", () => {
    const f = shot("a", "phone", "FIND", { findings: [{ kind: "redirect" }] });
    expect(computeVerdict([f, shot("b", "phone", "FAIL")], {}).verdict).toBe("FAILED");
  });

  it("ignores unexpected skips in empty mode", () => {
    const r = shot("a", "phone", "skip", { mode: "empty", expectedSkip: false });
    expect(computeVerdict([r], {}).verdict).toBe("CLEAN");
  });
});

describe("formatSummary", () => {
  it("renders verdict header, grid, findings and hints", () => {
    const run = makeRun(
      [
        shot("home", "desktop", "OK"),
        shot("home", "phone", "FIND", {
          findings: [
            { kind: "overflow-element", selectors: [".wide-table"] },
            { kind: "console-error", message: "boom" },
          ],
        }),
        shot("recipes", "desktop", "skip"),
      ],
      {
        changes: [
          { rel: "home-phone.png", oldHash: "a", newHash: "b", changed: true },
          { rel: "home-desktop.png", oldHash: "a", newHash: "a", changed: false },
        ],
      },
    );
    const text = formatSummary(run);
    const lines = text.split("\n");
    expect(lines[0]).toBe("VERDICT: FINDINGS");
    expect(lines[1]).toBe("exit code: 2");
    expect(text).toContain("seed anchor: 2026-11-17 (UTC)");
    expect(text).toContain("git: abc1234 (dirty)");
    expect(text).toContain("build: rebuilt (42s)");
    expect(text).toContain("seeded|light|home     OK       FIND\n");
    expect(text).toContain("seeded|light|recipes  skip");
    expect(text).toContain("  console-error (1)");
    expect(text).toContain("      - .wide-table");
    expect(text).toContain("seeded|light|home|phone  home-phone.png");
    expect(text).toContain("CHANGED SINCE PREV (hint only)\n  home-phone.png\n");
    expect(text).not.toContain("  home-desktop.png\n");
  });

  it("renders build variants and CLEAN output", () => {
    const clean = formatSummary(
      makeRun([shot("a", "phone", "OK")], { build: { kind: "dev" }, dirty: false }),
    );
    expect(clean).toContain("VERDICT: CLEAN");
    expect(clean).toContain("build: n/a (--dev)");
    expect(clean).toContain("git: abc1234\n");
    expect(formatSummary(makeRun([], { build: { kind: "reused" } }))).toContain("build: reused");
  });

  it("lists ergonomics warnings in the findings summary", () => {
    const text = formatSummary(makeRun([
      shot("grocery-list", "phone", "OK", {
        findings: [
          { kind: "touch-target-small", message: "button.add is 36x38px", selectors: ["button.add"], severity: "warning" },
          { kind: "text-clipped", message: "h2.title clips overflowing text", selectors: ["h2.title"], severity: "warning" },
          { kind: "text-too-small", message: "span.muted uses 12px text", selectors: ["span.muted"], severity: "warning" },
        ],
      }),
    ]));
    expect(text).toContain("VERDICT: CLEAN");
    expect(text).toContain("touch-target-small (1) [warning]");
    expect(text).toContain("text-clipped (1) [warning]");
    expect(text).toContain("text-too-small (1) [warning]");
    expect(text).toContain("      - h2.title");
  });

  it("lists harness failures", () => {
    const text = formatSummary(makeRun([shot("a", "phone", "FAIL", { error: "timeout" })]));
    expect(text).toContain("VERDICT: FAILED");
    expect(text).toContain("seeded|light|a|phone: timeout");
  });
});

describe("mergeReport", () => {
  const full = makeRun([shot("a", "phone", "OK"), shot("b", "phone", "OK")], {
    ids: { recipeId: "r1" },
  });

  it("full run replaces all shots and lastRun", () => {
    const base = mergeReport(null, full, { full: true });
    const next = mergeReport(base, makeRun([shot("c", "phone", "OK")]), { full: true });
    expect(Object.keys(next.shots)).toEqual(["seeded|light|c|phone"]);
    expect(next.lastRun.keys).toEqual(["seeded|light|c|phone"]);
    expect(next.seedAnchor.weekStartMonday).toBe("2026-11-16");
  });

  it("partial run merges by key and lastRun covers only this run", () => {
    const base = mergeReport(null, full, { full: true });
    const part = makeRun([shot("a", "phone", "FIND", { findings: [{ kind: "redirect" }] })], {
      startedAt: "2026-11-18T00:00:00.000Z",
    });
    const next = mergeReport(base, part, { full: false });
    expect(Object.keys(next.shots).sort()).toEqual([
      "seeded|light|a|phone",
      "seeded|light|b|phone",
    ]);
    expect(next.shots["seeded|light|a|phone"].status).toBe("FIND");
    expect(next.shots["seeded|light|b|phone"].status).toBe("OK");
    expect(next.lastRun.keys).toEqual(["seeded|light|a|phone"]);
    expect(next.lastRun.verdict).toBe("FINDINGS");
    expect(next.ids.recipeId).toBe("r1");
  });

  it("--no-screenshot keeps the existing PNG path", () => {
    const base = mergeReport(null, full, { full: true });
    const part = makeRun([shot("a", "phone", "OK", { screenshot: null })]);
    const next = mergeReport(base, part, { full: false });
    const rec = next.shots["seeded|light|a|phone"];
    expect(rec.screenshot).toBeNull();
    expect(rec.png).toBe("a-phone.png");
  });
});

describe("png rotation, hashing and index", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "qa-report-"));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("checkPng validates existence and size", async () => {
    await writeFile(path.join(dir, "ok.png"), "x");
    await writeFile(path.join(dir, "empty.png"), "");
    expect((await checkPng(path.join(dir, "ok.png"))).ok).toBe(true);
    expect((await checkPng(path.join(dir, "empty.png"))).ok).toBe(false);
    expect((await checkPng(path.join(dir, "nope.png"))).reason).toBe("missing");
  });

  it("rotates old PNGs to prev/ and reports hash changes", async () => {
    await mkdir(path.join(dir, "empty"), { recursive: true });
    await writeFile(path.join(dir, "a.png"), "old-a");
    await writeFile(path.join(dir, "empty", "b.png"), "same");
    const recs = await rotateToPrev(dir, ["a.png", "empty/b.png", "new.png"]);
    expect(await readFile(path.join(dir, "prev", "a.png"), "utf8")).toBe("old-a");
    expect(await readFile(path.join(dir, "prev", "empty", "b.png"), "utf8")).toBe("same");
    expect(recs.find((r) => r.rel === "new.png")?.oldHash).toBeNull();

    await writeFile(path.join(dir, "a.png"), "new-a");
    await writeFile(path.join(dir, "empty", "b.png"), "same");
    await writeFile(path.join(dir, "new.png"), "fresh");
    const changes = await compareAfterWrite(dir, recs);
    const by = Object.fromEntries(changes.map((c) => [c.rel, c.changed]));
    expect(by).toEqual({ "a.png": true, "empty/b.png": false, "new.png": false });
  });

  it("index html lists every PNG, excludes prev/, and escapes", async () => {
    await mkdir(path.join(dir, "prev"), { recursive: true });
    await mkdir(path.join(dir, "empty"), { recursive: true });
    await writeFile(path.join(dir, "home-phone.png"), "1");
    await writeFile(path.join(dir, "empty", "home-tablet.png"), "2");
    await writeFile(path.join(dir, "prev", "home-phone.png"), "3");
    const report = mergeReport(
      null,
      makeRun([shot("home", "phone", "FIND", { findings: [{ kind: "redirect" }] })]),
      { full: true },
    );
    await writeFile(path.join(dir, "report.json"), JSON.stringify(report));

    const entries = await collectIndexEntries(dir);
    expect(entries.map((e) => e.png).sort()).toEqual(["empty/home-tablet.png", "home-phone.png"]);
    const html = renderIndexHtml(entries);
    expect(html).toContain('src="home-phone.png"');
    expect(html).toContain('src="empty/home-tablet.png"');
    expect(html).not.toContain("prev/");
    expect(html).toContain('loading="lazy"');
    expect(html).toContain('class="badge FIND"');
    expect(html).toContain("<h2>empty</h2>");
    expect(html).toContain("<h2>seeded</h2>");
  });

  it("escapes HTML in entries", () => {
    const html = renderIndexHtml([
      {
        mode: "seeded",
        theme: "light",
        slug: "<b>x</b>",
        size: "phone",
        status: "OK",
        png: 'a"b.png',
      },
    ]);
    expect(html).not.toContain("<b>x</b>");
    expect(html).toContain("&lt;b&gt;x&lt;/b&gt;");
    expect(html).toContain("a&quot;b.png");
  });
});

describe("isFullRun", () => {
  const base = { preset: "full", screenshot: true, aborted: false };

  it("is true only for an unfiltered one-shot full run", () => {
    expect(isFullRun(base)).toBe(true);
  });

  it("merges for attach runs even without filters", () => {
    expect(isFullRun({ ...base, attach: true })).toBe(false);
  });

  it("merges for filtered, no-screenshot, quick or aborted runs", () => {
    expect(isFullRun({ ...base, routes: ["/recipes"] })).toBe(false);
    expect(isFullRun({ ...base, sizes: ["390x844"] })).toBe(false);
    expect(isFullRun({ ...base, screenshot: false })).toBe(false);
    expect(isFullRun({ ...base, preset: "quick" })).toBe(false);
    expect(isFullRun({ ...base, aborted: true })).toBe(false);
  });
});
