import type { WhatsNewPayload } from "../../shared/ipc";
import {
  findVersionSection,
  parseReleaseNotes,
} from "../../shared/release-notes-markdown.mjs";

export function parseReleaseVersion(value: unknown): [number, number, number] | null {
  if (typeof value !== "string") return null;

  const match = value.match(/^(\d+)\.(\d+)\.(\d+)(?:[-+].+)?$/);
  if (!match) return null;

  const version = [Number(match[1]), Number(match[2]), Number(match[3])] as const;
  if (version.some((part) => !Number.isSafeInteger(part))) return null;
  return [version[0], version[1], version[2]];
}

export function decideWhatsNew(input: {
  running: unknown;
  stored: unknown;
}): "seed" | "show" | "none" {
  const running = parseReleaseVersion(input.running);
  if (!running) return "none";

  const stored =
    input.stored === null || input.stored === undefined || input.stored === ""
      ? null
      : parseReleaseVersion(input.stored);
  if (!stored) return "seed";

  for (let index = 0; index < running.length; index += 1) {
    if (running[index] > stored[index]) return "show";
    if (running[index] < stored[index]) return "none";
  }
  return "none";
}

export function buildWhatsNewPayload(
  changelog: string,
  version: string
): WhatsNewPayload | null {
  try {
    const section = findVersionSection(changelog, version);
    const hasContent = section.body
      .split(/\r\n|\r|\n/)
      .some((line) => line.trim() !== "" && !/^#{1,6}\s/.test(line.trim()));
    if (!hasContent) return null;

    const parsed = parseReleaseNotes(section.body, {
      lineOffset: section.bodyStartLine - 1,
    });
    if (!parsed.valid) {
      return {
        version,
        releaseDate: section.date,
        sections: [],
        fallbackText: section.body.trim().slice(0, 8000),
      };
    }

    return {
      version,
      releaseDate: section.date,
      sections: parsed.notes.sections,
    };
  } catch {
    return null;
  }
}
