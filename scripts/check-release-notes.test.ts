import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  extractChangelogSection,
  hasExpectedReleaseNotesInMetadata,
  hasUsableReleaseNotes,
  prepareReleaseNotes,
  validateArtifact,
} from "./check-release-notes.mjs";

describe("release note validation", () => {
  it("accepts non-empty source notes", () => {
    expect(hasUsableReleaseNotes("\nBug fixes\n")).toBe(true);
    expect(hasUsableReleaseNotes("   ")).toBe(false);
  });

  it("extracts only the matching changelog version", () => {
    const changelog = [
      "# Changelog",
      "",
      "## [1.3.0] - 2026-09-16",
      "",
      "### Added",
      "",
      "- Pantry improvements.",
      "",
      "## [1.2.7] - 2026-09-08",
      "",
      "- Older changes.",
      "",
    ].join("\n");

    expect(extractChangelogSection(changelog, "1.3.0")).toBe(
      "### Added\n\n- Pantry improvements.\n"
    );
  });

  it("rejects missing, duplicate, malformed, and empty changelog entries", () => {
    const valid = "## [1.3.0] - 2026-09-16\n\n- A change.\n";
    expect(() => extractChangelogSection(valid, "1.2.0")).toThrow("no entry");
    expect(() => extractChangelogSection(`${valid}\n${valid}`, "1.3.0")).toThrow("duplicate");
    expect(() => extractChangelogSection("## [1.3.0]\n\n- A change.\n", "1.3.0")).toThrow(
      "valid ISO date"
    );
    expect(() => extractChangelogSection("## [1.3.0] - 2026-09-16\n\n### Added\n", "1.3.0")).toThrow(
      "meaningful"
    );
  });

  it("normalizes CRLF changelog input", () => {
    expect(extractChangelogSection("## [1.3.0] - 2026-09-16\r\n\r\n- Fixed.\r\n", "1.3.0")).toBe(
      "- Fixed.\n"
    );
  });

  it("accepts matching inline and block release notes in latest.yml", () => {
    expect(
      hasExpectedReleaseNotesInMetadata(
        'version: 1.4.0\nreleaseNotes: "Bug fixes"\n',
        "1.4.0",
        "Bug fixes\n"
      )
    ).toBe(true);
    expect(
      hasExpectedReleaseNotesInMetadata(
        "version: 1.4.0\nreleaseNotes: |-\n  ### Fixed\n\n  - Bug fixes.\n",
        "1.4.0",
        "### Fixed\n\n- Bug fixes.\n"
      )
    ).toBe(true);
  });

  it("rejects wrong versions, stale notes, and missing release notes in latest.yml", () => {
    const expectedNotes = "### Fixed\n\n- Current fix.\n";
    expect(
      hasExpectedReleaseNotesInMetadata(
        "version: 1.3.0\nreleaseNotes: |-\n  ### Fixed\n\n  - Current fix.\n",
        "1.4.0",
        expectedNotes
      )
    ).toBe(false);
    expect(
      hasExpectedReleaseNotesInMetadata(
        "version: 1.4.0\nreleaseNotes: |-\n  ### Fixed\n\n  - Old fix.\n",
        "1.4.0",
        expectedNotes
      )
    ).toBe(false);
    expect(hasExpectedReleaseNotesInMetadata("version: 1.4.0\n", "1.4.0", expectedNotes)).toBe(
      false
    );
    expect(
      hasExpectedReleaseNotesInMetadata(
        "version: 1.4.0\nreleaseNotes: |\n",
        "1.4.0",
        expectedNotes
      )
    ).toBe(false);
    expect(hasExpectedReleaseNotesInMetadata("not: [valid", "1.4.0", expectedNotes)).toBe(false);
  });

  it("validates latest.yml against the package version and changelog entry", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "release-notes-test-"));
    const packageFilePath = path.join(directory, "package.json");
    const changelogFilePath = path.join(directory, "CHANGELOG.md");
    const artifactPath = path.join(directory, "latest.yml");

    try {
      await Promise.all([
        writeFile(packageFilePath, JSON.stringify({ version: "1.4.0" })),
        writeFile(
          changelogFilePath,
          "## [1.4.0] - 2026-09-23\n\n### Added\n\n- A new feature.\n\n## [1.3.9] - 2026-09-22\n\n- An older change.\n"
        ),
        writeFile(
          artifactPath,
          "version: 1.4.0\nreleaseNotes: |\n  ### Added\n\n  - A new feature.\n"
        ),
      ]);

      await expect(
        validateArtifact(artifactPath, { packageFilePath, changelogFilePath })
      ).resolves.toBeUndefined();

      await writeFile(
        artifactPath,
        "version: 1.3.9\nreleaseNotes: |\n  - An older change.\n"
      );
      await expect(
        validateArtifact(artifactPath, { packageFilePath, changelogFilePath })
      ).rejects.toThrow("does not match version 1.4.0");
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("rejects malformed entries from release preparation with file-relative line numbers", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "release-notes-malformed-test-"));
    const packageFilePath = path.join(directory, "package.json");
    const changelogFilePath = path.join(directory, "CHANGELOG.md");

    try {
      await Promise.all([
        writeFile(packageFilePath, JSON.stringify({ version: "1.4.0" })),
        writeFile(
          changelogFilePath,
          "## [1.3.9] - 2026-09-22\n\n- Older change.\n\n## [1.4.0] - 2026-09-23\n\n### Added\n\n- A **malformed** feature.\n"
        ),
      ]);

      await expect(
        prepareReleaseNotes({
          outputPath: path.join(directory, "release-notes.md"),
          packageFilePath,
          changelogFilePath,
        })
      ).rejects.toThrow(
        "CHANGELOG.md entry for version 1.4.0 violates the release notes format:\nCHANGELOG.md:9: Bold or italic not allowed"
      );
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});