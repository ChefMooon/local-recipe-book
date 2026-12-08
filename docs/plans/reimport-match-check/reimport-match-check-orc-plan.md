---
name: reimport-match-check
type: orc-plan
status: COMPLETED
impl_time: 55m49s
impl_usage: +10% session, +2% weekly
models: [codex/gpt-6.1-terra, codex/gpt-6-luna]
source_brainstorm: none
planner: gemini-4-neon/low
implementer: codex gpt-6.1-terra
dispatch: ctx_60286fd5d4a8
created: 2026-12-08
phases: 2/2
size: M
files: 5
plan_time: 3m06s
plan_usage: +2% session, +1% weekly (antigravity, approximate)
---
# Plan: reimport-match-check

## Plan (approved)

### Summary
Compare saved recipe ingredients and instructions against the re-import preview in `RecipeReimportModal` using visible content (ignoring whitespace). Collapse matching sections behind a "Show comparison" toggle with no replace option, and replace the footer action with an up-to-date message and "Close" when nothing remains to replace. No server, parser, apply, or shared-contract changes are needed.

### Overview
| Phase | Goal | Files | Steps | parallel_safe | Effort | Size |
|---|---|---:|---:|---|---|---|
| P1 | Add pure visible-content comparison and formatting helpers with unit tests | 2 | 3 | no | low | S |
| P2 | Integrate per-section match states, collapsed comparison toggle, footer states, tests, and changelog | 3 | 6 | no | medium | M |

Size M · 2 phases · 5 files · 0 parallel_safe · longest chain P1 → P2 · risk low (client-only change in an existing modal with isolated comparison logic and existing Vitest coverage)

### Design decisions
- **Shared formatting and comparison module (`src/renderer/lib/reimport-match.ts`)**: Export `formatIngredientText`, `formatIngredientWeight`, `normalizeComparisonText`, `ingredientsMatchSource`, and `instructionsMatchSource` from one module so the modal's rendered lines and match check use the exact same formatting and cannot drift.
- **Whitespace-only normalisation**: `normalizeComparisonText(value)` trims and collapses internal whitespace (`value.trim().replace(/\s+/g, " ")`). Case and punctuation differences remain changes.
- **Shown-weight comparison rule**: Compare the formatted weight string shown on each side (`formatWeight(grams)` or `null`), ignoring whether the label is `"custom"`, `"carried"`, or `"parsed"`:
  - Saved ingredient shown weight: `userWeightGrams != null ? formatIngredientWeight(userWeightGrams) : parsedWeightGrams != null ? formatIngredientWeight(parsedWeightGrams) : null`.
  - Preview ingredient shown weight: `carriedUserWeight && userWeightGrams != null ? formatIngredientWeight(userWeightGrams) : parsedWeightGrams != null ? formatIngredientWeight(parsedWeightGrams) : null`.
  - If one side has `userWeightGrams` and the other has `parsedWeightGrams` that format to the same displayed weight (e.g. `283 g`), they match; if only one side shows a weight, they differ.
- **Empty source sections never match**: When `preview.ingredients.length === 0` or `preview.instructions.length === 0`, the corresponding match helper returns `false` even if the saved recipe also has an empty list, so unavailable sections always keep their existing message and never report as matching.
- **Apply payload omission**: Derive `ingredientsReplaceable = ingredientsAvailable && !ingredientsMatch` and `instructionsReplaceable = instructionsAvailable && !instructionsMatch`, and gate `ingredientsChecked` / `instructionsChecked` on `*Replaceable`. Matching sections are always `false` in `ReimportSelection`, so `RecipeDetail.tsx`'s `handleApplyReimport` omits them from `ReimportApplyInput` with no caller changes.
- **Up-to-date vs. both-unavailable footer**:
  - `upToDate = Boolean(preview) && !anyReplaceable && (ingredientsMatch || instructionsMatch)` (covers both-match and one-matches + one-not-found): footer shows `"Already matches the source. Nothing to replace."` and a single `"Close"` button (`variant="accent"`), enabled even when `writesLocked` is true.
  - `bothUnavailable = Boolean(preview) && !ingredientsAvailable && !instructionsAvailable`: keeps the existing `"Nothing to replace. Your saved recipe has not been changed."` message with `Cancel` and `aria-disabled="true"` `Replace Selected`, preserving existing behavior and tests.
- **Local collapse state**: Store `expandedComparison: { ingredients: boolean; instructions: boolean }` in modal state (default `{ ingredients: false, instructions: false }`), reset on open and retry. Do not use `CollapsibleSection` (which persists to `localStorage`).
- **UI spec**:
  - **Source:** `docs/STYLE-GUIDE.md` (app design system; `docs/DESIGN.md` is scoped to the event canvas and is not modified); Electron + browser web client; Tailwind CSS + semantic CSS custom properties from `src/renderer/globals.css`.
  - **Tokens and theme:** Reuse `--foreground`, `--card`, `--muted`, `--border`, `--ring`, `--destructive`, `--primary`, `--touch-target-min` (40px), `--touch-target-compact` (32px), `text-text-muted`, `rounded-card` (16px), `rounded-btn` (10px). Light and dark themes supported automatically via semantic tokens; no hard-coded colors and no invented success color token.
  - **Components:** Reuse `ModalShell` (`src/renderer/components/ui/ModalShell.tsx`), `Button` (`src/renderer/components/ui/button.tsx`), and `VisualIcon` (`src/renderer/components/ui/icon.tsx`) with `@phosphor-icons/react` icons (`CheckCircle`, `CaretDown`, `CaretUp`). No new dependencies or UI primitives.
    - Icon vs. text buttons: `"Show comparison"` / `"Hide comparison"` is a text-plus-icon ghost button (`variant="ghost"`, `size="sm"`, `min-h-[var(--touch-target-compact)]`) with `CaretDown` / `CaretUp` (`aria-hidden="true"`) because the action is section-specific and benefits from explicit text; `"Close"` in the up-to-date footer is a text button (`variant="accent"`); the modal header close button remains `ModalShell`'s icon-only `"Close dialog"` control. No tooltips needed since all new controls have visible text labels.
  - **Layout and sizes:** Existing `ModalShell` (`max-w-3xl`, scrollable body `max-h-[65dvh]`). Works from 320px minimum viewport (phone `<= 600px`) through 900x600 Electron minimum and desktop widths. Matching section header uses `flex flex-wrap items-center justify-between gap-2` so the status text and toggle wrap cleanly at 320px without horizontal overflow. Footer message container keeps `min-h-10` so switching between loading, up-to-date, and selection messages does not jump vertically. Expanding a matching section reveals the existing `grid gap-4 md:grid-cols-2` comparison block immediately below the header without shifting the header row.
  - **States:**
    - Matching section (collapsed, default): `CheckCircle` (`aria-hidden="true"`, `text-text-muted`) + `h3` section title + `"Matches the source."` (`text-sm text-text-muted`), right-aligned `"Show comparison"` button (`aria-expanded="false"`, `aria-controls="<section>-comparison"`). No checkbox. Parser warnings box still renders below if `preview.warnings.length > 0` (ingredients section).
    - Matching section (expanded): Same header with `"Hide comparison"` button (`aria-expanded="true"`), followed by `<div id="<section>-comparison">` containing the existing two-column comparison grid.
    - Changed / unavailable sections: Unchanged from current modal.
    - **Subtitle:** In the `upToDate` state (nothing replaceable and at least one section matches), `ModalShell` `subtitle` reads `` `Compared with the latest version from ${host}.` ``. All other states (loading, error, both-unavailable, and any replaceable state) keep `` `Choose what to replace with the latest version from ${host}.` ``.
    - Footer states:
      - `loading` / `error`: `footerLeft` empty; `Cancel` + disabled `Replace Selected`.
      - `applyError`: `role="alert"` error in `--destructive`; `Cancel` + `Replace Selected`.
      - `upToDate`: `"Already matches the source. Nothing to replace."`; single `"Close"` (`variant="accent"`, enabled).
      - `bothUnavailable`: `"Nothing to replace. Your saved recipe has not been changed."`; `Cancel` + `aria-disabled="true"` `Replace Selected`.
      - `writesLocked` (when `anyReplaceable`): `"Connect to the server to replace content."`; `Cancel` + `aria-disabled="true"` `Replace Selected`.
      - `!hasSelection` (when `anyReplaceable`): `"Select at least one section to replace."`; `Cancel` + `aria-disabled="true"` `Replace Selected`.
      - `hasSelection`: `"Will replace ingredients and instructions."` / `"Will replace ingredients only."` / `"Will replace instructions only."`; `Cancel` + `Replace Selected` (or `"Replacing..."` when `isApplying`).
  - **Interaction:** `ModalShell` traps focus and returns it to the `"Re-import"` trigger on close; Escape closes unless `isApplying`. Tab order: `ModalShell` close button → section controls in DOM order (checkbox for changed/unavailable sections, or `"Show comparison"`/`"Hide comparison"` toggle for matching sections) → footer buttons (`Close`, or `Cancel` then `Replace Selected`). Enter/Space toggles the comparison immediately with no animation delay.
  - **Accessibility:** WCAG 2.2 AA (4.5:1 text, 3:1 UI boundaries/focus). Matching state is communicated with text (`"Matches the source."`) and icon, never color or motion alone. Toggle buttons expose `aria-expanded` and `aria-controls`, with accessible names starting with the visible label (`"Show comparison for Ingredients"` / `"Hide comparison for Ingredients"` and `"Show comparison for Instructions"` / `"Hide comparison for Instructions"`). Do not add new `role="status"` elements so existing status announcements and `getByRole("status")` queries remain unambiguous.
  - **Content:** Use `"Matches the source."`, `"Already matches the source. Nothing to replace."`, and (in the `upToDate` state) `"Compared with the latest version from <host>."` — never `"correct"`. Keep all other existing copy verbatim, including `"Choose what to replace with the latest version from <host>."` in loading, error, both-unavailable, and replaceable states.
  - **Avoid:** Side-tab accent borders (colored left/right border on cards, alerts, callouts, or rows), gradient text, purple-blue or neon gradient fills, glassmorphism, nested cards, emoji as icons, and decorative glows, blobs, or uniform heavy rounding. No exceptions needed.

### Phases

#### P1: Pure comparison and formatting helpers
- **Goal:** Implement and unit-test visible-content ingredient and instruction comparison helpers.
- **depends_on:** none
- **Files:**
  - Create `src/renderer/lib/reimport-match.ts`
  - Create `src/renderer/lib/reimport-match.test.ts`
- **Steps:**
  1. Create `src/renderer/lib/reimport-match.ts` exporting:
     - `formatIngredientText(item: { quantity: number | null; unit: string | null; packageSizeLabel?: string | null; name: string }): string` (using `formatFraction` from `@/lib/fractions`, identical to the current `ingredientText` in `RecipeReimportModal.tsx`).
     - `formatIngredientWeight(grams: number): string` (using `fromGrams` from `@/lib/recipe-units`, identical to the current `formatWeight` in `RecipeReimportModal.tsx`).
     - `normalizeComparisonText(value: string): string` (`value.trim().replace(/\s+/g, " ")`).
     - `ingredientsMatchSource(saved: RecipePayload["ingredients"], preview: ReimportPreviewPayload["ingredients"]): boolean` (returns `false` when `preview.length === 0` or lengths differ; compares normalised `formatIngredientText` and shown formatted weight string at each index).
     - `instructionsMatchSource(saved: string[], preview: ReimportPreviewPayload["instructions"]): boolean` (returns `false` when `preview.length === 0` or lengths differ; compares normalised step text at each index).
  2. Create `src/renderer/lib/reimport-match.test.ts` covering:
     - Exact match and whitespace-only differences (leading/trailing spaces, tabs, multiple spaces, newlines) for both ingredients and instructions.
     - Order changes, length differences, capitalisation/punctuation differences, quantity/unit/packageSizeLabel/name changes.
     - Shown weight matching across `"custom"` (`userWeightGrams`), `"carried"` (`carriedUserWeight` + `userWeightGrams`), and `"parsed"` (`parsedWeightGrams`), including rounding to the same formatted weight vs. different weights vs. one side missing a weight.
     - Non-visible fields (`group`, `notes`, `parseRaw`, `parseConfidence`) ignored.
     - Empty preview list always returning `false` (even when saved list is also empty).
  3. Run the unit tests to confirm all cases pass.
- **Acceptance criteria:**
  - `ingredientsMatchSource` and `instructionsMatchSource` match visible content ignoring whitespace and return `false` for empty previews, order changes, case/punctuation changes, or shown-weight differences.
  - Non-visible fields (`group`, `notes`, weight source label) do not cause false mismatches.
- **Checks:**
  - `npx vitest run src/renderer/lib/reimport-match.test.ts`
- **parallel_safe:** no
- **effort:** low
- **docs:** none

#### P2: Modal match-check UI, footer states, tests, and changelog
- **Goal:** Update `RecipeReimportModal` to collapse matching sections behind a toggle, omit matching sections from replacement, show the up-to-date footer with "Close" when nothing remains to replace, add modal tests, and update `CHANGELOG.md`.
- **depends_on:** P1
- **ui:** yes
- **Files:**
  - Modify `src/renderer/components/recipes/RecipeReimportModal.tsx`
  - Modify `src/renderer/components/recipes/RecipeReimportModal.test.tsx`
  - Modify `CHANGELOG.md`
  - Ripple tests (verify, no expected fixture changes): `src/renderer/components/recipes/RecipeDetail.test.tsx`
- **Steps:**
  1. In `src/renderer/components/recipes/RecipeReimportModal.tsx`, replace local `ingredientText` and `formatWeight` with `formatIngredientText` and `formatIngredientWeight` from `@/lib/reimport-match`, and import `ingredientsMatchSource` and `instructionsMatchSource`, plus `CaretDown`, `CaretUp`, `CheckCircle` from `@phosphor-icons/react` and `VisualIcon` from `@/components/ui/icon`.
  2. Compute `ingredientsMatch`, `instructionsMatch`, `ingredientsReplaceable`, `instructionsReplaceable`, `anyReplaceable`, `upToDate`, and `bothUnavailable`. Gate `ingredientsChecked` and `instructionsChecked` on `*Replaceable` so matching sections can never be selected or passed as `true` to `onApply`.
  3. Add `expandedComparison` state (`{ ingredients: false, instructions: false }`) and reset it in `load()`.
  4. Render matching sections with:
     - Header row (`flex flex-wrap items-center justify-between gap-2`): `h3` with section title + inline `CheckCircle` (`aria-hidden="true"`, `text-text-muted`) and `"Matches the source."` (`text-sm text-text-muted`); right-aligned `Button` (`variant="ghost"`, `size="sm"`, `type="button"`, `aria-expanded`, `aria-controls`, `aria-label` starting with `"Show comparison"` / `"Hide comparison"`) with `CaretDown` / `CaretUp`.
     - Comparison grid hidden by default and rendered inside `<div id="ingredients-comparison">` / `<div id="instructions-comparison">` only when expanded.
     - Parser warnings (`preview.warnings`) still rendered in the ingredients section when `ingredientsMatch` is `true` (even while collapsed), while kept/removed custom weight lists stay hidden because `ingredientsChecked` is `false`.
  5. Update the modal subtitle and footer logic for all states in the UI spec:
     - When `upToDate` is `true`: `ModalShell` `subtitle` reads `` `Compared with the latest version from ${host}.` ``; `footerLeft` shows `"Already matches the source. Nothing to replace."` and `footerRight` renders only `<Button onClick={onClose} type="button" variant="accent">Close</Button>`.
     - All other states (`loading`, `error`, `bothUnavailable`, and any replaceable state) keep `` `Choose what to replace with the latest version from ${host}.` `` as the subtitle, and preserve existing footer messages and buttons for `bothUnavailable`, `writesLocked`, `!hasSelection`, `hasSelection`, `applyError`, `loading`, and `error`.
  6. Add tests in `src/renderer/components/recipes/RecipeReimportModal.test.tsx` covering:
     - Both sections match: subtitle reads `"Compared with the latest version from example.com."`, up-to-date message, `"Close"` button (no `"Replace Selected"` or `"Cancel"`), comparisons hidden by default, `"Show comparison"` / `"Hide comparison"` toggles reveal/hide comparisons with `aria-expanded`, clicking `"Close"` calls `onClose`.
     - One section matches and one differs: subtitle remains `"Choose what to replace with the latest version from example.com."`, matching section collapsed with no checkbox, differing section checked and replaceable, applying sends `false` for the matching section and `true` for the differing section.
     - One section matches and the other is not found on the source page: subtitle reads `"Compared with the latest version from example.com."`, unavailable section keeps its message and is not reported as matching; footer shows up-to-date message and `"Close"`.
     - Loading, error, and both-unavailable states keep `"Choose what to replace with the latest version from example.com."`.
     - Whitespace-only differences count as a match; parser warnings still render when ingredients match and comparison is collapsed.
     - Up-to-date state with `writesLocked={true}` still shows the up-to-date message and enabled `"Close"` button.
  7. Add a concise entry under `## [Unreleased]` → `### Changed` in `CHANGELOG.md` noting that recipe re-import now detects sections that already match the source and collapses them behind a comparison toggle.
- **Acceptance criteria:**
  - Both sections match: modal subtitle reads `"Compared with the latest version from <host>."`, footer shows `"Already matches the source. Nothing to replace."` and a single `"Close"` button (no `"Replace Selected"`), and both comparisons are hidden until toggled.
  - One matches and one differs: modal subtitle remains `"Choose what to replace with the latest version from <host>."`, matching section is collapsed with no checkbox and omitted from `onApply`; differing section remains replaceable.
  - One matches and the other is unavailable: modal subtitle reads `"Compared with the latest version from <host>."`, unavailable section keeps its existing message and is never reported as matching; footer shows up-to-date message and `"Close"`.
  - Loading, error, and both-unavailable states keep `"Choose what to replace with the latest version from <host>."` as the modal subtitle.
  - Parser warnings remain visible when ingredients match and comparison is collapsed.
  - UI & accessibility: Tab reaches every control in order with visible focus; toggles expose `aria-expanded` and `aria-controls` with accessible names starting with `"Show comparison"` / `"Hide comparison"`; matching state is not conveyed by color or motion alone; no hard-coded colors (semantic tokens only); no pattern from the UI spec's Avoid line; footer message container stays anchored (`min-h-10`) across loading → loaded → up-to-date transitions.
  - All existing re-import tests in `RecipeReimportModal.test.tsx` and `RecipeDetail.test.tsx` continue to pass.
- **Checks:**
  - `npx vitest run src/renderer/components/recipes/RecipeReimportModal.test.tsx src/renderer/components/recipes/RecipeDetail.test.tsx`
  - UI check: run `npm run dev:web` (or `npm run dev`), open a saved imported recipe's Re-import modal at 320px and 1280px in light and dark themes to verify matching collapsed/expanded states and footer layout (or mark "visual check not run" if no browser/app run is available in the worker environment).
- **parallel_safe:** no
- **effort:** medium
- **docs:** `CHANGELOG.md` (`Unreleased` → `Changed`)

### Acceptance criteria (overall)
- Both sections match: modal subtitle reads `"Compared with the latest version from <host>."`, user sees `"Already matches the source. Nothing to replace."` and `"Close"`, with comparisons hidden until `"Show comparison"` is clicked.
- One section matches and one differs: modal subtitle remains `"Choose what to replace with the latest version from <host>."`, matching section is collapsed with no replace option, and only the differing section can be replaced (matching section omitted from apply payload).
- Differences in spacing alone count as a match; differences in case, punctuation, order, or shown weight count as changes.
- A section not found on the source page keeps its current message and is never reported as matching; if the other section matches, the modal subtitle reads `"Compared with the latest version from <host>."` and the footer shows the up-to-date message and `"Close"`. Loading, error, and both-unavailable states keep `"Choose what to replace with the latest version from <host>."`.
- Parser warnings still show when ingredients match.
- Existing re-import tests pass and new tests cover all match states.

### Checks (overall)
- `npm run test` — all Vitest suites pass.
- `npm run typecheck` — TypeScript compiles with zero errors.
- `npm run lint` — ESLint passes with zero errors.
- `npm run build` — web and Electron builds succeed.

### Manual checks (owner)
1. Start the app (`npm run dev` or `npm run dev:web`), open an imported recipe, and click **Re-import**:
   - Against an unchanged source: verify both sections show `"Matches the source."`, comparisons are hidden until **Show comparison** is clicked, and the footer shows `"Already matches the source. Nothing to replace."` with **Close**.
   - After editing one ingredient or one step locally: verify only the edited section has a checkbox and comparison open by default, while the unchanged section is collapsed; click **Replace Selected** and confirm only the changed section is replaced.
   - Resize to a narrow viewport (~360px) and toggle light/dark themes to verify wrapping and contrast.

### Risks and open questions
- **Risks:**
  - Low: `RecipeDetail.test.tsx` re-import tests use fixtures where saved recipe (`Chicken`) differs from preview (`New` / `New step`), so they should not be invalidated; P2 runs `RecipeDetail.test.tsx` as a ripple check to confirm.
  - Low: `docs/ARCHITECTURE.md` was not modified because no process boundary, IPC channel, or API contract changes.
- **Open questions:** none.

### Out of scope / do not touch
- Highlighting individual changed lines.
- Checking for source changes before the modal is opened.
- Server preview/apply logic, parser behavior, custom-weight carry logic, or shared schemas (`src/main/`, `src/shared/`).
- Fixing the clearing of ingredient groups on replace (parked).
- `docs/DESIGN.md` and `docs/ARCHITECTURE.md`.

## Run log
### 1. Planned (2026-12-08)
- Planner: gemini-4-neon, low effort (Antigravity worker), one revision (up-to-date subtitle).
- plan_time: 3m06s
- plan_usage: +2% session, +1% weekly (antigravity, approximate)
- Scouts: one UI scout (Claude haiku); the planner read the repo directly.

### 2. Implementer started (2026-12-08)
- Requested: codex, gpt-6.1-terra, medium (user pick; orchestrator with gpt-6-luna subagents).
- Run run_3c4327f07f4b, dispatch ctx_60286fd5d4a8, task task_a0e99f2f1050, kept open.
- Usage before start: codex session 36%, weekly 38%.

### 3. Implementer report (2026-12-08)
- STATUS: done.
- PHASES: P1 luna_phase_1 (gpt-6-luna low) done; P2 luna_phase_2 (gpt-6-luna medium) done. Subagent models are as requested; the worker says runtime model and effort are unverified.
- FILES CHANGED: src/renderer/lib/reimport-match.ts (new), src/renderer/lib/reimport-match.test.ts (new), RecipeReimportModal.tsx, RecipeReimportModal.test.tsx, CHANGELOG.md.
- CHECKS RUN: helper tests 5/5 pass; modal and RecipeDetail tests 42/42 pass; typecheck, lint, build pass (chunk-size and Prisma warnings); full test 215 files / 1846 tests pass; git diff --check pass (CRLF warning). One earlier full-suite run was stopped without a result and one was interrupted to fix an acceptance gap.
- DEVIATIONS: no ripple-test updates; P2 needed a second review follow-up (both-unavailable locked footer).
- OPEN ISSUES: manual checks pending (unchanged and locally edited recipes, replacement behavior, keyboard focus, 320px and 1280px light/dark layouts); README screenshot capture not run.
- cost: stage=implement harness=codex model=gpt-6.1-terra/medium time=47m53s usage=+10% session, +2% weekly

### 4. Review round 1 (2026-12-08)
- Reviewer: antigravity gemini-4-neon high, dispatch ctx_f1f1744d013e. VERDICT: fixes-needed (2 minor).
- F1 minor, RecipeReimportModal.tsx:86-94: matching section header puts the icon and "Matches the source." in the right-hand wrapper with the toggle, and leaves an empty wrapper when not matching. The UI spec and P2 step 4 put them with the h3 on the left and only the toggle on the right.
- F2 minor, reimport-match.test.ts:45: missing instructionsMatchSource([], []) case (P1 step 2).
- Dropped: nothing.
- Checks: targeted tests 47/47, typecheck, lint, git diff --check pass. Not run: full suite, build, visual checks.
- cost: stage=review harness=antigravity model=gemini-4-neon/high time=8m50s usage=+0% session

### 5. Fixes sent (2026-12-08)
- User chose: apply all (F1, F2). Sent to the open Codex implementer as follow-up dispatch ctx_deb6e9b3e99a.
- Usage before send: codex session 47%, weekly 40%.

### 6. Fix result (2026-12-08)
- STATUS: done. F1 and F2 fixed; nothing disputed.
- PHASES: luna_fix_1 (gpt-6-luna low requested; runtime unverified).
- CHECKS RUN: helper 5/5, modal 18/18, typecheck, lint, full suite 215 files / 1846 tests, git diff --check: pass. One invocation with an unsupported --minWorkers flag was rerun correctly.
- OPEN ISSUES: manual checks pending (320px layout and the owner visual and interaction checks).
- cost: stage=fixes harness=codex model=n/a time=7m56s usage=+3% session

### 7. Final summary (2026-12-08)
- Built: re-import preview detects sections that already match the saved recipe, collapses them behind "Show comparison", and shows an up-to-date footer with Close when nothing can be replaced.
- Files: src/renderer/lib/reimport-match.ts, reimport-match.test.ts, RecipeReimportModal.tsx, RecipeReimportModal.test.tsx, CHANGELOG.md.
- Checks (worker-reported, after fixes): full suite 215 files / 1846 tests, typecheck, lint pass. Build passed before the fix round and was not rerun after it.
- Review: one round, 2 minor findings, both applied; no re-review (user choice).
- Open: manual UI checks (320px and 1280px, light and dark, keyboard focus, replacement behavior); README screenshot capture not run.
- Models: gpt-6.1-terra medium (launched); gpt-6-luna subagents (requested, runtime unverified); gemini-4-neon high (review).

Cost summary (plan size M)
- plan: antigravity gemini-4-neon/low, 3m06s, +2% session, +1% weekly
- implement: codex gpt-6.1-terra/medium, 47m53s, +10% session, +2% weekly
- review: antigravity gemini-4-neon/high, 8m50s, +0% session
- fixes: codex model n/a, 7m56s, +3% session
- total time: 1h07m45s

<!-- run-log-end -->
