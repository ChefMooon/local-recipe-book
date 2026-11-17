import { findVersionSection, validateReleaseNotes } from "./release-notes-markdown.mjs";

export { findVersionSection };

export function validateChangelogSubset(body, bodyStartLine) {
  return validateReleaseNotes(body, { lineOffset: bodyStartLine - 1 });
}
