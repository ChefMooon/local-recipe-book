import { describe, expect, it } from "vitest";
import { buildWhatsNewPayload, decideWhatsNew, parseReleaseVersion } from "./release-notes";

describe("parseReleaseVersion", () => {
  it("parses numeric versions and ignores prerelease/build suffixes", () => {
    expect(parseReleaseVersion("1.4.0-rc.1")).toEqual([1, 4, 0]);
    expect(parseReleaseVersion("1.4.0+build.7")).toEqual([1, 4, 0]);
    expect(parseReleaseVersion("v1.4.0")).toBeNull();
  });
});

describe("decideWhatsNew", () => {
  it.each([
    ["no stored value", "1.3.2", null, "seed"],
    ["existing profile without a value", "1.3.2", undefined, "seed"],
    ["empty stored value", "1.3.2", "", "seed"],
    ["same version", "1.3.2", "1.3.2", "none"],
    ["newer version", "1.3.2", "1.3.1", "show"],
    ["skipped versions", "1.3.2", "1.2.0", "show"],
    ["downgrade", "1.2.9", "1.3.2", "none"],
    ["garbage stored value", "1.3.2", "banana", "seed"],
    ["prefixed stored value", "1.3.2", "v1.3", "seed"],
    ["unparsable running version", "garbage", null, "none"],
    ["newer prerelease", "1.4.0-rc.1", "1.3.2", "show"],
  ] as const)("returns %s decision", (_name, running, stored, expected) => {
    expect(decideWhatsNew({ running, stored })).toBe(expected);
  });

  it("compares numeric version components rather than strings", () => {
    expect(decideWhatsNew({ running: "1.10.0", stored: "1.9.0" })).toBe("show");
  });
});

describe("buildWhatsNewPayload", () => {
  const goodChangelog = [
    "# Changelog",
    "",
    "## [1.3.2] - 2026-11-09",
    "### Added",
    "",
    "- Release notes item.",
  ].join("\n");

  it("returns the dated structured entry", () => {
    expect(buildWhatsNewPayload(goodChangelog, "1.3.2")).toEqual({
      version: "1.3.2",
      releaseDate: "2026-11-09",
      sections: [{ heading: "Added", blocks: [{ type: "list", items: [{ inline: [{ type: "text", value: "Release notes item." }], children: [] }] }] }],
    });
  });

  it.each([
    ["missing section", "# Changelog"],
    ["duplicate section", `${goodChangelog}\n## [1.3.2] - 2026-11-09\n- Duplicate.`],
    ["bad date", goodChangelog.replace("2026-11-09", "2026-02-30")],
    ["heading only", "# Changelog\n\n## [1.3.2] - 2026-11-09\n### Added"],
  ])("returns null for %s", (_name, changelog) => {
    expect(buildWhatsNewPayload(changelog, "1.3.2")).toBeNull();
  });

  it("returns structured rich release notes", () => {
    const result = buildWhatsNewPayload(
      "## [1.3.2] - 2026-11-09\n### Added\n\n- **Better** recipes.\n  - Faster search.\n",
      "1.3.2"
    );

    expect(result?.sections).toHaveLength(1);
    expect(result?.sections[0].heading).toBe("Added");
    expect(result?.sections[0].blocks[0].type).toBe("list");
  });

  it("uses bounded raw text when release notes are invalid", () => {
    const changelog = "## [1.3.2] - 2026-11-09\n- A <b>malformed</b> change.";
    expect(buildWhatsNewPayload(changelog, "1.3.2")).toEqual({
      version: "1.3.2",
      releaseDate: "2026-11-09",
      sections: [],
      fallbackText: "- A <b>malformed</b> change.",
    });

    const long = `## [1.3.2] - 2026-11-09\n- ${"x".repeat(9000)}`;
    expect(buildWhatsNewPayload(long, "1.3.2")?.fallbackText).toHaveLength(8000);
  });
});
