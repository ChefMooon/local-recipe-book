type ReleaseNotesPaths = {
  packageFilePath?: string;
  changelogFilePath?: string;
};

export function hasExpectedReleaseNotesInMetadata(
  metadata: string,
  expectedVersion: string,
  expectedNotes: string
): boolean;
export function validateArtifact(filePath?: string, options?: ReleaseNotesPaths): Promise<void>;
