---
name: release-notes-markdown
status: draft - decisions approved 2026-11-17, not implemented
app: Local Recipe Book
stack: Electron (React, Vitest, `@shared` and `@/` path aliases)
depends-on: canonical release-notes-md-v1 files (see below)
---

# Local Recipe Book: safe markdown release notes

**This is a plan only. Nothing here has been implemented.** Implement it before the next release. Work on the repo's current branch (`feat/dev`); do not create a new branch; leave changes uncommitted for review.

Cross-project context: `C:\Users\justi\Documents\Git\squad\captain-holt\docs\plans\release-update-normalization\release-update-normalization-plan.md`, section 16 (the spec, order of work and test corpus). All four apps use the same format, `release-notes-md-v1`, so release notes look and behave the same everywhere.

## Goal

Show release notes in Local Recipe Book with safe, consistent formatting: headings, paragraphs, bullets (one nested level), `code`, **bold**, *italic* and `https` links, rendered from a parsed tree. Never render raw HTML.

## Format summary (full spec in the main plan, section 16)

- Blocks: `### Heading`, one-line paragraph, `- bullet`, one nested `  - bullet` level.
- Inline: code, bold, italic, `[text](https://...)`.
- Forbidden: raw HTML, images, tables, numbered lists, blockquotes, fences, other heading levels, bare URLs, non-https links, wrapped lines, deeper nesting.
- Limits: 500 characters per line, 2048 per URL, 8000 per entry, 60 bullets.
- Render from the tree with React elements only; links `https` only through the app's existing safe external-open IPC (find it in `src/main/ipc/index.ts` before writing the link handler); invalid input falls back to a plain-text `pre-wrap` block.

## Canonical files this plan copies (created by main plan Phase 1)

Copy unchanged; the audit compares hashes.

- `release-notes-markdown.mjs` and `release-notes-markdown.d.mts` (parser and validator)
- `fixtures/release-notes-md-v1/*` (corpus of `input.md` and `expected.json`)

Proposed locations here: `src/shared/release-notes-markdown.mjs`, `src/shared/release-notes-markdown.d.mts`, `src/shared/__fixtures__/release-notes-md-v1/`

If implementing before the canonical files exist, stop and finish main plan Phase 1 first.

## Current state (read from source, 2026-11-17)

- `src/shared/changelog-notes.mjs` (with `.d.mts` and tests) finds the version section, validates the strict subset and provides `parseChangelogNotes` (sections of plain items).
- `src/main/updates/whats-new.ts` imports the bundled `CHANGELOG.md?raw` and builds the payload with `buildWhatsNewPayload` (in `release-notes.ts`).
- `src/renderer/lib/release-notes.ts` (52 lines) converts the updater's release notes (a string with HTML, or an array of `{ version, note }`) to `ChangelogNotes`. Its `cleanReleaseNotes` converts block tags to newlines, **strips all other tags and flattens markdown links to their text**, so links are lost today.
- `src/renderer/components/providers/update-provider.tsx` normalizes notes and passes `ChangelogNotes` to the dialog; notes are also shown from `components/settings/categories/GeneralSettings.tsx` and `pages/settings.tsx`.
- `scripts/check-release-notes.mjs` (121 lines, `npm run check:changelog`) validates the entry and the generated `release-notes-windows.md` and `dist/latest.yml` `releaseNotes`. The release workflow runs `prepare:release-notes`, and electron-builder embeds the notes in `latest.yml`. There are also build checks `check:whats-new:build` and `check:data-management:build`.

## Plan

### Phase 0: pre-checks (read-only)

0.1 Find the dialog component that renders `ChangelogNotes` (follow `update-provider.tsx` and `GeneralSettings.tsx`) and record its file, props and tests.
0.2 Capture real updater payloads: the string/HTML form and the array form (`{ version, note }`) for a published release, as extra fixtures.
0.3 Find the existing external-link handler in `src/main/ipc/index.ts` and its allowlist rules; note whether it accepts only `https`.
0.4 Check `scripts/check-release-notes.mjs`: which parts check the generated `release-notes-windows.md` and `latest.yml`, and must keep working when notes contain inline markdown (for example, how `latest.yml` stores a multi-line string).

### Phase 0 (continued)

### Phase 1: parser and types

1.1 Add the canonical parser, declarations and fixtures at the locations above.
1.2 Replace `ChangelogNotes` and `parseChangelogNotes` consumers (`update-provider.tsx`, `lib/release-notes.ts`, `main/updates/release-notes.ts`, `whats-new.ts`, shared IPC types) with the canonical tree. Update the `@shared/ipc` payload types.
1.3 `changelog-notes.mjs`: keep `findVersionSection` and the public name `validateChangelogSubset`, delegating to the canonical validator.

### Phase 2: updater notes adapter

2.1 Rewrite `cleanReleaseNotes` so it stops stripping everything: map the updater's HTML or markdown to the canonical tree through the same allowlist (`strong`, `em`, `code`, `a[href^="https://"]`, `ul/li`, one nesting level) or return `null`.
2.2 Prefer the bundled `CHANGELOG.md` entry when the version is the running or incoming version (as `whats-new.ts` already does for the running version), so the updater HTML is only a fallback.
2.3 Update the array form (`{ version, note }`) handling to build one section per version using the new tree.

### Phase 3: renderer

3.1 New `ReleaseNotesView` component in `src/renderer/components/` (follow the app's component and styling conventions in `docs/developer-guide.md`) rendering headings, `p`, nested lists, `strong`, `em`, `code` and https links.
3.2 Links call the app's safe external-open path with `preventDefault()`; `rel="noopener noreferrer"`; visible focus state.
3.3 Replace plain-string rendering in the update dialog, settings panel and the What's-new view with `ReleaseNotesView`. Use existing theme tokens (see `docs/plans/customizable-themes`) so the notes follow theme colors.
3.4 Fallback to a plain-text `pre-wrap` block for invalid or empty trees.

### Phase 4: tests

4.1 Run the fixture corpus against the parser copy (replace or extend `src/shared/changelog-notes.test.ts`).
4.2 Adapter tests from the captured payloads (string, HTML, array forms) for allowed and rejected constructs.
4.3 React Testing Library tests for `ReleaseNotesView` with every fixture, including hostile input and the fallback.
4.4 Update `scripts/check-release-notes.test.ts` and `src/main/updates/release-notes.test.ts` for the new rules; add a case where `latest.yml` carries notes with bold, code and a link and the check still passes.

### Phase 5: release tooling and docs

5.1 `npm run check:changelog` uses the canonical validator (this becomes the shared `check-changelog`).
5.2 Update `docs/release-guide.md` and the release skill text that describes the old subset (the skill is renamed by the release plan, so edit only that section).
5.3 Update `docs/developer-guide.md` and `.github/copilot-instructions.md` where they describe the notes format.

### Phase 6: manual verification

6.1 Use `src/main/updates/simulation.ts` to show an update with a fixture entry using every construct; check the dialog, the settings panel and the What's-new view in every theme.
6.2 Confirm links open externally and that `http://` and `javascript:` links in a crafted entry are plain text.
6.3 Run `npm run build` and `npm run check:release-metadata` on a local packaged build to confirm `latest.yml` still validates with rich notes.

## Acceptance criteria

- The canonical parser copy is byte-identical to the canonical file.
- The whole fixture corpus passes in this repo's test run, including every hostile fixture.
- A release entry using every allowed construct renders correctly in the update dialog, the settings page and the What's-new view, in light and dark themes where the app has both, and at the narrowest supported window size.
- No `innerHTML`, `dangerouslySetInnerHTML` or `@html` receives release-note content (add a test or lint rule that fails if one is introduced in the notes components).
- Links open only `https` URLs through the app's safe external-open IPC; `javascript:`, `http:`, `data:` and `mailto:` links are never rendered as links.
- Invalid or oversized notes show the plain-text fallback and never throw or blank the dialog.
- `npm run check:changelog` uses the same parser and prints `CHANGELOG.md:<line>: <message>` violations.
- Existing release-notes tests are updated or replaced, and the full suite, lint and build pass: `npm run lint`, `npm run test`, `npm run build`, `npm run check:release-metadata`.

## Decisions (approved 2026-11-17)

1. **Single dialog:** settled by Phase 0.1 (a check, not a design choice). Every place that shows notes uses `ReleaseNotesView`.
2. **Inline `code` styling:** use a theme token, so custom themes stay readable.
3. **`latest.yml` with inline markdown:** a Phase 0.4 check that gates the rest of the work. If YAML quoting breaks, carry the notes through the existing `release-notes-windows.md` path instead of changing the format.

## Out of scope

- Editing the CHANGELOG itself or older entries (only the entry being released is validated).
- The release-skill migration (main plan Phases 2 to 5); this plan only prepares the app.
- Committing or pushing; you review the diff first.
