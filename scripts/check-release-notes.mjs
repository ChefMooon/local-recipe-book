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
const sourcePath = path.join(projectRoot, "release-notes-windows.md");
const artifactPath = path.join(projectRoot, "dist", "latest.yml");

export function hasUsableReleaseNotes(value) {
  return typeof value === "string" && value.trim().length > 0;
}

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

export function extractChangelogSection(content, version) {
  const { body } = findVersionSection(content, version);
  if (!body.trim()) throw new Error("CHANGELOG.md entry is empty.");
  return `${body.trim()}\n`;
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

export async function prepareReleaseNotes({ outputPath = sourcePath, ...paths } = {}) {
  const { version, notes } = await getExpectedReleaseNotes(paths);
  await fs.writeFile(outputPath, notes, "utf8");
  return { outputPath, version, notes };
}

export async function validateSource(filePath = sourcePath) {
  let notes;
  try {
    notes = await fs.readFile(filePath, "utf8");
  } catch (error) {
    throw new Error(`Required release notes file is missing: ${filePath}`, { cause: error });
  }
  if (!hasUsableReleaseNotes(notes)) {
    throw new Error(`Required release notes file is empty: ${filePath}`);
  }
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
    if (mode === "--prepare") {
      const result = await prepareReleaseNotes();
      console.log(`Generated release notes for ${result.version}: ${result.outputPath}`);
    } else if (mode === "--artifact") {
      await validateArtifact();
      console.log(`Validated updater metadata: ${artifactPath}`);
    } else if (mode === "--check") {
      const { version } = await getExpectedReleaseNotes();
      console.log(`CHANGELOG.md entry for ${version} passes the release notes format.`);
    } else {
      throw new Error("Usage: node scripts/check-release-notes.mjs --prepare|--artifact|--check");
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
