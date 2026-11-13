import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import type { Plugin } from "vite";

async function listFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map((entry) => {
      const path = join(directory, entry.name);
      return entry.isDirectory() ? listFiles(path) : [path];
    })
  );
  return nested.flat();
}

export function isCacheablePrecachePath(path: string): boolean {
  const name = path.split(sep).join("/").replace(/^\.\//, "");
  if (name.endsWith(".map") || name === "sw.js" || name === "runtime-config.json") return false;
  return (
    name === "index.html" ||
    name === "manifest.webmanifest" ||
    name === "favicon.ico" ||
    name.startsWith("assets/") ||
    name.startsWith("icons/")
  );
}

export function createPrecacheManifest(
  files: Array<{ url: string; content: Uint8Array }>
): { buildId: string; urls: string[] } {
  const sorted = [...files].sort((left, right) => left.url.localeCompare(right.url));
  const hash = createHash("sha256");
  for (const file of sorted) {
    hash.update(file.url);
    hash.update("\0");
    hash.update(file.content);
    hash.update("\0");
  }
  return { buildId: hash.digest("hex").slice(0, 12), urls: sorted.map(({ url }) => url) };
}

export function swPrecache(): Plugin {
  return {
    name: "lrb-sw-precache",
    apply: "build",
    async closeBundle() {
      const outputDir = resolve("out/web");
      const paths = (await listFiles(outputDir)).filter((path) => isCacheablePrecachePath(relative(outputDir, path)));
      const files = await Promise.all(
        paths.map(async (path) => ({
          url: `/${relative(outputDir, path).split(sep).join("/")}`,
          content: await readFile(path),
        }))
      );
      const manifest = createPrecacheManifest(files);
      const workerPath = join(outputDir, "sw.js");
      const worker = await readFile(workerPath, "utf8");
      await writeFile(workerPath, `self.__LRB_PRECACHE__=${JSON.stringify(manifest)};\n${worker}`);
    },
  };
}
