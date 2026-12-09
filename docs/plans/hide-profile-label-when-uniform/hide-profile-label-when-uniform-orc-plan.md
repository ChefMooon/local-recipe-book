---
name: hide-profile-label-when-uniform
type: orc-plan
status: COMPLETED
impl_time: ~16m (implement) + fix n/a
impl_usage: +7% session (approx.)
models: [codex/gpt-6.1-terra, codex/gpt-6-luna, antigravity/gemini-4-neon (review)]
source_brainstorm: none
planner: sonnet/low
implementer: codex gpt-6.1-terra
dispatch: ctx_be5c33ba2bd5
created: 2026-12-09
phases: 3/3
size: M
files: 7
plan_time: 2m07s
plan_usage: +4% session (approx.)
---
# Plan: hide-profile-label-when-uniform

## Plan (approved)

**Summary:** Hide the profile label in Week day headers and Month cells when every visible day resolves to the same profile, and show it as before when profiles vary. A shown Week chip becomes single-line with an ellipsis and smaller type on narrow screens. A small shared helper in `calendar.ts` decides "uniform" for both views.
**Alignment:** not checked (no VISION/STRATEGY).

### Scope (from brainstorm, chat-only)
- Goal: on mobile the Week view's per-day profile chip wraps ("DEFAULT" breaks onto a second row) and repeats the same word seven times for single-profile users. Show profile labels only when they carry information.
- In scope: Week chip and Month start-of-profile marker hidden when all visible days share one profile (Week: shown on every day when profiles vary, nowrap + ellipsis, tighter mobile type; Month: same rule), all screen sizes.
- Keep unchanged: Week accent bar, Month cell top accent line, sr-only range/description text, "Not in profile" slot label, month popover chip, Day view.
- Out of scope: Day view, legend/highlight, dot-only chip, renaming/truncating profile data, schema.

### Overview

| id | goal | files | steps | parallel_safe | effort | size |
|---|---|---|---|---|---|---|
| P1 | Uniform-profile helper plus unit test | 2 | 4 | yes | low | S |
| P2 | Week view: hide chip when uniform, nowrap chip CSS, update tests | 3 | 7 | no | medium | M |
| P3 | Month view: hide marker when uniform, add test, changelog | 3 | 5 | no | low | M |

Size M · 3 phases · 7 files · 1 parallel_safe · longest chain P1 → P2 → P3 · risk low (presentation-only change; the only shared surface is the new pure helper).

`files` = `calendar.ts`, `calendar.test.ts`, `WeekView.tsx`, `meal-plan.module.css`, `ProfileViews.test.tsx`, `MonthView.tsx`, `CHANGELOG.md`. P3 depends on P2 (both edit `ProfileViews.test.tsx`); P2 and P3 depend on P1.

### Design decisions

- **Uniform rule.** Add `export function hasMultipleProfiles(contexts: MealTypeProfileContext[]): boolean` to `src/renderer/lib/calendar.ts`: true when the contexts contain two or more distinct `profile.id` values. Needs no new data.
- **Week input.** Use `dayProfileContexts` (the 7 visible days). Compute `showProfileChip = hasMultipleProfiles(dayProfileContexts)` next to the existing memo.
- **Month input.** Use only real days 1..daysInMonth (leading/trailing cells are `monthCellEmpty` placeholders with no date or profile). Compute `showProfileMarkers` before the grid with `hasMultipleProfiles(Array.from({length: daysInMonth}, (_, i) => getMealTypeProfileContext(new Date(year, month, i + 1), mealTypeProfiles)))`, in a `useMemo` keyed on year, month, daysInMonth and mealTypeProfiles (about 31 cheap calls).
- **Unknown resolved: `isProfileStart` on day 1.** It is `previousProfile.id !== profile.id`, so it is false on day 1 when a run began in the previous month. Keep that behavior; the grid-wide rule only gates marker rendering. Showing a carried-over name on day 1 is a behavior change outside scope (open question).
- **Month gate.** Render marker text only when `showProfileMarkers && isProfileStart`. Keep the empty `monthProfileMarker` span in both cases; its `min-height: 0.8rem` is the stable slot so cell height does not change. Rejected: removing the span (cell layout would depend on data).
- **Keep `monthCellProfileStart` and `isProfileStart` untouched** (cell top accent line and aria text "Profile starts today" unchanged).
- **Week hidden chip.** Do not render the chip `span` when `showProfileChip` is false. Keep the `sr-only` range/description text: when hidden and a `rangeLabel` or `description` exists, render only `<span className="sr-only">{rangeLabel ?? description}</span>`, without the profile name, so "no profile text appears" is testable. The accent bar `weekDayHeaderAccent` is unchanged.
- **Week header height.** A hidden chip removes about 0.45rem margin plus one line (about 1.4rem) from the header. All 7 headers shrink together (week-wide rule), so no per-day misalignment. Accept the shift; cheaper than reserving an empty slot. Grid rows are auto-sized.
- **Week CSS, scoped to `.weekProfileChip`.** Replace `overflow-wrap: anywhere; white-space: normal` with `white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0`. Because the chip is `inline-flex`, use `display: flex; max-width: 100%; width: fit-content` so ellipsis applies. If ellipsis does not engage on the flex box, wrap the name in `<span className={styles.weekProfileChipText}>` carrying the three properties and `min-width: 0`; do this only if the visual check shows it is needed.
- **Narrow-screen chip.** In the existing `max-width: 768px` and `480px` blocks (which already shrink `.weekDayHeader`): at 768px `font-size: 0.75rem; letter-spacing: 0.03em; padding: 0.18rem 0.4rem`; at 480px `font-size: 0.7rem; letter-spacing: 0.02em; padding: 0.16rem 0.34rem; margin-top: 0.3rem`. Inside STYLE-GUIDE's 0.65-0.78rem metadata range. Uppercase stays; existing 14% `color-mix` background and `--profile-accent` border stay.
- **Hover/tooltip.** Add `title={profile.name}` on the chip so an ellipsized name is recoverable by hover or long-press. Not an icon-only action, so no Radix tooltip.
- **Muting.** `isProfileMuted` and `weekProfileMuted` untouched.
- **Documentation.** `docs/DESIGN.md` and `docs/STYLE-GUIDE.md` unchanged. `CHANGELOG.md` `[Unreleased]` entry goes under `### Changed` (create if absent).
- **No dot-only variant** (out of scope).

#### UI spec
- **Source.** `docs/DESIGN.md` (semantic tokens from `src/renderer/globals.css`, no one-off colors, 999px pills, phone breakpoint 600, min viewport 320px, WCAG 2.2 AA, no state by color alone) and `docs/STYLE-GUIDE.md` ("Pill badges and tiny labels stay within 0.65rem to 0.75rem"). Platform: Electron renderer and browser client. Styling: CSS Modules (`meal-plan.module.css`) plus `globals.css` variables.
- **Tokens and theme.** Reuse the existing `--profile-accent` (set inline from the profile accent) and the existing `color-mix` background. No new colors or tokens; no hard-coded values beyond font-size, padding and letter-spacing scalars matching neighboring rules. Light/dark come from existing tokens.
- **Components.** Reuse the Week chip and Month marker. Create nothing, add no dependency.
- **Layout and sizes.** Week chip: one line, max-width 100% of the header cell (min column 96px at 480px), ellipsis on overflow. Week header height: with one profile the chip is absent and all seven headers are shorter together; with several profiles all keep the chip, so board height is as before. Month stable slot: `monthProfileMarker` keeps `min-height: 0.8rem` empty or filled, so cell height does not change. Minimum supported size 320px; Week keeps its horizontal overflow (board min-width 760px at 480px). Month markers (nowrap + ellipsis at 0.54rem) unchanged.
- **States.** Uniform, mixed, muted (highlighted profile), today, and the untouched "Not in profile" slot label.
- **Interaction.** None added; the chip is not interactive. `title` gives desktop hover text and is not a hover-only affordance since the name is also in aria text.
- **Accessibility.** Existing 4.5:1 contrast unchanged. `sr-only` range/description preserved when the chip is hidden. Month aria labels still say "Active profile X". A single-profile week's name remains available in the profile legend and aria labels.
- **Content.** Profile names unchanged in data; visual truncation is ellipsis only. No new copy.
- **Avoid.** Side-tab accent borders, gradient text or neon gradients, glassmorphism, nested cards, emoji as icons, decorative glows, uniform heavy rounding. None introduced; the pill radius is the existing one.

### Phases

#### P1: uniform-profile helper
- ui: no · depends_on: none · parallel_safe: yes · effort: low · size S
- Files: modify `src/renderer/lib/calendar.ts`, `src/renderer/lib/calendar.test.ts`. No barrel. No ripple tests.
- Steps:
  1. Add `hasMultipleProfiles(contexts)` after `getMealTypeProfileContexts` in `calendar.ts`: `new Set(contexts.map(c => c.profile.id)).size > 1`.
  2. Read the existing `calendar.test.ts` setup and reuse its profile fixtures if present; otherwise build minimal `MealTypeProfilePayload` objects as the file does.
  3. Add tests: empty array returns false; one profile across days returns false; two profiles return true (use `getMealTypeProfileContexts` with a default profile plus a profile with a date range).
  4. Check the exports and types compile.
- Acceptance: helper exported and pure; the three cases pass.
- Checks: `npx vitest run src/renderer/lib/calendar.test.ts`; `npm run typecheck`.
- docs: none.

#### P2: Week view
- ui: yes · depends_on: P1 · parallel_safe: no · effort: medium · size M
- Files: modify `src/renderer/components/meal-plan/WeekView.tsx` (~273-276 and ~771-787), `src/renderer/components/meal-plan/meal-plan.module.css` (`.weekProfileChip` ~1634 plus the 768px and 480px media blocks), `src/renderer/components/meal-plan/ProfileViews.test.tsx` (~365-377 and ~396).
- Ripple tests: `ProfileViews.test.tsx` line 396 asserts "Default" in the single-profile custom-label test; the chip is no longer rendered. Check whether "Default" still appears elsewhere (e.g. the slot label at `WeekView.tsx:864`) and either remove that assertion or assert no `weekProfileChip` match. Lines 365-377 (mixed week) stay valid (two profiles). Grep other test files for `weekProfileChip` or week header text (scout found none besides this file).
- Steps:
  1. Import `hasMultipleProfiles`. After `dayProfileContexts`, add `const showProfileChip = hasMultipleProfiles(dayProfileContexts);`.
  2. In the header, render the chip only when `showProfileChip`, with `title={profileContext.profile.name}`. Otherwise render only the sr-only range/description span when one exists.
  3. In the CSS, change `.weekProfileChip` to nowrap with ellipsis per the design decisions. Add the 768px and 480px overrides in the existing media blocks (read the selectors near lines ~1801, ~1857, ~1891 before inserting).
  4. Update the line-396 assertion as above.
  5. Add a test: a single-profile week has no element with class `weekProfileChip`, and the 7 `weekDayHeaderAccent` bars still render.
  6. Add a test: a single-profile week whose profile has a description or range still has its sr-only text, with no profile name. Use a fixture with a `rangeLabel` if one exists; otherwise skip and note it.
  7. Add a test: a mixed week renders a chip on all 7 headers, not only on profile-start days.
- Acceptance:
  - Single profile: no profile text in any Week day header.
  - Several profiles: a chip on all 7 days; the chip never wraps (CSS nowrap).
  - Accent bar and sr-only text preserved.
  - Tokens only, no hard-coded colors, no pattern from the Avoid line.
- UI check: `npm run dev:web`; view Week at 320px, 360px and a typical desktop width, light and dark, with one profile and with two (the second with a date range); screenshot if a tool is available, else "visual check not run". Confirm headers shrink uniformly, the chip stays on one line, and a long name gets an ellipsis.
- Checks: `npx vitest run src/renderer/components/meal-plan/ProfileViews.test.tsx`; `npm run typecheck`; `npm run lint`.
- docs: none (changelog in P3).

#### P3: Month view and changelog
- ui: yes · depends_on: P1, P2 · parallel_safe: no · effort: low · size M
- Files: modify `src/renderer/components/meal-plan/MonthView.tsx` (~225-275), `src/renderer/components/meal-plan/ProfileViews.test.tsx` (add a test; no edits to existing assertions), `CHANGELOG.md`.
- Ripple tests: month assertions at `ProfileViews.test.tsx` L461-466 and L774-777 are aria-label and popover text, so should be unaffected; verify by running the file. If any month test looks for marker text on a single-profile grid, update it.
- Steps:
  1. Import `hasMultipleProfiles`. Compute `showProfileMarkers` once before the grid as in the design decisions, using `useMemo` or a plain computation consistent with the file's current hooks.
  2. Change the marker text to `{showProfileMarkers && profileContext.isProfileStart ? profileContext.profile.name : ""}`. Keep the span so the slot stays stable.
  3. Add tests: a single-profile month renders `.monthProfileMarker` elements with empty text (no "Default" marker text); a month with a profile starting mid-month still shows the start marker text.
  4. Add to `CHANGELOG.md` under `[Unreleased]` a `### Changed` section if absent, with the bullet: "Meal plan Week and Month views hide the profile label when every visible day uses the same profile, and the Week profile chip no longer wraps on narrow screens."
  5. Re-run the P2 tests, since both phases share the file.
- Acceptance:
  - Single-profile month: no marker text. Multi-profile month: start markers as before.
  - Top accent line, aria labels and popover unchanged; month cell height unchanged.
  - Tokens only, no Avoid-line pattern.
- UI check: as P2, for Month at 320px and desktop, light and dark, single and mixed profiles.
- Checks: `npx vitest run src/renderer/components/meal-plan/ProfileViews.test.tsx`; `npm run typecheck`; `npm run lint`.
- docs: CHANGELOG Unreleased `### Changed` entry as above.

### Acceptance criteria (overall)
- With a single profile, no profile text appears in Week day headers or Month cells, on mobile and desktop.
- With several profiles, Week shows a chip on all 7 days on one line with ellipsis, and Month shows start markers as before.
- No wrapping of profile text at about 360px.
- Accent bar, cell accent line, sr-only and aria text, the "Not in profile" label, the popover and the Day view are unchanged.
- Existing and new tests pass; typecheck and lint pass.

### Checks (overall)
Run once at the end: `npm run test`; `npm run typecheck`; `npm run lint`; `npm run build:web`.

### Manual checks (owner)
1. Run `npm run dev:web`, or Electron with `npm run dev`.
2. With a single profile: open Week and Month at about 360px and on desktop, light and dark. Confirm no profile text, a shorter Week header, and unchanged Month cell height.
3. With two profiles, one with a date range inside the visible week and month: confirm the Week chip is on every day, on one line, with an ellipsis for a long name, and that Month start markers appear.
4. Confirm the Day view is unchanged.
5. Decide whether to run `npm run capture:readme-screenshots` (recommended: Week and Month visibly change; screenshots live in the README picture block).

### Risks and open questions
- Open question (non-blocking): when a month's run began in the previous month, day 1 shows no marker even if later days show markers for other profiles. Existing behavior, kept. Should day 1 show the carried-over name when the grid is mixed?
- Risk: ellipsis may not engage on an inline-flex chip; fallback is an inner text span, to be confirmed in the visual check.
- Risk: `ProfileViews.test.tsx` line 396 may find "Default" in a slot label rather than the chip; check what the node is before editing.
- Unverified: `calendar.test.ts` fixture shape, the CSS media-block selectors at about lines 1801, 1857 and 1891, and whether an sr-only fixture has a range or description.

### ADR candidates
None (no `docs/decisions/`).

### Out of scope / do not touch
Day view, profile legend and highlight behavior, a dot-only chip, truncating or renaming profile data, any schema or data change, the Month popover chip, `docs/DESIGN.md`, `docs/STYLE-GUIDE.md`, and any commit.

## Run log

### 1. Planned (2026-12-09)
- Planner: claude sonnet, low effort (native subagent)
- plan_time: 2m07s (UI scout haiku 1m08s + planner 59s)
- plan_usage: +4% session (approx.; also counts other sessions and review time)
- Scouts: Explore (haiku)

### 2. Implementer started (2026-12-09)
- Requested: codex gpt-6.1-terra medium (default, confirmed on card); dispatch ctx_be5c33ba2bd5, run run_f91e52d3b51d
- Pre-start usage (codex): session 62%, weekly 74%
- Finalize: manual (no finalize=auto opt-in)

### 3. Implementer report (2026-12-09)
- STATUS: done. PHASES: P1 luna_phase_1 (low), P2 luna_phase_2 (medium), P3 luna_phase_3 (low), all succeeded.
- FILES CHANGED: calendar.ts, calendar.test.ts, WeekView.tsx, meal-plan.module.css, MonthView.tsx, ProfileViews.test.tsx, CHANGELOG.md (confirmed by git diff --stat, 7 files).
- CHECKS RUN: calendar and ProfileViews focused tests pass; typecheck, lint pass; full `npm run test` pass (215 files, 1850 tests); `npm run build:web` pass.
- DEVIATIONS: ProfileViews custom-label assertion changed from "Default" present to absent (anticipated by plan).
- OPEN ISSUES: manual visual checks pending (360px/desktop, light/dark, ellipsis unverified); README screenshot regeneration is the owner's call.
- Launched: codex gpt-6.1-terra/medium as requested.
- cost: stage=implement harness=codex model=gpt-6.1-terra/medium time=~16m usage=+7% session (approx.)

### 4. Review started (2026-12-09)
- Reviewer: antigravity gemini-4-neon high (Orca worker), dispatch ctx_7dce0b3d172a. Pre-start usage: Gemini weekly 49%.

### 5. Review round 1 (2026-12-09)
- Reviewer: antigravity gemini-4-neon high. VERDICT: fixes-needed. Checks it ran: focused tests (49), typecheck, lint pass. Visual checks unverified.
- F1 (major, meal-plan.module.css:1634-1656): `.weekProfileChip` is `display: flex`; `text-overflow: ellipsis` does not apply to a flex container's text, and `justify-content: center` clips both ends of a long name with no ellipsis. Fix: `display: block; margin: 0.45rem auto 0` (keep max-width/width fit-content/overflow/ellipsis/nowrap), or an inner `weekProfileChipText` span.
- F2 (major, same lines): block-level flex with `width: fit-content` and no auto side margins left-aligns the chip under the centered header. Same fix as F1.
- Distilled to one fix (F1 and F2 share a root cause). Verified against the CSS by the coordinator. Dropped: none.
- cost: stage=review harness=antigravity model=gemini-4-neon/high time=n/a usage=n/a

### 6. Fixes sent (2026-12-09)
- User chose: apply fix (F1+F2, CSS chip rule). Sent to implementer ctx_be5c33ba2bd5 with a Luna delegation instruction.

### 7. Fix round 1 result (2026-12-09)
- STATUS: done. luna_fix_1 (low). `.weekProfileChip` now `display: block; margin: 0.45rem auto 0` (confirmed in the file); responsive overrides kept. ProfileViews tests (27), typecheck, lint pass; no full suite re-run. No deviations.
- Open: manual visual checks pending; README screenshot decision is the owner's.
- cost: stage=fixes harness=codex model=gpt-6.1-terra/medium time=n/a usage=n/a

### 8. Final summary (2026-12-09)
- Built: `hasMultipleProfiles` helper; Week chip hidden when one profile (sr-only text kept, `title` on the chip, nowrap/ellipsis, smaller narrow-screen type); Month markers hidden when one profile (slot kept); tests; CHANGELOG entry.
- Files: calendar.ts, calendar.test.ts, WeekView.tsx, MonthView.tsx, meal-plan.module.css, ProfileViews.test.tsx, CHANGELOG.md.
- Checks: full `npm run test` (1850) pass, typecheck, lint, `build:web` pass after implementation; after the fix only ProfileViews tests, typecheck, lint were rerun (pass). Not run: visual checks.
- Review: one round (antigravity); F1 and F2 (one CSS root cause) applied; no re-review.
- Open: manual visual checks (ellipsis, centering, 360px, themes, Month height, Day view); README screenshot regeneration is the owner's call; open question about day 1 marker kept as is.
- Cost summary:
  - plan: claude sonnet/low, 2m07s, +4% session (approx.)
  - implement: codex gpt-6.1-terra/medium (Luna subagents), ~16m, +7% session (approx.)
  - review: antigravity gemini-4-neon/high, time n/a, usage n/a
  - fixes: codex gpt-6.1-terra/medium (luna_fix_1), time n/a, usage n/a
  - plan size M vs actual: 3 phases, 7 files.

<!-- run-log-end -->
