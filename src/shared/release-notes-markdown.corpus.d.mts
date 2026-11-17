export interface CorpusViolation {
  line: number;
  contains: string;
}

export interface CorpusCase {
  id: string;
  input?: string;
  inputParts?: (string | { repeat: string; times: number })[];
  valid: boolean;
  plain?: string;
  notes?: unknown;
  violations?: CorpusViolation[];
}

export function expandCaseInput(c: CorpusCase): string;
export function runCase(c: CorpusCase): string[];
