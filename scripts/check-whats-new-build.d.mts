import type { ReleaseNotesSection } from "../src/shared/release-notes-markdown.mjs";

export type BundledChangelogResult =
  | { ok: true; sections: ReleaseNotesSection[] }
  | { ok: false; reason: string };

export function findBundledChangelogEntry(
  bundleText: string,
  version: string
): BundledChangelogResult;
