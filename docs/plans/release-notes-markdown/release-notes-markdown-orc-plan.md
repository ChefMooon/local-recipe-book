---
name: release-notes-markdown
type: orc-plan
status: COMPLETED
impl_time: n/a
impl_usage: +33% session, +6% weekly (codex, approximate)
models: [codex/gpt-6.1-terra, codex/gpt-6-luna (requested, unverified)]
source_brainstorm: none
planner: sonnet/high
implementer: codex gpt-6.1-terra/medium
dispatch: ctx_29c493b2e72b
created: 2026-11-17
phases: 7/8
size: L
files: 36
plan_time: 12m13s
plan_usage: +31% session, +5% weekly (approximate)
---

# Plan: release-notes-markdown

Scope source: `docs/plans/release-notes-markdown/release-notes-markdown-plan.md` (draft, decisions approved 2026-11-17).

## Plan (approved)

### Summary
Release notes are parsed once into the canonical `release-notes-md-v1` tree and rendered only by a new `ReleaseNotesView` React component, used by the single existing dialog, `WhatsNewDialog`. Invalid input shows a plain-text `pre-wrap` fallback. The bundled-changelog path (main), the updater-notes path (renderer adapter), `check:changelog` and the what's-new build check all use the same parser. The canonical files exist, but in the global skill folder, not the squad folder.

### Corrections to the draft's "Current state"

| Draft claim | Reality |
|---|---|
| IPC external-open handler in `src/main/ipc/index.ts` | None. Links go through `win.webContents.setWindowOpenHandler` in `src/main/index.ts:123`, which calls `shell.openExternal(details.url)` with no scheme filter. The existing changelog link is `<a target="_blank" rel="noopener noreferrer">`. No `preventDefault()` step. |
| `whats-new.ts` builds the payload | `buildWhatsNewPayload` is in `src/main/updates/release-notes.ts`; `whats-new.ts` needs no change. |
| Separate dialog, settings panel, What's-new view | One dialog: `components/whats-new/WhatsNewDialog.tsx` (+ `.module.css`, test). `GeneralSettings.tsx` / `pages/settings.tsx` only open it. Decision 1 settled. |
| File sizes | Confirmed for `release-notes.ts` (52) and `check-release-notes.mjs` (121). `scripts/check-whats-new-build.mjs` also imports the old parser (missed by the draft). |
| Fixtures `input.md` + `expected.json` | One `cases.json`, 69 cases, plus a runner `release-notes-markdown.corpus.mjs`. |
| Parser API | Returns `{notes, violations, valid}`; `findVersionSection` returns `{version, date, headingLine, bodyStartLine, body}`. |
| Phase 0.2 capture real payloads | Not possible offline. With `releaseNotesFile` set, the updater passes the markdown entry from `latest.yml`; HTML only as Atom fallback; the array form only with `fullChangelog` (never set). Adapter fixtures are synthetic. |
| Phase 0.4 `latest.yml` gate | Passes. `yaml.dump`/`load` round trip of bold, italic, code, a link with `&`, nested bullets is byte-identical. Regression test only. |
| Phase 2.2 prefer bundled entry for the incoming version | N/A: the bundle only has the running version. Dropped. |
| Draft 6.3 `check:release-metadata` | `dist/latest.yml` is stale (0.1.x); fails until `npm run build:win`. |

### Overview

| id | goal | files | steps | parallel_safe | effort | size |
|---|---|---|---|---|---|---|
| P1 | Copy canonical parser, types, corpus runner, fixtures; corpus test; lint exemption | 7 | 7 | no (first) | medium | M |
| P2 | `ReleaseNotesView` + CSS + tests (ui: yes) | 3 | 6 | yes | medium | M |
| P3 | Main/shared contract: IPC payload type, `buildWhatsNewPayload`, `changelog-notes` shim | 6 | 6 | no | medium | M |
| P4 | Renderer updater-notes adapter (string, HTML, array) | 2 | 5 | yes | medium | S |
| P5 | Wire dialog and provider, remove old adapter, update simulation (ui: yes) | 10 | 10 | no | medium | L |
| P6 | Release scripts use canonical parser | 5 | 6 | yes | medium | M |
| P7 | Docs: release guide, developer guide, publish-release skill text | 3 | 3 | yes | low | S |
| P8 | Manual verification and final gate (no files) | 0 | 8 | no | low | S |

`Size L · 8 phases · 36 files · 4 parallel_safe · longest chain P1 → P3 → P5 · risk medium (P3 leaves typecheck:web red until P5; HTML-to-markdown adapter is new logic; canonical parser fails the repo's eslint and needs an exemption)`

### Design decisions
1. **Single render site.** `WhatsNewDialog` renders `ReleaseNotesView`; settings and toasts keep opening that dialog.
2. **Canonical copies in `src/shared/`.** Unchanged: `release-notes-markdown.mjs`, `.d.mts`, `.corpus.mjs`, `__fixtures__/release-notes-md-v1/cases.json`. Not copied: canonical `.test.mjs` (node:test; Vitest would collect it). Local additions: `release-notes-markdown.corpus.d.mts` (avoids TS7016) and `release-notes-markdown.test.ts`.
3. **ESLint exemption.** Add `src/shared/release-notes-markdown.mjs` to `ignores` in `eslint.config.mjs` (it triggers `no-control-regex`, `no-irregular-whitespace`, `no-undef` for `URL`). Never run `npm run format` on the copies.
4. **Link behavior.** `<a href target="_blank" rel="noopener noreferrer" title={href}>`, no click handler (Electron routes via `setWindowOpenHandler`). Defense in depth: render an anchor only if href parses as `https:`, else plain text. `setWindowOpenHandler` unchanged (print windows and `SourceBadge` share it).
5. **IPC payload.** `WhatsNewPayload = { version; releaseDate; sections: ReleaseNotesSection[]; fallbackText?: string }`.
6. **Bundled entry that fails the parser.** If `findVersionSection` succeeds and the body has non-heading content but parsing is invalid: `sections: []` + `fallbackText = body.trim()` capped at 8000. Missing/duplicate/bad-date entries or heading-only bodies still return `null`.
7. **Renderer adapter** `src/renderer/lib/updater-release-notes.ts` exports `releaseNotesToDocument(value): { notes: ReleaseNotes | null; fallbackText: string | null }` (never throws).
   - HTML detected with `/<\/?[a-z][a-z0-9]*(\s[^>]*)?>/i`, converted with inert `DOMParser` DOM walking (no `innerHTML`): `h1–h6`→`### `, `p`/`div`→paragraph, `ul/ol/li`→`- ` (nested `  - `), `strong/b`→`**`, `em/i`→`*`, `code`→backticks, `a`→`[text](href)` only for https else text, `br`→space; `script/style/img` dropped; unknown tags walked for text.
   - The result goes through `parseReleaseNotes`. Valid → tree; invalid → `fallbackText` (≤ 8000). No `DOMParser` → tag-stripped fallback.
   - Array form: prefix `### {version}` when no `### ` line; parse separately; all valid → concatenate sections; any invalid → joined `fallbackText`.
8. **`changelog-notes.mjs` becomes a shim**: re-exports `findVersionSection`; `validateChangelogSubset(body, bodyStartLine)` calls `validateReleaseNotes(body, { lineOffset: bodyStartLine - 1 })`. `parseChangelogNotes`/`ChangelogNotes` removed.
9. **`check:changelog`** prints via `formatViolations`: `CHANGELOG.md:<line>: <message>`; header keeps `violates the release notes format:`.
10. **Dead code removed:** `normalizeReleaseNotes` in `update-provider.tsx` (unused, strips links) plus its tests.
11. **No-raw-HTML guard:** a test in `WhatsNewDialog.test.tsx` reads the sources of `ReleaseNotesView.tsx`, `WhatsNewDialog.tsx`, `updater-release-notes.ts`, `update-provider.tsx` and fails on `dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`, `insertAdjacentHTML`.
12. **Simulation:** replace the simulated update string in `simulation.ts` with a valid entry using every construct (real https link). The old string had `<b>`, now invalid.

### UI spec: `ReleaseNotesView`
`src/renderer/components/whats-new/ReleaseNotesView.tsx` + `.module.css`. Props `{ notes: ReleaseNotes | null; fallbackText?: string | null }`.

- **Precedence:** tree with ≥1 section → render; else non-empty `fallbackText` → fallback block; else muted `<p>Release notes are not available for this update.</p>`.
- **Typography/spacing:** sections in a grid, gap 1.25rem; 0.5rem between heading and blocks. `<h3>` Georgia 1.1rem `var(--green)` margin 0. `<p>` margin 0, line-height 1.5, `var(--foreground)`. `<ul>` grid gap 0.55rem, margin 0, padding-left 1.25rem, line-height 1.5. Nested `<ul>` gap 0.35rem, margin-top 0.4rem, `list-style: circle`. `strong` 700, `em` italic.
- **Inline `<code>`:** monospace stack already in the app, 0.9em, padding 0.1em 0.35em, radius 4px, `background: var(--muted)`, `color: var(--foreground)`, no border (Decision 2, theme tokens; dark `--border` is too heavy).
- **Links:** `var(--green)`, underline offset 0.15em, weight 600, hover `var(--green-light)`; `:focus-visible { outline: 2px solid var(--ring); outline-offset: 2px; border-radius: 2px }`; `title={href}`.
- **Narrow width:** `overflow-wrap: anywhere` and `min-width: 0` on `p, li, a, code` and the fallback; dialog width unchanged (`min(720px, calc(100vw - 2rem))`); minimum window 900px. Dialog isn't in the browser build.
- **Fallback block:** `<pre>` `white-space: pre-wrap`, `font: inherit`, margin 0, padding 0.75rem 1rem, `var(--muted)` background, `var(--foreground)` text, 1px `var(--border)`, `var(--radius)`, `max-width: 100%`. Raw text only.

### Phases

#### P1: Canonical parser, corpus, lint exemption
- depends_on: none · parallel_safe: no · effort: medium · ui: no
- **Create:** `src/shared/release-notes-markdown.mjs`, `.d.mts`, `release-notes-markdown.corpus.mjs`, `release-notes-markdown.corpus.d.mts`, `__fixtures__/release-notes-md-v1/cases.json`, `release-notes-markdown.test.ts`. **Modify:** `eslint.config.mjs`.
- **Steps:**
  1. Copy the three scripts from `~/.claude/skills/release-skill-maintenance/templates/copilot/scripts/` and `cases.json` from `.../templates/copilot/fixtures/release-notes-md-v1/`. Not `.test.mjs`.
  2. Verify `sha256sum` equality per pair.
  3. Create `corpus.d.mts` exporting `CorpusCase` (`id`, `input?`, `inputParts?`, `valid`, `plain?`, `notes?`, `violations?`), `expandCaseInput(c): string`, `runCase(c): string[]`.
  4. Add the parser path to `ignores` with a "canonical copy" comment.
  5. Vitest test loading `cases.json` via `fileURLToPath(new URL(..., import.meta.url))`: `runCase(c)` equals `[]` for every case; unique ids; pathological inputs (`*`×100000, `[`×50000, backtick×50000, `<`×50000) give `valid === false` in under 2000 ms and never throw; `findVersionSection` + `lineOffset` gives file line numbers (`<b>` on file line 7 → `CHANGELOG.md:7:`); missing/duplicate/bad date throw (`/no entry/`, `/2 entries/`, `/not a real/`); the real `CHANGELOG.md` entry for the `package.json` version is valid.
  6. No Prettier on copies.
  7. Confirm the `// CANONICAL` header is intact.
- **Acceptance:** four files byte-identical; 69 cases pass; eslint clean for new files; typecheck green; nothing else changed.
- **Checks:** `sha256sum` pairs; `npx vitest run src/shared/release-notes-markdown.test.ts`; `npx eslint src/shared eslint.config.mjs`; `npm run typecheck`.

#### P2: `ReleaseNotesView` (ui: yes)
- depends_on: P1 · parallel_safe: yes · effort: medium
- **Create:** `ReleaseNotesView.tsx`, `.module.css`, `ReleaseNotesView.test.tsx` (first line `// @vitest-environment jsdom`).
- **Steps:** (1) implement per UI spec, no parsing, React elements only; (2) map tree: inline → text/`code`/`strong`/`em`/link; a link is an anchor only if `new URL(href).protocol === "https:"`, else children as text; blocks → `p` or nested `ul/li`; index keys; (3) fallback and unavailable per precedence; (4) CSS tokens only (`--green`, `--green-light`, `--foreground`, `--muted`, `--border`, `--radius`, `--ring`, `--muted-foreground`), no literal colors; (5) RTL tests: `valid-nested-bullets`, `valid-inline-code`, `valid-bold-italic`, `valid-https-link` map to roles; link attributes and tab focus; every valid corpus case renders with no `script/img/iframe/style` and every `a` https; hand-built hostile trees (`javascript:`/`http:` link) render no anchor; invalid corpus cases via `fallbackText` show one `pre`, no links, `textContent` equals input (incl. `invalid-raw-html`, `invalid-script-tag`, `invalid-entry-over-limit`); empty shows unavailable text; (6) corpus access via `readFileSync` + `expandCaseInput`/`runCase`.
- **UI acceptance:** all of the spec; no horizontal overflow styles; tokens only; visible focus outline on links.
- **Checks:** `npx vitest run src/renderer/components/whats-new/ReleaseNotesView.test.tsx`; `npx eslint src/renderer/components/whats-new`; `npm run typecheck:web`.

#### P3: Main and shared contract
- depends_on: P1 · parallel_safe: no (run right before P5) · effort: medium
- **Modify:** `src/shared/ipc.ts`, `src/main/updates/release-notes.ts`, `release-notes.test.ts`, `src/shared/changelog-notes.mjs`, `.d.mts`, `changelog-notes.test.ts`.
- **Steps:**
  1. `ipc.ts`: import `ReleaseNotesSection` from `./release-notes-markdown.mjs`; `sections: ReleaseNotesSection[]`; add `fallbackText?: string`.
  2. `buildWhatsNewPayload`: return `null` if `findVersionSection` throws, or if the body has no non-blank non-heading line; else parse with `{ lineOffset: section.bodyStartLine - 1 }`; valid → `{version, releaseDate, sections}`; invalid → `{version, releaseDate, sections: [], fallbackText: body.trim().slice(0, 8000)}`. `decideWhatsNew`/`parseReleaseVersion` untouched.
  3. Rewrite `changelog-notes.mjs` as the shim (decision 8); update `.d.mts` (re-export `findVersionSection`; `validateChangelogSubset` returns `Violation[]`; keep `ChangelogViolation` alias).
  4. `release-notes.test.ts`: dated entry → block tree; keep missing/duplicate/bad-date/heading-only null cases; add rich-entry, invalid-entry (raw `<b>`) fallback, and long invalid entry truncated to 8000.
  5. `changelog-notes.test.ts`: shim-only tests (delegation; file-relative line number with `- A <b>malformed</b> change.` on file line 9); drop old-subset message tests.
  6. `whats-new.ts` and its test unchanged; confirm still passing.
- **Acceptance:** main/shared compile, tests pass, payload per decision 5. **Expected red:** `typecheck:web` and `update-provider`/`WhatsNewDialog` tests fail until P5.
- **Checks:** `npx vitest run src/main/updates src/shared`; `npm run typecheck:node`.

#### P4: Updater notes adapter
- depends_on: P1 · parallel_safe: yes · effort: medium · ui: no
- **Create:** `src/renderer/lib/updater-release-notes.ts`, `.test.ts` (jsdom pragma).
- **Steps:** (1) implement per decision 7, export `ReleaseNotesDocument`, no `innerHTML`; (2) string tests: canonical markdown with every construct → tree; legacy plain entry → fallback (not null); `""`, `"   "`, `null`, `{}`, `42`, `[]` → `{notes:null, fallbackText:null}`; (3) HTML tests: `<h3>Added</h3><ul><li>New <strong>planner</strong> with <code>x</code> and <a href="https://e.com/a">a link</a><ul><li>nested</li></ul></li></ul>` → expected tree; `javascript:`/`http:` anchors flattened; `<script>` and `<img onerror>` produce no executable content (no `<` in output); entities decode; (4) array tests: two entries → two `### version` sections; existing `###` not prefixed; one invalid → joined `fallbackText`; non-string notes skipped; (5) 20,000-char invalid input → `fallbackText.length <= 8000`.
- **Acceptance:** tests pass; never throws on any `unknown`; never returns markup.
- **Checks:** `npx vitest run src/renderer/lib/updater-release-notes.test.ts`; `npx eslint src/renderer/lib`.

#### P5: Wire dialog and provider (ui: yes)
- depends_on: P2, P3, P4 · parallel_safe: no · effort: medium
- **Modify:** `WhatsNewDialog.tsx`, `.module.css`, `.test.tsx`; `update-provider.tsx`, `update-provider.test.ts`, `update-provider.whats-new.test.tsx`; `src/renderer/lib/platform/electron.test.ts`; `src/main/updates/simulation.ts`. **Delete:** `src/renderer/lib/release-notes.ts`, `release-notes.test.ts`.
- **Steps:**
  1. `WhatsNewDialog.tsx`: props `notes: ReleaseNotes | null`, `fallbackText?: string | null` (+ unchanged others); body renders `<ReleaseNotesView/>`; keep changelog link paragraph; drop inline `sections.map`.
  2. CSS: remove `.sections`, `.section`, `.heading`, `.items`, `.unavailable`; keep `.body`, `.changelogLink`, link styles.
  3. `update-provider.tsx`: use `releaseNotesToDocument`; add `fallbackText` to dialog state; `openReleaseNotes` sets `notes: doc.notes`, `fallbackText: doc.fallbackText`; launch path `notes: payload.sections.length ? { sections: payload.sections } : null`, `fallbackText: payload.fallbackText ?? null`; remove `normalizeReleaseNotes` and `ChangelogNotes` import; pass `fallbackText` through.
  4. `update-provider.test.ts`: delete `normalizeReleaseNotes` tests; keep `clampUpdateProgress`.
  5. `update-provider.whats-new.test.tsx`: payloads → block trees; `<img src=x onerror=alert(1)>` renders literally, no `img`; add fallback-only launch payload (`pre`) and HTML-string `releaseNotes` update-path test.
  6. `electron.test.ts` (~line 58): `sections` fixture → blocks.
  7. `WhatsNewDialog.test.tsx`: trees; keep title/subtitle/link/close tests; add rich render, fallback render, no-raw-HTML source guard.
  8. `simulation.ts`: valid all-constructs entry with https link; check `simulation.test.ts`.
  9. Delete the two old files.
  10. `rg "release-notes\"|ChangelogNotes|items:"` over `src` finds no stale consumers.
- **UI acceptance:** dialog still titled `What's new in X` / `Update details`; rich notes show bold, italic, code, working link; fallback and unavailable render; ModalShell focus unchanged.
- **Checks:** `npx vitest run src/renderer src/main`; `npm run typecheck`; `npm run lint`.

#### P6: Release scripts
- depends_on: P1 · parallel_safe: yes · effort: medium · ui: no
- **Modify:** `scripts/check-release-notes.mjs`, `.test.ts`, `scripts/check-whats-new-build.mjs`, `.d.mts`, `.test.ts`.
- **Steps:**
  1. `check-release-notes.mjs`: import `findVersionSection`, `parseReleaseNotes`, `formatViolations`; in `getExpectedReleaseNotes` validate with `lineOffset` and throw `CHANGELOG.md entry for version ${version} violates the release notes format:\n...`; keep `extractChangelogSection` as `${body.trim()}\n` with an empty-body guard; keep `hasExpectedReleaseNotesInMetadata` unchanged.
  2. Tests: update `findVersionSection` error expectations (`no entry`, `2 entries`, `not a real`, empty body); malformed test → `- A <b>malformed</b> feature.` expecting `CHANGELOG.md:9: raw HTML`; add rich-notes `latest.yml` test through `validateArtifact` (both `yaml.dump` file and hand-written `|-` block); add `prepareReleaseNotes` rich-entry test.
  3. `check-whats-new-build.mjs`: use canonical functions; `{ok:true, sections}` only when valid with ≥1 section; else `reason` from `formatViolations`; `.d.mts` → `ReleaseNotesSection[]`.
  4. Its test: block-tree expectation; malformed case uses `<b>`; keep decoding-failure and comment cases.
  5. Don't touch `.github/workflows/release-client.yml`.
- **Acceptance:** `check:changelog` passes on 1.3.2; a broken entry prints `CHANGELOG.md:<line>: <message>` and exits 1; rich notes pass the `latest.yml` comparison.
- **Checks:** `npx vitest run scripts`; `npm run check:changelog`; `npx eslint scripts`.

#### P7: Docs
- depends_on: P6 · parallel_safe: yes · effort: low · ui: no
- **Modify:** `docs/release-guide.md` (line 20), `docs/developer-guide.md` (What's-new section ~148–156), `.github/skills/publish-release/SKILL.md` (step 5 "supported subset" sentence only).
- **Steps:** replace old-subset text with v1 rules (allowed blocks/inline, one nesting level, https only, limits 500/line, 8000/entry, 60 bullets, violation format, invalid entry fails `check:changelog`); developer guide: dialog renders the parsed tree via `ReleaseNotesView`, invalid entries fall back to plain text, canonical files in `src/shared/` must not be edited or reformatted, simulated entry uses every construct; SKILL.md: edit only the old-subset sentence. `.github/copilot-instructions.md` doesn't describe the format → no edit.
- **Acceptance:** no doc says inline formatting or links are rejected.
- **Checks:** ``rg -n "plain `- ` bullets|Inline formatting, links, HTML" docs .github`` returns nothing; `npm run docs:check:ipc`.

#### P8: Manual verification and final gate (no files)
Run `npm run dev` with `$env:LRB_SIMULATE_UPDATE="available"` (and `"downloaded"`), in Light, Dark and one custom theme, at default size and 900×600.
1. The toast's and Settings' "View release notes" open the same dialog; simulated entry shows headings, paragraph, nested bullets, bold, italic, code (readable in all three themes), link.
2. Link opens in the system browser without navigating the app; Tab reaches it with a visible focus ring.
3. `$env:LRB_SIMULATE_LAST_SEEN="1.3.1"`: launch dialog shows the real 1.3.2 entry; acknowledgement works once.
4. Temporarily add `[x](javascript:alert(1))` to the simulated string: plain-text fallback, no links, no crash; revert (clean `git diff` for that file).
5. At 900px: no horizontal scroll, long URLs wrap, body scrolls vertically.
6. `git status --short` shows only planned files; nothing committed; `CHANGELOG.md` unmodified.
7. Optional: `npm run build:win` then `npm run check:release-metadata`; if not run, report "not run".

### Acceptance criteria (overall)
- Four canonical files byte-identical to the skill's copies (P1 sha256).
- All 69 corpus cases pass in `npm run test`, including `hostile-*` and `invalid-script-tag`.
- An entry using every construct renders in the one dialog (toasts, Settings, first launch) in light, dark and custom themes at 900px.
- The source-guard test fails if `dangerouslySetInnerHTML`/`innerHTML`/`outerHTML`/`insertAdjacentHTML` appears in the view, dialog, adapter or provider.
- Only https becomes an anchor; `http:`, `javascript:`, `data:`, `mailto:` never do. No link IPC; `window.open` handling unchanged.
- Invalid or oversized notes show a plain-text block capped at 8000 chars; never throw or blank the dialog.
- `check:changelog` uses the canonical parser and prints `CHANGELOG.md:<line>: <message>`; `latest.yml` comparison accepts rich notes.
- Existing release-notes tests updated or replaced; suite, lint, build pass.

### Checks (overall)

| Command | Passing means | Notes |
|---|---|---|
| `npm run typecheck` | web and node tsc exit 0 | Red between P3 and P5 by design |
| `npm run lint` | 0 errors | Needs the P1 ignore entry |
| `npm run test` | all Vitest pass | Pre-change baseline not run (unverified) |
| `npm run check:changelog` | "passes the release notes format" for 1.3.2 | |
| `npm run build` | build + `check:data-management:build` + `check:whats-new:build` pass | `prebuild` runs `db:generate` |
| `npm run check:release-metadata` | `dist/latest.yml` matches 1.3.2 notes | Can't pass now (stale 0.1.x); only after `npm run build:win`, else report "not run". P6 unit tests cover the logic |

### Risks and open questions
- **Canonical files live in the global skill, not the squad folder.** `C:\Users\justi\.claude\skills\release-skill-maintenance\templates\copilot\scripts\release-notes-markdown.mjs` (+ `.d.mts`, `.corpus.mjs`, `.test.mjs`); corpus at `...\templates\copilot\fixtures\release-notes-md-v1\cases.json`; spec at `...\references\release-notes-markdown.md`. The skill's own tests pass (75). The draft's and spec section 16's `input.md`/`expected.json` description doesn't match the real single `cases.json`.
- **Parser fails this repo's lint**, so the P1 exemption is required (hash audit unaffected).
- **HTML-to-markdown is lossy.** Legacy or Atom notes not shaped like v1 (e.g. no heading) now show as plain text instead of a list; visible for old releases.
- **P3 leaves `typecheck:web` red until P5;** run them back to back.
- **Open:** tighten `setWindowOpenHandler` to https only? Left out because print windows and `SourceBadge` share it; the view enforces https itself.
- **Open:** delete the `changelog-notes.mjs` shim afterwards? Per the draft's 1.3 it stays, but nothing imports it after P6.
- **Parked:** release-skill migration; global `/update-changelog` skill (writes the old subset, still valid under v1).
- **Unverified:** real published updater payloads (synthetic only); that `npm run test` is green before changes.

### Out of scope / do not touch
- `CHANGELOG.md` and older entries; the draft plan file; release-skill migration; `.github/workflows/*`; the rest of `publish-release/SKILL.md`.
- `src/main/index.ts` (`setWindowOpenHandler`), IPC channel names/handlers, `GeneralSettings.tsx`, `pages/settings.tsx`, `whats-new.ts`, the canonical files' content.
- No `npm run format` on canonical copies; no commit or push; leave changes uncommitted on `feat/dev`.

## Run log

### 1. Planned (2026-11-17)
- Planner: sonnet, effort high
- plan_time: 12m13s (planner only; no scouts)
- plan_usage: +31% session, +5% weekly (approximate; includes other sessions and review time)

### 2. Implementer started (2026-11-17)
- Harness: codex, requested gpt-6.1-terra/medium (user picked over configured default claude), launched gpt-6.1-terra/medium; dispatch ctx_29c493b2e72b, run run_fcd7857a6ac0
- Pre-start usage (codex): session 9%, weekly 1%

### 3. Implementer report (2026-11-17)
- STATUS: partial. P1-P7 done, P8 partial (manual UI checks not run). Execution order P1 P2 P4 P6 P7 P3 P5 P8. Luna subagents (requested gpt-6-luna; runtime model/effort unverified by the worker): medium for P1-P6, low for P7-P8.
- FILES CHANGED: 25 tracked files modified/deleted + 11 new (parser, corpus, fixtures, view, adapter, tests); matches plan. Git diff check confirms.
- CHECKS: pass: sha256 pairs, 69 corpus cases, targeted Vitest (P2 80, P4 17, scripts 122, main+shared 119, dialog/provider/simulation 31), npm run lint, check:changelog, docs:check:ipc, npm run build (with both build checks), git diff --check. FAIL: npm run typecheck, 123 diagnostics in 42 files, same set as the P1 snapshot (treated as pre-existing, no baseline captured). NOT RUN/INCOMPLETE: full `npm run test` and `vitest run src/renderer src/main` stalled; native UI checks; build:win and check:release-metadata.
- DEVIATIONS: P2 "empty invalid input" test dropped (empty fallback intentionally suppressed).
- OPEN ISSUES: full suite unvalidated, manual UI verification, typecheck baseline.
- MODELS: launched gpt-6.1-terra/medium as requested.
- cost: stage=implement harness=codex model=gpt-6.1-terra/medium time=n/a (dispatchedAt "2026-11-17 20:22:07", completedAt "2026-11-17T21:13:34.700Z"; mixed formats) usage=+33% session, +6% weekly (9→42, 1→7; approximate)

### 4. Review round 1 (2026-11-17)
- Reviewer: claude orc-phase-verifier (sonnet). VERDICT: PARTIAL. P1-P7 passed, P8 partial; no blocking problems, no out-of-scope changes.
- Typecheck baseline confirmed pre-existing: clean `git archive HEAD` copy gives 51 node + 72 web = 123 errors, same as the working tree; no error in a file this diff touches.
- Verified: canonical hashes, no raw-HTML sinks, https-only anchors, 8000 cap, UI spec by code reading, wiring of fallbackText on both paths, docs, shim. Tests passed: src/shared 85, scripts 122, src/main/updates 34, renderer whats-new/providers/lib 382 (41 files, 112s; slow jsdom imports likely explain the implementer's "stalled" runs).
- Distilled findings: no code fixes. Remaining items are verification gaps: full `npm run test` and `npm run build` (reviewer did not re-run), manual UI checks (themes, 900px, focus ring, simulated update, `javascript:` fallback), build:win/check:release-metadata. Dropped: adapter lossy-HTML note (matches plan's accepted risk). Reviewer deleted its scratchpad copy with rm -rf through a node_modules junction; I verified node_modules is intact (614 entries, vitest/eslint/tsc present).
- cost: stage=review harness=claude model=sonnet time=5m32s usage=n/a

### 5. Final summary (2026-11-17)
- Built: P1-P7 (canonical parser + corpus, ReleaseNotesView, main/shared contract, updater adapter, dialog/provider wiring, release scripts, docs). 25 tracked files changed/deleted, 11 new; nothing committed.
- Checks: pass per implementer and reviewer (see entries 3 and 4). typecheck red with 123 errors, confirmed pre-existing against clean HEAD. Not run: full `npm run test`, `npm run build` re-run by reviewer, P8 manual UI checks, build:win + check:release-metadata.
- Review: 1 round (claude sonnet), no fixes needed or sent.
- Open issues: run full test suite, manual UI checks (themes, 900px, link focus, simulated update, `javascript:` fallback), optional build:win + check:release-metadata; the two plan open questions (https-only setWindowOpenHandler; delete changelog-notes shim) remain open.
- Cost summary:
  - plan: sonnet/high, 12m13s, +31% session, +5% weekly (approximate)
  - implement: codex gpt-6.1-terra/medium, time n/a, +33% session, +6% weekly
  - review: claude sonnet, 5m32s, usage n/a
  - fixes: none
  - Totals: time not fully measurable (implement n/a); plan size L, 8 phases, 36 files planned.

<!-- run-log-end -->
