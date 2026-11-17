import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  buildIsComplete,
  computeDirtyFingerprint,
  decideBuild,
  newestInputMtime,
  readStamp,
  runBuild,
  writeStamp,
  type BuildPaths,
} from "./qa-build.mjs";

let root: string;
let gitHead: string;
let gitStatus: string;
let paths: BuildPaths;

const OLD = new Date("2026-01-01T00:00:00Z");
const BUILT = new Date("2026-01-02T00:00:00Z");
const NOW_MS = new Date("2026-01-03T00:00:00Z").getTime();

function put(rel: string, content = "x", when: Date = OLD) {
  const abs = join(root, rel);
  mkdirSync(join(abs, ".."), { recursive: true });
  writeFileSync(abs, content);
  utimesSync(abs, when, when);
}

function writeOutput(swContent = "self.__LRB_PRECACHE__=[];", when: Date = BUILT) {
  put("out/web/index.html", "<html></html>", when);
  put("out/web/sw.js", swContent, when);
  put("out/web/assets/app.js", "1", when);
}

function stampNow() {
  writeStamp(
    { headSha: gitHead, dirtyFingerprint: computeDirtyFingerprint(paths), builtAt: "t" },
    paths.stampPath
  );
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "qa-build-test-"));
  gitHead = "abc123";
  gitStatus = "";
  paths = {
    root,
    outDir: join(root, "out", "web"),
    stampPath: join(root, "screenshots", "qa", ".build-stamp.json"),
    git: (args) => (args[0] === "rev-parse" ? `${gitHead}\n` : gitStatus),
    now: () => NOW_MS,
  };
  put("src/renderer/main.tsx");
  put("src/shared/a.ts");
  put("vite-plugins/sw-precache.mts");
  for (const file of [
    "vite.web.config.mts",
    "package.json",
    "package-lock.json",
    "tailwind.config.ts",
    "postcss.config.mjs",
    "tsconfig.web.json",
    "tsconfig.base.json",
  ]) {
    put(file);
  }
  writeOutput();
  stampNow();
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("decideBuild", () => {
  it("reuses a complete, stamped, fresh build", () => {
    expect(decideBuild({}, paths).action).toBe("reuse");
  });

  it("--dev skips and --rebuild forces", () => {
    expect(decideBuild({ dev: true }, paths).action).toBe("skip");
    expect(decideBuild({ rebuild: true }, paths).action).toBe("rebuild");
    expect(decideBuild({ rebuild: true, dev: true }, paths).action).toBe("skip");
  });

  it("rebuilds when sw.js is missing", () => {
    rmSync(join(root, "out/web/sw.js"));
    expect(decideBuild({}, paths).action).toBe("rebuild");
  });

  it("rebuilds when sw.js lacks the precache marker", () => {
    writeOutput("console.log('partial')");
    expect(decideBuild({}, paths).action).toBe("rebuild");
  });

  it("rebuilds when assets/ is empty", () => {
    rmSync(join(root, "out/web/assets/app.js"));
    expect(decideBuild({}, paths).action).toBe("rebuild");
  });

  it("rebuilds when an input is newer than the output", () => {
    put("src/renderer/pages/new.tsx", "x", new Date("2026-01-02T12:00:00Z"));
    const decision = decideBuild({}, paths);
    expect(decision.action).toBe("rebuild");
    expect(decision.reason).toMatch(/newer/);
  });

  it("rebuilds when the output timestamp is in the future", () => {
    writeOutput("self.__LRB_PRECACHE__=[];", new Date(NOW_MS + 60_000));
    const decision = decideBuild({}, paths);
    expect(decision.action).toBe("rebuild");
    expect(decision.reason).toMatch(/future/);
  });

  it("rebuilds when the stamp is missing", () => {
    rmSync(paths.stampPath!);
    expect(decideBuild({}, paths).reason).toBe("no build stamp");
  });

  it("rebuilds when HEAD differs from the stamp", () => {
    gitHead = "def456";
    expect(decideBuild({}, paths).reason).toMatch(/HEAD/);
  });

  it("rebuilds when the dirty fingerprint differs", () => {
    gitStatus = " M src/renderer/main.tsx\n";
    expect(decideBuild({}, paths).reason).toMatch(/working tree/);
  });

  it("rebuilds when git throws", () => {
    paths.git = () => {
      throw new Error("git unavailable");
    };
    expect(decideBuild({}, paths).action).toBe("rebuild");
  });

  it("rebuilds when an input cannot be read", () => {
    rmSync(join(root, "tailwind.config.ts"));
    expect(decideBuild({}, paths).action).toBe("rebuild");
  });

  it("ignores tests and src/renderer/out when computing input mtimes", () => {
    const late = new Date("2026-02-01T00:00:00Z");
    put("src/renderer/foo.test.tsx", "x", late);
    put("src/renderer/test/setup.ts", "x", late);
    put("src/renderer/out/stray.js", "x", late);
    expect(newestInputMtime(root)).toBe(OLD.getTime());
    expect(decideBuild({}, paths).action).toBe("reuse");
  });
});

describe("buildIsComplete", () => {
  it("is false for a missing directory", () => {
    expect(buildIsComplete(join(root, "nope"))).toBe(false);
  });
});

describe("runBuild", () => {
  it("writes the stamp on success", async () => {
    rmSync(paths.stampPath!);
    const duration = await runBuild({
      ...paths,
      inherit: false,
      command: { cmd: process.execPath, args: ["-e", "process.exit(0)"] },
    });
    expect(duration).toBeGreaterThanOrEqual(0);
    expect(readStamp(paths.stampPath)?.headSha).toBe(gitHead);
  });

  it("deletes the stamp and throws on failure", async () => {
    await expect(
      runBuild({
        ...paths,
        inherit: false,
        command: { cmd: process.execPath, args: ["-e", "process.exit(3)"] },
      })
    ).rejects.toThrow(/exit code 3/);
    expect(existsSync(paths.stampPath!)).toBe(false);
  });

  it("registers the child pid and unregisters when it exits", async () => {
    const events: string[] = [];
    await runBuild({
      ...paths,
      inherit: false,
      command: { cmd: process.execPath, args: ["-e", "process.exit(0)"] },
      onChild: (pid) => {
        events.push(`register:${Number.isInteger(pid) && pid > 0}`);
        return () => events.push("unregister");
      },
    });
    expect(events).toEqual(["register:true", "unregister"]);
  });

  it("unregisters when the build fails", async () => {
    const events: string[] = [];
    await expect(
      runBuild({
        ...paths,
        inherit: false,
        command: { cmd: process.execPath, args: ["-e", "process.exit(2)"] },
        onChild: () => () => events.push("unregister"),
      })
    ).rejects.toThrow(/exit code 2/);
    expect(events).toEqual(["unregister"]);
  });
});
