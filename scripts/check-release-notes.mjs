import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";
import yaml from "js-yaml";
import {
  findVersionSection,
  formatViolations,
  parseReleaseNotes,
} from "../src/shared/release-notes-markdown.mjs";

const projectRoot = process.cwd();
const packagePath = path.join(projectRoot, "package.json");
const changelogPath = path.join(projectRoot, "CHANGELOG.md");
const artifactPath = path.join(projectRoot, "dist", "latest.yml");

function normalizeReleaseNotes(value) {
  return value.replace(/\r\n?/g, "\n").replace(/\n$/, "");
}

export function hasExpectedReleaseNotesInMetadata(metadata, expectedVersion, expectedNotes) {
  let parsed;
  try {
    parsed = yaml.load(metadata);
  } catch {
    return false;
  }

  return (
    parsed !== null &&
    typeof parsed === "object" &&
    !Array.isArray(parsed) &&
    parsed.version === expectedVersion &&
    typeof parsed.releaseNotes === "string" &&
    normalizeReleaseNotes(parsed.releaseNotes) === normalizeReleaseNotes(expectedNotes)
  );
}

async function getExpectedReleaseNotes({
  packageFilePath = packagePath,
  changelogFilePath = changelogPath,
} = {}) {
  const packageJson = JSON.parse(await fs.readFile(packageFilePath, "utf8"));
  const version = typeof packageJson.version === "string" ? packageJson.version.trim() : "";
  if (!version) throw new Error("package.json does not contain a release version.");

  const changelog = await fs.readFile(changelogFilePath, "utf8");
  const section = findVersionSection(changelog, version);
  const violations = parseReleaseNotes(section.body, { lineOffset: section.bodyStartLine - 1 }).violations;
  if (violations.length > 0) {
    throw new Error(
      `CHANGELOG.md entry for version ${version} violates the release notes format:\n${formatViolations(
        violations
      ).join("\n")}`
    );
  }
  const notes = `${section.body.trim()}\n`;
  return { version, notes };
}

export async function validateArtifact(
  filePath = artifactPath,
  { packageFilePath = packagePath, changelogFilePath = changelogPath } = {}
) {
  let metadata;
  try {
    metadata = await fs.readFile(filePath, "utf8");
  } catch (error) {
    throw new Error(`Updater metadata file is missing: ${filePath}`, { cause: error });
  }
  const { version, notes } = await getExpectedReleaseNotes({ packageFilePath, changelogFilePath });
  if (!hasExpectedReleaseNotesInMetadata(metadata, version, notes)) {
    throw new Error(
      `Updater metadata does not match version ${version} and its CHANGELOG.md release notes: ${filePath}`
    );
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const mode = process.argv[2];
  try {
    if (mode === "--artifact") {
      await validateArtifact();
      console.log(`Validated updater metadata: ${artifactPath}`);
    } else {
      throw new Error("Usage: node scripts/check-release-notes.mjs --artifact");
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
