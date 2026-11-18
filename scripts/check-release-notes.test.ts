import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const yaml = createRequire(import.meta.url)("js-yaml") as { dump(value: unknown): string };

import {
  hasExpectedReleaseNotesInMetadata,
  validateArtifact,
} from "./check-release-notes.mjs";

describe("release note validation", () => {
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
          "## [1.4.0] - 2026-09-23\n\n### Added\n\n- **Pantry** updates with `quick add`.\n  - Supports [imports](https://example.com/import).\n\n## [1.3.9] - 2026-09-22\n\n- An older change.\n"
        ),
        writeFile(
          artifactPath,
          yaml.dump({
            version: "1.4.0",
            releaseNotes:
              "### Added\n\n- **Pantry** updates with `quick add`.\n  - Supports [imports](https://example.com/import).\n",
          })
        ),
      ]);

      await expect(
        validateArtifact(artifactPath, { packageFilePath, changelogFilePath })
      ).resolves.toBeUndefined();

      await writeFile(
        artifactPath,
        "version: 1.4.0\nreleaseNotes: |\n  ### Added\n\n  - **Pantry** updates with `quick add`.\n    - Supports [imports](https://example.com/import).\n"
      );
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

  it("rejects malformed changelog entries with file-relative line numbers", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "release-notes-malformed-test-"));
    const packageFilePath = path.join(directory, "package.json");
    const changelogFilePath = path.join(directory, "CHANGELOG.md");
    const artifactPath = path.join(directory, "latest.yml");

    try {
      await Promise.all([
        writeFile(packageFilePath, JSON.stringify({ version: "1.4.0" })),
        writeFile(
          changelogFilePath,
          "## [1.3.9] - 2026-09-22\n\n- Older change.\n\n## [1.4.0] - 2026-09-23\n\n### Added\n\n- A <b>malformed</b> feature.\n"
        ),
        writeFile(artifactPath, "version: 1.4.0\nreleaseNotes: \"placeholder\"\n"),
      ]);

      await expect(
        validateArtifact(artifactPath, { packageFilePath, changelogFilePath })
      ).rejects.toThrow(
        "CHANGELOG.md entry for version 1.4.0 violates the release notes format:\nCHANGELOG.md:9: raw HTML is not supported"
      );
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

});
