import { parseReleaseNotes } from "@shared/release-notes-markdown.mjs";
import type { ReleaseNotes } from "@shared/release-notes-markdown.mjs";

export const MAX_FALLBACK_LENGTH = 8000;
const HTML_TAG = /<\/?[a-z][a-z0-9]*(\s[^>]*)?>/i;

export type ReleaseNotesDocument = {
  notes: ReleaseNotes | null;
  fallbackText: string | null;
};

function parseText(value: string): ReleaseNotesDocument {
  const normalized = value.trim();
  if (!normalized) return { notes: null, fallbackText: null };
  const parsed = parseReleaseNotes(normalized);
  if (parsed.valid) return { notes: parsed.notes, fallbackText: null };
  return { notes: null, fallbackText: normalized.slice(0, MAX_FALLBACK_LENGTH) };
}

function inlineText(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
  if (node.nodeType !== Node.ELEMENT_NODE) return "";
  const element = node as Element;
  const tag = element.tagName.toLowerCase();
  if (["script", "style", "img"].includes(tag)) return "";
  const contents = Array.from(element.childNodes, inlineText).join("");
  if (tag === "strong" || tag === "b") return `**${contents}**`;
  if (tag === "em" || tag === "i") return `*${contents}*`;
  if (tag === "code") return `\`${contents}\``;
  if (tag === "br") return " ";
  if (tag === "a") {
    const href = element.getAttribute("href") ?? "";
    return /^https:\/\//i.test(href) ? `[${contents}](${href})` : contents;
  }
  return contents;
}

function listMarkdown(list: Element, depth = 0): string {
  const lines: string[] = [];
  for (const child of Array.from(list.children)) {
    if (child.tagName.toLowerCase() !== "li") continue;
    const pieces: string[] = [];
    for (const node of Array.from(child.childNodes)) {
      if (node.nodeType === Node.ELEMENT_NODE && ["ul", "ol"].includes((node as Element).tagName.toLowerCase())) continue;
      pieces.push(inlineText(node));
    }
    lines.push(`${"  ".repeat(depth)}- ${pieces.join("").trim()}`);
    for (const nested of Array.from(child.children)) {
      if (["ul", "ol"].includes(nested.tagName.toLowerCase())) lines.push(listMarkdown(nested, depth + 1));
    }
  }
  return lines.join("\n");
}

function stripHtmlTags(value: string): string {
  return value.replace(/<[^>]*>/g, "").trim().slice(0, MAX_FALLBACK_LENGTH);
}

function htmlToMarkdown(value: string): string | null {
  if (typeof DOMParser === "undefined") return null;
  const document = new DOMParser().parseFromString(value, "text/html");
  const blocks: string[] = [];
  const visit = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent?.trim();
      if (text) blocks.push(text);
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const element = node as Element;
    const tag = element.tagName.toLowerCase();
    if (["script", "style", "img"].includes(tag)) return;
    if (/^h[1-6]$/.test(tag)) {
      const heading = inlineText(element).trim();
      if (heading) blocks.push(`### ${heading}`);
      return;
    }
    if (tag === "ul" || tag === "ol") {
      const list = listMarkdown(element);
      if (list) blocks.push(list);
      return;
    }
    if (tag === "p" || tag === "div") {
      const text = Array.from(element.childNodes, (child) => {
        if (child.nodeType === Node.ELEMENT_NODE && ["ul", "ol"].includes((child as Element).tagName.toLowerCase())) return "";
        return inlineText(child);
      }).join("").trim();
      if (text) blocks.push(text);
      for (const child of Array.from(element.children)) {
        if (["ul", "ol"].includes(child.tagName.toLowerCase())) visit(child);
      }
      return;
    }
    for (const child of Array.from(element.childNodes)) visit(child);
  };
  for (const child of Array.from(document.body.childNodes)) visit(child);
  return blocks.join("\n\n");
}

export function releaseNotesToDocument(value: unknown): ReleaseNotesDocument {
  try {
    if (typeof value === "string") {
      if (!HTML_TAG.test(value)) return parseText(value);
      const markdown = htmlToMarkdown(value);
      return markdown === null
        ? { notes: null, fallbackText: stripHtmlTags(value) || null }
        : parseText(markdown);
    }
    if (!Array.isArray(value)) return { notes: null, fallbackText: null };

    const sections: ReleaseNotes["sections"] = [];
    const fallback: string[] = [];
    let invalid = false;
    for (const entry of value) {
      let note: unknown;
      let version = "";
      if (typeof entry === "string") note = entry;
      else if (entry && typeof entry === "object" && "note" in entry) {
        note = entry.note;
        if ("version" in entry && typeof entry.version === "string") version = entry.version.trim();
      }
      if (typeof note !== "string" || !note.trim()) continue;
      const html = HTML_TAG.test(note);
      const markdown = html ? htmlToMarkdown(note) : note;
      const text = markdown === null
        ? (version ? `### ${version}\n${stripHtmlTags(note)}` : stripHtmlTags(note))
        : version && !/^\s{0,3}###\s+\S/m.test(markdown)
          ? `### ${version}\n${markdown}`
          : markdown;
      if (html && markdown === null) {
        invalid = true;
        fallback.push(text);
        continue;
      }
      const parsed = parseReleaseNotes(text.trim());
      if (!parsed.valid) {
        invalid = true;
        fallback.push(text.trim());
      } else {
        sections.push(...parsed.notes.sections);
        fallback.push(text.trim());
      }
    }
    if (invalid) return { notes: null, fallbackText: fallback.join("\n\n").slice(0, MAX_FALLBACK_LENGTH) || null };
    return { notes: sections.length ? { sections } : null, fallbackText: null };
  } catch {
    return { notes: null, fallbackText: null };
  }
}
