import { createHash } from "node:crypto";
import { copyFile, mkdir, readdir, readFile, rename, rm, stat } from "node:fs/promises";
import path from "node:path";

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

export const FINDING_KINDS: readonly FindingKind[] = [
  "console-error",
  "page-error",
  "overflow-scroller",
  "overflow-element",
  "not-ready",
  "stuck-loading",
  "redirect",
  "error-state",
  "theme-mismatch",
  "offline-banner-missing",
  "offline-content-empty",
  "touch-target-small",
  "text-clipped",
  "text-too-small",
];

export type ShotStatus = "OK" | "FIND" | "FAIL" | "skip" | "--";
export type QaMode = "seeded" | "empty";

export const SIZE_ORDER = ["1440x900", "390x844", "360x740", "768x1024"] as const;

export interface Finding {
  kind: FindingKind;
  message?: string;
  /** Offending selectors (overflow, error-state, ...). */
  selectors?: string[];
  severity?: "warning";
}

export interface ShotResult {
  /** `mode|theme|slug|size` */
  key: string;
  mode: QaMode;
  theme: string;
  slug: string;
  size: string;
  status: ShotStatus;
  findings: Finding[];
  /** PNG path relative to the qa dir (posix separators), null when none taken this run. */
  screenshot: string | null;
  /** For status "skip": false means an unexpected skip (harness failure in seeded mode). Default true. */
  expectedSkip?: boolean;
  skipReason?: string;
  /** Harness error message for status "FAIL". */
  error?: string;
}

export interface HarnessState {
  /** Harness-level failure messages (any entry => FAILED). */
  failures?: string[];
  fixturePostFailed?: boolean;
  usageError?: boolean;
  missingCli?: boolean;
  staleAttach?: boolean;
}

export type BuildInfo = { kind: "reused" } | { kind: "rebuilt"; seconds: number } | { kind: "dev" };

export interface SeedAnchor {
  capturedAt: string;
  tz: string;
  weekStartMonday: string;
  nextWeekStart: string;
  mode: string;
}

export type Verdict = "CLEAN" | "FINDINGS" | "FAILED";

export interface VerdictResult {
  verdict: Verdict;
  exitCode: 0 | 1 | 2;
}

export interface HashChange {
  rel: string;
  oldHash: string | null;
  newHash: string | null;
  changed: boolean;
}

export interface QaRun {
  startedAt: string;
  durationMs: number;
  gitSha: string;
  dirty: boolean;
  build: BuildInfo;
  seedAnchor: SeedAnchor;
  results: ShotResult[];
  harness: HarnessState;
  /** Fixture ids used by the run (e.g. recipeId, mealPlanId). */
  ids?: Record<string, string>;
  /** Hash-comparison data from rotateToPrev + compareAfterWrite. */
  changes?: HashChange[];
}

export interface ShotRecord {
  key: string;
  mode: QaMode;
  theme: string;
  slug: string;
  size: string;
  status: ShotStatus;
  findings: Finding[];
  /** PNG captured in the run that produced this record; null with --no-screenshot. */
  screenshot: string | null;
  /** PNG path currently on disk for this key (preserved across --no-screenshot runs). */
  png: string | null;
  skipReason?: string;
  error?: string;
  updatedAt: string;
}

export interface LastRun {
  startedAt: string;
  durationMs: number;
  gitSha: string;
  dirty: boolean;
  build: BuildInfo;
  verdict: Verdict;
  exitCode: 0 | 1 | 2;
  keys: string[];
  failures: string[];
}

export interface QaReport {
  version: 1;
  seedAnchor: SeedAnchor;
  ids: Record<string, string>;
  lastRun: LastRun;
  shots: Record<string, ShotRecord>;
}

export interface MergeOptions {
  /** True only for a full-matrix run with screenshots (no filters, --no-screenshot or --attach). */
  full: boolean;
}

/** Whether a run may replace the report's shots (true) or must merge into them (false). */
export function isFullRun(options: {
  routes?: unknown;
  sizes?: unknown;
  preset: string;
  screenshot: boolean;
  attach?: boolean;
  aborted: boolean;
}): boolean {
  return (
    !options.routes &&
    !options.sizes &&
    options.preset === "full" &&
    options.screenshot &&
    !options.attach &&
    !options.aborted
  );
}

// ---------------------------------------------------------------- verdict

export function computeVerdict(results: ShotResult[], harness: HarnessState = {}): VerdictResult {
  const failed =
    (harness.failures?.length ?? 0) > 0 ||
    harness.fixturePostFailed === true ||
    harness.usageError === true ||
    harness.missingCli === true ||
    harness.staleAttach === true ||
    results.some(
      (r) =>
        r.status === "FAIL" ||
        (r.status === "skip" && r.expectedSkip === false && r.mode === "seeded"),
    );
  if (failed) return { verdict: "FAILED", exitCode: 1 };
  if (results.some((r) => r.status === "FIND" || r.findings.some((f) => f.severity !== "warning"))) {
    return { verdict: "FINDINGS", exitCode: 2 };
  }
  return { verdict: "CLEAN", exitCode: 0 };
}

// ---------------------------------------------------------------- summary

function sizeRank(size: string): number {
  const i = (SIZE_ORDER as readonly string[]).indexOf(size);
  return i === -1 ? SIZE_ORDER.length : i;
}

function formatBuild(build: BuildInfo): string {
  if (build.kind === "reused") return "reused";
  if (build.kind === "rebuilt") return `rebuilt (${Math.round(build.seconds)}s)`;
  return "n/a (--dev)";
}

export function formatSummary(run: QaRun): string {
  const { verdict, exitCode } = computeVerdict(run.results, run.harness);
  const lines: string[] = [];
  lines.push(`VERDICT: ${verdict}`);
  lines.push(`exit code: ${exitCode}`);
  lines.push(`seed anchor: ${run.seedAnchor.capturedAt} (${run.seedAnchor.tz})`);
  lines.push(`git: ${run.gitSha}${run.dirty ? " (dirty)" : ""}`);
  lines.push(`run time: ${(run.durationMs / 1000).toFixed(1)}s (started ${run.startedAt})`);
  lines.push(`build: ${formatBuild(run.build)}`);

  const harnessMsgs = [
    ...(run.harness.failures ?? []),
    ...(run.harness.fixturePostFailed ? ["fixture POST failed"] : []),
    ...(run.harness.usageError ? ["usage error"] : []),
    ...(run.harness.missingCli ? ["missing CLI"] : []),
    ...(run.harness.staleAttach ? ["stale or dead attach target"] : []),
  ];
  for (const r of run.results) {
    if (r.status === "FAIL") harnessMsgs.push(`${r.key}: ${r.error ?? "harness failure"}`);
    else if (r.status === "skip" && r.expectedSkip === false && r.mode === "seeded") {
      harnessMsgs.push(`${r.key}: unexpected skip${r.skipReason ? ` (${r.skipReason})` : ""}`);
    }
  }
  if (harnessMsgs.length > 0) {
    lines.push("", "HARNESS FAILURES");
    for (const m of harnessMsgs) lines.push(`  - ${m}`);
  }

  // Grid
  const sizes = [...new Set(run.results.map((r) => r.size))].sort(
    (a, b) => sizeRank(a) - sizeRank(b) || a.localeCompare(b),
  );
  const rowKey = (r: ShotResult) => `${r.mode}|${r.theme}|${r.slug}`;
  const rows = new Map<string, Map<string, ShotStatus>>();
  for (const r of run.results) {
    const row = rows.get(rowKey(r)) ?? new Map<string, ShotStatus>();
    row.set(r.size, r.status);
    rows.set(rowKey(r), row);
  }
  const labelWidth = Math.max(5, ...[...rows.keys()].map((k) => k.length));
  const colWidth = Math.max(4, ...sizes.map((s) => s.length));
  lines.push("", "GRID");
  lines.push(
    `${"route".padEnd(labelWidth)}  ${sizes.map((s) => s.padEnd(colWidth)).join("  ")}`.trimEnd(),
  );
  for (const [label, row] of rows) {
    const cells = sizes.map((s) => (row.get(s) ?? "--").padEnd(colWidth));
    lines.push(`${label.padEnd(labelWidth)}  ${cells.join("  ")}`.trimEnd());
  }

  // Findings grouped by kind
  lines.push("", "FINDINGS");
  const byKind = new Map<FindingKind, { shot: ShotResult; finding: Finding }[]>();
  for (const r of run.results) {
    for (const f of r.findings) {
      const list = byKind.get(f.kind) ?? [];
      list.push({ shot: r, finding: f });
      byKind.set(f.kind, list);
    }
  }
  if (byKind.size === 0) lines.push("  none");
  for (const kind of FINDING_KINDS) {
    const list = byKind.get(kind);
    if (!list) continue;
    const warningOnly = list.every(({ finding }) => finding.severity === "warning");
    lines.push(`  ${kind} (${list.length})${warningOnly ? " [warning]" : ""}`);
    for (const { shot, finding } of list) {
      lines.push(`    ${shot.key}${shot.screenshot ? `  ${shot.screenshot}` : ""}`);
      if (finding.message) lines.push(`      ${finding.message}`);
      for (const sel of finding.selectors ?? []) lines.push(`      - ${sel}`);
    }
  }

  // Changed-since-prev hints
  const changed = (run.changes ?? []).filter((c) => c.changed);
  lines.push("", "CHANGED SINCE PREV (hint only)");
  if (changed.length === 0) lines.push("  none");
  for (const c of changed) lines.push(`  ${c.rel}`);

  return `${lines.join("\n")}\n`;
}

// ---------------------------------------------------------------- report merge

function toRecord(r: ShotResult, existing: ShotRecord | undefined, at: string): ShotRecord {
  return {
    key: r.key,
    mode: r.mode,
    theme: r.theme,
    slug: r.slug,
    size: r.size,
    status: r.status,
    findings: r.findings,
    screenshot: r.screenshot,
    png: r.screenshot ?? existing?.png ?? null,
    ...(r.skipReason ? { skipReason: r.skipReason } : {}),
    ...(r.error ? { error: r.error } : {}),
    updatedAt: at,
  };
}

export function mergeReport(
  existing: QaReport | null,
  run: QaRun,
  options: MergeOptions,
): QaReport {
  const { verdict, exitCode } = computeVerdict(run.results, run.harness);
  const lastRun: LastRun = {
    startedAt: run.startedAt,
    durationMs: run.durationMs,
    gitSha: run.gitSha,
    dirty: run.dirty,
    build: run.build,
    verdict,
    exitCode,
    keys: run.results.map((r) => r.key),
    failures: run.harness.failures ?? [],
  };
  const shots: Record<string, ShotRecord> = options.full ? {} : { ...(existing?.shots ?? {}) };
  for (const r of run.results) {
    shots[r.key] = toRecord(r, options.full ? undefined : existing?.shots[r.key], run.startedAt);
  }
  return {
    version: 1,
    seedAnchor: run.seedAnchor,
    ids: { ...(options.full ? {} : (existing?.ids ?? {})), ...(run.ids ?? {}) },
    lastRun,
    shots,
  };
}

// ---------------------------------------------------------------- PNG + prev rotation

export async function sha256File(file: string): Promise<string | null> {
  try {
    return createHash("sha256")
      .update(await readFile(file))
      .digest("hex");
  } catch {
    return null;
  }
}

/** PNG sanity check: exists and non-zero size. No pixel inspection. */
export async function checkPng(
  file: string,
): Promise<{ ok: boolean; size: number; reason?: string }> {
  try {
    const s = await stat(file);
    if (!s.isFile()) return { ok: false, size: 0, reason: "not a file" };
    if (s.size === 0) return { ok: false, size: 0, reason: "empty file" };
    return { ok: true, size: s.size };
  } catch {
    return { ok: false, size: 0, reason: "missing" };
  }
}

export interface RotationRecord {
  rel: string;
  oldHash: string | null;
}

async function moveFile(from: string, to: string): Promise<void> {
  try {
    await rename(from, to);
  } catch {
    await copyFile(from, to);
    await rm(from, { force: true });
  }
}

/**
 * Before overwriting PNGs under `qaDir`, move each existing one to
 * `<qaDir>/prev/<same relative path>` and record its SHA-256.
 */
export async function rotateToPrev(qaDir: string, relPaths: string[]): Promise<RotationRecord[]> {
  const records: RotationRecord[] = [];
  for (const rel of relPaths) {
    const src = path.join(qaDir, rel);
    const oldHash = await sha256File(src);
    if (oldHash !== null) {
      const dest = path.join(qaDir, "prev", rel);
      await mkdir(path.dirname(dest), { recursive: true });
      await rm(dest, { force: true });
      await moveFile(src, dest);
    }
    records.push({ rel, oldHash });
  }
  return records;
}

/** Call after the new PNGs are written. `changed` is true only when an old PNG existed and differs. */
export async function compareAfterWrite(
  qaDir: string,
  records: RotationRecord[],
): Promise<HashChange[]> {
  const out: HashChange[] = [];
  for (const rec of records) {
    const newHash = await sha256File(path.join(qaDir, rec.rel));
    out.push({
      rel: rec.rel,
      oldHash: rec.oldHash,
      newHash,
      changed: rec.oldHash !== null && newHash !== null && rec.oldHash !== newHash,
    });
  }
  return out;
}

// ---------------------------------------------------------------- index.html

export interface IndexEntry {
  mode: QaMode;
  theme: string;
  slug: string;
  size: string;
  status: ShotStatus;
  /** Relative to the qa dir, posix separators. */
  png: string;
  findingKinds?: FindingKind[];
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const CSS = `body{font-family:system-ui,sans-serif;margin:16px;background:#fafafa;color:#222}
h2{margin:24px 0 8px}h3{margin:16px 0 6px}
.row{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-start}
figure{margin:0;border:1px solid #ccc;background:#fff;padding:6px;max-width:320px}
figure img{max-width:100%;height:auto;display:block}
figcaption{font-size:12px;margin-top:4px}
.badge{display:inline-block;padding:1px 6px;border-radius:3px;color:#fff;font-size:11px;font-weight:600}
.OK{background:#2e7d32}.FIND{background:#ef6c00}.FAIL{background:#c62828}.skip{background:#757575}.none{background:#9e9e9e}`;

export function renderIndexHtml(entries: IndexEntry[]): string {
  const sorted = [...entries].sort(
    (a, b) =>
      a.mode.localeCompare(b.mode) ||
      a.slug.localeCompare(b.slug) ||
      a.theme.localeCompare(b.theme) ||
      sizeRank(a.size) - sizeRank(b.size) ||
      a.size.localeCompare(b.size),
  );
  const out: string[] = [];
  out.push(
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Page QA contact sheet</title>',
    `<style>${CSS}</style></head><body><h1>Page QA contact sheet</h1>`,
  );
  let mode = "";
  let route = "";
  let rowOpen = false;
  for (const e of sorted) {
    if (e.mode !== mode) {
      if (rowOpen) out.push("</div>");
      rowOpen = false;
      mode = e.mode;
      route = "";
      out.push(`<h2>${escapeHtml(mode)}</h2>`);
    }
    if (e.slug !== route) {
      if (rowOpen) out.push("</div>");
      route = e.slug;
      out.push(`<h3>${escapeHtml(route)}</h3><div class="row">`);
      rowOpen = true;
    }
    const badge = e.status === "--" ? "none" : e.status;
    const kinds = e.findingKinds?.length ? ` ${escapeHtml(e.findingKinds.join(", "))}` : "";
    out.push(
      `<figure><a href="${escapeHtml(e.png)}"><img loading="lazy" src="${escapeHtml(e.png)}" alt="${escapeHtml(`${e.slug} ${e.theme} ${e.size}`)}"></a>` +
        `<figcaption><span class="badge ${badge}">${escapeHtml(e.status)}</span> ${escapeHtml(e.theme)} / ${escapeHtml(e.size)}${kinds}</figcaption></figure>`,
    );
  }
  if (rowOpen) out.push("</div>");
  out.push("</body></html>");
  return `${out.join("\n")}\n`;
}

async function walkPngs(dir: string, base: string, acc: string[]): Promise<void> {
  let items;
  try {
    items = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const item of items) {
    const rel = base ? `${base}/${item.name}` : item.name;
    if (item.isDirectory()) {
      if (!base && item.name === "prev") continue;
      await walkPngs(path.join(dir, item.name), rel, acc);
    } else if (item.isFile() && item.name.toLowerCase().endsWith(".png")) {
      acc.push(rel);
    }
  }
}

/** Scan `<qaDir>/**.png` (excluding prev/) and merge status info from report.json when present. */
export async function collectIndexEntries(qaDir: string): Promise<IndexEntry[]> {
  const pngs: string[] = [];
  await walkPngs(qaDir, "", pngs);
  let report: QaReport | null = null;
  try {
    report = JSON.parse(await readFile(path.join(qaDir, "report.json"), "utf8")) as QaReport;
  } catch {
    report = null;
  }
  const byPng = new Map<string, ShotRecord>();
  for (const rec of Object.values(report?.shots ?? {})) {
    if (rec.png) byPng.set(rec.png.replace(/\\/g, "/"), rec);
  }
  return pngs.sort().map((png): IndexEntry => {
    const rec = byPng.get(png);
    if (rec) {
      return {
        mode: rec.mode,
        theme: rec.theme,
        slug: rec.slug,
        size: rec.size,
        status: rec.status,
        png,
        findingKinds: [...new Set(rec.findings.map((f) => f.kind))],
      };
    }
    const stem = path.posix.basename(png, ".png");
    const size = SIZE_ORDER.find((s) => stem.includes(s)) ?? "unknown";
    return {
      mode: png.startsWith("empty/") ? "empty" : "seeded",
      theme: "unknown",
      slug: stem,
      size,
      status: "--",
      png,
    };
  });
}
