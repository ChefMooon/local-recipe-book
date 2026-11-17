---
name: page-qa-harness
type: orc-plan
status: COMPLETED
impl_time: ~1h49m
impl_usage: +45% session, +6% weekly (approximate)
models: [claude/sonnet]
source_brainstorm: none
planner: sonnet/high
implementer: claude sonnet/medium
dispatch: ctx_4ac4b8ba4abb
created: 2026-11-17
phases: 10/10
size: XL
files: 20
plan_time: ~17m20s
plan_usage: +20% session, +2% weekly (approximate)
---

# Plan: page-qa-harness

## Plan (approved)

Produced by the sonnet planner (high effort), revised once with the opus robustness review, the meal-plan fixture request, the archive request, the tablet size and the speed features (presets, build reuse, attach mode).

### Summary

`npm run qa:pages` is a dependency-free tsx orchestrator that drives the global `playwright-cli` over an isolated Hono API server on a temp SQLite DB. It checks every route at four sizes (desktop, phone, small, tablet) plus extra scenarios, and writes a verdict-first report. The default web source is `vite preview` of a reused or fresh `out/web`, with `--dev` as an option. It also adds `npm run typecheck`, and archives the old browser-qa plan. No new dependencies and no `src/` changes.

### Repo facts confirmed by the planner

- Archive convention: `docs/archive/plans/` holds completed and superseded plans (`docs/archive/README.md`, `docs/STRUCTURE.md`). Only link to the old path: `docs/plans/whats-new-update-notes/whats-new-update-notes-brief.md:82`.
- Meal plan changes weeks by button only (`Go to next week`, `WeekView.tsx:705`); date is `useState(() => new Date())`; view from localStorage `cal_view`; h1 "Weekly Meal Plan".
- Overflow is clipped: `body{overflow:hidden}` (globals.css:233), `.shell{overflow:hidden}`, `.contentScroller{overflow-x:hidden;overflow-y:auto}` (app-shell.module.css). Document `scrollWidth` can never exceed the viewport and plain `--full-page` only captures the viewport.
- Router (`src/renderer/router.tsx`) uses route-object arrays: `authenticatedRoutes` (parent `/`, `index:true`, relative children) and `browserRoutes` (adds `/connect`).
- `ui_theme` is stored in localStorage `local-recipe-book.browser.setting.ui_theme` as `JSON.stringify(value)` (`light|dark|system`); mirrored on `document.documentElement.dataset.theme`.
- `build:web` outputs to `out/web` with `emptyOutDir:true`; `vite-plugins/sw-precache.mts` uses a cwd-relative `out/web`, so the build must run from the repo root; `sw.js` starts with `self.__LRB_PRECACHE__=` when complete. `src/renderer/out/` is a stray gitignored artifact to exclude from freshness scans.
- Seed (`src/main/server/lib/seed.ts`) uses the real clock: meals dated from the current week's Monday, about 364 days of history, one grocery list, several recipes; no prep lists or pantry items.
- playwright-cli: `screenshot --full-page`, `network-state-set offline|online`, `console`, `run-code --filename`, `open --config=`, `-s=<name>` sessions, `close-all`/`kill-all`; config keys include `browser.isolated`, `browser.initScript`, `browser.contextOptions.{timezoneId,locale,reducedMotion,serviceWorkers,viewport,colorScheme}` (JSON nesting inferred, unverified).
- Offline signalling: `ConnectionBanner` renders `role="alert"` with "Offline. Showing data from …" or "Server connection lost. …".
- TZ env on the child process changes date behaviour on this Windows host.

### Overview

| id | goal | files | steps | parallel_safe | effort | size |
|---|---|---|---|---|---|---|
| P1 | `typecheck`, `typecheck:web`, `typecheck:node` | 2 | 4 | yes | low | S |
| P2 | Isolated API server entry (electron stub, temp DB, seed on/off, TZ) | 1 | 6 | yes | medium | S |
| P3 | Route registry (ready signals, variants), size aliases, presets, arg parsing, shot planning, rot-guard test | 2 | 7 | yes | medium | S |
| P4 | Probe builders (ready, overflow, determinism), result parsing, classification | 2 | 7 | yes | medium | S |
| P5 | Verdict, grid, findings, summary, `report.json`, `index.html`, prev rotation, hash hints | 2 | 7 | yes | medium | S |
| P6 | Build freshness plus API fixtures (relative to today) | 4 | 8 | yes | medium | M |
| P7 | Session infra: process/session lifecycle, state file, config/init files, CLI wrapper | 2 | 8 | yes | medium | S |
| P8 | One-shot orchestrator (boot to matrix to extras to report) and `qa:pages` | 2 | 11 | no | medium | M |
| P9 | `--serve` / `--attach` / `--stop` | 1 | 7 | no | medium | M |
| P10 | Docs: archive old plan, link fix, `TEST.md`, developer guide | 4 | 6 | no | low | M |

`Size XL · 10 phases · 20 files · 7 parallel_safe · longest chain P3 → P8 → P9 → P10 · risk medium (unverified playwright-cli behaviours, Windows process cleanup, tall-capture resize side effects)`

Files: `package.json`, `scripts/run-typecheck.mjs`, `scripts/qa/qa-api-server.mts`, `scripts/qa/qa-routes.mts` (+`.test.ts`), `scripts/qa/qa-probe.mts` (+`.test.ts`), `scripts/qa/qa-report.mts` (+`.test.ts`), `scripts/qa/qa-build.mts` (+`.test.ts`), `scripts/qa/qa-fixtures.mts` (+`.test.ts`), `scripts/qa/qa-session.mts` (+`.test.ts`), `scripts/qa-pages.mts`, `docs/TEST.md`, `docs/developer-guide.md`, `docs/archive/plans/browser-qa/authenticated-browser-qa-harness-plan.md` (moved and edited), `docs/plans/whats-new-update-notes/whats-new-update-notes-brief.md`.

### Design decisions

Carried over:
1. TypeScript `.mts` run with `tsx --tsconfig tsconfig.node.json`. API server is a child started as `node --import tsx` with `TSX_TSCONFIG_PATH`. Electron stub is a `Module._load` patch before dynamic imports. Hand-built `ServerConfig` with token `qa-pages-test-token`, loopback only, CORS for the web origin. DB and userData paths must be under `os.tmpdir()`. `PA_MACHINE_AUTH_*` blanked. No `prisma db push` (bootstrap creates the schema). Tests import `./x.mjs` resolving to `.mts`.
2. Typecheck uses `run-typecheck.mjs` running both projects and aggregating the exit code, never `tsc -b`. Baseline errors (web 72, node 51) are not fixed.
3. Per-shot probes run in one `run-code --filename` call returning JSON; values never on the command line. playwright-cli runs with cwd in the temp work dir; CLI wrapper copied from snap-basic (`spawnSync` + shell + `quoteArg` on win32, `msedge` fallback).

Changed or new:
4. **Web source: production preview by default.** `vite preview --config vite.web.config.mts --host 127.0.0.1 --port N --strictPort` via `node node_modules/vite/bin/vite.js preview`. Build via `vite build --config vite.web.config.mts` with cwd at repo root. `--dev` runs `vite --host 127.0.0.1 --port N --strictPort` and enables a discarded warm-up pass; no warm-up in preview mode. Do not run QA while Electron dev serves the browser build (build rewrites `out/web`).
5. **Build freshness, conservative.** Reuse `out/web` only if: complete (`index.html`, `sw.js`, at least one file under `assets/`, `sw.js` starts with `self.__LRB_PRECACHE__=`); stamp file `screenshots/qa/.build-stamp.json` exists with `headSha` equal to current `git rev-parse HEAD`; stamp `dirtyFingerprint` equals a fresh SHA-256 of `git status --porcelain -- src vite-plugins vite.web.config.mts package.json package-lock.json tailwind.config.ts postcss.config.mjs tsconfig.web.json tsconfig.base.json`; `T_out > maxInputMtime` where `T_out = min(mtime(index.html), mtime(sw.js))` and inputs are all files under `src/renderer` (excluding `src/renderer/out/**`, `*.test.*`, `src/renderer/test/**`), `src/shared/**`, `vite-plugins/**`, `vite.web.config.mts`, `package.json`, `package-lock.json`, `tailwind.config.ts`, `postcss.config.mjs`, `tsconfig.web.json`, `tsconfig.base.json`; `T_out` not in the future; no input failed to stat. Anything else rebuilds. `--rebuild` forces. Summary prints `build: reused | rebuilt (Ns) | n/a (--dev)`. Stamp written after a successful build, deleted on failure.
6. **Fresh browser per run.** Config JSON `{browser:{isolated:true, contextOptions:{timezoneId, locale:"en-US", reducedMotion:"reduce", serviceWorkers:"allow"}, initScript:[<abs qa-init.js>]}}` passed to `open --config=`. Session named `lrbqa-<runId>`. `serviceWorkers` stays `allow` because the offline scenario needs the SW tier.
7. **Determinism.** Same TZ everywhere (default `UTC`, `--tz` overrides): API child env, `contextOptions.timezoneId`, and `process.env.TZ` at the top of the orchestrator. `qa-init.js` injects on DOMContentLoaded a style `*,*::before,*::after{animation-duration:.001s!important;animation-delay:0s!important;animation-iteration-count:1!important;transition-duration:0s!important;scroll-behavior:auto!important;caret-color:transparent!important}` (not `animation:none`). Each probe waits for `document.fonts.ready` and for API-origin network idle (in-flight request counter via `page.on request/requestfinished/requestfailed`, ignoring `/events` and `/api/sync/revision`, 0 in flight for 500 ms, capped at 8s; a cap hit is a warning note). Every shot starts with `page.goto` (full reload after resize). Sizes set with CLI `resize` once per size group.
8. **Positive ready signal per route.** Registry `ready` object `{heading?, text?, notText?, minMainChars}`. Probe waits (default 15s) for h1 (`getByRole('heading',{level:1,name})`), text, no forbidden text, and `main.innerText.length >= minMainChars`. Loading-marker poll (`/^loading\b/i` leaf text, `[aria-busy=true]`, `[role=progressbar]`, `.animate-pulse`) only as a 3s fallback after ready. Timeout is finding `not-ready`. `#needs-connection-title`, an h1 matching `/not found|something went wrong/i`, and main text `/Unable to load .* right now/` are finding `error-state`. Ready signals: `/` "…, Chef!"; `/meal-plan` "Weekly Meal Plan"; `/grocery-list` "Your Lists"; shop view text `/\d+ of \d+ collected/`; `/prep-lists` "Prep Workflows"; prep view text `/\d+ of \d+ finished/`; `/recipes` "Your Recipes"; recipe detail h1 equals the recipe title ("Recipe not found" is the failure); `/stats` "Meal Activity"; `/pantry` "Pantry"; `/settings` h1 "Household preferences" and absence of "Loading preferences…"; `/connect` "Connect Local Recipe Book".
9. **Overflow check (not document scrollWidth).** Find the scroll container as the nearest ancestor of `main` with `overflow-y` auto/scroll. Metric A: `scroller.scrollWidth > scroller.clientWidth + 1`. Metric B: every visible element with `getBoundingClientRect().right > innerWidth + 1` or `left < -1`, excluding elements inside an ancestor with `overflow-x` auto/scroll, `visibility:hidden` or zero size elements, and the closed mobile menu subtree (class contains `mobileMenu` and not `mobileMenuOpen`). Up to 8 offenders reported as `tag#id.class "text…"` plus rect. Document-level `scrollWidth` kept as a third cheap metric.
10. **Tall captures.** For `phone`, `small`, `tablet` (and any size under `--full-page`) the probe returns `extra = scroller.scrollHeight - scroller.clientHeight`; if `extra > 0` the orchestrator does `resize W min(H+extra, 4000)`, waits for fonts and idle, runs `screenshot --full-page`, then resizes back. Capped height recorded as a note. Measurements run at the nominal viewport before the tall resize. Desktop is viewport-only unless `--full-page`.
11. **Sizes.** `desktop=1440x900`, `phone=390x844`, `small=360x740`, `tablet=768x1024`; aliases accepted wherever sizes are; raw `WxH` also works. Order: desktop, phone, small, tablet.
12. **Registry is the per-page spec.** 12 base routes: `home /`, `meal-plan`, `grocery-list`, `grocery-list-shop /grocery-list/shop/:id`, `prep-lists`, `prep-lists-prep /prep-lists/prep/:id`, `recipes`, `recipes-detail /recipes/:recipeId`, `stats`, `pantry`, `settings`, `connect`. Extras: `meal-plan-next` (set `cal_view=week`, click `Go to next week`, 4 sizes), `recipes-detail-long` (4), `grocery-list-shop-long` (4), `home-menu` (click `Open navigation`, wait for `mobileMenuOpen`, sizes ≤980: phone, small, tablet = 3), `grocery-list-offline` (desktop, phone = 2). Each entry: `pattern`, `slug`, `ready`, optional `needs` (`recipeId`, `groceryListId`, `longGroceryListId`, `prepListId`, `longRecipeId`), `action`, `sizes`, `extra`, `emptyMode`. No per-page test files and no `@playwright/test`.
13. **Shot counts.** Full light: 12×4 = 48 + 17 extras = 65. `--theme both`: 130 (extras once per theme). Quick preset: 12 routes × (desktop, phone) = 24, no extras. `--empty`: 9 non-dynamic base routes × 4 sizes = 36, written to `screenshots/qa/empty/`; the 3 dynamic routes reported `skipped (empty mode)`, not failures. Single page and size: 1.
14. **Presets and selection.** `--routes a,b` (any registry slug incl. extras), `--sizes list` and aliases, `--preset quick|full` (default full; quick = sizes desktop,phone, base routes only, light theme unless `--theme`, no extras unless named), `--no-screenshot` (probes, classification and report but no PNGs, no prev rotation, no contact-sheet regeneration, no tall resize; merges check results into `report.json` marking shots `screenshot:null` without clobbering an existing PNG path). Other flags: `--theme light|dark|both`, `--full-page`, `--dev`, `--rebuild`, `--empty`, `--tz`, `--browser`, `--out`, `--keep-tmp`, `--serve`, `--attach`, `--stop`. Unknown flags and slugs are usage errors (exit 1).
15. **Exit codes.** 0 clean. 1 harness failure, skipped dynamic route in seeded mode, fixture POST failure (message names `METHOD /path (label): status body`), usage error, missing CLI, or stale/dead `--attach` target. 2 findings only. No `--strict`.
16. **Fixtures (API-created, relative to today).** Anchor `weekStartMonday`/`nextWeekStart` computed with TZ-aware local `startOfWeek`, recorded in `report.json` as `seedAnchor {capturedAt, tz, weekStartMonday, nextWeekStart, mode}`. Skipped entirely in `--empty`. Long recipe (~150-char title, 12 ingredients incl. one long-name ingredient, 3 instructions). Next-week meals: a full 7-day week from `nextWeekStart`, BREAKFAST/LUNCH/DINNER plus alternating MORNING_SNACK/AFTERNOON_SNACK each day (28 meals); one Wednesday DINNER named with the long recipe title with `recipeId`; one Friday LUNCH with an unbroken ~70-char single-token name. Second grocery list `QA long names …` with long item names; the seed's current-week list untouched. Prep list via `POST /api/prep-lists` (manual, 2 items) if none. Pantry best-effort, non-fatal. Dynamic IDs resolved by API reads and recorded in `report.json`.
17. **Hamburger shots.** `home-menu` at phone, small, tablet; probe confirms the `mobileMenuOpen` class and a visible "Settings" link.
18. **Offline scenario.** `grocery-list-offline` at desktop and phone: load `/grocery-list`, wait for ready and idle, wait 4s for the snapshot warmer, `network-state-set offline`, wait up to 20s for `[role=alert]` matching `/Offline\.|Server connection lost/`, check main content still ≥ `minMainChars`, screenshot, `network-state-set online`. Findings `offline-banner-missing`, `offline-content-empty`. Fallback if `network-state-set` does not trigger the offline path: `route` abort for the API origin (unverified).
19. **`--empty` pass.** API child gets `QA_SEED=0`; runner skips fixtures; output to `screenshots/qa/empty/`; dynamic routes `skipped-expected`; report records `mode:"empty"`.
20. **Signals.** `summary.txt` and printed summary open with verdict (`CLEAN | FINDINGS | FAILED`), exit code, seed anchor date, git short SHA plus dirty flag, run time, `build:` line; then a route × viewport grid (`OK`, `FIND`, `FAIL`, `skip`, `--`); then findings grouped by kind with offender selectors and PNG path. Kinds: `console-error`, `page-error`, `overflow-scroller`, `overflow-element`, `not-ready`, `stuck-loading`, `redirect`, `error-state`, `theme-mismatch`, `offline-banner-missing`, `offline-content-empty`. `screenshots/qa/index.html` is a dependency-free contact sheet scanning `screenshots/qa/**.png` (excluding `prev/`) and `report.json`. Before overwriting a PNG it moves the old one to `screenshots/qa/prev/<same relative path>`; the summary lists shots whose SHA-256 changed as a hint only (no pixel diffing). PNG dimension checks dropped; only exists and non-zero size.
21. **`report.json` merge rule.** Full-matrix screenshots-on run rewrites `lastRun` and replaces all `shots`. A partial run (route/size filter, `--no-screenshot`, `--attach`) merges into `shots` by key `mode|theme|slug|size`, keeps other keys and PNGs, and sets `lastRun` to this run only. `summary.txt` always describes the current run.
22. **Rot guard.** `qa-routes.test.ts` reads `src/renderer/router.tsx` as text, collects route paths (`path: "/"`, relative children prefixed with `/`, `index: true` as `/`, and `/connect`), and fails if any router path has no registry `pattern` or any registry `pattern` is not in the router. An ordinary unit test; does not gate `qa:pages`.
23. **Serve, attach, stop** (see P9). State file `screenshots/qa/.serve-state.json`. `--stop` first writes a stop marker because on Windows `process.kill(pid,"SIGINT")` terminates without running handlers.
24. **Cleanup robustness.** One cleanup registry runs on `finally`, SIGINT, SIGTERM, SIGBREAK, `uncaughtException`, `unhandledRejection`, and a sync `exit` fallback: close the playwright session; on win32 `taskkill /pid <pid> /T /F` for API and web children (elsewhere signal then SIGKILL); wait for exit and check ports are no longer connectable; `fs.rm` the temp dir with `maxRetries:8, retryDelay:250`. Each step idempotent and individually caught.
25. Keep `typecheck`, no `src/` changes, no new dependencies, `playwright-cli` only; parallel shots out of scope.

### Phases

**P1 – typecheck scripts** (depends_on: none; parallel_safe: yes; effort: low)
- Owns: `package.json` (scripts only), `scripts/run-typecheck.mjs`.
- Steps: (1) create `run-typecheck.mjs` running `node_modules/typescript/bin/tsc -p tsconfig.web.json --noEmit` then `-p tsconfig.node.json --noEmit` via `spawnSync` with `stdio:"inherit"`, no early exit, printing "typecheck: web exit X, node exit Y" and exiting 1 if either fails; (2) add `typecheck`, `typecheck:web`, `typecheck:node` scripts; (3) verify `composite` plus `--noEmit` works, else add `--composite false --incremental false`, and confirm no emit under `out/` beyond a gitignored `.tsbuildinfo`; (4) fix no type error.
- Acceptance: `npm run typecheck` prints real tsc errors (baseline about web 72, node 51) and exits 1; never reports success silently.
- Checks: `npm run typecheck:node` (~10s), `npm run typecheck` (~100s), `npx eslint scripts/run-typecheck.mjs`.

**P2 – isolated API server entry** (depends_on: none; parallel_safe: yes; effort: medium)
- Owns: `scripts/qa/qa-api-server.mts`.
- Steps: (1) read `QA_API_PORT`, `QA_WEB_ORIGIN`, `QA_TOKEN`, `QA_DB_URL`, `QA_USER_DATA`, `QA_SEED` (1|0), `TZ`; exit 1 with a clear message if a required value is missing; (2) refuse unless `QA_DB_URL` is `file:` + absolute path under `os.tmpdir()` and `QA_USER_DATA` under `os.tmpdir()`; (3) set `LOCAL_RECIPE_BOOK_DATABASE_URL`, `LOCAL_RECIPE_BOOK_SEED_DATABASE` from `QA_SEED`, and blank `PA_MACHINE_AUTH_TOKEN`, `PA_MACHINE_AUTH_TOKENS`, `PA_MACHINE_AUTH_ENABLED`; (4) install the electron stub via `Module._load` returning `{app:{isPackaged:false,getPath:()=>QA_USER_DATA,getVersion:()=>"qa"}}`; (5) dynamic imports of bootstrap, app, `@hono/node-server`, prisma; `await bootstrapDatabase()`; build config and `serve` on 127.0.0.1 (`logLevel` warn, `updates` disabled, `cors.origins` = `[QA_WEB_ORIGIN, localhost variant]`); (6) print `QA_API_READY <port>`; on SIGINT/SIGTERM close server and disconnect Prisma.
- Acceptance: `/api/health` 200; `/api/recipes` 401 without token and 200 with it, with recipes when `QA_SEED=1`; with `QA_SEED=0` meals and recipes empty; a path outside tmp is refused; real DB and settings untouched.
- Checks: manual `curl` runs from a scratch dir; `npm run typecheck:node` shows no new errors from the file; `npx eslint scripts/qa`.
- Unverified: `Module._load` patch under `--import tsx`; fallback is a `require.cache` entry for the resolved `electron`.

**P3 – route registry, args, plan, rot guard** (depends_on: none; parallel_safe: yes; effort: medium)
- Owns: `scripts/qa/qa-routes.mts`, `scripts/qa/qa-routes.test.ts`.
- Steps: (1) export `SIZES`, `SIZE_ALIASES`, `QA_TOKEN`, storage keys (`API_URL_KEY`, `API_TOKEN_KEY`, `THEME_KEY`, `CAL_VIEW_KEY="cal_view"`), and `ROUTES` per decision 12 with the ready signals; (2) `parseArgs(argv)` for all flags in decision 14, mutually exclusive `--serve|--attach|--stop`, usage errors for unknown flags/slugs/sizes; (3) `resolveSelection(options)` applying preset defaults, `--routes`, `--sizes`, `--empty`; (4) `buildShotPlan(selection, ids)` returning ordered shots (theme, then size, then route) as `{key, mode, theme, slug, size, url, file, needs, action}` and `skipped[]` (with `expected:true` in empty mode), file names `<slug>-<WxH>.png` (`-dark.png` for dark) under `screenshots/qa/` or `screenshots/qa/empty/`; (5) `extractRouterPaths(source)`; (6) tests: alias resolution, presets, `--routes` with extras, shot counts (65 light, 130 both, 24 quick, 36 empty, 1 single), file naming, skipped handling in both modes, usage errors, and the rot guard against the real `router.tsx`; (7) header note that the registry is the per-page spec.
- Acceptance: `npx vitest run scripts/qa/qa-routes.test.ts` passes; adding a route to `router.tsx` without a registry entry fails the guard.
- Checks: that command, `npx eslint scripts/qa`, `npm run typecheck:node` (no new errors).

**P4 – probe builders and classification** (depends_on: none; parallel_safe: yes; effort: medium)
- Owns: `scripts/qa/qa-probe.mts`, `scripts/qa/qa-probe.test.ts`.
- Steps: (1) `buildInitScript()` (animation-neutralising style, decision 7) and `buildClientConfig({tz})` (decision 6); (2) `buildAuthCode({apiUrl, token, theme, calView})` setting the two auth keys, `THEME_KEY` (`JSON.stringify(theme)`), and `cal_view`; (3) `buildProbeCode({url, ready, settleMs, apiOrigin, action, expectTheme, tallCap})` returning one async function source: request counters, `goto`, optional action (next-week click, hamburger click with class wait), wait on ready, fonts and API idle, overflow metrics, theme (`dataset.theme`), tall extra, final URL, console messages and page errors since navigation, returning `JSON.stringify(result)`; (4) `parseRunCodeResult(stdout)` accepting `--raw` output and `JSON.parse` up to twice, throwing an error with the first 400 chars on failure; (5) `classifyShot(probe, {expectedPath, expectedTheme, mode})` with kinds from decision 20 and an `IGNORED_CONSOLE_PATTERNS` list (empty at the start, each entry commented); (6) offline helpers `buildOfflineWaitCode()` and `classifyOffline()`; (7) tests: probe source parses via `new vm.Script`, classification per kind, parser against a recorded sample (the P8 implementer pastes a real `--raw run-code` sample after the first live run).
- Acceptance: `npx vitest run scripts/qa/qa-probe.test.ts` passes; no browser needed.
- Checks: that command, eslint and typecheck.

**P5 – verdict, report, contact sheet** (depends_on: none; parallel_safe: yes; effort: medium)
- Owns: `scripts/qa/qa-report.mts`, `scripts/qa/qa-report.test.ts`.
- Steps: (1) `computeVerdict(results, harness)` returning `{verdict, exitCode}` per decision 15; (2) `formatSummary(run)` (header, grid, findings grouped by kind, changed-since-prev hints); (3) `mergeReport(existing, run, {full})` per decision 21; (4) `rotateToPrev(files)` per decision 20 returning the hash comparison; (5) `renderIndexHtml(entries)` dependency-free HTML (inline CSS, relative image paths, `loading=lazy`, status badges, grouped by mode, route, size); (6) tests with temp dirs: grid and verdict snapshots, partial-run merge behaviour, prev rotation and hash hint, HTML containing every existing PNG.
- Acceptance: `npx vitest run scripts/qa/qa-report.test.ts` passes.
- Checks: that command, eslint and typecheck.

**P6 – build freshness and fixtures** (depends_on: none; parallel_safe: yes; effort: medium)
- Owns: `scripts/qa/qa-build.mts`, `scripts/qa/qa-build.test.ts`, `scripts/qa/qa-fixtures.mts`, `scripts/qa/qa-fixtures.test.ts`.
- Steps: (1) `qa-build.mts` exports `newestInputMtime(root)`, `buildIsComplete(outDir)`, `computeDirtyFingerprint()`, `decideBuild({rebuild, dev})` returning `{action:"reuse"|"rebuild"|"skip", reason}` per decision 5, `runBuild()` (spawns Vite build, writes the stamp after success, deletes it on failure), `readStamp`/`writeStamp`; git reads are read-only; (2) tests for each reuse-denial reason with a temp tree: missing `sw.js`, incomplete `sw.js` marker, stale input, future `T_out`, stamp missing, SHA mismatch, fingerprint mismatch; (3) `qa-fixtures.mts` exports `anchorFor(now, tz)`, pure builders (`longRecipePayload`, `nextWeekMeals(nextWeekStart, longRecipeId)`, `longGroceryListPayload`, `prepListPayload`, `pantryPayload`) and `createFixtures({fetch, apiUrl, token, empty})`; (4) `createFixtures` reads seed IDs, POSTs each fixture with Bearer auth, returns `{ids, anchor}`; a failed POST throws `FixtureError` naming `METHOD /path (label): status body`; the pantry POST only warns; (5) in `empty` mode returns empty IDs with no POSTs; (6) tests with a stubbed `fetch`: payload shapes (28 next-week meals, long title ≥140 chars, single-token meal name), error naming, anchor math across a year boundary and in a non-UTC TZ; (7) verify against the real routes during P8: `POST /api/meals` accepts `{name, date, mealType, recipeId}`, `POST /api/recipes` requires `instructions`, `POST /api/grocery-lists` accepts the items shape; (8) no `src/` changes.
- Acceptance: both test files pass; `decideBuild` never returns `reuse` when unsure.
- Checks: `npx vitest run scripts/qa/qa-build.test.ts scripts/qa/qa-fixtures.test.ts`, eslint, typecheck.

**P7 – session infrastructure** (depends_on: none; parallel_safe: yes; effort: medium)
- Owns: `scripts/qa/qa-session.mts`, `scripts/qa/qa-session.test.ts`.
- Steps: (1) `pickFreePorts(n)`, `waitForHttp(url, {timeout, headers, expectOk})`, `spawnChild(label, args, {env, cwd})` (captures the last 40 output lines for failure messages), `killTree(pid)` (`taskkill /pid N /T /F` on win32, else process-group kill with SIGKILL escalation), `isPortListening(port)`; (2) `makeCli({cwd, session, browser})` wrapping `playwright-cli` per snap-basic's `run`/`quoteArg` pattern with `open` (msedge fallback on "not found" or "Chromium distribution", never installs anything), `close`, `resize`, `runCode(file)`, `screenshot(absPath, {fullPage})`, `setColorScheme`, `networkState`, `alive()`; all calls run with the work dir as cwd; (3) `writeWorkFiles(workDir, {config, init})`; (4) state-file API: `readState`, `writeState` (atomic tmp+rename), `removeState`, `validateState(state)` (version 1, required fields), `describeStale(state, liveness)`; the state carries `{version, startedAt, runnerPid, apiPid, webPid, apiPort, webPort, token, tempDir, workDir, session, mode, empty, tz, seedAnchor, ids, build, headSha}`; (5) `makeCleanupRegistry()` (decision 24) with `register(label, fn)`, `runAll()` (idempotent, each step caught), `installSignalHandlers()` for SIGINT, SIGTERM, SIGBREAK, uncaughtException, unhandledRejection plus a sync `exit` fallback; (6) `pidLooksLikeOurs(pid, port, expect)` kills by stored PID only if the port responds as expected; runner PID additionally checked via `tasklist` (win32) or `ps -p` for a node image; (7) tests (pure parts only): state validation, atomic write, stale description, cleanup-registry idempotency and ordering, `quoteArg`. Process killing and CLI calls are not unit tested here.
- Acceptance: `npx vitest run scripts/qa/qa-session.test.ts` passes.
- Checks: that command, eslint, typecheck.

**P8 – one-shot orchestrator** (depends_on: P1 (package.json), P2, P3, P4, P5, P6, P7; parallel_safe: no; effort: medium)
- Owns: `scripts/qa-pages.mts` (new), `package.json` (add `"qa:pages": "tsx --tsconfig tsconfig.node.json scripts/qa-pages.mts"`).
- Steps: (1) first lines set `process.env.TZ` (from `--tz`, default `UTC`) before any other Date use; parse args with P3; route `--serve|--attach|--stop` to a stub that exits 1 with "not implemented yet" until P9; (2) preflight: `playwright-cli --version` (exit 1 with `npm install -g @playwright/cli@latest` if missing), `node_modules/vite/bin/vite.js` present, generated Prisma client present (else point to `npm run db:generate`); (3) create temp dir `mkdtemp(<tmp>/lrb-qa-)` with `db/`, `userData/`, `work/`; register cleanup before starting anything; (4) build or reuse per P6 (skipped for `--dev`); pick 2 free ports; (5) start the API (P2, with `QA_SEED` and `TZ`) and the web server (`vite preview`, or `vite` for `--dev`); wait for health (`/api/health` and `/`); (6) run fixtures (P6); a fixture error is a harness failure (exit 1) naming the endpoint; (7) write work files and `open <web>/connect --config=…` under session `lrbqa-<runId>`; capture the `/connect` shots first (no auth); inject auth (P4); for `--dev` only run a discarded warm-up visit of each authenticated route; (8) matrix loop: per theme `set-color-scheme` then re-inject theme; per size `resize`; per shot write the probe file and `runCode` (one retry on "context destroyed"), classify, screenshot (unless `--no-screenshot`) with the tall-capture sequence of decision 10, `rotateToPrev` before overwriting, check only that the file exists and is non-empty; a failed shot is recorded `FAIL` and the loop continues; (9) extras: `meal-plan-next`, long variants and `home-menu` via probe `action`s; `grocery-list-offline` per decision 18; (10) after the loop write `report.json`, `summary.txt`, `index.html`; print the summary and exit per decision 15; teardown always runs; (11) first live run: capture one real `run-code --raw` output into the P4 parser test; confirm `screenshot --filename` accepts an absolute path from the work-dir cwd (else use a relative path with cwd at `screenshots/qa`); confirm `network-state-set offline` triggers the offline banner; confirm the config-JSON nesting.
- Acceptance: `npm run qa:pages` produces the 65-shot light matrix, summary, `report.json`, `index.html`, exits 0 or 2; `--theme both` gives 130; `--empty` gives 36 in `screenshots/qa/empty/` with the 3 dynamic routes skipped-expected; `--preset quick` gives 24; `--routes recipes --sizes phone` gives 1; `--no-screenshot` writes no PNG; `build:` shows `reused` on a second run with no source change and `rebuilt` after touching a file in `src/renderer`; after every run there are no stray node, vite or browser processes, no `lrb-qa-*` temp dir, ports are free, and the real DB and settings are untouched; mobile shots expose existing overflow and console findings.
- Checks: fast `npm run qa:pages -- --routes home --sizes phone`; then the full run, `--theme both`, `--empty`, `--preset quick`, `--dev --routes recipes --sizes desktop`; `playwright-cli list` (no sessions); `git status --short` (only intended files); read at least one desktop, one phone and one `home-menu` PNG; finally `npm run lint`, `npm test`, `npm run typecheck` (baseline errors only). Needs `playwright-cli` plus Chrome or Edge; cannot run in CI.

**P9 – `--serve`, `--attach`, `--stop`** (depends_on: P8; parallel_safe: no; effort: medium)
- Owns: `scripts/qa-pages.mts` (modified).
- Steps: (1) `--serve [--empty] [--dev] [--rebuild] [--tz]`: if a state file exists and its servers are alive refuse ("already serving, run `--stop` first", exit 1); if stale remove it with a notice and continue; run the P8 boot (build or reuse, servers, fixtures, browser with `--idle-timeout=0`, `/connect` plus auth injection); write the state file atomically (decision 24 fields incl. `seedAnchor`, `ids`, `build`, `runnerPid`) and print "serving; run `npm run qa:pages -- --attach [--routes …]`; stop with Ctrl+C or `--stop`"; idle by polling every 1s for the stop marker `screenshots/qa/.serve-stop`; exit gracefully through P7 cleanup on the marker or a signal; (2) shared teardown order: close the browser session, kill the API and web trees (verified by `pidLooksLikeOurs`), check ports are free, remove the temp dir (with retries), remove the state file last; if teardown crashes midway the state file survives so `--stop` can finish; (3) `--attach [--routes …] [--sizes …] [--theme …] [--no-screenshot]`: read and validate state; check `GET /api/preferences` with the token returns 200, `GET /` on the web port returns 200, and `alive()`; if the API or web is dead print which PID and port failed, say "stale serve state; run `npm run qa:pages -- --stop` to clean up", exit 1; if only the browser session is dead reopen it with the same config and re-inject auth (noting it); a flag mismatch (e.g. `--empty` against a seeded server) exits 1 with the reason; skip build, seeding, fixtures and boot; use stored `ids`, `seedAnchor`, `tz`; run only the selected shots through the P8 loop; a route whose ID is not in the state is skipped as in a normal run; partial-run report rules (decision 21) apply; (4) `--stop`: no state file prints "nothing to stop" and exits 0; otherwise write the stop marker and wait up to 15s for the state file to disappear; if it does not, run teardown directly from the state file (close the session using the stored work dir as cwd, kill API and web trees if verified as ours, kill `runnerPid` only if it still looks like a node process, remove the temp dir and the state file, print what was done); always remove the marker; tolerate already-dead processes; (5) a crashed `--serve` leaves a state file with dead PIDs: `--attach` reports it stale (exit 1), `--serve` auto-cleans it, `--stop` completes cleanup; (6) `--stop` lists orphaned `lrb-qa-*` temp dirs older than 24h without deleting them; (7) Windows notes: do not rely on `process.kill(pid)` for graceful stop (marker plus `taskkill /T /F` fallback); `tsx` may add a wrapper node process, so record `process.pid` of the actual script as `runnerPid` and tree-kill children.
- Acceptance: `--serve` in one terminal then `--attach --routes recipes --sizes phone` in another completes in a few seconds writing only that shot, with `index.html` still listing the shots from the earlier full run; `--stop` leaves no node, vite or browser processes, no temp dir and no state file; killing the serve terminal abruptly then `--attach` prints the stale message with exit 1 and `--stop` cleans up.
- Checks: those scenarios by hand, `npx vitest run scripts/qa`, `npm run lint`, `npm run typecheck:node` (baseline only).

**P10 – docs and archive** (depends_on: P9; parallel_safe: no; effort: low)
- Owns: `docs/TEST.md`, `docs/developer-guide.md`, `docs/archive/plans/browser-qa/authenticated-browser-qa-harness-plan.md` (moved), `docs/plans/whats-new-update-notes/whats-new-update-notes-brief.md`.
- Steps: (1) `git mv docs/plans/browser-qa docs/archive/plans/browser-qa`; in the archived plan set front-matter `status: SUPERSEDED` and add a short top note "Superseded by `npm run qa:pages` (CLI, no Playwright dependency, no test-only auth hook)", leaving the body unchanged; (2) in `whats-new-update-notes-brief.md:82` change `docs/plans/browser-qa/` to `docs/archive/plans/browser-qa/` and mention `qa:pages`; re-grep `docs`, `src`, `scripts`, `README.md`, `CHANGELOG.md` for any remaining `browser-qa` path; (3) `docs/TEST.md`: replace the "45 test files, 217 tests" snapshot with real numbers from `npm test`, add a Validation baseline section (typecheck baseline, lint, test, build; CI runs build, lint and test only), add a Page QA section (commands, presets, aliases, `--serve`/`--attach`/`--stop`, outputs `summary.txt`, `report.json`, `index.html`, `prev/`, `empty/`, exit codes, playwright-cli requirement), update the end-to-end gap bullets; (4) `docs/developer-guide.md` near the `dev:web` line (about 106): add a short pointer to `qa:pages`.
- Acceptance: the old path is gone from `docs/plans/`, `git status` shows a rename, no dead links; docs match observed counts and commands.
- Checks: `git status --short`, grep for `docs/plans/browser-qa` (empty), `npm test` to confirm the counts.

### Acceptance criteria (overall)

- `npm run qa:pages` visits all 12 routes at 4 sizes (48 shots) plus 17 extras (65 light shots); prints a verdict-first summary, grid and findings by kind; writes `summary.txt`, `report.json`, `index.html`.
- Isolation: temp SQLite DB and userData with guards; real DB and settings untouched; no `src/` changes; no new dependencies.
- Mobile and tablet shots expose overflow offenders (scroller and element-level) and console errors; tall captures show the full scrollable page.
- Presets, size aliases, route selection and `--no-screenshot` make single-page runs cheap; a second run reuses the build.
- `--serve`, `--attach`, `--stop` work without leaking processes or temp dirs; stale or crashed state is handled.
- Exit codes follow decision 15; `--empty` works as specified; the rot guard fails the unit test on an unmapped route.
- `npm run typecheck` runs and reports the real baseline errors.
- The old browser-qa plan is archived and marked superseded.

### Checks (overall)

- `npm run typecheck`: exits 1 with the baseline errors; a pass means no new errors from `scripts/`.
- `npm run lint`: clean at planning time; must stay clean.
- `npm test`: not run at planning time; must pass including the new `scripts/qa` tests.
- `npm run build`: not run at planning time; not changed by this plan.
- `npm run qa:pages` and the `--serve`/`--attach`/`--stop` flows need `playwright-cli` plus Chrome or Edge; cannot run in CI.

### Risks and open questions

- Unverified until P8's first live run: playwright-cli config JSON nesting; `initScript` semantics (file path vs inline code); the `--raw run-code` output format; absolute-path `screenshot --filename`; whether `network-state-set offline` triggers the app's offline banner.
- The tall-capture resize changes viewport height, so `100vh` and `min-h-screen` layouts grow (e.g. `/connect`); the 4000px cap and a note mitigate this. If screenshots look wrong, fall back to viewport-only shots for those routes.
- Whether `grocery-list` lets the long-names list be selected without clicking is unverified; `grocery-list-shop-long` uses the list ID directly so it does not depend on this.
- Preview mode removes dev-server reloads but registers the production service worker; a fresh profile per run mitigates stale precache.
- The build rewrites `out/web`; running QA while Electron dev serves the browser build can cause a transient 404 there.
- Day-relative seed data and date strings make hash-change hints noisy; they are hints only.
- Summary grid and contact sheet reflect only what exists on disk; `prev/` keeps one previous capture per file.
- Default TZ is `UTC` for determinism with `--tz` to override (confirmed as acceptable at approval).
- `--serve` stores the fixed, non-secret QA token in a state file under the gitignored `screenshots/qa/` (confirmed as acceptable at approval).
- Whether `docs/STRUCTURE.md` should also mention `qa:pages` is left to the user.

### Out of scope / do not touch

- `@playwright/test`, per-page test files, assertion suites, CI gating (`.github/workflows/ci.yml` unchanged), coverage tooling, parallel shots.
- Any test-only auth bypass or any edit under `src/`, including `start.ts`, `static-web.ts`, `auth.ts`.
- The real DB, real userData and settings, and `.env`.
- Electron-window testing; the user's `snap` and `snap-basic` skill files.
- Fixing the baseline type errors.

## Run log

### 1. Planned (2026-11-17)
- Planner: sonnet, high effort; one draft plus one revision (opus robustness review, meal-plan fixtures, archive handling, tablet size, speed features folded in).
- plan_time: ~17m20s (planner draft ~8m, revision ~8m25s, opus review ~1m); one Explore scout earlier in brainstorming (sonnet, ~44s) not counted.
- plan_usage: +20% session, +2% weekly (approximate; includes other activity and review time).
- Reviewers: opus idea-advisor (no repo access) on the first draft.

### 2. Implementer started (2026-11-17)
- Harness: claude, requested and launched sonnet/medium (Orca receipt), `--keep-open`; dispatch `ctx_4ac4b8ba4abb`, run `run_fcd7857a6ac0`.
- Pre-start usage: claude session 26%, weekly 20%.
- Instructed to delegate phases to `orc-phase-implementer` subagents (haiku only for mechanical phases P1 and P10), run P1 to P7 in parallel where disjoint, and report checks needing playwright-cli or a browser as not run if unavailable.

### 3. Implementer report (2026-11-17)
- STATUS: all 10 phases done, one app bug open (outcome succeeded). Phases delegated to subagents: P1-P7 in parallel, then P8 (with one corrective fix), P9, P10.
- CHECKS RUN: 1205 tests pass, lint passes, typecheck at baseline (web 72 / node 51). Live Edge runs covered the 65, 130, 36 and 24-shot matrices plus `--serve`/`--attach`/`--stop` and crash recovery.
- OPEN ISSUES: live runs show an app bug, not a harness bug: `/meal-plan` crashes on repeat load with `e.getFullYear is not a function`, so `meal-plan` and `meal-plan-next` report findings (exit 2).
- NOT RUN: Ctrl+C `--serve` shutdown, the 15s stop-timeout fallback, reopening a dead browser session in `--attach`; a post-fix full 65-shot run was not repeated (only the quick preset).
- Files changed (git): `package.json`, `scripts/run-typecheck.mjs`, `scripts/qa-pages.mts`, `scripts/qa/` (new), `docs/TEST.md`, `docs/developer-guide.md`, `docs/plans/whats-new-update-notes/whats-new-update-notes-brief.md`, and the browser-qa plan renamed to `docs/archive/plans/browser-qa/`. No `src/` changes.
- cost: stage=implement harness=claude model=sonnet/medium (launched as requested) time=~1h40m (Orca timestamps are in mixed formats; approximate) usage=+45% session, +6% weekly (approximate; includes this coordinator's session)

### 4. Review round 1 (2026-11-17)
- Reviewer: claude orc-phase-verifier subagent (sonnet), read-only. cost: stage=review harness=claude model=sonnet time=~2m10s usage=n/a
- Verdict: fixes-needed (no blockers). Checks run by reviewer: `npx vitest run scripts/qa` 84 tests pass; lint clean; `typecheck:node` 51 errors (baseline, none new from `qa-*`). Not run: `qa:pages`, `--serve`, web typecheck, full `npm test`.
- Criteria: no `src/` changes, no new dependencies, isolation guards, loopback-only binding, exit codes, conservative build reuse, report merge rule and docs all met.
- Distilled findings:
  - F1 major `scripts/qa-pages.mts:747-755, 805-807, 1015, 1023`: `--stop` and `--serve` stale cleanup kill the stored `runnerPid` after only checking it is a live node process; a reused PID could kill an unrelated node process. Fix: record the runner's start time or command line in the state and verify it, or never kill the runner.
  - F2 minor `scripts/qa-pages.mts:812`: `removeTempDir(state.tempDir)` has no guard on a path read from the state file. Fix: require under `os.tmpdir()` with an `lrb-qa-` basename.
  - F3 minor `scripts/qa/qa-build.mts:242-255`: the build child is not registered with the cleanup registry. Fix: register its PID.
  - F4 minor `scripts/qa-pages.mts:652`: `isFullMatrix` ignores `--attach`, so an unfiltered attach replaces `shots` instead of merging. Fix: force `full:false` for attach.
  - F5 minor `scripts/qa-pages.mts:162-167`: `literalOf` reduces regex ready signals to their longest literal, weakening decision 8 (e.g. "collected"). Fix: preserve the regex or document the trade-off.
  - F6 note: Ctrl+C serve shutdown, the 15s stop fallback, dead-session reopen in attach and a full post-fix 65-shot run were not run; docs state Ctrl+C stops serve as fact.
- Dropped: orchestrator has no unit tests (matches the plan); `qa-session.mts:553-558` kill-without-exited-check, folded into F1.
- Observation, outside this plan: the `/meal-plan` `getFullYear` crash is probably an app bug, not harness-caused. The harness injects only `cal_view="week"`, a plain string; the crash happens on repeat loads, pointing at persisted state (likely the offline snapshot or React Query hydration turning ISO date strings into non-Date values near `calendar.ts:585, 656, 835`). Root cause unverified.

### 5. Fixes sent (2026-11-17)
- User chose F1, F2, F3+F4 and F5. Sent as one self-contained message to the implementer (follow-up dispatch `ctx_940b0b68b8c7`, same terminal and context). Pre-send usage baseline: claude session 74%, weekly 27%.
- Also asked: reword the Ctrl+C-stops-serve claim in the docs unless verified; keep the same rules (no `src/` changes, no new dependencies, no commit) and re-run the checks.
- Not selected: F6 note (unrun scenarios), reported as open.

### 6. Fixes applied (2026-11-17)
- Implementer report (outcome succeeded; two sequential sonnet implementers): F1 runner and child kills now verify process start time and refuse when unverifiable; F2 state-derived temp and work paths guarded; F3 build child registered for cleanup; F4 attach runs always merge; F5 ready regexes keep real regex semantics; docs reworded so `--stop` is the supported way to stop `--serve`.
- CHECKS RUN: `npx vitest run scripts/qa` 103 tests pass; lint clean; `typecheck:node` at the 51 baseline, nothing new from `scripts/`; live smoke `qa:pages --routes home --sizes phone` CLEAN, exit 0, no leaked sessions or temp dirs.
- NOT VERIFIED: real SIGINT during a build, the `ps lstart` path on non-Windows, Ctrl+C on `--serve`.
- DEVIATION: the shop and prep ready regexes were left untightened because the worker could not confirm the fixtures guarantee non-empty lists.
- cost: stage=fixes harness=claude model=sonnet/medium time=~8m50s usage=+5% session, +0% weekly (approximate; includes this coordinator)

### 7. Completed (2026-11-17)
- Built: `npm run qa:pages` (one-shot, `--serve`/`--attach`/`--stop`, presets, `--empty`, `--theme`, `--no-screenshot`, build reuse), `npm run typecheck`, the `scripts/qa/` helpers with 103 tests, refreshed `docs/TEST.md` and `docs/developer-guide.md`, and the old browser-qa plan archived to `docs/archive/plans/browser-qa/` as SUPERSEDED. No `src/` changes, no new dependencies.
- Checks: `vitest scripts/qa` 103 pass, lint clean, `typecheck:node` baseline 51 (web 72), live smoke CLEAN. One review round (sonnet verifier); F1 to F5 applied.
- Open: `/meal-plan` crash on repeat load (`e.getFullYear is not a function`), probably an app bug outside this plan; real SIGINT during a build, the non-Windows `ps lstart` path, Ctrl+C on `--serve`, reopening a dead browser session in `--attach`, and a full post-fix 65-shot run were not verified; shop and prep ready regexes not tightened.
- Models reported: implementer claude sonnet/medium orchestrating sonnet (and possibly haiku) `orc-phase-implementer` subagents; reviewer sonnet.
- Cost summary:
  - plan: sonnet/high, ~17m20s, +20% session, +2% weekly
  - implement: claude sonnet/medium, ~1h40m, +45% session, +6% weekly
  - review: claude sonnet verifier, ~2m10s, usage n/a
  - fixes: claude sonnet/medium, ~8m50s, +5% session
  - total time ~2h08m; usage deltas approximate and not summed across stages; plan size XL (10 phases, 20 files)

<!-- run-log-end -->
