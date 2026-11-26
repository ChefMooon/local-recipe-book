# Test Coverage Status

## Purpose

This document summarizes the current state of automated test coverage in Local Recipe Book.
It is a practical coverage map, not a line-by-line percentage report.

## Current Snapshot

- Test runner: Vitest
- Last full run: 2026-11-25, passing
- Result: 204 test files, 1684 tests passed

Command used:

- npm run test

## Validation Baseline

Checks and their current state:

| Check | Command | Status |
| --- | --- | --- |
| Build | `npm run build` | Runs in CI |
| Lint | `npm run lint` | Runs in CI |
| Test | `npm run test` | Runs in CI; 204 files, 1684 tests passing (2026-11-25) |
| Typecheck | `npm run typecheck` | Local only; not in CI. Web and node checks passed (2026-11-25) |

- `npm run typecheck` runs `typecheck:web` (`tsconfig.web.json`) and `typecheck:node` (`tsconfig.node.json`) through `scripts/run-typecheck.mjs`. It is not a CI gate.
- CI (`.github/workflows/ci.yml`) runs `npm run build`, `npm run lint` and `npm run test` on pull requests to `main`. It does not run typecheck or the page QA harness.

## Coverage Metrics Availability

Percentage coverage reporting is not currently configured.

When coverage was requested with npm run test -- --coverage, Vitest reported a missing dependency:

- @vitest/coverage-v8

Because of that, this document reports qualitative coverage by feature area.

## What Is Covered Today

### Shared Schemas and Config

- Recipe and menu-export schema validation, including backward-compatible import handling
  - `src/shared/schemas/recipe-schemas.test.ts`
  - `src/shared/schemas/menu-export-schemas.test.ts`
- Menu export formatting and escaping
  - `src/shared/menu-export.test.ts`
- Server and client config loading from TOML and environment variables
  - `src/shared/config/__tests__/loader.test.ts`

### Main Process Server Logic

- Recipe ingest HTML parsing helpers, ingredient normalization, and unit conversion
  - `src/main/server/services/recipe-service.ingest-parser.test.ts`
  - `src/main/server/lib/ingredient-normalizer.test.ts`
  - `src/main/server/lib/unit-converter.test.ts`
- Meal ordering, meal-bank operations, last-made synchronization, and analytics
  - `src/main/server/services/meal-service.reorder.test.ts`
  - `src/main/server/services/meal-service.last-made.test.ts`
  - `src/main/server/services/meal-service.analytics.test.ts`
- Grocery service behavior and route validation
  - `src/main/server/services/grocery-service.test.ts`
  - `src/main/server/routes/grocery-lists.test.ts`
- Route behavior for meals, prep lists, menu export, and stats
  - `src/main/server/routes/meals.reorder.test.ts`
  - `src/main/server/routes/meals.slot-batch.test.ts`
  - `src/main/server/routes/prep-lists.test.ts`
  - `src/main/server/routes/menu-export.test.ts`
  - `src/main/server/routes/stats.test.ts`
- LAN runtime settings resolution
  - `src/main/server/lib/lan.test.ts`

### Renderer Logic and UI Behavior

- Application shell, connection, browser platform, and core utility behavior
  - `src/renderer/components/layout/app-shell.test.tsx`
  - `src/renderer/lib/platform/browser.test.ts`
  - `src/renderer/lib/calendar.test.ts`
  - `src/renderer/lib/grocery.test.ts`
  - `src/renderer/lib/recipe-instruction-annotations.test.ts`
- Meal-plan conflict, drag/drop, duplicate, edit, meal-bank, profile, menu-export, and undo/redo flows
  - `src/renderer/components/meal-plan/`
  - `src/renderer/pages/meal-plan.conflict-flow.test.tsx`
- Recipe detail, cards, and add-recipe workflows
  - `src/renderer/pages/recipes/detail.test.tsx`
  - `src/renderer/components/recipes/`
- Settings, LAN onboarding, and meal-type management
  - `src/renderer/components/settings/`
- Accessibility and browser QA behavior for selected controls and routes
  - `src/renderer/components/ui/accessible-heatmap-cell.test.tsx`
  - `src/renderer/pages/connect.qa.test.tsx`
  - `src/renderer/pages/throttling-ui.qa.test.tsx`

## Page QA (`npm run qa:pages`)

A local, manual page-level harness. It drives the global `playwright-cli` through a real browser against an isolated Hono API server on a temporary SQLite database, captures each route at several viewport sizes, and writes a verdict-first report. It is dependency-free (no Playwright package in the repo) and is not run by Vitest or CI.

The page probe also emits warning findings for visible controls smaller than 40px (32px for icon-only compact controls), clipped text, and text below 14px. Warnings appear in the report but do not change the shot status or run verdict. These checks are limited to visible elements inside `main` or the app shell; hidden content is ignored, and inline text links are exempt from target-size checks. Review them alongside the screenshot because the probe cannot determine whether a compact target is appropriate for its context.

Requirements:

- `playwright-cli` installed globally and on `PATH`. A missing CLI is a harness failure (exit 1).
- Google Chrome or Microsoft Edge. Pick one with `--browser`.
- Do not run it while Electron dev is serving the browser build.

Presets:

- `--preset quick`: desktop and phone sizes, base routes only, 24 light shots.
- `--preset full` (default): 12 base routes at 4 sizes plus 17 extra scenario shots, 65 light shots. A full light run takes about 7 minutes.

Sizes (aliases, or a raw `WxH` such as `1280x800`):

| Alias | Size | Also accepted |
| --- | --- | --- |
| `desktop` | 1440x900 | |
| `phone` | 390x844 | `mobile` |
| `small` | 360x740 | `small-phone` |
| `tablet` | 768x1024 | |

Common flags:

- `--routes <slug,...>` and `--sizes <size,...>` filter the matrix. Route slugs are listed in `scripts/qa/qa-routes.mts`.
- `--theme light|dark|both` (default `light`).
- `--full-page` captures full-page screenshots.
- `--dev` uses the Vite dev server instead of the production preview of `out/web`.
- `--rebuild` forces a web build. Otherwise an unchanged `out/web` is reused.
- `--empty` runs against an empty database. It captures 36 shots to `screenshots/qa/empty/` and expects dynamic routes to be skipped.
- `--tz <zone>` sets the time zone (default `UTC`).
- `--browser <name>` selects the browser.
- `--out <dir>` changes the output directory (default `screenshots/qa/`).
- `--keep-tmp` keeps the temporary database and directory.
- `--no-screenshot` skips PNG capture and keeps the existing images.

Persistent serve mode:

- `--serve` boots the seeded API and web servers, leaves them running, and records their state.
- `--attach [--routes ...] [--sizes ...]` captures against the running server. `--tz`, `--empty` and `--dev` must match the running instance, and `--rebuild` is rejected. A mismatch exits 1.
- `--stop` (`npm run qa:pages -- --stop`) is the supported way to stop a served instance and remove its state. Ctrl+C in the `--serve` terminal is best effort and has not been verified.
- `--serve`, `--attach` and `--stop` are mutually exclusive.

Outputs (under the gitignored `screenshots/qa/`):

- `summary.txt`: verdict, exit code, `build: reused|rebuilt|n/a (--dev)`, and findings.
- `report.json`: machine-readable run record. The report is merged across filtered runs.
- `index.html`: gallery of the captured shots.
- `prev/`: the previous capture for each file, rotated before each run so the new capture can be compared against it.
- `empty/`: shots from `--empty` runs.
- `.serve-state.json`: state for `--serve`/`--attach`/`--stop`. Do not commit it.

Exit codes:

- `0`: clean run, no findings.
- `1`: harness failure. This includes usage errors, a missing `playwright-cli`, fixture setup failure, a stale or mismatched `--attach`, and a dynamic route skipped in seeded mode.
- `2`: the run completed and reported findings. Review `summary.txt`.

## Coverage Gaps and Risk Areas

The following areas currently have little or no automated coverage.

### Electron and App Shell

- Main process startup lifecycle in src/main/index.ts
- Electron-only flows (tray, window, updater, preload IPC) are outside `npm run qa:pages`, which drives the browser build only
- Direct Electron tray/window event wiring remains primarily a manual smoke-test area; shutdown coordination is covered by src/main/shutdown.test.ts and server close completion by src/main/server/start.test.ts
- Preload bridge contract in src/preload/index.ts
- IPC handler wiring in src/main/ipc/index.ts

### Server Integration and API Surface

- End-to-end route tests for src/main/server/routes/*
  - `npm run qa:pages` drives the real web app against an isolated API and captures every route, but it is a manual screenshot and console check, not an assertion suite. It runs outside Vitest and CI and does not replace route tests.
- Auth middleware behavior under real request flows
- Integration tests around Prisma persistence and data serialization
- Failure-mode tests for server startup/port fallback in src/main/server/start.ts

### Renderer Breadth

- Many pages and components outside the currently targeted contexts and profile workflows
- Data fetching and mutation flows that depend on full API integration
- Error state and retry UX coverage across the app

### Packaging and Distribution

- Build artifact validation for packaged Electron outputs
- Auto-update behavior and updater event handling

## Current Testing Strategy (Observed)

The current suite is strongest at:

- Business logic and schema validation
- Focused UI interaction tests for high-value workflows
- Isolated testing with mocks to keep tests deterministic and fast

The current suite is weakest at:

- Cross-layer integration (renderer -> IPC -> server -> database)
- Electron runtime behavior in realistic app lifecycle scenarios
- Quantitative coverage tracking over time

## Recommended Next Steps

1. Enable numeric coverage reporting by adding a Vitest coverage provider and a coverage script.
2. Add integration tests for core API routes and middleware behavior.
3. Add focused tests for IPC channels and preload contract stability.
4. Add smoke tests for Electron startup, tray behavior, and updater flows.
