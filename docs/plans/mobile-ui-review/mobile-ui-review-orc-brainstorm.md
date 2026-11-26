---
name: Mobile UI Review
type: brainstorm
status: PLANNED
ready_for_planning: no
created: 2026-11-23
plans: [docs/plans/mobile-ui-review/mobile-ui-review-orc-plan.md]
---
# Brainstorm Scope: Mobile UI Review

## Goal
- Intended outcome / affected users / why it matters: Review the Local Recipe Book web UI page by page on mobile viewports to identify layout, usability, and responsiveness issues and determine what needs updating, leveraging automated Playwright checks where possible alongside visual inspection.

## In Scope
- Required behavior or change, key states and edge cases, UI intent (surface and platform; whether the project has a `DESIGN.md` or a named theme, `unknown` if not checked):
  - Surface & platform: Browser/PWA web UI (mobile viewports; exact target sizes to be settled — e.g. `390x844` phone, `360x740` small phone, optionally `768x1024` tablet).
  - Theme & design system: Light and/or dark theme coverage to be settled; no `DESIGN.md` observed at repo root (`docs/STYLE-GUIDE.md` exists, contents not inspected).
  - Page-by-page review across all 12 router routes (`/`, `/meal-plan`, `/grocery-list`, `/grocery-list/shop/:id`, `/prep-lists`, `/prep-lists/prep/:id`, `/recipes`, `/recipes/:recipeId`, `/stats`, `/pantry`, `/settings`, `/connect`) plus key scenarios (long-text fixtures, mobile nav drawer, offline state, and potentially interactive modals/drawers/tabs/Meal Events canvas).
  - Use existing Playwright QA tooling (`npm run qa:pages`) and optional custom `playwright-cli` DOM/visual probes to identify what needs updating.

## Out of Scope
- Explicit exclusions, parked ideas, fences (things that must not change):
  - Electron-only desktop flows (tray, native window chrome, updater, IPC) — outside the browser web build.
  - Real-device OS-level validation (iOS Safari virtual keyboard behavior, physical safe-area insets, native touch/pinch gestures) — cannot be fully automated in headless Playwright and remains manual verification.
  - Implementation of fixes during this brainstorm session (audit/review scope still being shaped).

## Repository Context
- Confirmed:
  - No `@playwright/test` dependency in `package.json`; automated browser QA is implemented as a dependency-free harness via `npm run qa:pages` (`scripts/qa-pages.mts` and `scripts/qa/*`) driving globally installed `playwright-cli` (`0.1.24` verified on `PATH`).
  - `qa:pages` boots an isolated Hono API server on a temp SQLite DB + Vite web app, seeds stress-test fixtures (long recipe title, 70-char single-token meal name, verbose grocery list, next-week meals, prep list, pantry item), and supports persistent `--serve` / `--attach` / `--stop` mode.
  - `qa:pages` covers all 12 routes in `src/renderer/router.tsx` plus 5 extra scenarios (`meal-plan-next`, `recipes-detail-long`, `grocery-list-shop-long`, `home-menu`, `grocery-list-offline`) across 4 preset viewports (`1440x900`, `390x844`, `360x740`, `768x1024`), `light`/`dark`/`both` themes, and `--empty` mode.
  - Automated probe checks detect 11 finding kinds: `console-error`, `page-error`, `overflow-scroller`, `overflow-element`, `not-ready`, `stuck-loading`, `redirect`, `error-state`, `theme-mismatch`, `offline-banner-missing`, `offline-content-empty`.
  - Existing captures in `screenshots/qa/` are from 2026-11-17 (`97f15b1d48`), prior to recurring meals (`7e769ea`) and Meal Events dependency canvas (`6a97ca6`), so fresh captures are needed.
- Unknown:
  - Current mobile layout health on `HEAD` (no fresh `qa:pages` run executed yet).
  - Contents of `docs/STYLE-GUIDE.md` and current mobile ergonomics metrics (touch target sizes, clipped text, modal/drawer behavior on small viewports).

## Acceptance Criteria
- Observable results the user would accept as done:
  - To be finalized when this brainstorm resumes (e.g., whether "done" is a prioritized page-by-page findings list, implemented UI fixes verified at target mobile viewports, and/or expanded automated mobile checks in `qa:pages`).

## Assumptions and Decisions
- Settled:
  - Start from and leverage the existing `npm run qa:pages` / `playwright-cli` harness rather than introducing a separate Playwright stack.
  - Save this brainstorm now and finish shaping scope in a later session.
- Leaning:
  - Combine fresh `qa:pages` automated findings + visual screenshot inspection + targeted interactive probes (modals, drawers, tabs, Meal Events canvas) via `--serve` mode.
- Open (blocking):
  - Target viewport matrix (`390x844` + `360x740` only, or also `768x1024` tablet) and themes (`light` vs `both`).
  - Whether interactive states (modals, drawers, Settings tabs, Meal Bank, Meal Events canvas, add/edit forms) are in scope for the first pass.
  - Expected deliverable: read-only prioritized audit report first, or fix issues page by page during the same effort.
- Open (non-blocking):
  - Whether to add automated mobile ergonomics checks (e.g., `< 44x44px` touch targets, clipped text inside overflow containers) permanently to `scripts/qa/` or run them ad hoc.
  - Whether `--empty` DB states should be reviewed alongside seeded states.

## Authorization and Handoff
- Limits on implementation or external actions: Brainstorm only; no app UI changes or `qa:pages` runs performed yet.
- Ready for planning: no — viewport/theme scope, interactive-state depth, and audit-vs-fix deliverable are still open and need to be settled when resuming this brainstorm.

## Ledger
- Settled: Use existing `npm run qa:pages` + `playwright-cli` setup as the foundation; defer finishing the brainstorm to a later session.
- Leaning: Page-by-page review combining automated DOM probes, fresh mobile screenshots, and interactive state inspection via `--serve`.
- Open (blocking): Target viewports and themes; interactive-state depth (modals/drawers/canvas); audit-report-only vs fix-as-you-go deliverable.
- Open (non-blocking): Permanent `qa:pages` ergonomics probe additions vs ad hoc checks; empty-state mobile review.
- Parked: Real-device iOS/Android manual testing (virtual keyboard, safe-area insets, true touch/pinch gestures); Electron-only desktop flows.
- Assumptions: `playwright-cli` (`0.1.24`) works cleanly with local Chrome/Edge when invoked; fresh `qa:pages` run against `HEAD` will surface any post-Nov-17 regressions.
