---
name: Mobile UI Review (pass 1: base pages)
type: orc-plan
status: COMPLETED
source_brainstorm: docs/plans/mobile-ui-review/mobile-ui-review-orc-brainstorm.md
planner: sonnet/medium
implementer: codex gpt-6.1-terra/medium
dispatch: ctx_d3f02e767a9b
created: 2026-11-25
phases: 8/8
size: XL
impl_time: n/a
impl_usage: n/a
models: [codex/gpt-6.1-terra, codex/gpt-6-luna (unverified)]
files: 40
plan_time: 2m50s
plan_usage: +2% session, +1% weekly (approximate)
---
# Plan: Mobile UI Review (pass 1: base pages)

## Plan (approved)

**Settled by the user:** viewports 390x844 (`phone`) and 360x740 (`small`) only; light theme only; deliverable is "audit then fix per page"; the 12 base routes (plus page-level qa:pages extras) only. Modals, drawers, the Meal Events canvas, tabs and other overlays are pass 2. **Hard quality constraint from the user:** no technical debt; prefer permanent root-cause fixes over small patches; larger refactors are welcome when needed.

Alignment: no VISION.md or STRATEGY.md (skipped). No `docs/decisions/` (no ADR candidates).

### Summary
Two-stage plan with a checkpoint after the audit. P1 runs the existing `qa:pages` harness at both sizes in light theme and writes a findings file. Fixes then go in by root cause: breakpoints and shell, then page frame / shared components / tokens, then page-specific fixes. An optional phase adds permanent ergonomics probes. A final phase re-verifies against the baseline.

### Overview

| id | goal | files | parallel_safe | effort | size |
|---|---|---|---|---|---|
| P1 | Baseline audit and findings file | 1 doc | no | medium | S |
| P2 | Permanent probes: touch target, text clip, small text (optional, gated on P1) | 5 | yes | medium | M |
| P3 | Breakpoint consolidation and shell fixes (conditional) | est. 5-7 | no | medium | L |
| P4 | Page frame, PageHeader, shared components, tokens | est. 4-8 | no | medium | M-L |
| P5 | Page fixes A: `/`, `/meal-plan`, `/stats`, `/settings`, `/connect` | est. 5-9 | with P6/P7 if files disjoint | medium | M |
| P6 | Page fixes B: `/grocery-list` (+shop), `/prep-lists` (+prep), `/pantry` | est. 5-9 | same | medium | M |
| P7 | Page fixes C: `/recipes`, `/recipes/:recipeId` | est. 3-6 | same | medium | M |
| P8 | Final re-verification, docs, changelog | 4-5 | no | low | S |

`Size XL · 8 phases · ~30-45 files (estimate; depends on the audit) · 3 parallel_safe · longest chain P1 → P3 → P4 → P5 → P8 · risk medium (findings unknown until P1; shared-component changes touch many pages)`

### Design decisions

- **D1. Two-stage with a checkpoint after P1.** Phases, checklist and decision rule are fixed now. After P1 the implementer replaces the "findings to fix" lists in P3 to P7 with concrete finding IDs and shows the user the diff. Phases with no findings become no-ops.
- **D2. Fix by root cause, in layers:** breakpoints, shell, page frame, shared components and tokens, then page-specific. A page-specific fix must first show the shared layer cannot own it.
- **D3. Breakpoint consolidation (proposal, only if P1 shows inconsistent behavior).** Five competing values today: AppShell JS cutoff 980 (`window.innerWidth <= 980`); AppShell CSS 1024/980/768/480; phone 600 (`PHONE_MEDIA_QUERY`); DESIGN.md 1024 and 600; STYLE-GUIDE 768 and 600. Proposal: one exported query constant in `src/renderer/lib/use-media-query.ts`, used by the shell via `useMediaQuery` instead of `window.innerWidth`; a vitest asserts the CSS pixel value matches so drift fails the build. Alternative (document only) rejected because it leaves the root cause. The user confirms the shell cutoff (768, 900 or 1024) at the P1 checkpoint.
- **D4. Findings-to-fixes rule.** Each finding gets an ID `F-<page>-<n>`, a severity and a root-cause class (breakpoint, shell, frame, shared-component, token, page-specific). S1 = unusable (unreachable content, horizontal scroll, overlap, primary target under 32px). S2 = degraded (clipping, cramped spacing, text under 0.875rem, standard control under 40px). S3 = polish. Fix all S1 and S2 in this pass; fix S3 only when it is a one-line shared change. Findings on a modal, drawer, canvas, tab or overlay are deferred to pass 2 with their screenshot. Rejected fixes: `!important`, a magic pixel value where a token exists, a duplicate component, a copied media query. Each fix records the debt it avoids; shared changes list the pages they affect.
- **D5. Permanent ergonomics probes (P2), gated on P1.** Build only if P1 finds a control under 32px or clipped text. New finding kinds `touch-target-small`, `text-clipped`, `text-too-small` with unit tests and a docs/TEST.md update. Scoped to `main` and the shell, skip hidden elements, allow inline-link exceptions (WCAG 2.2). Start as warnings to avoid noise until the real findings are fixed.
- **D6. Artifacts stay uncommitted.** `screenshots/` is gitignored (verified). Only `docs/plans/mobile-ui-review/mobile-ui-review-findings.md` is committed, with verdict text and screenshot slugs, not images.
- **D7. UI spec.**
  - **Source:** `docs/STYLE-GUIDE.md` v1.2 (app-wide): mobile frame padding `1.25rem 1rem 3rem`; compact hit area at least 32px, standard at least 40px; muted text at least 0.875rem; focus-visible outlines preserved; shared Radix tooltip. `docs/DESIGN.md` cited only for breakpoints, the 320px minimum, hover-only-in-`@media (hover: hover)` and reduced motion.
  - **Tokens:** light only; existing `globals.css` tokens (`--app-titlebar-height`, `--app-safe-area-top`). Add a token only if a raw value repeats three or more times (candidates: touch-target minimum, page gutter). `tailwind.config.ts` has no custom screens (Tailwind defaults).
  - **Components:** reuse `PageHeader`, `Button` (size `icon`), `Tooltip`, `VisualIcon` (Phosphor). Create nothing new unless a shared primitive is missing (justify in the findings file). Icon-first buttons with tooltips stay; do not add visible text just to fix wrapping.
  - **Layout:** targets 390 and 360; minimum 320 checked ad hoc at P8. No horizontal scroll; wide content reflows or sits in an explicit scroll container that is not an ancestor of `main`; header actions wrap or collapse, never clip; sticky elements clear the safe area and nav.
  - **States:** default, `--empty`, long-content fixtures, offline, loading, error.
  - **Interaction:** keyboard order matches visual order; nav opens via "Open navigation", closes with Escape and returns focus; overlays are pass 2.
  - **Accessibility:** WCAG 2.2 AA (4.5:1 text, 3:1 large); `aria-label` on icon buttons; no color-only state; reduced motion honored; reflow at 320px.
  - **Content:** no copy changes unless truncation forces one (then a labeled proposal).
- **D8. Single-route iteration:** `--serve` once, then `--attach --routes <slug>`, then `--stop`. P1 confirms flag semantics.

### Phases

#### P1. Baseline audit (S, ui: yes, depends_on none, parallel_safe no, effort medium)
Owns `docs/plans/mobile-ui-review/mobile-ui-review-findings.md` (new); no source files.
1. Confirm `playwright-cli --version` and the flags in `scripts/qa/qa-routes.mts`.
2. Run `npm run qa:pages -- --sizes phone,small --theme light --full-page --out screenshots/qa/mobile-baseline`, naming the extra scenarios explicitly (`home-menu`, `meal-plan-next`, `recipes-detail-long`, `grocery-list-shop-long`, `grocery-list-offline`). Record exit code and `summary.txt` VERDICT.
3. Run the same with `--empty` (if `--empty` rejects `--out`, use its default `screenshots/qa/empty/`).
4. Read every screenshot (one per route and size) against the checklist below.
5. Optionally measure via `playwright-cli` in `--serve` mode: interactive targets under 32/40px, `scrollWidth > clientWidth`, computed fonts under 14px in `main`.
6. Write the findings file: baseline verdicts, a table per page (ID, severity, root-cause class, sizes affected, screenshot slug, proposed shared-layer fix), "Pass 2 deferrals", "Shared-component impact".
7. Propose the D3 breakpoint decision.
8. **Checkpoint:** show the user the findings and the updated P3 to P7 lists before continuing.

**Per-page checklist (reused in P1 to P8):** (a) no horizontal overflow at either size (page and `main`); (b) no clipped or awkwardly wrapped text (headings, chips, buttons, long names); (c) targets at least 32px (compact) or 40px (standard), gaps at least 8px; (d) frame padding `1.25rem 1rem 3rem`, title and header actions fit; (e) sticky/fixed elements clear the safe area and nav and do not cover the last item; (f) long-content fixtures; (g) empty state legible with a call to action; (h) muted text at least 0.875rem, contrast fine; (i) focus-visible and tab order sane; (j) console clean.

Acceptance: all 12 routes and 5 extras covered at 2 sizes; every finding classified; user has seen the checkpoint.
Checks: harness exit code 0 or 2 (not 1); screenshots exist. docs: none.

#### P2. Ergonomics probes (optional, M, ui: no, depends_on P1, parallel_safe yes, effort medium)
Owns `scripts/qa/qa-probe.mts`, `scripts/qa/qa-report.mts`, `scripts/qa/qa-probe.test.ts`, `scripts/qa/qa-report.test.ts`, `docs/TEST.md`. Ripple tests: `scripts/qa/qa-routes.test.ts`, `scripts/qa/qa-session.test.ts` if they list finding kinds.
Steps: 1. Extend `FindingKind` and `ProbeResult`. 2. Add probe code (skip hidden elements, inline-link exemptions, report only elements in `main` or the shell). 3. Classify in `classifyShot`. 4. Unit tests in the existing fixture style. 5. Calibrate against the P1 baseline. 6. Update docs/TEST.md.
Acceptance: tests pass; known P1 offenders flagged; compliant controls not flagged. Checks: `npx vitest run scripts/qa`. docs: docs/TEST.md.

#### P3. Breakpoint consolidation and shell (L, ui: yes, depends_on P1 and D3 confirmation, parallel_safe no, effort medium)
Owns `src/renderer/lib/use-media-query.ts`, `src/renderer/components/layout/app-shell.tsx`, `app-shell.module.css`, `app-shell.test.tsx`, a new CSS/JS parity test, `docs/STYLE-GUIDE.md`, `docs/DESIGN.md`; `src/renderer/lib/safe-area.ts` only if a finding points there. Ripple tests: `app-shell.test.tsx`, media-query tests, `safe-area.test.ts`, `src/renderer/test/qa/browser-baseline.test.ts`.
Steps: 1. Replace `window.innerWidth <= 980` with `useMediaQuery` on one constant. 2. Align the shell CSS media blocks. 3. Fix P1 shell findings (header height, safe-area, hamburger target size, mobile menu layout, focus return). 4. Add the parity test. 5. Update breakpoint tables in both docs. 6. UI check.
Affects all 11 AppShell pages (`/connect` uses `PublicBrowserLayout`, unaffected unless it shares CSS). Debt avoided: one source of truth; docs match code.
Acceptance: no overflow at either size; hamburger target at least 40px; nav open/close works; docs match code.
Checks: `npx vitest run src/renderer/components/layout src/renderer/lib`; UI check on `home-menu`, `home`, `settings`; desktop smoke run. docs: both design docs, CHANGELOG Unreleased.
Skip rule: if P1 finds no shell or breakpoint issue, record "no change" and do not refactor.

#### P4. Page frame, PageHeader, shared components, tokens (M-L, ui: yes, depends_on P3 (or P1 if P3 skipped), parallel_safe no, effort medium)
Owns (expected) `src/renderer/components/ui/PageHeader.tsx` and test, `button.tsx`, chip/badge/card primitives, `src/renderer/globals.css` tokens, shared frame CSS. Ripple tests: `PageHeader.test.tsx`, browser-baseline hit-area tests, `theme-contrast.test.ts`.
Steps: 1. Group P1 findings with a shared root cause. 2. Fix each at the owning component (header-action wrapping, icon hit areas via a touch-target token, small chip text, frame padding, `min-width: 0` on long titles). 3. Add or adjust unit tests. 4. List affected pages per change in the findings file. 5. UI check on every affected route plus a desktop smoke run.
Acceptance: shared-class findings closed; tokens used instead of raw values; focus ring intact. Checks: `npx vitest run src/renderer/components/ui src/renderer/test/qa`. docs: CHANGELOG, STYLE-GUIDE if a token is added.

#### P5, P6, P7. Per-page fixes (M each, ui: yes, depends_on P4, parallel_safe only if edited files are disjoint, effort medium)
- **P5:** `/`, `/meal-plan`, `/stats`, `/settings`, `/connect`. Owns (expected) `components/home/home-dashboard.tsx`, `lib/meal-plan-route` and the meal-plan page, `components/stats/StatsDashboard.tsx`, settings and connect pages, colocated CSS/tests. Also run `meal-plan-next`. Ripple: `pages/connect.qa.test.tsx`.
- **P6:** `/grocery-list`, `/grocery-list/shop/:id`, `/prep-lists`, `/prep-lists/prep/:id`, `/pantry`. Check-off controls need 40px targets; sticky bottom bars clear the safe area; run `grocery-list-shop-long`; in `grocery-list-offline` the banner must not overlap the header; add `/pantry` to the STYLE-GUIDE page sweep list (doc gap). Ripple: `grocery-list.offline.test.tsx`, `prep-lists.offline.test.tsx`.
- **P7:** `/recipes`, `/recipes/:recipeId`. Run `recipes-detail-long`; toolbars wrap rather than overflow; cards must not use a fixed grid that overflows at 360.

Steps (each): 1. Re-confirm assigned findings after P3 and P4. 2. Apply the D4 rule. 3. Fix at the lowest sensible layer. 4. Add a unit test where logic changes (pure CSS fixes need none). 5. UI check on the group's routes. 6. Mark each finding fixed, deferred or won't-fix with a reason in the findings file. The Meal Events canvas, modals, settings tabs and dialogs, and recipe export/edit/import modals are pass 2: do not touch.
Acceptance: checklist (a) to (j) passes on each route at both sizes; no S1 or S2 remains. Checks: `npx vitest run` on touched files. docs: CHANGELOG Unreleased (plus the STYLE-GUIDE sweep line in P6).

#### P8. Final re-verification (S, ui: yes, depends_on P3 to P7 and P2 if built, parallel_safe no, effort low)
Owns the findings file (final status), `CHANGELOG.md`, `docs/TEST.md` if probes landed.
Steps: 1. `npm run qa:pages -- --sizes phone,small --theme light --full-page --out screenshots/qa/mobile-final`, naming the extras, then the `--empty` run. 2. Compare against the baseline. 3. Ad hoc `--sizes 320x640` run. 4. Re-view screenshots. 5. Document residuals and the pass-2 deferral list. 6. Run the overall checks.
Acceptance: VERDICT CLEAN at both sizes, or each residual documented with a reason; no S1 remains.

### Acceptance criteria (overall)
- No horizontal overflow on the 12 routes and 5 extras at 390x844 and 360x740, light.
- Controls meet the 32/40px minimums except documented inline-link exceptions; muted text at least 0.875rem; no console or page errors.
- Shared fixes made once and listed with the pages they affect; docs and code agree on breakpoints (if D3 ran).
- Every finding recorded as fixed, deferred to pass 2, or won't-fix with a reason.
- No new `!important`, hard-coded value where a token exists, or duplicated media query.

### Checks (overall)
`npm run typecheck`, `npm run lint`, `npm test`, `npm run build:web`, `npx vitest run scripts/qa` (if P2 ran), `npm run qa:pages -- --sizes phone,small --theme light --full-page` (exit 0 or documented residuals; exit 2 means findings remain). Single-route iteration: `npm run qa:pages -- --serve`, then `--attach --routes <slug> --sizes phone,small`, then `--stop` (flags confirmed in P1).

### Risks and open questions
- A shared change could regress desktop: P3 and P4 each include a desktop smoke run.
- P2 probes may be noisy: start as warnings.
- P3 to P7 file counts are estimates until P1.
- Parallel P5 to P7 may collide on shared files: serialize if so.
- Unverified: `playwright-cli` 0.1.24 on PATH, `--empty` with `--out`, exact `--serve`/`--attach` semantics.
- Open: shell cutoff (768, 900 or 1024), decided at the P1 checkpoint; probes as warnings vs hard failures (default warnings until P8); commit the findings file (default yes); 320px ad hoc vs named preset (default ad hoc).

### Out of scope / do not touch
Electron-only flows; real-device checks; modals, drawers, the Meal Events canvas, tabs and overlays (pass 2); tablet and dark theme; docs/DESIGN.md's event-canvas rules other than breakpoint reconciliation; a new Playwright stack or any new dependency; API/server logic; release scripts.

## Run log

### 1. Planned (2026-11-25)
- Planner: Claude sonnet, medium (native read-only Plan subagent). Scout: haiku Explore (UI digest).
- plan_time: 2m50s (scout 1m33s + planner 1m17s).
- plan_usage: +2% session, +1% weekly (approximate; includes other sessions and review time).

### 2. Implementer started (2026-11-25)
- Requested: codex, gpt-6.1-terra, medium (user pick on card). Dispatch ctx_d3f02e767a9b, run run_44e1f427bd38.
- Pre-start usage: codex session 42%, weekly 21%.
- Start receipt was outcome_unknown (turn_start_unobserved); brief was waiting in the prompt, one Enter-only nudge sent.
- P1 checkpoint: the worker is told to `ask` the coordinator with findings before P2 or later.

### 3. P1 checkpoint (2026-11-25)
- Worker reported P1 done: exit 2 / FINDINGS on seeded and empty runs. S1: empty home stuck loading; meal-plan date error (360px, next-week). S2: stats clipping; grocery heading, shop-long, prep form, pantry rows. Findings in docs/plans/mobile-ui-review/mobile-ui-review-findings.md.
- User choices: shell cutoff 768px; lists confirmed (P3 shell, P4 no findings, P5 home/meal-plan/stats, P6 grocery/prep/pantry, P7 none); run optional P2 (warning probes).
- Reply sent to worker.

### 4. P5 question: heatmap targets (2026-11-25)
- Worker asked about 10px heatmap cells on Home/Stats and the 29px shell wordmark target.
- User choices: heatmap deferred and documented (no cell size change, own scroll container); wordmark fixed in the shared shell this pass. Reply sent.


### 5. Worker hit Codex usage limit (2026-11-25)
- Worker stopped with an error (stopReason=errored) during P8 / a fix round (luna_phase_8 completed, luna_fix_1 started). Limit resets 8:16 PM. ~51 files changed, uncommitted.
- User choice: wait, then resume the same worker with a follow-up.

### 6. Worker resumed (2026-11-25)
- 8:24 PM: limit reset; follow-up sent to ctx_d3f02e767a9b to finish P8 / the fix round and report.

### 7. Implementer report (2026-11-25)
- STATUS done. PHASES P1-P8 each via gpt-6-luna (P8 and final fix low, rest medium); worker said actual runtime models unverified.
- FILES: 50 tracked files changed plus findings file and 2 new tests. CHECKS: typecheck, lint, npm test 1684, build:web, scripts/qa 111 passed; seeded QA CLEAN 33/33; empty 18/18; 320px 15/15; final CSS fix re-checked with typecheck, lint, focused meal-plan QA 4/4.
- DEVIATIONS: scripts/qa-pages.mts changed to keep warning-only verdicts; P4/P7 fixed newly found shared typography/contrast; shell wordmark fixed; worker briefly edited the plan file and reverted its own addition.
- OPEN: heatmap targets deferred to pass 2; some QA warnings are false positives; pantry HTTP 500 intermittent, not recurring; offline extra only at 390px; keyboard focus traversal not verified.
- cost: stage=implement harness=codex model=gpt-6.1-terra/medium time=n/a usage=n/a (limit hit mid-run, resumed 8:24 PM; post-run codex weekly 31%)

### 8. Review round 1 (2026-11-25)
- Reviewer: claude sonnet (orc-phase-verifier subagent, medium). Verdict: PARTIAL. P3 shell/768 consolidation, P2 probes, docs, no new !important all met; typecheck exit 0, 430 focused tests passed (full suite not rerun).
- Findings: R1 major: ~20 raw 40px values, no touch-target token (plan token rule); R2 major: unplanned copy in home-dashboard.tsx (~676-705: "Create List", "No grocery list yet", "Create a list to keep ingredients organized") plus indentation; R3 minor: heatmap month labels abbreviated to one letter with abbr title; R4 minor: qa-probe.mts ~330 finds shell by [class*='shell'] and mobileMenu by class substring; R5 note: docs/TEST.md typecheck baseline row rewritten (accurate); R6 unverified: Tab traversal, safe-area, 769-980px shell fit.
- Dropped: formatting churn (use-media-query.ts, app-shell.test.tsx, STYLE-GUIDE padding, EOF newline), snapshot.ts Date clone (in scope, tested).
- cost: stage=review harness=claude model=sonnet/medium time=3m04s usage=n/a

### 9. Fixes round 1 sent (2026-11-25)
- User chose: R1 tokens, R2 keep copy and record sign-off, R3 heatmap labels, R4 probe selector. Skipped: R5, R6 (reported as unverified in the summary).
- Sent as follow-up dispatch ctx_7363d33afa53 to the open Codex worker. Pre-send codex usage: session 3%, weekly 31%.

### 10. Fixes round 1 result (2026-11-25)
- Worker done (luna_fix_round_1, runtime identity unverified). R1 fixed with shared target tokens; R2 fixed (copy recorded, indentation); R3 kept with documented limitation (abbr title not touch-accessible; full labels overlap on the dense grid); R4 fixed with stable shell/menu attributes and open/closed menu probe tests.
- Checks: typecheck, lint, focused vitest 4 files / 38 tests passed. Out-of-scope CSS changes from the first attempt were restored. Full suite not rerun after the fixes.
- cost: stage=fixes harness=codex model=gpt-6.1-terra/medium time=n/a usage=n/a

### 11. Final summary (2026-11-25)
- Built: P1-P8 of the mobile UI review. Audit findings file; 768px shell breakpoint consolidated (CSS/JS parity test); ergonomics probes as warnings; page fixes for Home, Meal Plan, Stats, grocery, prep, pantry, recipes; touch-target tokens; docs and CHANGELOG updated. About 50 tracked files plus the findings file and 2 new tests, all uncommitted.
- Checks: typecheck, lint, npm test 1684, build:web, scripts/qa 111; seeded QA CLEAN 33/33, empty 18/18, 320px 15/15 (before the last fix round); after fixes typecheck, lint, 38 focused tests.
- Review: 1 round (sonnet). R1, R2, R3, R4 handled (R3 kept with documented limitation); R5 skipped; R6 unverified.
- Open: heatmap 10-12px targets deferred to pass 2; heatmap abbr title not touch-accessible; keyboard Tab traversal, safe-area and 769-980px shell fit unverified; offline extra only at 390px; full QA and full suite not rerun after the fix round.
- Cost summary: plan sonnet/medium 2m50s +2% session; implement codex terra/medium time n/a (usage limit mid-run); review sonnet/medium 3m04s; fixes codex time n/a. Size XL.

<!-- run-log-end -->
