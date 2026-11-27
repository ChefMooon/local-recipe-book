---
name: titlebar-width-fix
type: orc-plan
status: COMPLETED
source_brainstorm: none
planner: sonnet/low
implementer: codex gpt-6.1-terra/medium
dispatch: ctx_7a96a8224b95
created: 2026-11-27
phases: 2/2
size: M
files: 7
plan_time: 2m40s
plan_usage: +4% session, +1% weekly (approx.)
impl_time: ~30m (implement; fix round time n/a)
impl_usage: +3% session, +1% weekly (codex, approx.)
models: [codex/gpt-6.1-terra, codex/gpt-6-luna, claude/sonnet]
---

# Plan: titlebar-width-fix

## Plan (approved)

### Summary
Add a header-only breakpoint at 1024px so the hamburger replaces the nav there, leaving the 768px page and phone layout untouched. Swap the absolute-centered nav for a 3-track grid so there is no 1200px jump. Changes are in `app-shell.module.css`, `app-shell.tsx`, `use-media-query.ts`, their tests, and two docs. Width numbers are derived, not measured in real Electron.

### Overview
| id | goal | files | steps | parallel_safe | effort | size |
|---|---|---|---|---|---|---|
| P1 | Header breakpoint constant, TSX wiring, CSS grid header and 1024px hamburger, tests | 5 | 12 | no | medium | M |
| P2 | Docs update (DESIGN.md, CHANGELOG) | 2 | 2 | no | low | S |

Size M · 2 phases · 7 files · 0 parallel_safe · longest chain P1 -> P2 · risk medium (derived widths; visual check needed)

Files: `src/renderer/lib/use-media-query.ts`, `src/renderer/components/layout/app-shell.tsx`, `src/renderer/components/layout/app-shell.module.css`, `src/renderer/components/layout/app-shell.test.tsx`, `src/renderer/components/layout/app-shell-breakpoint.test.ts`, `docs/DESIGN.md`, `CHANGELOG.md`. `docs/ARCHITECTURE.md` is not touched.

### Scope context (from brainstorm; measured with a simulated 126px control cluster in the web build)
- Nav is absolute-centered above 1200px, static with hidden `overflow-x: auto` at <=1200px; hamburger at <=768px; Electron minWidth is 900.
- 900 to ~975px: last links (Prep Lists, Stats) clip beside the controls. 975 to 1200: fits, but nav is centered in remaining space (~15px off window center at 1200). >=1201: centered, >=77px clear. Nav shifts ~43px across the 1200px boundary.
- No VISION.md or STRATEGY.md exist (fit: not checked). `docs/decisions/` does not exist (no ADR candidates).

### Design decisions
1. **New header-only query.** Add `APP_SHELL_HEADER_MEDIA_QUERY = "(max-width: 1024px)"` in `src/renderer/lib/use-media-query.ts`. Keep `APP_SHELL_MOBILE_MEDIA_QUERY` (768px) for page padding only. The 1024px header query is unrelated to the event-canvas 1023/1024 toolbar queries; DESIGN.md says to keep them distinct.
2. **Threshold derivation.** Right cluster = 40px settings + 8px gap + 126px Windows controls = 174px (Windows is worst case; Linux 3x32 + 2x5.6 = ~107px). Logo ~205px at 1.35rem. Header padding 2x24 = 48px; two 12px gaps. Measured clipping starts below ~975px, so 1024px leaves ~49px margin (proposal). Verify with an injected 126px cluster at 1025px; if any link comes within 8px of the controls, raise the constant to 1056px, changing the TS constant, the CSS and the tests together.
3. **Jump fix via continuous layout.** `.header` becomes a grid: `grid-template-columns: minmax(max-content,1fr) auto minmax(max-content,1fr)`. Logo in column 1, nav in column 2 (centered), `.navRight` in column 3 with `justify-self: end`. Drop `margin-left: auto`, the absolute positioning, and the `.navDesktop` overrides in the 1200px block. With equal 1fr tracks the nav is centered whenever it fits; when tight, tracks grow to content so it drifts continuously (~15px worst case) instead of jumping. Always place items with explicit `grid-column`, otherwise `.navRight` would land in column 2 when the nav is `display: none`.
4. **Smooth 1200px.** The 1200px block stops changing nav positioning. Nav link padding: `clamp(0.6rem, calc(0.6rem + (100vw - 1025px) * 0.0366), 1rem)` (reaches 1rem at 1200px). Nav font constant 0.875rem, gap constant 0.2rem (0.4px font change from today's 0.9rem accepted). Header side padding: `clamp(1.5rem, calc(1.5rem + (100vw - 1025px) * 0.0457), 2rem)` wrapped in `max()` with the existing `env(safe-area-inset-*)`. The logo step (1.35rem to 1.45rem) at 1200px stays (~1.6px); drop it if the 1201px screenshot shows a visible shift. Remove `overflow-x: auto` and the hidden scrollbar.
5. **CSS block for the header query.** Add `@media (max-width: 1024px)` containing `.navDesktop { display: none }`, `.hamburger { display: inline-flex }`, `.mobileMenuOpen { display: flex }`, `.settingsButton { display: none }`. Remove those four rules from the 768px block, which keeps only `.page`. The 480px block is unchanged. `.mobileMenu` stays `position: fixed` full width under the header (acceptable at 1024px; proposal).
6. **TSX.** Rename `isNarrowLayout` to `isCompactHeader`, driven by `APP_SHELL_HEADER_MEDIA_QUERY`. It still gates the Settings link (`!isCompactHeader`) and closes the menu when the header widens. The mobile menu keeps its Settings entry. Window controls stay ungated. macOS unchanged. No other TSX changes.
7. **UI spec**
   - **Source:** `docs/DESIGN.md` (Layout & Responsive Breakpoints). Electron desktop plus a web build. CSS Modules with tokens in `globals.css`.
   - **Tokens and theme:** existing `--header-*`, `--app-header-height`, `--touch-target-min`. No new tokens, no hard-coded colors; light and dark covered by tokens.
   - **Components:** reuse the hamburger (Phosphor `List`, aria-label "Open navigation"/"Close navigation"), `.mobileMenu`, and the Settings link. No new components. Hamburger and Settings are icon buttons; Settings keeps its `title` and `aria-label`; this plan does not migrate it to the shared Tooltip (`src/renderer/components/ui/tooltip.tsx`).
   - **Layout and sizes:** above 1024px: grid header, centered nav, Settings icon, window controls. 1024px and below: logo, hamburger, controls. 768px and below: page layout changes only. Minimum supported width 900px (`src/main/window-state.ts`).
   - **States:** hamburger default, focus-visible (existing 2px outline), expanded (`aria-expanded`). No new states.
   - **Interaction:** Tab reaches the hamburger; Enter or Space opens the menu and focus moves to the first link; Escape closes it and returns focus to the hamburger (existing). The menu closes on navigation and when the viewport widens past 1024px. No scroll lock (existing non-modal panel).
   - **Accessibility:** WCAG 2.2 AA, 40px targets, visible focus outlines. No hidden scroll region remains. The drag region is intact (`.noDrag` on interactive items). No new `transition: all`; existing ones are untouched.
   - **Content:** no copy changes.
   - **Avoid:** side-tab accent borders, gradient text, glassmorphism, nested cards, emoji icons, decorative glows. One existing exception stays: `.mobileMenu`'s `border-bottom: 3px solid var(--accent)`.

### Phases

#### P1: Header query, TSX wiring, CSS, tests (merged)
- depends_on: none · ui: yes · parallel_safe: no · effort: medium · size: M
- Files modified:
  - `src/renderer/lib/use-media-query.ts`
  - `src/renderer/components/layout/app-shell.tsx`
  - `src/renderer/components/layout/app-shell.module.css`
  - `src/renderer/components/layout/app-shell.test.tsx`
  - `src/renderer/components/layout/app-shell-breakpoint.test.ts`
  - Ripple: `src/renderer/lib/use-media-query.test.ts` exists; add a one-line assertion on the new constant only if the file already tests the existing constants, otherwise leave it.
- Steps:
  1. Export `APP_SHELL_HEADER_MEDIA_QUERY` (decision 1).
  2. In `app-shell.tsx`, import it and replace `isNarrowLayout` with `isCompactHeader` (decision 6), including the close-on-widen effect and the Settings gate.
  3. In `app-shell.module.css`, make `.header` a grid (decision 3). Add `grid-column` on `.logo`, `.navDesktop` and `.navRight` (`justify-self: end` on `.navRight`), and remove `margin-left: auto` from `.navRight`.
  4. Make `.navDesktop` a plain grid item: remove absolute, `left` and `transform`, set `justify-self: center`. Update nav link padding, font size, gap and header padding per decision 4.
  5. Rewrite the `@media (max-width: 1200px)` block so it only handles the logo size. Remove its nav positioning and overflow rules; remove the block entirely if nothing is left.
  6. Add the `@media (max-width: 1024px)` block (decision 5) and trim the 768px block to `.page`.
  7. Keep `.headerMac` and the 480px overrides. Check the Mac left padding still wins over the clamp; order the rules so it does, or use a more specific selector.
  8. In `app-shell.test.tsx`, make the matchMedia mock and `setViewportWidth` match `APP_SHELL_HEADER_MEDIA_QUERY` with threshold 1024 (it currently compares against the 768px query). Existing tests using `setViewportWidth(768)` still pass.
  9. Add tests at 1024 and 1025. At 1024 the header Settings link is hidden (gated by `isCompactHeader`), the menu opens, and it contains a Settings link. At 1025 the Settings link is in the header and the menu is closed.
  10. Add a test that the menu closes when widening from 1000 to 1100 while open.
  11. In `app-shell-breakpoint.test.ts`, add a parity test for the header query: its CSS block must contain `.navDesktop`, `.hamburger`, `.mobileMenuOpen` and `.settingsButton`. Narrow the existing 768px test to `.page`. Both pass in this phase because the CSS lands with them.
  12. Run the focused checks and the UI check below.
- Acceptance: all focused tests pass including both parity tests, with no expected-failing check; `isNarrowLayout` is removed from TSX; the 768px page layout is unchanged.
- UI acceptance:
  - At 900, 950, 1000, 1100, 1200, 1201 and 1300px (with an injected 126px cluster) no nav link is clipped and the nav is at least 8px clear of the controls.
  - The nav's horizontal shift between 1199px and 1201px is 4px or less.
  - At 900 and 1000px the hamburger is visible and the menu reaches all 8 routes, including Settings.
  - Light and dark both render correctly; no new `transition: all`.
  - None of the Avoid-line patterns appear.
- Checks: `npx vitest run src/renderer/components/layout src/renderer/lib/use-media-query.test.ts`
- UI check: `npm run qa:pages -- --routes home --sizes 900x700,1000x700,1100x700,1200x700,1201x700,1300x700`, in light and dark if the script supports it. The web build has no Electron controls, so it cannot show clearance; verify clearance with an injected 126px stand-in (devtools or a temporary uncommitted script) or a manual check in the real app on Windows and Linux. If neither is done, mark "visual check not run for controls". Also check macOS if available.
- docs: none (handled in P2).

#### P2: Docs
- depends_on: P1 · ui: no · parallel_safe: no · effort: low · size: S
- Files modified: `docs/DESIGN.md`, `CHANGELOG.md`.
- Steps:
  1. In DESIGN.md "Layout & Responsive Breakpoints", split the story: the header collapses at 1024px and below via `APP_SHELL_HEADER_MEDIA_QUERY`; page and phone padding collapse at 768px via `APP_SHELL_MOBILE_MEDIA_QUERY`; both are parity-tested. State that the header is a grid, the nav is always centered when it fits, and the 1200px rule no longer repositions it. Keep the note that this is distinct from the 1023/1024 canvas toolbar queries.
  2. Add a CHANGELOG entry in the file's existing format, under Unreleased if it has one: the titlebar no longer clips at narrow desktop widths and no longer jumps at 1200px.
- Acceptance: DESIGN.md matches the code. `docs/ARCHITECTURE.md` is not touched.
- Checks: none beyond the overall checks.
- docs: this phase is the docs update.

### Acceptance criteria (overall)
- At 900, 950, 1000, 1100, 1200, 1201 and 1300px no link is clipped or touches the controls.
- The nav shift across 1200px is 4px or less.
- The hamburger menu reaches every route including Settings; Escape closes it and returns focus to the hamburger.
- The drag area and window controls work (checked manually).
- The 768px page layout is unchanged.
- No Avoid-line patterns appear.

### Checks (overall)
Run once at the end, after the focused checks: `npm run typecheck`, `npm run lint`, `npm test`, and the `qa:pages` command from P1.

### Risks and open questions
- The numbers are derived, not measured. The 975px figure comes from a simulated cluster; the real Windows controls (126px, from the CSS) should be checked in the real Electron app. Linux and macOS are unverified.
- The 1024px choice: margin ~49px, fallback 1056px. Confirm the exact threshold.
- The hamburger menu's look at 1024px wide (full-width panel) is a proposal, unverified in Electron.
- Grid and drag region: gaps between grid items should stay draggable since the header is the drag region; needs a manual check.
- The 1.6px logo size change at 1200px remains.
- Clamp slopes assume the compact range starts at 1025px; if the threshold changes, recompute: slope = delta / (1200 - threshold).
- P1 touches 5 files, so a failure is harder to bisect; commit the TS and test changes before the CSS if needed.

### Out of scope / do not touch
- Redesigning the nav, logo or the <=768px layout.
- Icon-only nav.
- `minWidth` in `src/main/window-state.ts`.
- Nav items.
- Any page CSS other than `app-shell.module.css`.
- Event-canvas breakpoints.

## Run log

### 1. Planned (2026-11-27)
- Planner: Claude sonnet, low effort (native `Plan` subagent, revised once to merge P1 and P2)
- plan_time: 2m40s (UI scout haiku ~51s, planner ~82s + ~26s revision)
- plan_usage: +4% session, +1% weekly (approximate; also counts other sessions and review time)
- Scouts: haiku `Explore` (UI scout)

### 2. Implementer started (2026-11-27)
- Requested: codex gpt-6.1-terra / medium (user's pick on the harness card; plan counted as `implement_simple`, config default was Copilot). Dispatch `ctx_7a96a8224b95`, kept open.
- Pre-start usage: codex session 4%, weekly 47%.
- Start note: Orca did not observe the turn start (`turn_start_unobserved`); the brief was left unsent in the prompt, so one Enter-only nudge was sent.

### 3. Implementer report (2026-11-27)
- cost: stage=implement harness=codex model=gpt-6.1-terra/medium time=~30m usage=+3% session, +1% weekly (approx.; requested and launched model match)
- STATUS: partial (self-reported; manual Electron acceptance not possible from the worker)
- PHASES: P1 `luna_phase_1` (gpt-6-luna medium) done; P2 `luna_phase_2` (gpt-6-luna low) done. Runtime identities of subagents unverified by the worker.
- FILES CHANGED: `use-media-query.ts`, `app-shell.tsx`, `app-shell.module.css`, `app-shell.test.tsx`, `app-shell-breakpoint.test.ts`, `docs/DESIGN.md`, `CHANGELOG.md` (the plan's 7 files; confirmed by `git status`).
- CHECKS RUN: focused Vitest 22 passed (15 after a review follow-up); typecheck pass; lint pass; `npm test` 205 files / 1697 tests pass (before the docs-only phase); `qa:pages` light and dark passed with unrelated heatmap-target and home-overflow warnings; injected 126px stand-in measured 97.3px clearance at 1025px; `git diff --check` pass; QA servers stopped.
- DEVIATIONS: 480px Mac rule restored during review; no ripple test updates.
- OPEN ISSUES: real Electron drag region and window controls, Windows/Linux/macOS behavior, the 1199-to-1201 shift number, and 8px clearance at every listed width remain unverified.
- Coordinator note: `git diff` warns CRLF in `app-shell.module.css` and `app-shell.tsx` (repo enforces LF).

### 4. Review (2026-11-27)
- cost: stage=review harness=claude model=sonnet/medium time=~44s usage=n/a (same-harness subagent)
- Reviewer: `orc-phase-verifier` (Claude sonnet, medium). VERDICT: partial. P1 code and tests meet criteria (query, `isCompactHeader`, grid with explicit columns, safe-area clamp, `.headerMac`/480px order, no Avoid-line patterns, no `transition: all` added); P2 docs pass. Reviewer reran focused Vitest: 42 files / 320 tests pass. No out-of-scope changes.
- Distilled findings:
  - F1 (minor) `app-shell.module.css`, `app-shell.tsx`: CRLF in working copy, repo enforces LF. Fix: convert both to LF.
  - F2 (minor) `app-shell-breakpoint.test.ts:30-52`: 768px block test would not fail if nav rules crept back. Fix: add `not.toContain` assertions for `.navDesktop`, `.hamburger`, `.settingsButton`.
  - Not a fix (manual): clearance at listed widths, the 1199-to-1201 shift (derived about 0px), and Electron drag region and controls remain unverified; check in the real app on Windows at 1025px, 1199px and 1201px.
- Dropped: none beyond the manual check, which can't be sent as a code fix.

### 5. Fixes sent (2026-11-27)
- User's choice: apply all (F1 line endings, F2 parity-test assertions). The manual Electron check stays with the user.
- Sent as follow-up dispatch `ctx_752c722672bf` to the same Codex worker. Pre-send usage: codex session 7%, weekly 48%.

### 6. Fixes result (2026-11-27)
- cost: stage=fixes harness=codex model=gpt-6.1-terra/medium time=n/a usage=+1% session (approx.)
- STATUS: done. F1 and F2 fixed via `luna_fix_1` (gpt-6-luna low). `app-shell.module.css` and `app-shell.tsx` converted to LF; `app-shell-breakpoint.test.ts` gained three negative assertions (worker reports each fails when its selector is inserted).
- CHECKS RUN: focused Vitest 22 passed, typecheck pass, lint pass, `git diff --check` pass. Coordinator confirmed with `git ls-files --eol`: all 7 changed files are `w/lf`. Full suite not rerun, as instructed.
- Not fixed: nothing. Manual Electron check remains with the user.

### 7. Completed (2026-11-27)
- Built: header-only 1024px query (`APP_SHELL_HEADER_MEDIA_QUERY`), `isCompactHeader` in `app-shell.tsx`, grid header with continuous centering and clamp padding, 1024px hamburger block, 768px block trimmed to `.page`, new tests and parity tests, `docs/DESIGN.md` and `CHANGELOG.md` updated.
- Files changed (7, all LF): `use-media-query.ts`, `app-shell.tsx`, `app-shell.module.css`, `app-shell.test.tsx`, `app-shell-breakpoint.test.ts`, `docs/DESIGN.md`, `CHANGELOG.md`.
- Checks: focused Vitest, typecheck, lint pass; `npm test` 205 files / 1697 tests pass (before the docs phase; not rerun after the fixes); `qa:pages` light and dark pass; 97.3px clearance at 1025px with a 126px stand-in.
- Review: 1 round (Claude sonnet subagent); F1 (LF) and F2 (parity assertions) applied; nothing skipped.
- Open issues: real Electron drag region and controls, Windows/Linux/macOS behavior, measured 1199-to-1201 shift, and 8px clearance at every listed width are unverified; manual check needed.
- Models reported: codex gpt-6.1-terra/medium (launched, matches request); gpt-6-luna medium/low subagents (reported, unverified); claude sonnet/medium reviewer.

**Cost summary**
| stage | harness | model/effort | time | usage |
|---|---|---|---|---|
| plan | claude | sonnet/low (+haiku scout) | 2m40s | +4% session, +1% weekly |
| implement | codex | gpt-6.1-terra/medium | ~30m | +3% session, +1% weekly |
| review | claude | sonnet/medium | ~44s | n/a |
| fixes | codex | gpt-6.1-terra/medium | n/a | +1% session |

Plan size M · 2 phases · 7 files; actual totals: ~34m measured time (plan, implement and review; fix time n/a), 7 files, 1 review round.
Docs: `docs/DESIGN.md` and `CHANGELOG.md` updated; `docs/ARCHITECTURE.md` untouched and not contradicted per the reviewer.

<!-- run-log-end -->
