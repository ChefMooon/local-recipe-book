import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import {
  findVersionSection,
  parseChangelogNotes,
  validateChangelogSubset,
} from "../src/shared/changelog-notes.mjs";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function collectFiles(directory, extension) {
  if (!existsSync(directory)) return [];

  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectFiles(path, extension));
    } else if (entry.isFile() && path.endsWith(extension)) {
      files.push(path);
    }
  }
  return files;
}

export function findBundledChangelogEntry(bundleText, version) {
  const targetHeading = `## [${version}] - `;
  const literals = bundleText.matchAll(
    /\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g
  );
  let lastFailure = null;

  for (const literal of literals) {
    const source = literal[0];
    if (source.startsWith("//") || source.startsWith("/*")) continue;
    const quote = source[0];
    const content = source.slice(1, -1);
    if (!source.includes(targetHeading)) continue;

    let changelog;
    try {
      if (quote === '"') {
        changelog = JSON.parse(source);
      } else {
        let jsonContent = "";
        for (let index = 0; index < content.length; index += 1) {
          const character = content[index];
          if (character === "\\" && index + 1 < content.length) {
            const nextCharacter = content[index + 1];
            jsonContent += nextCharacter === "'" ? "'" : `\\${nextCharacter}`;
            index += 1;
          } else {
            jsonContent += character === '"' ? '\\"' : character;
          }
        }
        changelog = JSON.parse(`"${jsonContent}"`);
      }
    } catch {
      lastFailure = { ok: false, reason: "bundled CHANGELOG string literal could not be decoded" };
      continue;
    }

    try {
      const section = findVersionSection(changelog, version);
      const violations = validateChangelogSubset(section.body, section.bodyStartLine);
      if (violations.length > 0) {
        lastFailure = {
          ok: false,
          reason: violations
            .map((violation) => `CHANGELOG.md:${violation.line}: ${violation.message}`)
            .join("\n"),
        };
        continue;
      }

      const notes = parseChangelogNotes(section.body);
      if (notes.sections.length === 0 || !notes.sections.some((section) => section.items.length > 0)) {
        lastFailure = { ok: false, reason: "bundled CHANGELOG entry contains no parsed items" };
        continue;
      }
      return { ok: true, sections: notes.sections };
    } catch (error) {
      lastFailure = {
        ok: false,
        reason: error instanceof Error ? error.message : String(error),
      };
      continue;
    }
  }

  return lastFailure ?? { ok: false, reason: `bundled CHANGELOG entry for ${version} was not found` };
}

function getVersion(root) {
  const version = readJson(join(root, "package.json")).version;
  if (typeof version !== "string" || !version.trim()) {
    throw new Error("package.json does not contain a release version");
  }
  return version.trim();
}

function checkBundles(bundles, version) {
  const results = bundles.map((bundle) => findBundledChangelogEntry(bundle, version));
  const success = results.find((result) => result.ok);
  if (success) return;

  const reason = results.find((result) => result.reason)?.reason ?? "no main bundle was checked";
  throw new Error(reason);
}

function assertBuild(root, version) {
  const bundles = collectFiles(join(root, "out", "main"), ".js").map((path) =>
    readFileSync(path, "utf8")
  );
  if (bundles.length === 0) {
    throw new Error("No electron-vite main-process output was found under out/main");
  }
  checkBundles(bundles, version);
}

function findPackagedArchive(root) {
  const explicitPath = process.env.DATA_MANAGEMENT_PACKAGE_PATH;
  if (explicitPath) return resolve(root, explicitPath);

  const candidates = collectFiles(join(root, "dist"), ".asar").filter((path) =>
    path.endsWith("app.asar")
  );
  return candidates.sort()[0] ?? null;
}

async function assertPackage(root, version) {
  const { extractFile, listPackage } = await import("@electron/asar");
  const archivePath = findPackagedArchive(root);
  if (!archivePath || !existsSync(archivePath)) {
    throw new Error(
      "No packaged app.asar was found; run npm run build:unpack or npm run build:win first"
    );
  }

  const entries = listPackage(archivePath);
  const mainEntries = entries
    .map((entry) => entry.replace(/^[\\/]+/, ""))
    .filter((entry) => {
      const normalized = entry.replace(/\\/g, "/").replace(/^\/+/, "");
      return normalized.startsWith("out/main/") && normalized.endsWith(".js");
    });
  if (mainEntries.length === 0) {
    throw new Error(`Packaged app is missing out/main JavaScript bundles: ${archivePath}`);
  }

  const bundles = mainEntries.map((entry) => extractFile(archivePath, entry).toString("utf8"));
  checkBundles(bundles, version);
}

async function run() {
  const mode = process.argv[2];
  if (mode !== "--build" && mode !== "--package") {
    throw new Error("Usage: node scripts/check-whats-new-build.mjs --build|--package");
  }

  const version = getVersion(repoRoot);
  if (mode === "--build") {
    assertBuild(repoRoot, version);
  } else {
    await assertPackage(repoRoot, version);
  }
  console.log(`What's-new ${mode.slice(2)} check passed for ${version}.`);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  run().catch((error) => {
    console.error(
      `What's-new build check failed: ${error instanceof Error ? error.message : String(error)}`
    );
    process.exitCode = 1;
  });
}
