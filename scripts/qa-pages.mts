/**
 * `npm run qa:pages`: drives the global `playwright-cli` over an isolated Hono
 * API server (temp SQLite DB) plus the web app, checks every route at several
 * sizes, and writes a verdict-first report under screenshots/qa/.
 *
 * Structure (reused by the --serve/--attach modes): `boot` starts everything,
 * `runMatrix` captures a list of shots, `finalize` writes the report, and
 * `teardown` runs the cleanup registry.
 */
// The TZ must be set before any other Date use (child env, fixtures anchor, report times).
const tzFromArgv = (argv: string[]): string | undefined => {
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] as string;
    if (arg === "--tz") return argv[i + 1];
    if (arg.startsWith("--tz=")) return arg.slice("--tz=".length);
  }
  return undefined;
};
process.env["TZ"] = tzFromArgv(process.argv.slice(2)) || "UTC";

import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { mkdir, mkdtemp, readdir, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  decideBuild,
  FINGERPRINT_PATHS,
  REPO_ROOT,
  runBuild,
  currentHeadSha,
} from "./qa/qa-build.mjs";
import {
  anchorFor,
  createFixtures,
  FixtureError,
  LONG_RECIPE_TITLE,
  type Anchor,
  type FetchLike,
  type FixtureIds,
} from "./qa/qa-fixtures.mjs";
import {
  buildAuthCode,
  buildClientConfig,
  buildInitScript,
  buildOfflineWaitCode,
  buildProbeCode,
  classifyOffline,
  classifyShot,
  parseRunCodeResult,
  THEME_KEY,
  CAL_VIEW_KEY,
  API_URL_KEY,
  API_TOKEN_KEY,
  toRegexDescriptor,
  type OfflineResult,
  type ProbeAction,
  type ProbeResult,
  type ReadyOptions,
} from "./qa/qa-probe.mjs";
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
  type BuildInfo,
  type Finding,
  type HarnessState,
  type QaReport,
  type QaRun,
  type RotationRecord,
  type ShotResult,
} from "./qa/qa-report.mjs";
import {
  parseArgs,
  QA_TOKEN,
  resolveSelection,
  buildShotPlan,
  ROUTES,
  SIZES,
  UsageError,
  type Options,
  type Ready,
  type RouteAction,
  type Selection,
  type Shot,
  type SkippedShot,
  type ThemeName,
} from "./qa/qa-routes.mjs";
import {
  makeCleanupRegistry,
  makeCli,
  pickFreePorts,
  registerStandardCleanup,
  spawnChild,
  waitForHttp,
  writeWorkFiles,
  DEFAULT_STATE_PATH,
  DEFAULT_STOP_MARKER_PATH,
  STATE_VERSION,
  describeStale,
  getProcessStartTime,
  isSafeQaTempPath,
  isSafeQaWorkPath,
  killTree,
  killTreeSync,
  pidLooksLikeOurs,
  readState,
  removeState,
  removeTempDir,
  verifyProcessIdentity,
  waitForPortsClosed,
  writeState,
  type CleanupRegistry,
  type ManagedChild,
  type QaCli,
  type QaServeState,
} from "./qa/qa-session.mjs";

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

const TALL_CAP = 4000;
const VITE_BIN = "node_modules/vite/bin/vite.js";

export interface Ctx {
  options: Options;
  selection: Selection;
  tz: string;
  runId: string;
  session: string;
  startedAtMs: number;
  tempDir: string;
  workDir: string;
  /** Absolute output dir (screenshots/qa or --out). */
  qaDir: string;
  apiUrl: string;
  webUrl: string;
  cli: QaCli;
  build: BuildInfo;
  anchor: Anchor;
  ids: FixtureIds;
  /** Expected h1 per needed id, for the recipe detail pages. */
  recipeTitles: Record<string, string>;
  browser: string;
  apiPid: number;
  webPid: number;
}

export interface MatrixOutput {
  results: ShotResult[];
  notes: Map<string, string[]>;
  rotations: RotationRecord[];
  failures: string[];
}

// ---------------------------------------------------------------- helpers

function posix(p: string): string {
  return p.split(path.sep).join("/");
}

function readyFor(ready: Ready, title: string | undefined): ReadyOptions {
  const out: ReadyOptions = { minMainChars: ready.minMainChars };
  if (ready.heading !== undefined) out.h1 = toRegexDescriptor(ready.heading);
  if (ready.headingIsRecipeTitle && title) out.h1 = title;
  if (ready.text !== undefined) out.text = toRegexDescriptor(ready.text);
  if (ready.notText !== undefined) out.notText = toRegexDescriptor(ready.notText);
  return out;
}

function probeActionFor(action: RouteAction | undefined): ProbeAction | undefined {
  if (action?.click === "Go to next week") return "next-week";
  if (action?.click === "Open navigation") return "open-nav";
  return undefined;
}

function sizeOf(label: string): { width: number; height: number } {
  const [width, height] = label.split("x").map(Number) as [number, number];
  return { width, height };
}

function isTallSize(label: string, fullPage: boolean): boolean {
  if (fullPage) return true;
  const spec = SIZES.find((s) => s.label === label);
  return !!spec && spec.name !== "desktop";
}

/** run-code source that clears auth (connect page) or sets it, plus theme and calendar view. */
function buildStateCode(options: { auth: boolean; theme: ThemeName; apiUrl: string }): string {
  if (options.auth) {
    return buildAuthCode({
      apiUrl: options.apiUrl,
      token: QA_TOKEN,
      theme: options.theme,
      calView: "week",
    });
  }
  const entries: Array<[string, string]> = [
    [THEME_KEY, JSON.stringify(options.theme)],
    [CAL_VIEW_KEY, "week"],
  ];
  return `async page => {
  await page.evaluate(([entries, remove]) => {
    for (const [key, value] of entries) localStorage.setItem(key, value);
    for (const key of remove) localStorage.removeItem(key);
  }, [${JSON.stringify(entries)}, ${JSON.stringify([API_URL_KEY, API_TOKEN_KEY])}]);
  return JSON.stringify({ ok: true });
}`;
}

const RECOVER_CODE = `async page => {
  await page.context().setOffline(false);
  await page.goto("about:blank");
  return JSON.stringify({ ok: true });
}`;

const SETTLE_CODE = `async page => {
  await page.evaluate(() => document.fonts.ready).catch(() => {});
  await page.waitForTimeout(300);
  return JSON.stringify({ ok: true });
}`;

function gitInfo(): { sha: string; dirty: boolean } {
  try {
    const status = execFileSync("git", ["status", "--porcelain", "--", ...FINGERPRINT_PATHS], {
      cwd: REPO_ROOT,
      encoding: "utf8",
    });
    return { sha: currentHeadSha().slice(0, 10), dirty: status.trim() !== "" };
  } catch {
    return { sha: "unknown", dirty: false };
  }
}

// ---------------------------------------------------------------- preflight

function preflight(): void {
  const cli = spawnSync("playwright-cli --version", { shell: true, encoding: "utf8", windowsHide: true });
  if (cli.status !== 0) {
    throw new PreflightError(
      "playwright-cli not found. Install it with: npm install -g @playwright/cli@latest",
      "missingCli"
    );
  }
  if (!existsSync(path.join(REPO_ROOT, VITE_BIN))) {
    throw new PreflightError(`${VITE_BIN} is missing. Run npm install.`);
  }
  if (!existsSync(path.join(REPO_ROOT, "node_modules", ".prisma", "client", "index.js"))) {
    throw new PreflightError("Generated Prisma client not found. Run: npm run db:generate");
  }
}

class PreflightError extends Error {
  constructor(
    message: string,
    readonly flag?: "missingCli"
  ) {
    super(message);
    this.name = "PreflightError";
  }
}

// ---------------------------------------------------------------- boot

async function waitHealthy(url: string, child: ManagedChild, headers?: Record<string, string>) {
  let exitWatch: ReturnType<typeof setInterval> | undefined;
  const died = new Promise<never>((_, reject) => {
    exitWatch = setInterval(() => {
      if (child.exited()) reject(new Error(`${child.label} exited early:\n${child.tail()}`));
    }, 250);
  });
  try {
    await Promise.race([waitForHttp(url, { timeout: 90_000, headers }), died]);
  } catch (error) {
    throw new Error(`${child.label} did not become healthy: ${errorMessage(error)}\n${child.tail()}`);
  } finally {
    clearInterval(exitWatch);
  }
}

async function fetchRecipeTitles(apiUrl: string, ids: FixtureIds, empty: boolean): Promise<Record<string, string>> {
  const recipeTitles: Record<string, string> = {};
  if (empty) return recipeTitles;
  for (const id of [ids.recipeId, ids.longRecipeId]) {
    if (!id) continue;
    if (id === ids.longRecipeId) {
      recipeTitles[id] = LONG_RECIPE_TITLE;
      continue;
    }
    try {
      const response = await fetch(`${apiUrl}/api/recipes/${id}`, {
        headers: { Authorization: `Bearer ${QA_TOKEN}` },
      });
      const body = (await response.json()) as { data?: { title?: string } };
      if (body.data?.title) recipeTitles[id] = body.data.title;
    } catch {
      // falls back to a minMainChars-only readiness check
    }
  }
  return recipeTitles;
}

export async function boot(
  options: Options,
  selection: Selection,
  cleanup: CleanupRegistry,
  tz: string
): Promise<Ctx> {
  const startedAtMs = Date.now();
  preflight();

  const tempDir = await mkdtemp(path.join(os.tmpdir(), "lrb-qa-"));
  const workDir = path.join(tempDir, "work");
  await mkdir(path.join(tempDir, "db"), { recursive: true });
  await mkdir(path.join(tempDir, "userData"), { recursive: true });
  await mkdir(workDir, { recursive: true });

  const runId = `${startedAtMs.toString(36)}${process.pid.toString(36)}`;
  const session = `lrbqa-${runId}`;
  const cli = makeCli({ cwd: workDir, session, browser: options.browser });

  // Register cleanup before starting anything. The arrays are filled in as things start.
  const children: ManagedChild[] = [];
  const ports: number[] = [];
  registerStandardCleanup(cleanup, { cli, children, ports, tempDir: options.keepTmp ? undefined : tempDir });
  if (options.keepTmp) console.log(`[qa] keeping temp dir ${tempDir}`);

  // Build or reuse (production preview only).
  let build: BuildInfo = { kind: "dev" };
  const decision = decideBuild({ rebuild: options.rebuild, dev: options.dev });
  if (decision.action === "rebuild") {
    console.log(`[qa] building web app (${decision.reason})`);
    const ms = await runBuild({
      root: REPO_ROOT,
      onChild: (pid) => {
        let active = true;
        cleanup.register(
          "kill web build",
          () => (active ? killTree(pid) : undefined),
          () => active && killTreeSync(pid)
        );
        return () => {
          active = false;
        };
      },
    });
    build = { kind: "rebuilt", seconds: ms / 1000 };
  } else if (decision.action === "reuse") {
    console.log(`[qa] reusing web build (${decision.reason})`);
    build = { kind: "reused" };
  }

  const [apiPort, webPort] = (await pickFreePorts(2)) as [number, number];
  ports.push(apiPort, webPort);
  const apiUrl = `http://127.0.0.1:${apiPort}`;
  const webUrl = `http://127.0.0.1:${webPort}`;

  const api = spawnChild("api server", ["--import", "tsx", "scripts/qa/qa-api-server.mts"], {
    cwd: REPO_ROOT,
    env: {
      TSX_TSCONFIG_PATH: "tsconfig.node.json",
      QA_API_PORT: String(apiPort),
      QA_WEB_ORIGIN: webUrl,
      QA_TOKEN,
      QA_DB_URL: `file:${path.join(tempDir, "db", "qa.db").replace(/\\/g, "/")}`,
      QA_USER_DATA: path.join(tempDir, "userData"),
      QA_SEED: options.empty ? "0" : "1",
      TZ: tz,
    },
  });
  children.push(api);

  const webArgs = options.dev
    ? [VITE_BIN, "--config", "vite.web.config.mts", "--host", "127.0.0.1", "--port", String(webPort), "--strictPort"]
    : [VITE_BIN, "preview", "--config", "vite.web.config.mts", "--host", "127.0.0.1", "--port", String(webPort), "--strictPort"];
  const web = spawnChild("web server", webArgs, { cwd: REPO_ROOT, env: { TZ: tz } });
  children.push(web);

  await Promise.all([
    waitHealthy(`${apiUrl}/api/health`, api, { Authorization: `Bearer ${QA_TOKEN}` }),
    waitHealthy(`${webUrl}/`, web),
  ]);
  console.log(`[qa] api ${apiUrl}, web ${webUrl} (${options.dev ? "dev" : "preview"})`);

  // Fixtures (a FixtureError names the failing endpoint).
  const fixtures = await createFixtures({
    fetch: fetch as unknown as FetchLike,
    apiUrl,
    token: QA_TOKEN,
    empty: options.empty,
    tz,
  });

  const recipeTitles = await fetchRecipeTitles(apiUrl, fixtures.ids, options.empty);

  const { configPath } = await writeWorkFiles(workDir, {
    config: buildClientConfig({ tz, initScriptPath: path.join(workDir, "qa-init.js") }),
    init: buildInitScript(),
  });
  const opened = cli.open(`${webUrl}/connect`, configPath, { idleTimeout: options.serve ? 0 : 900_000 });
  console.log(`[qa] browser ${opened.browser}, session ${session}`);

  const qaDir = path.resolve(REPO_ROOT, options.out ?? path.join("screenshots", "qa"));
  return {
    options,
    selection,
    tz,
    runId,
    session,
    startedAtMs,
    tempDir,
    workDir,
    qaDir,
    apiUrl,
    webUrl,
    cli,
    build,
    anchor: fixtures.anchor,
    ids: fixtures.ids,
    recipeTitles,
    browser: opened.browser,
    apiPid: api.pid as number,
    webPid: web.pid as number,
  };
}

// ---------------------------------------------------------------- matrix

/** Writes `code` into the work dir and runs it with `run-code --filename` (one retry on a destroyed context). */
function runCodeSource(ctx: Ctx, name: string, code: string): string {
  const file = path.join(ctx.workDir, name);
  writeFileSync(file, code, "utf8");
  try {
    return ctx.cli.runCode(file);
  } catch (error) {
    if (/context was destroyed|Execution context/i.test(errorMessage(error))) {
      return ctx.cli.runCode(file);
    }
    throw error;
  }
}

async function runMatrixShot(
  ctx: Ctx,
  shot: Shot,
  notes: string[],
  rotations: RotationRecord[]
): Promise<ShotResult> {
  const { selection } = ctx;
  const base = {
    key: shot.key,
    mode: shot.mode,
    theme: shot.theme as string,
    slug: shot.slug,
    size: shot.size,
  };
  const route = { id: shot.needs ? ctx.ids[shot.needs] : undefined };
  const title = route.id ? ctx.recipeTitles[route.id] : undefined;
  const routeSpec = ROUTES.find((r) => r.slug === shot.slug);
  const ready = routeSpec ? readyFor(routeSpec.ready, title) : undefined;

  const code = buildProbeCode({
    url: `${ctx.webUrl}${shot.url}`,
    ready,
    settleMs: 200,
    apiOrigin: ctx.apiUrl,
    action: probeActionFor(shot.action),
    expectTheme: shot.theme,
  });
  const probe = parseRunCodeResult<ProbeResult>(runCodeSource(ctx, "probe.js", code));
  notes.push(...(probe.notes ?? []));

  const findings: Finding[] = classifyShot(probe, {
    expectedPath: new URL(shot.url, "http://x").pathname,
    expectedTheme: shot.theme,
    mode: shot.mode,
  });

  const offline = !!shot.action?.offline;
  try {
    if (offline) {
      await sleep(4000); // let the snapshot warmer cache the page
      ctx.cli.networkState("offline");
      const result = parseRunCodeResult<OfflineResult>(runCodeSource(ctx, "offline.js", buildOfflineWaitCode()));
      findings.push(...classifyOffline(result, { minMainChars: routeSpec?.ready.minMainChars ?? 40 }));
      if (result.banner) notes.push(`offline banner: ${result.banner.replace(/\s+/g, " ")}`);
    }

    let screenshot: string | null = null;
    if (selection.screenshot) {
      const rel = shot.file.replace(/^screenshots\/qa\//, "");
      const abs = path.join(ctx.qaDir, rel);
      rotations.push(...(await rotateToPrev(ctx.qaDir, [rel])));
      await mkdir(path.dirname(abs), { recursive: true });

      const { width, height } = sizeOf(shot.size);
      const extra = probe.extra ?? 0;
      if (!offline && extra > 0 && isTallSize(shot.size, selection.fullPage)) {
        const wanted = height + extra;
        const tall = Math.min(wanted, TALL_CAP);
        if (wanted > TALL_CAP) notes.push(`tall capture capped at ${TALL_CAP}px (page needs ${wanted}px)`);
        ctx.cli.resize(width, tall);
        try {
          runCodeSource(ctx, "settle.js", SETTLE_CODE);
          ctx.cli.screenshot(abs, { fullPage: true });
        } finally {
          ctx.cli.resize(width, height);
        }
      } else {
        ctx.cli.screenshot(abs);
      }
      const png = await checkPng(abs);
      if (!png.ok) {
        return { ...base, status: "FAIL", findings, screenshot: null, error: `screenshot ${rel}: ${png.reason}` };
      }
      screenshot = posix(rel);
    }
    return { ...base, status: findings.some((finding) => finding.severity !== "warning") ? "FIND" : "OK", findings, screenshot };
  } finally {
    if (offline) {
      try {
        ctx.cli.networkState("online");
      } catch (error) {
        notes.push(`network-state-set online failed: ${errorMessage(error)}`);
      }
    }
  }
}

export async function runMatrix(ctx: Ctx, shots: Shot[], skipped: SkippedShot[]): Promise<MatrixOutput> {
  const results: ShotResult[] = [];
  const notes = new Map<string, string[]>();
  const rotations: RotationRecord[] = [];
  const failures: string[] = [];

  for (const s of skipped) {
    results.push({
      key: s.key,
      mode: ctx.selection.mode,
      theme: s.theme,
      slug: s.slug,
      size: s.size,
      status: "skip",
      findings: [],
      screenshot: null,
      expectedSkip: s.expected,
      skipReason: s.reason,
    });
  }

  const applyState = (auth: boolean, theme: ThemeName) =>
    runCodeSource(ctx, "state.js", buildStateCode({ auth, theme, apiUrl: ctx.apiUrl }));

  let done = 0;
  const total = shots.length;
  let aborted = false;

  for (const theme of ctx.selection.themes) {
    if (aborted) break;
    ctx.cli.setColorScheme(theme);
    let state: { auth: boolean; theme: ThemeName } | null = null;
    let warmed = false;

    for (const size of ctx.selection.sizes) {
      if (aborted) break;
      const group = shots.filter((s) => s.theme === theme && s.size === size);
      if (group.length === 0) continue;
      const { width, height } = sizeOf(size);
      ctx.cli.resize(width, height);
      // /connect is captured first, without auth.
      group.sort((a, b) => Number(b.slug === "connect") - Number(a.slug === "connect"));

      for (const shot of group) {
        done += 1;
        const wantAuth = shot.slug !== "connect";
        const shotNotes: string[] = [];
        let result: ShotResult;
        try {
          if (!state || state.auth !== wantAuth || state.theme !== theme) {
            applyState(wantAuth, theme);
            state = { auth: wantAuth, theme };
          }
          if (wantAuth && ctx.options.dev && !warmed) {
            warmed = true;
            await warmUp(ctx, group);
          }
          result = await runMatrixShot(ctx, shot, shotNotes, rotations);
        } catch (error) {
          result = {
            key: shot.key,
            mode: shot.mode,
            theme: shot.theme,
            slug: shot.slug,
            size: shot.size,
            status: "FAIL",
            findings: [],
            screenshot: null,
            error: errorMessage(error).slice(0, 600),
          };
        }
        results.push(result);
        if (shotNotes.length > 0) notes.set(shot.key, shotNotes);
        console.log(`[qa] ${done}/${total} ${shot.key} ${result.status}${result.error ? ` (${result.error.split("\n")[0]})` : ""}`);

        if (result.status === "FAIL") {
          // Helps tell an app/page failure from a dead server.
          const live = await Promise.all(
            [`${ctx.apiUrl}/api/health`, `${ctx.webUrl}/`].map((url) =>
              fetch(url, { signal: AbortSignal.timeout(3000) }).then(
                (r) => String(r.status),
                () => "down"
              )
            )
          );
          console.log(`[qa] after FAIL: api ${live[0]}, web ${live[1]}`);
          try {
            // A failed shot can leave the page mid-action; start the next one from a clean page.
            runCodeSource(ctx, "recover.js", RECOVER_CODE);
          } catch {
            // the alive() check below reports a dead session
          }
        }
        if (result.status === "FAIL" && !ctx.cli.alive()) {
          failures.push(`browser session died during ${shot.key}; remaining shots not captured`);
          aborted = true;
          break;
        }
      }
    }
  }
  return { results, notes, rotations, failures };
}

/** Discarded visit of each authenticated route so the dev server compiles it before capture. */
async function warmUp(ctx: Ctx, group: Shot[]): Promise<void> {
  for (const shot of group) {
    if (shot.slug === "connect") continue;
    try {
      const code = buildProbeCode({ url: `${ctx.webUrl}${shot.url}`, apiOrigin: ctx.apiUrl, settleMs: 0 });
      runCodeSource(ctx, "warmup.js", code);
    } catch (error) {
      console.log(`[qa] warm-up of ${shot.url} failed: ${errorMessage(error).split("\n")[0]}`);
    }
  }
}

// ---------------------------------------------------------------- report

function readExistingReport(qaDir: string): QaReport | null {
  try {
    return JSON.parse(readFileSync(path.join(qaDir, "report.json"), "utf8")) as QaReport;
  } catch {
    return null;
  }
}

function isFullMatrix(options: Options, aborted: boolean): boolean {
  return isFullRun({ ...options, aborted });
}

export async function finalize(ctx: Ctx, output: MatrixOutput, extraFailures: string[] = []): Promise<number> {
  const harness: HarnessState = { failures: [...output.failures, ...extraFailures] };
  const git = gitInfo();
  const changes = ctx.selection.screenshot ? await compareAfterWrite(ctx.qaDir, output.rotations) : [];
  const run: QaRun = {
    startedAt: new Date(ctx.startedAtMs).toISOString(),
    durationMs: Date.now() - ctx.startedAtMs,
    gitSha: git.sha,
    dirty: git.dirty,
    build: ctx.build,
    seedAnchor: { ...ctx.anchor, mode: ctx.selection.mode },
    results: output.results,
    harness,
    ids: Object.fromEntries(Object.entries(ctx.ids).filter(([, v]) => v)),
    changes,
  };

  const { exitCode } = computeVerdict(run.results, run.harness);
  let summary = formatSummary(run);
  if (output.notes.size > 0) {
    summary += `\nNOTES\n`;
    for (const [key, list] of output.notes) {
      for (const note of list) summary += `  ${key}: ${note}\n`;
    }
  }

  await mkdir(ctx.qaDir, { recursive: true });
  const existing = readExistingReport(ctx.qaDir);
  const full = isFullMatrix(ctx.options, output.failures.length > 0);
  const merged = mergeReport(existing, run, { full });
  if (full && existing) {
    // A full replace must not forget other modes/themes that this run did not cover.
    const themes = new Set<string>(ctx.selection.themes);
    for (const [key, record] of Object.entries(existing.shots)) {
      if (!merged.shots[key] && (record.mode !== ctx.selection.mode || !themes.has(record.theme))) {
        merged.shots[key] = record;
      }
    }
  }
  await writeFile(path.join(ctx.qaDir, "report.json"), `${JSON.stringify(merged, null, 2)}\n`, "utf8");
  await writeFile(path.join(ctx.qaDir, "summary.txt"), summary, "utf8");
  if (ctx.selection.screenshot) {
    const entries = await collectIndexEntries(ctx.qaDir);
    await writeFile(path.join(ctx.qaDir, "index.html"), renderIndexHtml(entries), "utf8");
  }
  process.stdout.write(`\n${summary}`);
  return exitCode;
}

async function failureSummary(message: string, harness: HarnessState, options: Options | null): Promise<void> {
  const startedAt = new Date();
  const run: QaRun = {
    startedAt: startedAt.toISOString(),
    durationMs: 0,
    gitSha: gitInfo().sha,
    dirty: false,
    build: { kind: "dev" },
    seedAnchor: { ...anchorFor(startedAt, process.env["TZ"] ?? "UTC"), mode: options?.empty ? "empty" : "seeded" },
    results: [],
    harness: { ...harness, failures: [message, ...(harness.failures ?? [])] },
  };
  const summary = formatSummary(run);
  process.stdout.write(`\n${summary}`);
  try {
    const qaDir = path.resolve(REPO_ROOT, options?.out ?? path.join("screenshots", "qa"));
    await mkdir(qaDir, { recursive: true });
    await writeFile(path.join(qaDir, "summary.txt"), summary, "utf8");
  } catch {
    // reporting must not mask the original failure
  }
}

export async function teardown(cleanup: CleanupRegistry): Promise<string[]> {
  await cleanup.runAll();
  return cleanup.errors();
}

// ---------------------------------------------------------------- serve / attach / stop

const statePath = () => path.resolve(REPO_ROOT, DEFAULT_STATE_PATH);
const markerPath = () => path.resolve(REPO_ROOT, DEFAULT_STOP_MARKER_PATH);
const authHeaders = (token: string) => ({ Authorization: `Bearer ${token}` });

function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** True only if the recorded runner is a live node process whose start time matches the state. */
function runnerVerified(state: QaServeState): { ok: boolean; reason: string } {
  if (state.runnerPid === process.pid) return { ok: false, reason: "runner is this process" };
  if (!pidLooksLikeNode(state.runnerPid)) return { ok: false, reason: "not a running node process" };
  return verifyProcessIdentity({ pid: state.runnerPid, expectedStartTime: state.runnerStartTime });
}

/** Start time for the state file; undefined (unverifiable later) if it cannot be read. */
function startTimeOf(pid: number): string | undefined {
  try {
    return getProcessStartTime(pid) ?? undefined;
  } catch {
    return undefined;
  }
}

function pidLooksLikeNode(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0 || !isPidAlive(pid)) return false;
  if (process.platform === "win32") {
    const r = spawnSync("tasklist", ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"], { encoding: "utf8", windowsHide: true });
    return /^"node(\.exe)?"/i.test((r.stdout || "").trim());
  }
  const r = spawnSync("ps", ["-p", String(pid), "-o", "comm="], { encoding: "utf8" });
  return /node/i.test(r.stdout || "");
}

/** True if the recorded API (authenticated) / web server still answers like ours. */
async function serversAlive(state: QaServeState): Promise<{ api: boolean; web: boolean }> {
  const [api, web] = await Promise.all([
    pidLooksLikeOurs(state.apiPid, state.apiPort, {
      kind: "server",
      path: "/api/preferences",
      headers: authHeaders(state.token),
      status: (s) => s === 200,
    }),
    pidLooksLikeOurs(state.webPid, state.webPort, { kind: "server", status: (s) => s === 200 }),
  ]);
  return { api, web };
}

/** Reads the state file; a corrupt file comes back as `corrupt` with a null state. */
function loadState(): { state: QaServeState | null; corrupt?: string } {
  try {
    return { state: readState(statePath()) };
  } catch (error) {
    return { state: null, corrupt: errorMessage(error) };
  }
}

/**
 * Cleans up a recorded serve instance without the runner's cleanup registry: closes the
 * browser session, kills processes only if verified as ours, checks ports, removes the
 * temp dir and (only if nothing went wrong) the state file last. Tolerates dead processes.
 */
async function teardownFromState(state: QaServeState): Promise<string[]> {
  const problems: string[] = [];
  const say = (message: string) => console.log(`[qa] ${message}`);

  const workGuard = isSafeQaWorkPath(state.workDir, state.tempDir);
  if (!workGuard.ok) say(`ignoring recorded work dir: ${workGuard.reason}`);
  const cwd = workGuard.ok && existsSync(state.workDir) ? state.workDir : REPO_ROOT;
  makeCli({ cwd, session: state.session }).close();
  say(`closed browser session ${state.session}`);

  const alive = await serversAlive(state);
  for (const [label, pid, isOurs, startTime] of [
    ["api", state.apiPid, alive.api, state.apiStartTime],
    ["web", state.webPid, alive.web, state.webStartTime],
  ] as const) {
    // A recorded start time must also match; older state without one relies on the port check.
    const identity = startTime ? verifyProcessIdentity({ pid, expectedStartTime: startTime }) : { ok: true, reason: "" };
    if (isOurs && !identity.ok) {
      say(`${label} server (pid ${pid}) skipped: ${identity.reason}`);
    } else if (isOurs) {
      await killTree(pid);
      say(`killed ${label} server tree (pid ${pid})`);
    } else {
      say(`${label} server (pid ${pid}) not running or not ours; not killed`);
    }
  }
  if (state.runnerPid !== process.pid && pidLooksLikeNode(state.runnerPid)) {
    const runner = runnerVerified(state);
    if (runner.ok) {
      await killTree(state.runnerPid);
      say(`killed runner tree (pid ${state.runnerPid})`);
    } else {
      say(`runner (pid ${state.runnerPid}) skipped, not killed: ${runner.reason}`);
    }
  }

  problems.push(...(await waitForPortsClosed([state.apiPort, state.webPort], 5000)));
  const tempGuard = isSafeQaTempPath(state.tempDir);
  if (!tempGuard.ok) {
    say(`skipped removing temp dir: ${tempGuard.reason}`);
  } else {
    try {
      await removeTempDir(state.tempDir);
      say(`removed temp dir ${state.tempDir}`);
    } catch (error) {
      problems.push(`remove temp dir: ${errorMessage(error)}`);
    }
  }
  if (problems.length === 0) {
    removeState(statePath());
    say("removed state file");
  }
  return problems;
}

async function runServe(options: Options, tz: string): Promise<number> {
  const existing = loadState();
  if (existing.corrupt) {
    console.log(`[qa] ignoring unreadable serve state (${existing.corrupt}); removing it`);
    removeState(statePath());
  } else if (existing.state) {
    const old = existing.state;
    const alive = await serversAlive(old);
    const description = describeStale(old, { runner: pidLooksLikeNode(old.runnerPid), ...alive });
    if (alive.api || alive.web) {
      console.error(`[qa] already serving. ${description}`);
      console.error("[qa] run `npm run qa:pages -- --stop` first");
      return 1;
    }
    console.log(`[qa] removing stale serve state. ${description}`);
    const problems = await teardownFromState(old);
    if (problems.length > 0) {
      console.error(`[qa] could not clean the stale state:\n  ${problems.join("\n  ")}`);
      return 1;
    }
  }
  rmSync(markerPath(), { force: true });

  const selection = resolveSelection(options);
  const cleanup = makeCleanupRegistry();
  // Registered first so it runs last; kept if any earlier teardown step failed so --stop can finish.
  let stateWritten = false;
  cleanup.register("remove state file", () => {
    if (!stateWritten) return;
    if (cleanup.errors().length > 0) throw new Error("kept the state file because teardown had problems; run --stop");
    removeState(statePath());
  });
  cleanup.installSignalHandlers((reason) => console.error(`[qa] ${reason}: cleaning up`));

  let code = 0;
  try {
    const ctx = await boot(options, selection, cleanup, tz);
    const state: QaServeState = {
      version: STATE_VERSION,
      startedAt: new Date(ctx.startedAtMs).toISOString(),
      runnerPid: process.pid,
      apiPid: ctx.apiPid,
      webPid: ctx.webPid,
      apiPort: Number(new URL(ctx.apiUrl).port),
      webPort: Number(new URL(ctx.webUrl).port),
      token: QA_TOKEN,
      tempDir: ctx.tempDir,
      workDir: ctx.workDir,
      session: ctx.session,
      mode: selection.mode,
      empty: options.empty,
      tz,
      seedAnchor: JSON.stringify(ctx.anchor),
      ids: { ...ctx.ids },
      build: ctx.build.kind,
      headSha: gitInfo().sha,
      runnerStartTime: startTimeOf(process.pid),
      apiStartTime: startTimeOf(ctx.apiPid),
      webStartTime: startTimeOf(ctx.webPid),
    };
    stateWritten = true;
    writeState(state, statePath());
    console.log("[qa] serving; run `npm run qa:pages -- --attach [--routes ...]`; stop with `npm run qa:pages -- --stop`");
    while (!existsSync(markerPath())) await sleep(1000);
    console.log("[qa] stop marker found; shutting down");
  } catch (error) {
    console.error(`[qa] ${errorMessage(error)}`);
    code = 1;
  } finally {
    const errors = await teardown(cleanup);
    if (errors.length > 0) {
      console.error(`[qa] cleanup problems:\n  ${errors.join("\n  ")}`);
      code = 1;
    }
  }
  return code;
}

async function runAttach(options: Options, argTz: string): Promise<number> {
  const loaded = loadState();
  if (loaded.corrupt) {
    console.error(`[qa] unreadable serve state: ${loaded.corrupt}; run \`npm run qa:pages -- --stop\` to clean up`);
    return 1;
  }
  const state = loaded.state;
  if (!state) {
    console.error("[qa] no serve state found; start one with `npm run qa:pages -- --serve`");
    return 1;
  }

  const mismatches: string[] = [];
  if (options.empty !== state.empty) {
    mismatches.push(state.empty ? "server is empty; pass --empty" : "server is seeded; --empty does not match");
  }
  if (options.dev && state.build !== "dev") mismatches.push("server is a production preview; --dev does not match");
  if (options.rebuild) mismatches.push("--rebuild cannot be used with --attach");
  if (tzFromArgv(process.argv.slice(2)) && argTz !== state.tz) {
    mismatches.push(`server tz is ${state.tz}; --tz ${argTz} does not match`);
  }
  if (mismatches.length > 0) {
    console.error(`[qa] flag mismatch with the running server: ${mismatches.join("; ")}`);
    return 1;
  }

  const apiUrl = `http://127.0.0.1:${state.apiPort}`;
  const webUrl = `http://127.0.0.1:${state.webPort}`;
  const probe = (url: string, headers?: Record<string, string>) =>
    fetch(url, { headers, signal: AbortSignal.timeout(5000) }).then(
      (r) => r.status,
      () => 0
    );
  const [apiStatus, webStatus] = await Promise.all([
    probe(`${apiUrl}/api/preferences`, authHeaders(state.token)),
    probe(`${webUrl}/`),
  ]);
  const dead: string[] = [];
  if (apiStatus !== 200) dead.push(`api pid ${state.apiPid} port ${state.apiPort} (${apiStatus || "no response"})`);
  if (webStatus !== 200) dead.push(`web pid ${state.webPid} port ${state.webPort} (${webStatus || "no response"})`);
  if (dead.length > 0) {
    console.error(`[qa] server not responding: ${dead.join("; ")}`);
    console.error("[qa] stale serve state; run `npm run qa:pages -- --stop` to clean up");
    return 1;
  }

  const workGuard = isSafeQaWorkPath(state.workDir, state.tempDir);
  if (!workGuard.ok) {
    console.error(`[qa] refusing to use the recorded work dir (${workGuard.reason}); run npm run qa:pages -- --stop`);
    return 1;
  }
  const cli = makeCli({ cwd: state.workDir, session: state.session, browser: options.browser });
  let browser = "attached";
  if (!cli.alive()) {
    console.log("[qa] browser session is not alive; reopening it with the same config (auth is re-injected per shot)");
    try {
      cli.close();
      const configPath = path.join(state.workDir, "playwright-config.json");
      browser = cli.open(`${webUrl}/connect`, configPath, { idleTimeout: 0 }).browser;
    } catch (error) {
      console.error(`[qa] could not reopen the browser session: ${errorMessage(error)}`);
      console.error("[qa] stale serve state; run `npm run qa:pages -- --stop` to clean up");
      return 1;
    }
  }

  const attachOptions: Options = { ...options, empty: state.empty, dev: state.build === "dev" };
  const selection = resolveSelection(attachOptions);
  const ids = state.ids as unknown as FixtureIds;
  let anchor: Anchor;
  try {
    anchor = JSON.parse(state.seedAnchor ?? "") as Anchor;
  } catch {
    anchor = anchorFor(new Date(state.startedAt), state.tz);
  }
  const ctx: Ctx = {
    options: attachOptions,
    selection,
    tz: state.tz,
    runId: `${Date.now().toString(36)}${process.pid.toString(36)}`,
    session: state.session,
    startedAtMs: Date.now(),
    tempDir: state.tempDir,
    workDir: state.workDir,
    qaDir: path.resolve(REPO_ROOT, options.out ?? path.join("screenshots", "qa")),
    apiUrl,
    webUrl,
    cli,
    build: state.build === "dev" ? { kind: "dev" } : { kind: "reused" },
    anchor,
    ids,
    recipeTitles: await fetchRecipeTitles(apiUrl, ids, state.empty),
    browser,
    apiPid: state.apiPid,
    webPid: state.webPid,
  };

  // Nothing is torn down here: the served instance keeps running.
  try {
    const plan = buildShotPlan(selection, ctx.ids);
    console.log(`[qa] attach: ${plan.shots.length} shot(s), ${plan.skipped.length} skipped, mode ${selection.mode}`);
    const output = await runMatrix(ctx, plan.shots, plan.skipped);
    return await finalize(ctx, output);
  } catch (error) {
    console.error(`[qa] harness failure: ${errorMessage(error)}`);
    return 1;
  }
}

async function runStop(): Promise<number> {
  const loaded = loadState();
  const marker = markerPath();
  let code = 0;
  if (!loaded.state && !loaded.corrupt) {
    console.log("[qa] nothing to stop");
  } else if (!loaded.state) {
    console.error(`[qa] unreadable serve state (${loaded.corrupt}); removing it. Processes, if any, must be stopped by hand.`);
    removeState(statePath());
    code = 1;
  } else {
    const state = loaded.state;
    const runner = runnerVerified(state);
    if (!runner.ok) console.log(`[qa] runner (pid ${state.runnerPid}) not signalled: ${runner.reason}`);
    if (runner.ok) {
      writeFileSync(marker, `${new Date().toISOString()}\n`, "utf8");
      console.log("[qa] stop marker written; waiting up to 15s for the server to shut down");
      const deadline = Date.now() + 15_000;
      while (Date.now() < deadline && existsSync(statePath())) await sleep(500);
    }
    if (existsSync(statePath())) {
      console.log("[qa] cleaning up from the state file");
      const problems = await teardownFromState(state);
      if (problems.length > 0) {
        console.error(`[qa] cleanup problems (state file kept):\n  ${problems.join("\n  ")}`);
        code = 1;
      }
    } else {
      console.log("[qa] serve shut down cleanly");
    }
  }
  rmSync(marker, { force: true });

  // Orphaned temp dirs from crashed runs are listed, never deleted.
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  try {
    const orphans: string[] = [];
    for (const name of await readdir(os.tmpdir())) {
      if (!name.startsWith("lrb-qa-")) continue;
      const full = path.join(os.tmpdir(), name);
      try {
        if ((await stat(full)).mtimeMs < cutoff) orphans.push(full);
      } catch {
        // vanished
      }
    }
    if (orphans.length > 0) {
      console.log(`[qa] orphaned temp dirs older than 24h (not deleted):\n  ${orphans.join("\n  ")}`);
    }
  } catch {
    // listing is best effort
  }
  return code;
}

// ---------------------------------------------------------------- main

async function main(): Promise<number> {
  let options: Options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    if (error instanceof UsageError) {
      console.error(error.message);
      return 1;
    }
    throw error;
  }

  if (options.stop) return runStop();

  const tz = process.env["TZ"] || "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
  } catch {
    console.error(`Unknown time zone "${tz}".`);
    return 1;
  }

  if (options.attach) return runAttach(options, tz);
  if (options.serve) return runServe(options, tz);

  const selection = resolveSelection(options);
  const cleanup = makeCleanupRegistry();
  cleanup.installSignalHandlers((reason) => console.error(`[qa] ${reason}: cleaning up`));

  let code = 1;
  try {
    let ctx: Ctx;
    try {
      ctx = await boot(options, selection, cleanup, tz);
    } catch (error) {
      const harness: HarnessState = {};
      if (error instanceof FixtureError) harness.fixturePostFailed = true;
      if (error instanceof PreflightError && error.flag === "missingCli") harness.missingCli = true;
      console.error(`[qa] ${errorMessage(error)}`);
      await failureSummary(errorMessage(error).split("\n")[0] as string, harness, options);
      return 1;
    }

    const plan = buildShotPlan(selection, ctx.ids);
    console.log(`[qa] ${plan.shots.length} shot(s), ${plan.skipped.length} skipped, mode ${selection.mode}`);
    const output = await runMatrix(ctx, plan.shots, plan.skipped);
    code = await finalize(ctx, output);
  } catch (error) {
    console.error(`[qa] harness failure: ${errorMessage(error)}`);
    await failureSummary(errorMessage(error).split("\n")[0] as string, {}, options);
    code = 1;
  } finally {
    const errors = await teardown(cleanup);
    if (errors.length > 0) {
      console.error(`[qa] cleanup problems:\n  ${errors.join("\n  ")}`);
      code = 1;
    }
  }
  return code;
}

main().then(
  (code) => process.exit(code),
  (error) => {
    console.error(error);
    process.exit(1);
  }
);
