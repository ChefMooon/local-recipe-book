---
name: reimport-instructions
type: orc-plan
status: COMPLETED
impl_time: 55m31s
impl_usage: +14% session, +2% weekly
models: [codex/gpt-6.1-terra, codex/gpt-6-luna (requested), antigravity/gemini-4-neon]
source_brainstorm: none
planner: sonnet/medium
implementer: codex gpt-6.1-terra
dispatch: ctx_099b42fee4df
created: 2026-12-07
phases: 3/3
size: M
files: 11
plan_time: 3m40s
plan_usage: +5% session
---
# Plan: reimport-instructions

## Plan (approved)

## Summary
Re-import will preview ingredients and instructions, each with its own checkbox, and replace only the checked sections. Step titles from the page's structured data (JSON-LD) become a plain-text prefix, for first-time imports too. No database, route or IPC changes. There is no `VISION.md` or `STRATEGY.md` to align against.

## Overview

| id | goal | files | steps | parallel_safe | effort | size |
|---|---|---|---|---|---|---|
| P1 | Keep structured-data step titles as a prefix | 4 | 4 | no | medium | M |
| P2 | Preview and apply support instructions | 5 | 5 | no | medium | M |
| P3 | Dialog with two section checkboxes | 5 | 6 | no | medium | M |

Size M · 3 phases · 11 files · 0 parallel_safe · longest chain P1 → P2 → P3 · risk medium (replacing steps overwrites hand edits, and title data from real sites is unverified)

## Design decisions
1. The title prefix lives in `parseInstructionsFromJsonLd`, so first-time import, diagnostics and re-import behave the same.
2. Only objects typed `HowToStep`, or with no `@type` and no `itemListElement`, get a prefix. `HowToSection` and `ItemList` names are never added.
3. A step that nests directions, or whose text splits into several lines, gets its title on the first line only.
4. A title that repeats the start of the step is skipped. The comparison ignores case and punctuation and matches whole words; a title ending in `...` or `…` may also match mid-word.
5. "Step 3" or "3" are skipped as numbering.
6. A name with no text produces no step, so the markdown fallback still applies.
7. The markdown fallback is unchanged: `**Prep:** Heat…` already becomes `Prep: Heat…`. P1 adds a test for it.
8. Preview returns `instructions: report.instructions.raw`, which is empty when nothing was found, so the placeholder is never offered.
9. Apply input makes `ingredients` and `instructions` optional. Each needs at least one entry when present, and at least one must be present. An absent key leaves that section untouched.
10. No server-side placeholder filter, since the preview never produces it.
11. Apply writes in the existing transaction, not through `updateRecipe`, keeping today's change events and untouched fields.

### UI spec
- **Source:** `docs/STYLE-GUIDE.md` and `docs/DESIGN.md`. Electron desktop plus browser client, including phones. Tailwind, CSS modules and CSS variables.
- **Guide rules:** dialogs need a name and description, focus trap and return, and close disabled during in-flight work. Unavailable actions use `aria-disabled` with the reason exposed. Primary actions use `variant="accent"`. WCAG 2.2 AA.
- **Tokens:** `--card`, `--border`, `--muted`, `--foreground`, `--primary`, `--destructive`, `--ring`, `--touch-target-min`, `rounded-card`, `text-text-muted` (card backgrounds only). No new tokens or literal colors.
- **Components:**
  - Reuse `ModalShell` and `Button` unchanged.
  - Native checkboxes follow the label pattern in `RecipeDetailExportModal.tsx`, with semantic tokens and `accent-[var(--primary)]`.
  - A small section component may live inside the modal file.
  - No new dependency, icons or tooltips.
- **Layout:**
  - Modal stays `w-full max-w-3xl`, with a scrolling `max-h-[65dvh]` body.
  - Stacked sections, Ingredients then Instructions, each one bordered `rounded-card`.
  - Header is `<h3><label><input type="checkbox"/> Ingredients</label></h3>`, at least the minimum touch height.
  - Below it, `grid gap-4 md:grid-cols-2` with `h4` "Current …" and "Re-imported …" headings; columns have no borders.
  - `ul` for ingredients, `ol` for steps, with `min-w-0 break-words`.
  - One column below 768px; works at 320px and 900×600.
- **Weights and warnings:** a `--muted` block inside the Ingredients section. Kept and removed weights show only when Ingredients is available and checked. Parser warnings always show.
- **Stable slots:**
  - Footer-left slot always rendered (`min-h-10`, `text-sm`, `--foreground`).
  - Primary button has a fixed label and `min-w-[10rem]`.
  - Toggling a checkbox never moves it.
- **Copy:**
  - Subtitle: `Choose what to replace with the latest version from {host}.`
  - Loading: `Fetching latest recipe...`
  - Error: `Could not fetch the latest recipe. {error}` with "Try Again".
  - Button: `Replace Selected` / `Replacing...`
  - Missing: `No ingredients were found on the source page. Your saved ingredients will stay.` and `No steps were found on the source page. Your saved steps will stay.`
  - Empty saved columns: `No saved ingredients.` / `No saved steps.`
  - Kept as is: `Meal plans, ratings, last-made history, and cook notes will stay unchanged.`
- **Footer text, first match wins:**
  1. Apply failed: `Could not replace the selected content. {cause}` (`role="alert"`, `--destructive`).
  2. No preview yet: empty.
  3. Writes locked: `Connect to the server to replace content.`
  4. Neither section available: `Nothing to replace. Your saved recipe has not been changed.`
  5. Nothing checked: `Select at least one section to replace.`
  6. Otherwise: `Will replace ingredients and instructions.` / `Will replace ingredients only.` / `Will replace instructions only.`
- **States:**
  - Checkboxes start checked when available and reset on every new preview.
  - Unavailable: unchecked, focusable, `aria-disabled`, `aria-describedby` the section message (`role="status"`). Saved content still shows; the message replaces the re-imported list.
  - Applying: checkboxes `aria-disabled`.
  - Button is natively `disabled` while loading, errored or applying.
  - Button is `aria-disabled`, described by the footer and click-guarded when writes are locked, nothing is available or nothing is checked (`aria-disabled:opacity-50 aria-disabled:cursor-not-allowed`).
  - After an apply failure, selection and preview stay for retry.
- **Keyboard:** close → Ingredients → Instructions → Cancel → Replace Selected (plus Try Again on error). Space toggles. `ModalShell` handles Escape, focus trap, focus return and scroll lock. No second confirmation.
- **Accessibility:** checkbox names "Ingredients" and "Instructions"; availability conveyed by text; 4.5:1 text, 3:1 focus; no new motion.
- **Avoid:** side-tab accent borders, gradient or neon fills, glassmorphism, nested cards, emoji as icons, glows or blobs, uniform heavy rounding, `transition: all`. No exceptions.

## Phases

### P1: Keep structured-data step titles
- **depends_on:** none · **parallel_safe:** no · **effort:** medium
- **Files:** `src/main/server/services/recipe-service.ts`, `src/main/server/services/recipe-service.ingest-parser.test.ts`, `docs/recipe-ingestion-test-guide.md`, `CHANGELOG.md`
- **Steps:**
  1. Add `prefixStepTitle(name: unknown, steps: string[]): string[]` next to `parseInstructionsFromJsonLd`:
     - Return `steps` unchanged if `name` is not a string or `steps` is empty.
     - Clean with `load(name, null, false).text()` and `collapseWhitespace`.
     - `truncated = /(\.{3}|…)$/.test(cleaned)`.
     - `title = cleaned.replace(/[\s:.…\-–—]+$/u, "")`.
     - `key(s) = s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()`.
     - Skip if `key(title)` is empty or matches `/^(?:step )?\d+$/`.
     - Skip if `key(steps[0])` equals `key(title)`, starts with `key(title) + " "`, or (when truncated) starts with `key(title)`.
     - Otherwise prefix `steps[0]` with `title: `, or `title ` when it ends in `!` or `?`.
  2. In the object branch, parse `record.itemListElement ?? record.text` as today and apply the helper only under decision 2. Read `@type` as string or array, comparing the last segment after `/` or `#` as `findJsonLdRecipes` does.
  3. Add tests under "structured instructions":
     - title prefixed, entities decoded;
     - no doubling when name equals text or repeats its start (including `Prep` with `<strong>Prep:</strong> Heat…`), or is truncated with `...`;
     - `Mix` before "Mixture…" is prefixed;
     - "Step 1" skipped;
     - section name not added while child titles are;
     - nested `HowToStep` prefixed once;
     - markdown `**Sauté the onion:** Cook…` yields `Sauté the onion: Cook…`.
  4. Update docs.
- **Acceptance:** those cases pass; existing structured-instruction tests pass unchanged; steps without a `name` are identical to before.
- **Checks:** `npm run test -- src/main/server/services/recipe-service.ingest-parser.test.ts scripts/run-recipe-ingestion-reports.test.ts --maxWorkers=2`, then `npm run typecheck`.
- **docs:** step 5 of "Ingestion flow" in `docs/recipe-ingestion-test-guide.md` (titles prefixed, duplicates and numbering skipped, section names not added); CHANGELOG Unreleased "Changed": imported steps start with the source's step title when it publishes one.

### P2: Preview and apply instructions
- **depends_on:** P1 (same service file) · **parallel_safe:** no · **effort:** medium
- **Files:** `src/shared/schemas/recipe-schemas.ts`, `src/main/server/services/recipe-service.ts`, `src/renderer/components/recipes/RecipeDetail.tsx` (type fix only); ripple tests `src/main/server/services/recipe-service.reimport.test.ts`, `src/shared/schemas/recipe-schemas.test.ts`
- **Steps:**
  1. `ReimportApplyInputSchema` becomes `z.object({ ingredients: z.array(ReimportApplyIngredientSchema).min(1).optional(), instructions: z.array(requiredTrimmedStringSchema).min(1).optional() }).refine((v) => v.ingredients || v.instructions, { message: "Select ingredients or instructions to replace" })`. Add `instructions: string[]` to `ReimportPreviewPayload`. Existing re-exports need no change.
  2. Replace every `ReimportApplyInput["ingredients"][number]` with `NonNullable<ReimportApplyInput["ingredients"]>[number]` (service, `RecipeDetail.tsx`, reimport test); grep for others.
  3. `previewReimportFromUrl` returns `instructions: report.instructions.raw`.
  4. `applyReimport` runs `deleteMany`/`createMany` only when ingredients are set. `recipe.update` sends `instructions: JSON.stringify(...)` with `updatedAt` only when instructions are set. Keep the existence check, change event and return value.
  5. Add tests:
     - preview returns source steps;
     - a source without steps returns `[]` while still returning ingredients;
     - instructions-only never calls `recipeIngredient`;
     - ingredients-only sends no `instructions` key;
     - both does both;
     - `{}`, `{ instructions: [] }`, `{ instructions: ["  "] }` and `{ ingredients: [] }` are rejected;
     - meals are never written.
- **Acceptance:** these pass; existing weight-matching and metadata tests pass; the current dialog still replaces ingredients.
- **Checks:** `npm run test -- src/main/server/services/recipe-service.reimport.test.ts src/shared/schemas/recipe-schemas.test.ts --maxWorkers=2`, then `npm run typecheck`.
- **docs:** none (P3 records the user-visible change).

### P3: Dialog with section checkboxes
- **depends_on:** P2 · **ui:** yes · **parallel_safe:** no · **effort:** medium
- **Files:** `src/renderer/components/recipes/RecipeReimportModal.tsx`, `src/renderer/components/recipes/RecipeDetail.tsx`, `CHANGELOG.md`; ripple tests `src/renderer/components/recipes/RecipeReimportModal.test.tsx`, `src/renderer/components/recipes/RecipeDetail.test.tsx`
- **Steps:**
  1. Export `type ReimportSelection = { ingredients: boolean; instructions: boolean }`; `onApply` becomes `(preview, selection) => Promise<void>`.
  2. Selection state resets to both true in `load`. Availability is `preview.ingredients.length > 0` and `(preview.instructions ?? []).length > 0` (the `??` covers an older remote server). Pass checked-and-available to `onApply`.
  3. Rebuild body and footer to the UI spec, removing the single `empty` branch.
  4. `handleApplyReimport` includes `ingredients` (same field mapping as today) and `instructions: preview.instructions` only when selected. Toast: `Recipe ingredients updated.` / `Recipe instructions updated.` / `Recipe ingredients and instructions updated.`
  5. Update modal tests:
     - add instructions to fixtures and saved steps to the recipe;
     - update loading text, button name and error string, including the negative assertion so it doesn't pass vacuously;
     - switch the empty-source `toBeDisabled` to `aria-disabled`.
     - Add: default checked; each single selection; neither blocks apply; one side missing, both ways; both missing; weights hidden when unchecked; writes locked; reset on reopen; selection kept after apply error.
  6. In `RecipeDetail.test.tsx`, uncheck each box in turn and assert the payload omits that key. Update CHANGELOG.
- **Acceptance:**
  - Only checked keys are sent; with none checked a click does nothing.
  - A section without source content can't be checked and shows its message; the other can still be replaced.
  - Checkboxes are named, and unavailable ones expose their reason through `aria-describedby`.
  - Tab order matches the spec with visible focus.
  - Footer and button stay anchored through loading, toggling, applying and failure.
  - Tokens only; nothing from the Avoid line.
- **UI check:** tests plus a class-name read-through; visual checks are manual (below).
- **Checks:** `npm run test -- src/renderer/components/recipes/RecipeReimportModal.test.tsx src/renderer/components/recipes/RecipeDetail.test.tsx --maxWorkers=2`, then `npm run typecheck`, then `npm run lint`.
- **docs:** CHANGELOG Unreleased "Added": rewrite the existing single-recipe re-import bullet to say you can replace ingredients, instructions or both after comparing them.

## Acceptance criteria (overall)
- You can replace instructions only, ingredients only, or both; the unchecked section is unchanged.
- A source with no steps never overwrites saved steps, and the same protection applies to ingredients.
- Titles from structured data, or bold lead-ins reaching the fallback, start the imported step without duplication.
- Custom gram weights carry over when ingredients are replaced and are untouched otherwise.
- Servings, times, title, description, tags, meals, ratings, last-made history and cook notes are unchanged.

## Checks (overall)
One at a time, at most 2 test workers, all exit 0: `npm run test -- --maxWorkers=2`, `npm run typecheck`, `npm run lint`, `npm run build`. `docs:check:ipc` is not needed because no IPC channel changes. Title handling is tested with hand-written snippets only, not real pages.

## Manual checks (owner)
Use a recipe you can afford to overwrite.
1. Put `https://playswellwithbutter.com/crispy-black-bean-tacos/` and `https://sugarspunrun.com/blondies-recipe/` in `tmp/ingestion/titles/urls.txt`, run `npm run recipe:reports -- tmp/ingestion/titles/urls.txt tmp/ingestion/titles/after`, and compare `instructions.final` and `instructions.source` with the pages. Tacos steps should start with lead-ins, none doubled.
2. In Electron (`npm run dev`), at 900×600 and a typical size, light and dark: try each selection and both unchecked, replace one section, confirm the other is unchanged, and repeat by keyboard only.
3. In the browser or on a phone at 320px and about 390px: no horizontal scroll, footer reachable.
4. In the detailed view, check that amounts added to a titled step read acceptably.

## Risks and open questions
- If a site's data has neither a step name nor the lead-in in the text, titles won't appear; the plan doesn't borrow them from the visible card.
- A truncated name without an ellipsis could produce a visible repeat.
- "Sauté the onion: … onion" may show the ingredient amount twice.
- Hand-edited steps are overwritten if Instructions stays checked.
- The markdown fallback can pick up tips or captions as steps.
- Meals without their own saved steps will show the new recipe steps; existing event checklists keep their copies.
- An older remote server would show "No steps were found": safe but misleading.
- Whether the blondies page needs its own parser fix is still open and doesn't block this.
- Optional follow-up, not planned: record the title rule in `.agents/skills/recipe-ingestion/SKILL.md`.

## Out of scope / do not touch
- Servings, times, title, description or tags.
- Styled titles, section groups or names, storage or Prisma changes.
- Picking individual steps or ingredients.
- Meal, event, rating, last-made and cook-note data.
- `planRecipeReimport`, `annotateInstructionSteps`, `sectionLines`, `ModalShell`, `Button`, `docs/DESIGN.md`, `docs/STYLE-GUIDE.md`.
- Site-specific parser branches and saved copies of web pages.

## Run log

### 1. Planned (2026-12-07)
- Planner: sonnet/medium (native). Scout: haiku (UI). plan_time: 3m40s. plan_usage: +5% session (approximate).

### 2. Implementer started (2026-12-08)
- Codex, requested gpt-6.1-terra / medium (from the user's instruction). Run run_8eab890b45af, dispatch ctx_099b42fee4df. Kept open.
- Usage before start: codex session 0%, weekly 33%.

### 3. Implementer report (2026-12-08)
- STATUS: done.
- PHASES: P1 luna_phase_1 (medium) done; P2 luna_phase_2 (medium) done; P3 luna_phase_3 (medium) done.
- FILES CHANGED: 11 (CHANGELOG.md, docs/recipe-ingestion-test-guide.md, recipe-service.ts and its ingest-parser and reimport tests, recipe-schemas.ts and test, RecipeDetail.tsx and test, RecipeReimportModal.tsx and test). Matches `git status`.
- CHECKS RUN (worker-reported): focused P1 39, P2 30, P3 38 passed; typecheck and lint passed; `npm run test -- --maxWorkers=2` passed (214 files, 1837 tests); `npm run build` passed; `git diff --check` passed; one nonfatal jsdom navigation notice.
- DEVIATIONS: follow-up review in P1 and P3 added missing regression coverage, accessibility links and in-flight close handling; one assertion in RecipeDetail.test.tsx now compares preview call counts before and after a locked click.
- OPEN ISSUES: manual checks pending (live source reports, Electron light/dark and keyboard, narrow browser/phone layout, titled-step amount readability); README screenshot capture not run.
- MODELS: orchestrator requested gpt-6.1-terra medium; phases requested gpt-6-luna medium; worker says runtime identity unverified. Orca effective launch: codex gpt-6.1-terra medium (matches request).
- cost: stage=implement harness=codex model=gpt-6.1-terra/medium time=46m29s usage=+14% session, +2% weekly

### 4. Reviewer started (2026-12-08)
- Antigravity gemini-4-neon / high, read-only Orca worker, dispatch ctx_44f2d4832457.
- Usage before start: Gemini weekly 20%, five-hour 4%.

### 5. Review round 1 (2026-12-08)
- Reviewer: Antigravity gemini-4-neon / high. Verdict: fixes-needed (0 blocker, 0 major, 3 minor).
- F1 (minor) RecipeDetail.test.tsx:434,662-664: re-import mocks are not reset in `afterEach`, which weakened a later assertion; one CRLF line ending in an LF file. Fix: `mockReset()` both mocks, restore `not.toHaveBeenCalled()`, save with LF.
- F2 (minor) recipe-service.ingest-parser.test.ts:520,547: the truncated-title case never reaches the mid-word branch, and the name-without-text case is untested. Fix: use `name: "Mix wel..."` and add `name: "Title only"` to the empty `HowToStep`.
- Dropped as a nitpick: F3, two near-duplicate apply-lock tests in RecipeReimportModal.test.tsx.
- Reviewer checks: focused tests passed (6 files, 107 tests), typecheck, lint, `git diff --check` passed. Not run: full suite, build, manual and visual checks.
- cost: stage=review harness=antigravity model=gemini-4-neon/high time=10m21s usage=+1% five-hour, +0% weekly (Gemini)

### 6. Fixes sent (2026-12-08)
- User chose: apply F1 and F2 (F3 not applied).
- Sent to the open implementer terminal as follow-up dispatch ctx_69a974fc8e82.
- Usage before send: codex session 20%, weekly 36%.

### 7. Fixes result (2026-12-08)
- STATUS: done. F1 and F2 fixed; nothing disputed; no product changes.
- PHASES: luna_fix_1 (requested gpt-6-luna medium) completed.
- CHECKS RUN (worker-reported): focused two-file run passed 60 tests; typecheck, lint, `git diff --check` passed; full suite passed (214 files, 1837 tests). Coordinator confirmed `git diff --check` passes and the same 11 files are changed.
- OPEN ISSUES: the plan's manual checks are still pending.
- MODELS: requested gpt-6.1-terra / gpt-6-luna medium; runtime identity unverified. Orca records no model for the follow-up dispatch (same terminal).
- cost: stage=fixes harness=codex model=n/a time=9m02s usage=+7% session, +1% weekly

### 8. Completed (2026-12-08)
- Built: re-import previews ingredients and instructions with a checkbox each and replaces only the checked ones; structured-data step titles become a text prefix.
- Files changed: 11 (as listed in entry 3). Docs updated: CHANGELOG.md, docs/recipe-ingestion-test-guide.md.
- Checks (worker-reported, after fixes): full suite 214 files / 1837 tests passed; typecheck, lint, `git diff --check` passed. Build passed in the implementation round and was not rerun after the test-only fixes.
- Review: one round; F1 and F2 applied, F3 skipped. No re-review.
- Open: manual checks (plan "Manual checks (owner)") pending; README screenshot capture not run.
- Models: requested codex gpt-6.1-terra / gpt-6-luna medium (subagent runtime identity unverified); reviewer antigravity gemini-4-neon high.
- Cost summary (size M):
  - plan: sonnet/medium, 3m40s, +5% session
  - implement: codex gpt-6.1-terra/medium, 46m29s, +14% session, +2% weekly
  - review: antigravity gemini-4-neon/high, 10m21s, +1% five-hour, +0% weekly
  - fixes: codex (model n/a), 9m02s, +7% session, +1% weekly
  - total time: 1h09m32s

<!-- run-log-end -->
