import type { Violation } from "./release-notes-markdown.mjs";

export { findVersionSection } from "./release-notes-markdown.mjs";

export type ChangelogViolation = Violation;

export function validateChangelogSubset(body: string, bodyStartLine: number): Violation[];
