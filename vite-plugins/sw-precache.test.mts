import { describe, expect, it } from "vitest";

import { createPrecacheManifest, isCacheablePrecachePath } from "./sw-precache.mts";

describe("service worker precache manifest", () => {
  it("includes only approved browser app shell outputs", () => {
    for (const path of ["index.html", "assets/app-abc.js", "assets/nested/style.css", "manifest.webmanifest", "favicon.ico", "icons/icon-192.png"]) {
      expect(isCacheablePrecachePath(path), path).toBe(true);
    }
    for (const path of ["sw.js", "runtime-config.json", "assets/app.js.map", "robots.txt", "worker.js", "runtime/worker.js", "images/photo.png"]) {
      expect(isCacheablePrecachePath(path), path).toBe(false);
    }
  });

  it("sorts URLs and hashes their contents deterministically", () => {
    const first = createPrecacheManifest([
      { url: "/b.js", content: Buffer.from("b") },
      { url: "/index.html", content: Buffer.from("html") },
      { url: "/a.js", content: Buffer.from("a") },
    ]);
    const second = createPrecacheManifest([
      { url: "/a.js", content: Buffer.from("a") },
      { url: "/b.js", content: Buffer.from("b") },
      { url: "/index.html", content: Buffer.from("html") },
    ]);

    expect(first).toEqual(second);
    expect(first.urls).toEqual(["/a.js", "/b.js", "/index.html"]);
    expect(first.buildId).toMatch(/^[a-f0-9]{12}$/);
  });

  it("changes the build ID when any cached content changes", () => {
    const original = createPrecacheManifest([{ url: "/manifest.webmanifest", content: Buffer.from("one") }]);
    const updated = createPrecacheManifest([{ url: "/manifest.webmanifest", content: Buffer.from("two") }]);

    expect(updated.buildId).not.toBe(original.buildId);
  });
});
