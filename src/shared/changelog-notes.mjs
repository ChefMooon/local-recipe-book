function hasUsableReleaseNotes(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function hasMeaningfulChangelogNotes(value) {
  return value
    .split(/\r?\n/)
    .some((line) => line.trim() && !/^#{1,6}\s/.test(line.trim()));
}

function isValidIsoDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

export function findVersionSection(content, version) {
  const normalized = content.replace(/\r\n?/g, "\n");
  const headings = [...normalized.matchAll(/^## \[([^\]]+)\](?: - (.*))?\s*$/gm)];
  const versionHeadings = headings.filter((heading) => heading[1] === version);

  if (versionHeadings.length !== 1) {
    throw new Error(
      versionHeadings.length === 0
        ? `CHANGELOG.md has no entry for version ${version}.`
        : `CHANGELOG.md has duplicate entries for version ${version}.`
    );
  }

  const heading = versionHeadings[0];
  if (!heading[2] || !isValidIsoDate(heading[2].trim())) {
    throw new Error(`CHANGELOG.md entry for version ${version} must include a valid ISO date.`);
  }

  const lineEnd = normalized.indexOf("\n", heading.index);
  const start = lineEnd === -1 ? normalized.length : lineEnd + 1;
  const nextHeading = headings.find((candidate) => candidate.index > heading.index);
  const body = normalized.slice(start, nextHeading?.index ?? normalized.length);
  if (!hasUsableReleaseNotes(body) || !hasMeaningfulChangelogNotes(body)) {
    throw new Error(`CHANGELOG.md entry for version ${version} has no meaningful release notes.`);
  }

  return {
    date: heading[2].trim(),
    body,
    bodyStartLine: normalized.slice(0, heading.index).split("\n").length + 1,
  };
}

function getTextViolations(text, line) {
  const violations = [];
  if (text.includes("`")) violations.push({ line, message: "Inline code not allowed" });
  if (
    /\*\*|__/.test(text) ||
    /(^|[^\w*])\*[^*\s][^*]*\*($|[^\w*])/.test(text) ||
    /(^|[^\w])_[^_\s][^_]*_($|[^\w])/.test(text)
  ) {
    violations.push({ line, message: "Bold or italic not allowed" });
  }
  if (/\]\(|\[.*\]/.test(text)) violations.push({ line, message: "Links not allowed" });
  if (/https?:\/\/|www\./i.test(text)) violations.push({ line, message: "Bare URLs not allowed" });
  if (/<[A-Za-z!/]/.test(text)) violations.push({ line, message: "HTML not allowed" });
  return violations;
}

export function validateChangelogSubset(body, bodyStartLine) {
  const violations = [];
  const lines = body.replace(/\r\n?/g, "\n").split("\n");
  let totalBullets = 0;
  let activeHeading = null;

  const addViolation = (line, message) => violations.push({ line, message });

  lines.forEach((value, index) => {
    const lineNumber = bodyStartLine + index;
    if (!value.trim()) return;

    const headingMatch = value.match(/^### \S(.*)$/);
    if (headingMatch) {
      if (activeHeading && !activeHeading.hasBullets) {
        addViolation(activeHeading.line, `Heading "${activeHeading.text}" has no bullets`);
      }
      const text = value.slice(4);
      activeHeading = { line: lineNumber, text, hasBullets: false };
      violations.push(...getTextViolations(text, lineNumber));
      return;
    }

    const bulletMatch = value.match(/^- \S/);
    if (bulletMatch) {
      totalBullets += 1;
      if (activeHeading) activeHeading.hasBullets = true;
      violations.push(...getTextViolations(value.slice(2), lineNumber));
      return;
    }

    if (value.startsWith("#") && !value.startsWith("### ")) {
      addViolation(lineNumber, 'Heading level not allowed; use "### " only');
    } else if (/^\s+[-*+\d]/.test(value)) {
      addViolation(lineNumber, "Nested or indented list item not allowed");
    } else if (/^(?:\* |\+ |\d+[.)] )/.test(value)) {
      addViolation(lineNumber, 'Only "- " bullets are allowed');
    } else {
      addViolation(lineNumber, "Wrapped or free-text line not allowed; keep each bullet on one line");
    }
  });

  if (activeHeading && !activeHeading.hasBullets) {
    addViolation(activeHeading.line, `Heading "${activeHeading.text}" has no bullets`);
  }
  if (totalBullets === 0) {
    addViolation(bodyStartLine, "Entry contains no bullets");
  }

  return violations.sort((a, b) => a.line - b.line);
}

export function parseChangelogNotes(text) {
  const sections = [];
  let currentSection = null;
  const normalized = typeof text === "string" ? text.replace(/\r\n?/g, "\n") : "";

  const ensureSection = () => {
    if (!currentSection) {
      currentSection = { heading: null, items: [] };
      sections.push(currentSection);
    }
  };

  for (const line of normalized.split("\n")) {
    if (!line.trim()) continue;

    const heading = line.match(/^\s{0,3}#{1,6}\s+(.+)$/);
    if (heading) {
      currentSection = { heading: heading[1].trim(), items: [] };
      sections.push(currentSection);
      continue;
    }

    const bullet = line.match(/^\s*[-*+]\s+(.+)$/);
    ensureSection();
    currentSection.items.push((bullet ? bullet[1] : line).trim());
  }

  return { sections: sections.filter((section) => section.items.length > 0) };
}
