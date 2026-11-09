export type ChangelogNotes = {
  sections: Array<{ heading: string | null; items: string[] }>;
};

export type ChangelogViolation = {
  line: number;
  message: string;
};

export function findVersionSection(
  content: string,
  version: string
): { date: string; body: string; bodyStartLine: number };

export function validateChangelogSubset(
  body: string,
  bodyStartLine: number
): ChangelogViolation[];

export function parseChangelogNotes(text: string): ChangelogNotes;
