type ReleaseNotesPaths = {
  packageFilePath?: string;
  changelogFilePath?: string;
};

export function hasUsableReleaseNotes(value: unknown): boolean;
export function hasExpectedReleaseNotesInMetadata(
  metadata: string,
  expectedVersion: string,
  expectedNotes: string
): boolean;
export function extractChangelogSection(content: string, version: string): string;
export function prepareReleaseNotes(
  options?: ReleaseNotesPaths & { outputPath?: string }
): Promise<{ outputPath: string; version: string; notes: string }>;
export function validateSource(filePath?: string): Promise<void>;
export function validateArtifact(filePath?: string, options?: ReleaseNotesPaths): Promise<void>;
