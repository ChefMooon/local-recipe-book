import { parseChangelogNotes } from "@shared/changelog-notes.mjs";
import type { ChangelogNotes } from "@shared/changelog-notes.mjs";

function cleanReleaseNotes(value: string): string {
  return value
    .replace(/<\/?(?:p|div|ul|ol|li|h[1-6]|br)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
}

function hasHeadings(value: string): boolean {
  return /^\s{0,3}#{1,6}\s+\S/m.test(value);
}

export function releaseNotesToDocument(value: unknown): ChangelogNotes | null {
  if (typeof value === "string") {
    const notes = parseChangelogNotes(cleanReleaseNotes(value));
    return notes.sections.length > 0 ? notes : null;
  }

  if (!Array.isArray(value)) return null;

  const sections: ChangelogNotes["sections"] = [];
  for (const entry of value) {
    const note =
      typeof entry === "string"
        ? entry
        : typeof entry === "object" &&
            entry !== null &&
            "note" in entry &&
            typeof entry.note === "string"
          ? entry.note
          : null;
    if (note === null) continue;

    const cleanedNote = cleanReleaseNotes(note);
    const version =
      typeof entry === "object" &&
      entry !== null &&
      "version" in entry &&
      typeof entry.version === "string"
        ? entry.version.trim()
        : "";
    const documentText =
      version && !hasHeadings(cleanedNote)
        ? `### ${version}\n${cleanedNote}`
        : cleanedNote;
    sections.push(...parseChangelogNotes(documentText).sections);
  }

  return sections.length > 0 ? { sections } : null;
}
