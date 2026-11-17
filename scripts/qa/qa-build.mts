/**
 * Web build reuse/rebuild logic for the page QA harness (`npm run qa:pages`).
 *
 * Reuse is deliberately conservative: `decideBuild` only returns `reuse` when
 * every check positively passes. Any doubt (missing file, stat failure, git
 * failure, thrown error) results in `rebuild`.
 */
import { spawn, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

export const PRECACHE_MARKER = "self.__LRB_PRECACHE__=";

/** Paths whose git status feeds the dirty fingerprint. */
export const FINGERPRINT_PATHS = [
  "src",
  "vite-plugins",
  "vite.web.config.mts",
  "package.json",
  "package-lock.json",
  "tailwind.config.ts",
  "postcss.config.mjs",
  "tsconfig.web.json",
  "tsconfig.base.json",
] as const;

const INPUT_DIRS = ["src/renderer", "src/shared", "vite-plugins"] as const;
const INPUT_FILES = [
  "vite.web.config.mts",
  "package.json",
  "package-lock.json",
  "tailwind.config.ts",
  "postcss.config.mjs",
  "tsconfig.web.json",
  "tsconfig.base.json",
] as const;

export interface BuildPaths {
  /** Repo root (cwd for git and the Vite build). */
  root?: string;
  /** Build output directory. Defaults to `<root>/out/web`. */
  outDir?: string;
  /** Stamp file. Defaults to `<root>/screenshots/qa/.build-stamp.json`. */
  stampPath?: string;
  /** Injectable git runner returning stdout; defaults to spawning `git` in root. */
  git?: (args: string[]) => string;
  /** Injectable clock (ms). */
  now?: () => number;
}

export interface BuildStamp {
  headSha: string;
  dirtyFingerprint: string;
  builtAt: string;
}

export interface BuildDecision {
  action: "reuse" | "rebuild" | "skip";
  reason: string;
}

function resolvePaths(paths: BuildPaths = {}) {
  const root = paths.root ?? REPO_ROOT;
  return {
    root,
    outDir: paths.outDir ?? join(root, "out", "web"),
    stampPath: paths.stampPath ?? join(root, "screenshots", "qa", ".build-stamp.json"),
    git:
      paths.git ??
      ((args: string[]) =>
        execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })),
    now: paths.now ?? (() => Date.now()),
  };
}

function isExcludedRendererPath(relPosix: string): boolean {
  if (relPosix === "src/renderer/out" || relPosix.startsWith("src/renderer/out/")) return true;
  if (relPosix === "src/renderer/test" || relPosix.startsWith("src/renderer/test/")) return true;
  const base = relPosix.slice(relPosix.lastIndexOf("/") + 1);
  return /\.test\./.test(base);
}

/**
 * Newest mtime (ms) across all build inputs. Throws if any input cannot be
 * stat'ed or read, so callers fall back to a rebuild.
 */
export function newestInputMtime(root: string = REPO_ROOT): number {
  let newest = 0;

  const visit = (absPath: string, applyRendererExclusions: boolean) => {
    const relPosix = relative(root, absPath).split(sep).join("/");
    if (applyRendererExclusions && isExcludedRendererPath(relPosix)) return;
    const stat = statSync(absPath);
    if (stat.isDirectory()) {
      for (const entry of readdirSync(absPath)) {
        visit(join(absPath, entry), applyRendererExclusions);
      }
      return;
    }
    if (stat.mtimeMs > newest) newest = stat.mtimeMs;
  };

  for (const dir of INPUT_DIRS) {
    visit(join(root, dir), dir === "src/renderer");
  }
  for (const file of INPUT_FILES) {
    visit(join(root, file), false);
  }
  return newest;
}

/** True when the output directory looks like a complete web build. */
export function buildIsComplete(outDir: string): boolean {
  try {
    if (!statSync(join(outDir, "index.html")).isFile()) return false;
    const swPath = join(outDir, "sw.js");
    if (!statSync(swPath).isFile()) return false;
    if (!readFileSync(swPath, "utf8").startsWith(PRECACHE_MARKER)) return false;
    const assets = join(outDir, "assets");
    if (!statSync(assets).isDirectory()) return false;
    return readdirSync(assets, { withFileTypes: true }).some((entry) => entry.isFile());
  } catch {
    return false;
  }
}

export function currentHeadSha(paths: BuildPaths = {}): string {
  const sha = resolvePaths(paths).git(["rev-parse", "HEAD"]).trim();
  if (!sha) throw new Error("git rev-parse HEAD returned nothing");
  return sha;
}

/** SHA-256 of `git status --porcelain` limited to build-relevant paths. */
export function computeDirtyFingerprint(paths: BuildPaths = {}): string {
  const out = resolvePaths(paths).git(["status", "--porcelain", "--", ...FINGERPRINT_PATHS]);
  return createHash("sha256").update(out).digest("hex");
}

export function readStamp(stampPath?: string): BuildStamp | null {
  try {
    const path = stampPath ?? resolvePaths().stampPath;
    const parsed = JSON.parse(readFileSync(path, "utf8")) as Partial<BuildStamp>;
    if (typeof parsed.headSha !== "string" || typeof parsed.dirtyFingerprint !== "string") {
      return null;
    }
    return {
      headSha: parsed.headSha,
      dirtyFingerprint: parsed.dirtyFingerprint,
      builtAt: typeof parsed.builtAt === "string" ? parsed.builtAt : "",
    };
  } catch {
    return null;
  }
}

export function writeStamp(stamp: BuildStamp, stampPath?: string): void {
  const path = stampPath ?? resolvePaths().stampPath;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(stamp, null, 2)}\n`, "utf8");
}

function deleteStamp(stampPath: string): void {
  rmSync(stampPath, { force: true });
}

export function decideBuild(
  options: { rebuild?: boolean; dev?: boolean } = {},
  paths: BuildPaths = {}
): BuildDecision {
  if (options.dev) return { action: "skip", reason: "--dev: using the dev server, no web build" };
  if (options.rebuild) return { action: "rebuild", reason: "--rebuild requested" };

  try {
    const { root, outDir, stampPath, now } = resolvePaths(paths);

    if (!buildIsComplete(outDir)) {
      return { action: "rebuild", reason: "existing build is missing or incomplete" };
    }

    const stamp = readStamp(stampPath);
    if (!stamp) return { action: "rebuild", reason: "no build stamp" };

    const head = currentHeadSha(paths);
    if (stamp.headSha !== head) {
      return { action: "rebuild", reason: "HEAD changed since the last build" };
    }

    const fingerprint = computeDirtyFingerprint(paths);
    if (stamp.dirtyFingerprint !== fingerprint) {
      return { action: "rebuild", reason: "working tree changed since the last build" };
    }

    const tOut = Math.min(
      statSync(join(outDir, "index.html")).mtimeMs,
      statSync(join(outDir, "sw.js")).mtimeMs
    );
    if (!Number.isFinite(tOut) || tOut > now()) {
      return { action: "rebuild", reason: "build output timestamp is in the future" };
    }

    const newest = newestInputMtime(root);
    if (!Number.isFinite(newest) || !(tOut > newest)) {
      return { action: "rebuild", reason: "an input file is newer than the build output" };
    }

    return { action: "reuse", reason: "build is complete, stamped for this HEAD and tree, and newer than all inputs" };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { action: "rebuild", reason: `could not verify existing build (${message})` };
  }
}

export interface RunBuildOptions extends BuildPaths {
  /** Override the build command (tests). Defaults to the Vite web build. */
  command?: { cmd: string; args: string[] };
  /** Stream build output to the parent's stdio. Defaults to true. */
  inherit?: boolean;
  /**
   * Called with the build child's PID once spawned; returns an unregister function that is
   * called when the child exits or errors (lets the caller kill it on SIGINT/SIGTERM).
   */
  onChild?: (pid: number) => () => void;
}

/**
 * Run the Vite web build with cwd at the repo root. Writes the stamp after
 * success, deletes it on failure (and throws). Resolves to the duration in ms.
 */
export async function runBuild(options: RunBuildOptions = {}): Promise<number> {
  const { root, stampPath, now } = resolvePaths(options);
  const command = options.command ?? {
    cmd: process.execPath,
    args: ["node_modules/vite/bin/vite.js", "build", "--config", "vite.web.config.mts"],
  };

  // Capture the tree state before building; a change mid-build also fails the mtime check.
  const headSha = currentHeadSha(options);
  const dirtyFingerprint = computeDirtyFingerprint(options);

  deleteStamp(stampPath);
  const started = now();

  await new Promise<void>((resolveBuild, rejectBuild) => {
    const child = spawn(command.cmd, command.args, {
      cwd: root,
      stdio: options.inherit === false ? "ignore" : "inherit",
    });
    const unregister = child.pid !== undefined ? options.onChild?.(child.pid) : undefined;
    child.on("error", (error) => {
      unregister?.();
      rejectBuild(error);
    });
    child.on("close", (code) => {
      unregister?.();
      if (code === 0) resolveBuild();
      else rejectBuild(new Error(`web build failed with exit code ${code}`));
    });
  }).catch((error) => {
    deleteStamp(stampPath);
    throw error;
  });

  writeStamp({ headSha, dirtyFingerprint, builtAt: new Date(now()).toISOString() }, stampPath);
  return now() - started;
}

/** Convenience used by tests/other phases: whether a stamp path exists. */
export function stampExists(stampPath?: string): boolean {
  return existsSync(stampPath ?? resolvePaths().stampPath);
}
