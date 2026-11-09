import type { ChangelogNotes } from "../src/shared/changelog-notes.mjs";

export type BundledChangelogResult =
  | { ok: true; sections: ChangelogNotes["sections"] }
  | { ok: false; reason: string };

export function findBundledChangelogEntry(
  bundleText: string,
  version: string
): BundledChangelogResult;
