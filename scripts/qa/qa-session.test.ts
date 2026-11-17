import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  describeStale,
  isSafeQaTempPath,
  isSafeQaWorkPath,
  makeCleanupRegistry,
  quoteArg,
  readState,
  removeState,
  validateState,
  verifyProcessIdentity,
  writeState,
  type QaServeState,
} from "./qa-session.mjs";

function sampleState(): QaServeState {
  return {
    version: 1,
    startedAt: "2026-11-17T10:00:00.000Z",
    runnerPid: 100,
    apiPid: 101,
    webPid: 102,
    apiPort: 4001,
    webPort: 4002,
    token: "tok",
    tempDir: "C:/tmp/qa",
    workDir: "C:/tmp/qa/work",
    session: "qa-1",
    mode: "dev",
    empty: false,
    tz: "UTC",
    seedAnchor: null,
    ids: { recipe: "r1" },
    build: "dev",
    headSha: "abc123",
  };
}

describe("quoteArg", () => {
  it("leaves safe arguments alone and quotes the rest", () => {
    expect(quoteArg("--config=C:\\a\\b.json")).toBe("--config=C:\\a\\b.json");
    expect(quoteArg("has space")).toBe('"has space"');
    expect(quoteArg('say "hi"')).toBe('"say \\"hi\\""');
  });
});

describe("state validation", () => {
  it("accepts a complete state", () => {
    expect(validateState(sampleState())).toEqual(sampleState());
  });

  it("rejects wrong version, missing and mistyped fields", () => {
    expect(() => validateState({ ...sampleState(), version: 2 })).toThrow(/version/);
    const { token: _token, ...missing } = sampleState();
    expect(() => validateState(missing)).toThrow(/token/);
    expect(() => validateState({ ...sampleState(), apiPort: "x" })).toThrow(/apiPort/);
    expect(() => validateState(null)).toThrow(/not an object/);
  });

  it("accepts optional start times, and older state without them", () => {
    const withTimes = { ...sampleState(), runnerStartTime: "t1", apiStartTime: "t2", webStartTime: "t3" };
    expect(validateState(withTimes)).toEqual(withTimes);
    expect(validateState(sampleState()).runnerStartTime).toBeUndefined();
    expect(() => validateState({ ...sampleState(), runnerStartTime: "" })).toThrow(/runnerStartTime/);
    expect(() => validateState({ ...sampleState(), apiStartTime: 5 })).toThrow(/apiStartTime/);
  });
});

describe("state file", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "qa-session-test-"));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("writes atomically, reads back, and removes", async () => {
    const file = path.join(dir, "nested", ".serve-state.json");
    expect(readState(file)).toBeNull();
    writeState(sampleState(), file);
    expect(readState(file)).toEqual(sampleState());
    expect(await readdir(path.dirname(file))).toEqual([".serve-state.json"]);
    removeState(file);
    expect(readState(file)).toBeNull();
    removeState(file);
  });
});

describe("describeStale", () => {
  it("reports stale when nothing is alive", () => {
    const text = describeStale(sampleState(), { runner: false, api: false, web: false });
    expect(text).toContain("Stale");
    expect(text).toContain("runner pid 100 gone");
  });

  it("reports running when any part is alive", () => {
    const text = describeStale(sampleState(), { runner: true, api: false, web: true });
    expect(text).toContain("runner pid 100 alive");
    expect(text).toContain("web pid 102 port 4002 alive");
    expect(text).not.toContain("Stale");
  });
});

describe("cleanup registry", () => {
  it("runs steps in reverse order, once, and survives failures", async () => {
    const registry = makeCleanupRegistry();
    const calls: string[] = [];
    registry.register("a", () => {
      calls.push("a");
    });
    registry.register("b", () => {
      calls.push("b");
      throw new Error("boom");
    });
    registry.register("c", async () => {
      calls.push("c");
    });
    await Promise.all([registry.runAll(), registry.runAll()]);
    await registry.runAll();
    expect(calls).toEqual(["c", "b", "a"]);
    expect(registry.errors()).toEqual(["b: boom"]);
  });

  it("runs sync fallbacks only for unfinished steps", () => {
    const registry = makeCleanupRegistry();
    const calls: string[] = [];
    registry.register("a", () => undefined, () => calls.push("a"));
    registry.register("b", () => undefined, () => calls.push("b"));
    registry.runSyncFallbacks();
    registry.runSyncFallbacks();
    expect(calls).toEqual(["b", "a"]);
  });
});

describe("verifyProcessIdentity", () => {
  it("accepts a matching start time", () => {
    expect(verifyProcessIdentity({ pid: 5, expectedStartTime: "t", lookup: () => "t" }).ok).toBe(true);
  });

  it("refuses a mismatched start time (reused pid)", () => {
    const r = verifyProcessIdentity({ pid: 5, expectedStartTime: "t", lookup: () => "other" });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/does not match/);
  });

  it("refuses a dead pid", () => {
    const r = verifyProcessIdentity({ pid: 5, expectedStartTime: "t", lookup: () => null });
    expect(r).toEqual({ ok: false, reason: "process not running" });
  });

  it("refuses when nothing was recorded, without calling the lookup", () => {
    let called = false;
    const lookup = () => {
      called = true;
      return "t";
    };
    expect(verifyProcessIdentity({ pid: 5, expectedStartTime: undefined, lookup }).ok).toBe(false);
    expect(called).toBe(false);
  });

  it("refuses when the lookup throws", () => {
    const r = verifyProcessIdentity({
      pid: 5,
      expectedStartTime: "t",
      lookup: () => {
        throw new Error("nope");
      },
    });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/nope/);
  });

  it("refuses an invalid pid", () => {
    expect(verifyProcessIdentity({ pid: 0, expectedStartTime: "t", lookup: () => "t" }).ok).toBe(false);
  });
});

describe("QA temp path guards", () => {
  const win = { tmpdir: "C:/Users/me/AppData/Local/Temp", platform: "win32" as const };
  const posix = { tmpdir: "/tmp", platform: "linux" as const };

  it("accepts a qa temp dir (case-insensitive on win32)", () => {
    expect(isSafeQaTempPath("C:/Users/me/AppData/Local/Temp/lrb-qa-abc", win).ok).toBe(true);
    expect(isSafeQaTempPath("c:/users/ME/appdata/local/temp/lrb-qa-abc", win).ok).toBe(true);
    expect(isSafeQaTempPath("/tmp/lrb-qa-abc", posix).ok).toBe(true);
  });

  it("is case-sensitive on posix", () => {
    expect(isSafeQaTempPath("/TMP/lrb-qa-abc", posix).ok).toBe(false);
  });

  it("refuses relative, outside, wrong prefix, sibling-prefix and traversal paths", () => {
    expect(isSafeQaTempPath("lrb-qa-abc", posix).ok).toBe(false);
    expect(isSafeQaTempPath("/home/me/lrb-qa-abc", posix).ok).toBe(false);
    expect(isSafeQaTempPath("/tmp/other-abc", posix).ok).toBe(false);
    expect(isSafeQaTempPath("/tmp-evil/lrb-qa-x", posix).ok).toBe(false);
    expect(isSafeQaTempPath("/tmp/lrb-qa-x/../../etc/lrb-qa-y", posix).ok).toBe(false);
    expect(isSafeQaTempPath("/tmp/lrb-qa-x/..", posix).ok).toBe(false);
    expect(isSafeQaTempPath("/tmp", posix).ok).toBe(false);
    expect(isSafeQaTempPath("C:/Users/me/AppData/Local/Temp-evil/lrb-qa-x", win).ok).toBe(false);
  });

  it("requires the work dir to be inside the validated temp dir", () => {
    expect(isSafeQaWorkPath("/tmp/lrb-qa-x/work", "/tmp/lrb-qa-x", posix).ok).toBe(true);
    expect(isSafeQaWorkPath("/tmp/lrb-qa-y/work", "/tmp/lrb-qa-x", posix).ok).toBe(false);
    expect(isSafeQaWorkPath("/tmp/lrb-qa-x-evil/work", "/tmp/lrb-qa-x", posix).ok).toBe(false);
    expect(isSafeQaWorkPath("/tmp/lrb-qa-x", "/tmp/lrb-qa-x", posix).ok).toBe(false);
    expect(isSafeQaWorkPath("/tmp/lrb-qa-x/../../etc", "/tmp/lrb-qa-x", posix).ok).toBe(false);
    expect(isSafeQaWorkPath("work", "/tmp/lrb-qa-x", posix).ok).toBe(false);
    expect(isSafeQaWorkPath("/tmp/lrb-qa-x/work", "/etc/lrb-qa-x", posix).ok).toBe(false);
  });
});
