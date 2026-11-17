/**
 * Session helpers for the page QA harness (`npm run qa:pages`): port/HTTP
 * helpers, child process management, a `playwright-cli` wrapper, the
 * serve-state file API and a cleanup registry.
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";

const IS_WIN = process.platform === "win32";

export const STATE_VERSION = 1;
export const DEFAULT_STATE_PATH = path.join("screenshots", "qa", ".serve-state.json");
export const DEFAULT_STOP_MARKER_PATH = path.join("screenshots", "qa", ".serve-stop");

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

// ---------- ports / http ----------

function listenOnce(port: number, host: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(port, host, () => {
      const address = server.address();
      const chosen = typeof address === "object" && address ? address.port : port;
      server.close(() => resolve(chosen));
    });
  });
}

/** Returns `n` distinct free loopback ports (probed by binding port 0). */
export async function pickFreePorts(n: number): Promise<number[]> {
  const ports: number[] = [];
  while (ports.length < n) {
    const port = await listenOnce(0, "127.0.0.1");
    if (!ports.includes(port)) ports.push(port);
  }
  return ports;
}

function tryConnect(port: number, host: string): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host });
    const done = (result: boolean) => {
      socket.destroy();
      resolve(result);
    };
    socket.setTimeout(700, () => done(false));
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
  });
}

/** True if something accepts TCP connections on `port` (IPv4 or IPv6 loopback). */
export async function isPortListening(port: number): Promise<boolean> {
  const [a, b] = await Promise.all([tryConnect(port, "127.0.0.1"), tryConnect(port, "::1")]);
  return a || b;
}

export interface WaitForHttpOptions {
  timeout?: number;
  headers?: Record<string, string>;
  /** When true (default) require a 2xx response; otherwise any HTTP response counts. */
  expectOk?: boolean;
}

/** Polls `url` until it answers (or throws after `timeout` ms, default 60000). */
export async function waitForHttp(url: string, options: WaitForHttpOptions = {}): Promise<Response> {
  const { timeout = 60_000, headers, expectOk = true } = options;
  const deadline = Date.now() + timeout;
  let lastError = "no response";
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, { headers, signal: AbortSignal.timeout(3000) });
      if (!expectOk || response.ok) return response;
      lastError = `HTTP ${response.status}`;
      await response.body?.cancel().catch(() => undefined);
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    await sleep(250);
  }
  throw new Error(`Timed out after ${timeout}ms waiting for ${url} (${lastError})`);
}

// ---------- child processes ----------

export interface ManagedChild {
  label: string;
  child: ChildProcess;
  pid: number | undefined;
  /** Last captured output lines (stdout + stderr), for failure messages. */
  tail(): string;
  exited(): boolean;
}

const TAIL_LINES = 40;

export function spawnChild(
  label: string,
  args: string[],
  options: { env?: NodeJS.ProcessEnv; cwd?: string; command?: string } = {},
): ManagedChild {
  const lines: string[] = [];
  let exited = false;
  const command = options.command ?? process.execPath;
  const child = spawn(command, args, {
    cwd: options.cwd,
    env: { ...process.env, ...options.env },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
    detached: !IS_WIN,
  });
  const capture = (chunk: Buffer) => {
    for (const line of chunk.toString("utf8").split(/\r?\n/)) {
      if (line.trim() === "") continue;
      lines.push(line);
      if (lines.length > TAIL_LINES) lines.shift();
    }
  };
  child.stdout?.on("data", capture);
  child.stderr?.on("data", capture);
  child.once("exit", () => {
    exited = true;
  });
  child.once("error", (error) => {
    lines.push(`spawn error: ${error.message}`);
    exited = true;
  });
  return {
    label,
    child,
    pid: child.pid,
    tail: () => lines.join("\n"),
    exited: () => exited || child.exitCode !== null || child.signalCode !== null,
  };
}

function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** Kills a process and its descendants. Never throws. */
export async function killTree(pid: number | undefined): Promise<void> {
  if (!pid || pid === process.pid) return;
  if (IS_WIN) {
    spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
    return;
  }
  const signalGroup = (signal: NodeJS.Signals) => {
    try {
      process.kill(-pid, signal);
    } catch {
      try {
        process.kill(pid, signal);
      } catch {
        // already gone
      }
    }
  };
  signalGroup("SIGTERM");
  for (let i = 0; i < 20 && isPidAlive(pid); i++) await sleep(100);
  if (isPidAlive(pid)) signalGroup("SIGKILL");
}

/** Synchronous best-effort kill, for the `exit` fallback. */
export function killTreeSync(pid: number | undefined): void {
  if (!pid || pid === process.pid) return;
  if (IS_WIN) {
    spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
    return;
  }
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // already gone
    }
  }
}

// ---------- playwright-cli wrapper ----------

export function quoteArg(arg: string): string {
  return /^[A-Za-z0-9_@+=:,./\\-]+$/.test(arg) ? arg : `"${arg.replace(/"/g, '\\"')}"`;
}

export interface CliResult {
  code: number;
  stdout: string;
  /** stdout + stderr */
  out: string;
}

const CLI_FAILURE = /PlaywrightError|Daemon process exited|### Error|is not open/i;

export function cliFailed(result: CliResult): boolean {
  return result.code !== 0 || CLI_FAILURE.test(result.out);
}

export interface QaCli {
  run(args: string[], timeout?: number): CliResult;
  open(url: string, configPath: string, options?: { idleTimeout?: number }): CliResult & { browser: string };
  close(): CliResult;
  resize(width: number, height: number): CliResult;
  runCode(file: string): string;
  screenshot(absPath: string, options?: { fullPage?: boolean }): CliResult;
  setColorScheme(scheme: "light" | "dark"): CliResult;
  networkState(state: "online" | "offline"): CliResult;
  alive(): boolean;
}

export function makeCli(options: { cwd: string; session: string; browser?: string }): QaCli {
  const { cwd, session } = options;
  const sessionArg = `-s=${session}`;
  let browser = options.browser;

  function run(args: string[], timeout = 120_000): CliResult {
    const full = [sessionArg, ...args];
    const r = IS_WIN
      ? spawnSync(["playwright-cli", ...full.map(quoteArg)].join(" "), {
          shell: true,
          cwd,
          encoding: "utf8",
          windowsHide: true,
          timeout,
        })
      : spawnSync("playwright-cli", full, { cwd, encoding: "utf8", windowsHide: true, timeout });
    return {
      code: r.status ?? 1,
      stdout: r.stdout || "",
      out: `${r.stdout || ""}${r.stderr || ""}`,
    };
  }

  function requireOk(label: string, result: CliResult): CliResult {
    if (cliFailed(result)) throw new Error(`playwright-cli ${label} failed: ${result.out.trim().slice(0, 600)}`);
    return result;
  }

  return {
    run,
    open(url, configPath, openOptions = {}) {
      const build = (withBrowser?: string) => {
        const args = ["open", url, `--config=${configPath}`];
        if (withBrowser) args.push(`--browser=${withBrowser}`);
        if (openOptions.idleTimeout !== undefined) args.push(`--idle-timeout=${openOptions.idleTimeout}`);
        return args;
      };
      let result = run(build(browser));
      if (cliFailed(result) && /is not found|Chromium distribution/i.test(result.out) && browser !== "msedge") {
        browser = "msedge";
        result = run(build(browser));
      }
      requireOk("open", result);
      return { ...result, browser: browser ?? "default" };
    },
    close: () => run(["close"], 30_000),
    resize: (width, height) => requireOk("resize", run(["resize", String(width), String(height)], 30_000)),
    runCode: (file) => requireOk("run-code", run(["--raw", "run-code", `--filename=${file}`])).stdout,
    screenshot(absPath, shotOptions = {}) {
      const args = ["screenshot", `--filename=${absPath}`];
      if (shotOptions.fullPage) args.push("--full-page");
      return requireOk("screenshot", run(args));
    },
    setColorScheme: (scheme) => requireOk("set-color-scheme", run(["set-color-scheme", scheme], 30_000)),
    networkState: (state) => requireOk("network-state-set", run(["network-state-set", state], 30_000)),
    alive() {
      const result = run(["tab-list"], 15_000);
      return !cliFailed(result);
    },
  };
}

/** Writes the playwright config JSON and `qa-init.js` into `workDir`; returns absolute paths. */
export async function writeWorkFiles(
  workDir: string,
  files: { config: unknown; init: string },
): Promise<{ configPath: string; initPath: string }> {
  await mkdir(workDir, { recursive: true });
  const configPath = path.resolve(workDir, "playwright-config.json");
  const initPath = path.resolve(workDir, "qa-init.js");
  await writeFile(configPath, `${JSON.stringify(files.config, null, 2)}\n`, "utf8");
  await writeFile(initPath, files.init, "utf8");
  return { configPath, initPath };
}

// ---------- state file ----------

export interface QaServeState {
  version: number;
  startedAt: string;
  runnerPid: number;
  apiPid: number;
  webPid: number;
  apiPort: number;
  webPort: number;
  token: string;
  tempDir: string;
  workDir: string;
  session: string;
  mode: string;
  empty: boolean;
  tz: string;
  seedAnchor: string | null;
  ids: Record<string, unknown>;
  build: string;
  headSha: string;
  /**
   * Process start times (see `getProcessStartTime`), recorded so a reused PID is never
   * killed. Optional: state written by older versions has none and cannot be verified.
   */
  runnerStartTime?: string;
  apiStartTime?: string;
  webStartTime?: string;
}

const NUMBER_FIELDS = ["runnerPid", "apiPid", "webPid", "apiPort", "webPort"] as const;
const STRING_FIELDS = ["startedAt", "token", "tempDir", "workDir", "session", "mode", "tz", "build", "headSha"] as const;
const OPTIONAL_STRING_FIELDS = ["runnerStartTime", "apiStartTime", "webStartTime"] as const;

/** Returns the state if valid, otherwise throws with a list of problems. */
export function validateState(value: unknown): QaServeState {
  const problems: string[] = [];
  const record = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  if (typeof value !== "object" || value === null) problems.push("not an object");
  if (record["version"] !== STATE_VERSION) problems.push(`version must be ${STATE_VERSION}`);
  for (const key of NUMBER_FIELDS) {
    if (!Number.isInteger(record[key])) problems.push(`${key} must be an integer`);
  }
  for (const key of STRING_FIELDS) {
    if (typeof record[key] !== "string" || record[key] === "") problems.push(`${key} must be a non-empty string`);
  }
  for (const key of OPTIONAL_STRING_FIELDS) {
    if (record[key] !== undefined && (typeof record[key] !== "string" || record[key] === "")) {
      problems.push(`${key} must be a non-empty string when present`);
    }
  }
  if (typeof record["empty"] !== "boolean") problems.push("empty must be a boolean");
  if (record["seedAnchor"] !== null && typeof record["seedAnchor"] !== "string") {
    problems.push("seedAnchor must be a string or null");
  }
  if (typeof record["ids"] !== "object" || record["ids"] === null) problems.push("ids must be an object");
  if (problems.length > 0) throw new Error(`Invalid QA serve state: ${problems.join("; ")}`);
  return record as unknown as QaServeState;
}

/** Reads and validates the state file; returns null if missing, throws if corrupt/invalid. */
export function readState(statePath: string = DEFAULT_STATE_PATH): QaServeState | null {
  let text: string;
  try {
    text = readFileSync(statePath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`QA serve state at ${statePath} is not valid JSON`);
  }
  return validateState(parsed);
}

/** Atomic write: tmp file in the same directory, then rename. */
export function writeState(state: QaServeState, statePath: string = DEFAULT_STATE_PATH): void {
  mkdirSync(path.dirname(statePath), { recursive: true });
  const tmp = `${statePath}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`, "utf8");
  renameSync(tmp, statePath);
}

export function removeState(statePath: string = DEFAULT_STATE_PATH): void {
  rmSync(statePath, { force: true });
}

export interface StateLiveness {
  runner: boolean;
  api: boolean;
  web: boolean;
}

/** Human-readable description of a recorded state versus what is actually running. */
export function describeStale(state: QaServeState, liveness: StateLiveness): string {
  const parts = [
    `runner pid ${state.runnerPid} ${liveness.runner ? "alive" : "gone"}`,
    `api pid ${state.apiPid} port ${state.apiPort} ${liveness.api ? "alive" : "gone"}`,
    `web pid ${state.webPid} port ${state.webPort} ${liveness.web ? "alive" : "gone"}`,
  ];
  const alive = liveness.runner || liveness.api || liveness.web;
  const verdict = alive
    ? "Partially or fully running; stop it (qa:pages --stop) before starting another."
    : "Stale: nothing recorded is running; safe to clear.";
  return `QA serve state from ${state.startedAt} (session ${state.session}, ${state.mode}): ${parts.join(", ")}. ${verdict}`;
}

// ---------- process identity ----------

/** Returns a stable start-time string for `pid`, or null if the process does not exist. May throw. */
export type ProcessLookup = (pid: number) => string | null;

/** Default lookup: PowerShell `Get-Process` on win32, `ps -o lstart=` elsewhere. */
export const getProcessStartTime: ProcessLookup = (pid) => {
  const r = IS_WIN
    ? spawnSync(
        "powershell",
        [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          `(Get-Process -Id ${pid} -ErrorAction SilentlyContinue).StartTime.ToUniversalTime().ToString('o')`,
        ],
        { encoding: "utf8", windowsHide: true, timeout: 15_000 },
      )
    : spawnSync("ps", ["-o", "lstart=", "-p", String(pid)], { encoding: "utf8", timeout: 15_000 });
  if (r.error) throw r.error;
  const out = (r.stdout || "").trim();
  return out === "" ? null : out;
};

/**
 * Confirms `pid` is still the process recorded earlier by comparing start times. Anything
 * unverifiable (no recorded value, lookup failure, dead pid) is a refusal.
 */
export function verifyProcessIdentity(args: {
  pid: number;
  expectedStartTime: string | undefined;
  lookup?: ProcessLookup;
}): { ok: boolean; reason: string } {
  const { pid, expectedStartTime, lookup = getProcessStartTime } = args;
  if (!Number.isInteger(pid) || pid <= 0) return { ok: false, reason: `invalid pid ${pid}` };
  if (!expectedStartTime) return { ok: false, reason: "no recorded start time; cannot verify" };
  let actual: string | null;
  try {
    actual = lookup(pid);
  } catch (error) {
    return { ok: false, reason: `start time lookup failed (${error instanceof Error ? error.message : String(error)})` };
  }
  if (actual === null) return { ok: false, reason: "process not running" };
  if (actual !== expectedStartTime) {
    return { ok: false, reason: `start time ${actual} does not match recorded ${expectedStartTime}` };
  }
  return { ok: true, reason: "start time matches" };
}

// ---------- state path guards ----------

export interface PathGuardOptions {
  /** Defaults to `os.tmpdir()`. */
  tmpdir?: string;
  /** Defaults to `process.platform`; win32 compares case-insensitively. */
  platform?: NodeJS.Platform;
}

const QA_TEMP_PREFIX = "lrb-qa-";

function pathKit(platform: NodeJS.Platform | undefined) {
  const win = (platform ?? process.platform) === "win32";
  return { mod: win ? path.win32 : path.posix, norm: (p: string) => (win ? p.toLowerCase() : p) };
}

function isStrictlyInside(mod: typeof path.posix, norm: (p: string) => string, child: string, parent: string): boolean {
  const rel = mod.relative(norm(parent), norm(child));
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${mod.sep}`) && !mod.isAbsolute(rel);
}

/**
 * Guards deleting/using a temp dir read from the state file: absolute, a direct child of
 * the OS temp dir, and named `lrb-qa-*`.
 */
export function isSafeQaTempPath(p: string, options: PathGuardOptions = {}): { ok: boolean; reason: string } {
  const { mod, norm } = pathKit(options.platform);
  if (typeof p !== "string" || p === "" || !mod.isAbsolute(p)) return { ok: false, reason: `${p} is not an absolute path` };
  const resolved = mod.resolve(p);
  const tmp = mod.resolve(options.tmpdir ?? os.tmpdir());
  if (!isStrictlyInside(mod, norm, resolved, tmp) || norm(mod.dirname(resolved)) !== norm(tmp)) {
    return { ok: false, reason: `${resolved} is not directly inside the temp dir ${tmp}` };
  }
  if (!mod.basename(resolved).startsWith(QA_TEMP_PREFIX)) {
    return { ok: false, reason: `${resolved} is not named ${QA_TEMP_PREFIX}*` };
  }
  return { ok: true, reason: "ok" };
}

/** Guards a work dir from the state file: it must be inside an already validated QA temp dir. */
export function isSafeQaWorkPath(
  workDir: string,
  tempDir: string,
  options: PathGuardOptions = {},
): { ok: boolean; reason: string } {
  const temp = isSafeQaTempPath(tempDir, options);
  if (!temp.ok) return temp;
  const { mod, norm } = pathKit(options.platform);
  if (typeof workDir !== "string" || workDir === "" || !mod.isAbsolute(workDir)) {
    return { ok: false, reason: `${workDir} is not an absolute path` };
  }
  const resolved = mod.resolve(workDir);
  if (!isStrictlyInside(mod, norm, resolved, mod.resolve(tempDir))) {
    return { ok: false, reason: `${resolved} is not inside ${mod.resolve(tempDir)}` };
  }
  return { ok: true, reason: "ok" };
}

// ---------- ownership check ----------

export interface PidExpectation {
  /** "runner" checks the PID's image is node; "server" checks the port response only. */
  kind: "runner" | "server";
  /** Path requested on the port (default "/"). */
  path?: string;
  headers?: Record<string, string>;
  /** Predicate over the HTTP status (default: any response). */
  status?: (status: number) => boolean;
}

function imageLooksLikeNode(pid: number): boolean {
  if (IS_WIN) {
    const r = spawnSync("tasklist", ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"], {
      encoding: "utf8",
      windowsHide: true,
    });
    return /^"node(\.exe)?"/i.test((r.stdout || "").trim());
  }
  const r = spawnSync("ps", ["-p", String(pid), "-o", "comm="], { encoding: "utf8" });
  return /node/i.test(r.stdout || "");
}

/**
 * True only if `pid` is alive AND the port answers as expected. Runner PIDs are
 * additionally required to be a node image (guards against PID reuse).
 */
export async function pidLooksLikeOurs(pid: number, port: number, expect: PidExpectation): Promise<boolean> {
  if (!Number.isInteger(pid) || pid <= 0 || !isPidAlive(pid)) return false;
  if (expect.kind === "runner" && !imageLooksLikeNode(pid)) return false;
  if (!(await isPortListening(port))) return false;
  try {
    const response = await fetch(`http://127.0.0.1:${port}${expect.path ?? "/"}`, {
      headers: expect.headers,
      signal: AbortSignal.timeout(3000),
    });
    await response.body?.cancel().catch(() => undefined);
    return expect.status ? expect.status(response.status) : true;
  } catch {
    return false;
  }
}

// ---------- cleanup registry ----------

export interface CleanupRegistry {
  register(label: string, fn: () => void | Promise<void>, syncFallback?: () => void): void;
  /** Runs every step once in reverse registration order; later calls await the first run. */
  runAll(): Promise<void>;
  /** Sync fallback for the `exit` event: runs sync fallbacks of steps that did not finish. */
  runSyncFallbacks(): void;
  installSignalHandlers(onSignal?: (reason: string) => void): () => void;
  errors(): string[];
}

export function makeCleanupRegistry(): CleanupRegistry {
  const steps: { label: string; fn: () => void | Promise<void>; sync?: () => void; done: boolean }[] = [];
  const errors: string[] = [];
  let running: Promise<void> | null = null;

  async function runAll(): Promise<void> {
    if (running) return running;
    running = (async () => {
      for (const step of [...steps].reverse()) {
        try {
          await step.fn();
        } catch (error) {
          errors.push(`${step.label}: ${error instanceof Error ? error.message : String(error)}`);
        }
        step.done = true;
      }
    })();
    return running;
  }

  function runSyncFallbacks(): void {
    for (const step of [...steps].reverse()) {
      if (step.done || !step.sync) continue;
      try {
        step.sync();
      } catch {
        // best effort
      }
      step.done = true;
    }
  }

  return {
    register(label, fn, syncFallback) {
      steps.push({ label, fn, sync: syncFallback, done: false });
    },
    runAll,
    runSyncFallbacks,
    errors: () => [...errors],
    installSignalHandlers(onSignal) {
      const handlers: [string, (...args: unknown[]) => void][] = [];
      const on = (event: string, handler: (...args: unknown[]) => void) => {
        process.on(event, handler);
        handlers.push([event, handler]);
      };
      const finish = (reason: string, code: number) => {
        onSignal?.(reason);
        void runAll().finally(() => process.exit(code));
      };
      for (const signal of ["SIGINT", "SIGTERM", "SIGBREAK"]) {
        on(signal, () => finish(signal, 130));
      }
      on("uncaughtException", (error) => {
        console.error(error);
        finish("uncaughtException", 1);
      });
      on("unhandledRejection", (error) => {
        console.error(error);
        finish("unhandledRejection", 1);
      });
      on("exit", () => runSyncFallbacks());
      return () => {
        for (const [event, handler] of handlers) process.off(event, handler);
      };
    },
  };
}

// ---------- standard cleanup steps ----------

export async function waitForPortsClosed(ports: number[], timeout = 10_000): Promise<string[]> {
  const deadline = Date.now() + timeout;
  let open = ports;
  while (Date.now() < deadline) {
    const checks = await Promise.all(ports.map(async (p) => ((await isPortListening(p)) ? p : null)));
    open = checks.filter((p): p is number => p !== null);
    if (open.length === 0) return [];
    await sleep(250);
  }
  return open.map((p) => `port ${p} still listening after cleanup`);
}

export async function removeTempDir(dir: string): Promise<void> {
  await rm(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
}

/**
 * Registers the standard teardown steps on `registry` (runAll runs them in reverse,
 * so registration order is: temp dir, port verification, children, playwright session).
 */
export function registerStandardCleanup(
  registry: CleanupRegistry,
  parts: { cli?: QaCli; children: ManagedChild[]; ports: number[]; tempDir?: string },
): void {
  if (parts.tempDir) {
    const dir = parts.tempDir;
    registry.register("remove temp dir", () => removeTempDir(dir));
  }
  registry.register("verify ports closed", async () => {
    const problems = await waitForPortsClosed(parts.ports);
    if (problems.length > 0) throw new Error(problems.join("; "));
  });
  registry.register(
    "kill children",
    // Only children whose handle is still live are killed: a spawned handle that has not
    // exited still owns its PID, so a reused PID is never touched.
    async () => {
      for (const c of parts.children) if (!c.exited()) await killTree(c.pid);
    },
    () => parts.children.forEach((c) => !c.exited() && killTreeSync(c.pid)),
  );
  if (parts.cli) {
    const cli = parts.cli;
    registry.register("close playwright session", () => {
      cli.close();
    });
  }
}
