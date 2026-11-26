# Mobile UI Review Findings (P1 baseline)

Audit date: 2026-11-25. Scope: 390x844 (`phone`) and 360x740 (`small`), light theme, seeded and empty modes. Screenshots are gitignored and remain under `screenshots/qa/`; each slug below is relative to its mode directory unless stated otherwise.

## Harness verdicts

| Run             | Command / result                                                                                                                                                                                                                                                                                                                 |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Seeded baseline | `npm run qa:pages -- --sizes phone,small --theme light --full-page --out screenshots/qa/mobile-baseline`; exit 2, `VERDICT: FINDINGS`, 33/33 screenshots captured. Route-specific exceptions: `grocery-list-offline` is defined for 390x844 only; the meal-plan and meal-plan-next 360 captures render the route error boundary. |
| Empty baseline  | `npm run qa:pages -- --sizes phone,small --theme light --full-page --empty`; exit 2, `VERDICT: FINDINGS`; 18 screenshots captured (nine renderable base routes × two sizes); detail routes are expected skips.                                                                                                                   |
| Tool / flags    | `playwright-cli --version` = 0.1.24. `scripts/qa/qa-routes.mts` confirms `--sizes`, `--theme`, `--full-page`, `--out`, and `--empty`; extras are `meal-plan-next`, `recipes-detail-long`, `grocery-list-shop-long`, `home-menu`, and `grocery-list-offline`.                                                                     |

The first overlapping seeded/empty launch failed during a concurrent web build (exit 1, `web build failed with exit code 1`). The subsequent seeded run reused the completed build and finished normally with exit 2. The empty run rebuilt and finished with exit 2. These are QA findings, not harness failures. Both summary files are the source for measured geometry and browser errors. The empty screenshots and seeded screenshots were visually inspected; harness checks cannot certify keyboard order, focus behavior, target dimensions, or contrast, so those remain for route-level verification in the fix phases.

## Findings

Severity: S1 = unusable; S2 = degraded. Root-cause classes follow D4. A screenshot slug ending in a size is required for both sizes unless noted.

| ID                      | Severity | Root cause                              | Sizes                                                 | Screenshot slug(s)                                                      | Finding and proposed fix owner                                                                                                                                                                                                                                                                                                                              |
| ----------------------- | -------- | --------------------------------------- | ----------------------------------------------------- | ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F-home-1                | S1       | page-specific / data state              | empty: both                                           | `empty/home-390x844`, `empty/home-360x740`                              | Empty home remains on “Loading this week's list”. Resolve the empty-state data/loading branch and render the page's empty call to action. P5.                                                                                                                                                                                                               |
| F-meal-plan-1           | S1       | page-specific / date serialization      | small; seeded `meal-plan-next`: both                  | `meal-plan-360x740`, `meal-plan-next-390x844`, `meal-plan-next-360x740` | Meal plan at 360x740 and both next-week scenarios fail with `TypeError: e.getFullYear is not a function`; next-week action also times out and route error boundary replaces the page. Trace the date value through fixture/action serialization and route state, then correct the owning meal-plan data contract. P5.                                       |
| F-grocery-list-1        | S2       | page-specific / frame                   | both                                                  | `grocery-list-390x844`, `grocery-list-360x740`                          | Long selected-list heading is visibly cut off (`QA long names for the grocery l…`) rather than wrapping or safely truncating. Keep the complete title available and fit the header within the content width. P6.                                                                                                                                            |
| F-grocery-list-shop-1   | S2       | page-specific / layout                  | both                                                  | `grocery-list-shop-long-390x844`, `grocery-list-shop-long-360x740`      | QA probe reports content boxes extending to x=568 in viewports 390/360, including list name and progress text. Reflow the long-name header and its progress row within the viewport; preserve legibility without page-level horizontal scrolling. P6.                                                                                                       |
| F-prep-lists-1          | S2       | page-specific / layout                  | both                                                  | `prep-lists-390x844`, `prep-lists-360x740`                              | Add-item input and `+ Add` action exceed the viewport; at 390px the button reaches x=441, at 360px the input reaches x=368 and button x=441. Allow the form row to shrink/wrap at its owning component. P6.                                                                                                                                                 |
| F-pantry-1              | S2       | page-specific / long content            | both                                                  | `pantry-390x844`, `pantry-360x740`                                      | Long pantry item row text and metadata boxes extend to x=413 (viewport 390/360); visible name is clipped at the right edge. Constrain row children with a shrinkable text column and wrap/ellipsis policy that leaves actions and metadata usable. P6.                                                                                                      |
| F-recipes-detail-long-1 | S3       | page-specific / long content            | both                                                  | `recipes-detail-long-390x844`, `recipes-detail-long-360x740`            | Long recipe title wraps into many lines but remains within the card and readable; no correction required unless a shared title treatment is adjusted. P7, monitor only.                                                                                                                                                                                     |
| F-stats-1               | S2       | page-specific / chart labels            | both                                                  | `stats-390x844`, `stats-360x740`                                        | 52-week heatmap month labels crowd and clip at the card edge (e.g. partial “Ma” at 390). Make the chart's labels fit or provide a deliberate compact label treatment while preserving the chart's existing scroll/size behavior. P5. Full-page capture is capped at 4000px (actual page 4757/4773px), so the page tail is not covered by these screenshots. |
| F-breakpoint-1          | S2       | breakpoint / shell policy inconsistency | both (source-level; no visible shell defect isolated) | all base route slugs                                                    | Breakpoint policy differs across shell JS (980), shell CSS (1024/980/768/480), phone query (600), STYLE-GUIDE (900/768/600/480), and DESIGN (1024/600). Mobile captures alone cannot choose the shell cutoff, but demonstrate the need for one agreed policy before further breakpoint-specific fixes. P3 conditional on D3 owner choice.                   |
| F-empty-home-2          | S2       | shared-component / loading state        | empty: both                                           | `empty/home-390x844`, `empty/home-360x740`                              | Same stuck-loading state as F-home-1; classify once with F-home-1 rather than duplicate implementation. Empty-mode screenshot confirms it at both sizes. P5.                                                                                                                                                                                                |
| F-home-3                | S2       | shared-component / text size            | both                                                  | `home-390x844`, `home-360x740`, `settings-390x844`, `settings-360x740`, `grocery-list-390x844` | P2 measured the shared PageHeader eyebrow at 12px, below the 0.875rem minimum at phone widths. Increase the owning PageHeader style to 0.875rem. Affected routes: `/`, `/meal-plan`, `/grocery-list`, `/prep-lists`, `/pantry`, `/recipes`, `/stats`, and `/settings`. P4.                                                                                                               |

The seeded harness reports 15 `overflow-element` records, many of which are repeated elements from the same underlying F-grocery-list-shop-1, F-prep-lists-1, and F-pantry-1 issue. It reports six `console-error` records, all repeated `getFullYear`/route-render errors for F-meal-plan-1, and three `not-ready` records for meal-plan readiness/action timeouts. There were no harness-reported overflow or console findings on home, grocery-list index controls, grocery shop short, prep detail, recipes index, recipe detail, settings, connect, or home-menu.

## Shared-component impact

- **P3 shell/breakpoint:** policy affects the 11 AppShell routes (all base routes except `/connect`) and `home-menu`. The screenshots show the shell header and open mobile nav fitting both sizes; there is no observed shell overlap. Consolidate only after the D3 owner decision and only to resolve the documented conflicting policy.
- **P4 page frame / shared primitives:** P2's live probe identifies a shared PageHeader eyebrow at 12px on home, settings, and grocery list. Raise the shared eyebrow to 0.875rem; this affects `/`, `/meal-plan`, `/grocery-list`, `/prep-lists`, `/pantry`, `/recipes`, `/stats`, and `/settings`. Other P2 `text-too-small` warnings are route-owned metadata or labels and remain with their page phases. The `.contentScroller` `text-clipped` reports are probe false positives: the shell intentionally has `overflow-y: auto`, so content taller than the viewport has a larger `scrollHeight`; screenshots do not show clipped strings, and its horizontal overflow measure is clean. P2's small-target warnings point to route-owned controls, chart cells, or the shell wordmark; shared `Button` default and icon sizes already meet 40px. No additional P4 change is supported.
- **P5:** `/meal-plan`, `/stats`, `/settings`, `/connect`, `/` and `meal-plan-next`. Root/empty state belongs to home; date error belongs to meal-plan; chart labels belong to stats. Settings and connect have no screenshot findings.
- **P6:** `/grocery-list` (including shop + offline), `/prep-lists` (including prep detail), `/pantry`. Shop-long, prep-list form, pantry long-row and grocery-list heading are route-owned. Prep detail and offline banner screenshots are legible and do not show overlap; offline scenario is only captured at 390x844 by registry design.
- **P7 baseline:** `/recipes`, `/recipes/:recipeId` and long-detail extra had no screenshot S1/S2 finding; the long detail title wrapped successfully. Post-shared-change P2 warning review is recorded below.

No new UI primitive is justified by P1. Use the existing PageHeader, Button, Tooltip and VisualIcon where applicable. No copy change is proposed.

## Pass 2 deferrals

No modal, drawer, tab, Meal Events canvas, or overlay defect was evaluated or added. Those surfaces remain explicitly deferred. The `home-menu` extra was captured and inspected as the requested shell/menu scenario; it is a pass-1 route-level check, not a pass-2 overlay audit.

## D3 breakpoint recommendation

Recommendation: use **768px** as the shell collapse cutoff, subject to owner confirmation at the P1 checkpoint. It is already the STYLE-GUIDE's nav-collapse value and aligns with the existing settings-grid collapse; it avoids changing the established mobile/desktop navigation contract to 900 or 1024 without screenshot evidence. The per-page `900px` calendar adjustments can remain a distinct component breakpoint if their ownership is documented. If 768px is confirmed, P3 should consolidate the JS/CSS shell decision around that value and add CSS/JS parity coverage. P1 did not prove that 768, 900, or 1024 is the desired product cutoff, and this recommendation is not an approval to implement it.

## Concrete P3–P7 work lists

- **P3 (conditional, owner D3):** resolve F-breakpoint-1 by consolidating shell query and CSS only after confirming 768px (recommended) or another cutoff. No other shell fix is evidenced. The owner confirmed 768px; P3 implementation and verification are recorded below.
- **P4:** fix F-home-3 in the shared PageHeader and align the eyebrow row in STYLE-GUIDE. No other P4 root cause is evidenced by P1/P2.
- **P5:** F-home-1/F-empty-home-2 (one fix); F-meal-plan-1; F-stats-1. Settings/connect have no findings.
- **P6:** F-grocery-list-1; F-grocery-list-shop-1; F-prep-lists-1; F-pantry-1. Short shop, prep detail and offline extra were clean in the baseline scope.
- **P7:** no S1/S2 work. F-recipes-detail-long-1 is S3 observation only; recipes list/detail have no baseline screenshot findings.

## P3 implementation status

- **F-breakpoint-1 — implemented:** the confirmed 768px shell cutoff now comes from `APP_SHELL_MOBILE_MEDIA_QUERY` in `src/renderer/lib/use-media-query.ts`. AppShell uses `useMediaQuery`; shell navigation CSS follows the same cutoff. A parity test ties the query value to those CSS rules.
- **Shell interaction:** the hamburger target is 40×40px. The mobile navigation exposes expanded state, closes with Escape, and returns focus to its trigger. No P1 safe-area or header-height defect was recorded, so those styles were not changed.
- **Verification:** seeded browser captures for `home-menu`, `home`, and `settings` were CLEAN at 390×844 and 360×740. Desktop captures for `home` and `settings` were CLEAN at 1440×900. P2's warning-only ergonomics findings remain visible in the QA report and are outside F-breakpoint-1.
- **Final status:** pending P8 re-verification.

## P4 implementation status

- **F-home-3 — implemented:** PageHeader eyebrow is now 0.875rem (14px) with the semantic muted-foreground token, which meets 4.5:1 on the light app surface. The orange accent reached only 3.59:1 against cream. STYLE-GUIDE now specifies the normal-text contrast threshold. Affected pages are `/`, `/meal-plan`, `/grocery-list`, `/prep-lists`, `/pantry`, `/recipes`, `/stats`, and `/settings` through their shared PageHeader.
- **P2 warning review:** P2's `contentScroller` clip warnings are false positives from the vertically scrollable shell container (`scrollHeight > clientHeight`); screenshot review shows no clipped text and no horizontal overflow. Other small-text and target warnings are in route-owned labels/controls or the shell/data visualization and have no shared PageHeader/Button/token root cause in P4 scope.
- **Verification:** `npm run qa:pages -- --attach --routes home,meal-plan,grocery-list,prep-lists,pantry,recipes,stats,settings --sizes phone,small --theme light --full-page --out screenshots/qa/mobile-p4-shared` captured all 16 views (exit 2 / FINDINGS). Home, grocery list, recipes, stats, and settings were CLEAN at both target sizes. Meal plan at 360px shows the existing F-meal-plan-1 date error; prep lists and pantry show their existing F-prep-lists-1 and F-pantry-1 overflow findings. The text-size report no longer flags the shared PageHeader eyebrow. Visual review of home at 390px and settings at 360px shows the updated heading remains legible and within the frame.
- **Desktop smoke:** the same eight routes at 1440×900 captured (exit 2 / FINDINGS). Home, grocery list, prep lists, pantry, recipes, stats, and settings were CLEAN. Meal plan retains F-meal-plan-1's fixture/date error at desktop too. No new frame or PageHeader regression was observed.
- **Checks:** `npx vitest run src/renderer/components/ui src/renderer/test/qa` passed (9 files, 27 tests); focused PageHeader/AppShell tests passed (3 files, 13 tests); `npm test` passed (203 files, 1,681 tests); `npm run typecheck` passed for web and node; `npm run lint` passed.
- **Other P2 warnings:** no extra shared target primitive was identified. The shell wordmark/nav targets are owned by P3; home chart cells and controls are route/data-visualization controls; remaining small text and controls are owned by P5/P6/P7. No global token was added because the corrected PageHeader value has only one owning declaration and tokens are reserved for repeated values.

## P5 implementation status

| Finding / warning | Status | Evidence and resolution |
| --- | --- | --- |
| F-home-1, F-empty-home-2 | Fixed | Home now treats a resolved `null` grocery-list query as an empty state, with a `Create List` route action and explanatory copy. Empty home screenshots at 390×844 and 360×740 show the CTA; the same fix avoids rendering meaningless collected/remaining counts while no list exists. |
| F-meal-plan-1 | Fixed | The offline snapshot deep-copy routine now preserves `Date` instances. The focused snapshot test saves and restores a meal date and asserts `getFullYear()` remains callable. Seeded `/meal-plan` and `meal-plan-next` both render without page errors at both sizes. No API/server code changed. |
| F-stats-1 | Fixed | Month labels are sorted before checking adjacency; when consecutive month labels start within two weeks, the earlier label shortens to its initial while an `<abbr>` retains the full name. The heatmap unit test covers the collision case. Chart axes, visible stats labels, ingredient pills and pantry summary text meet the 0.875rem minimum. |
| P5 route-owned S2 small text | Fixed | Raised confirmed visible Home dashboard/empty-state, meal-plan board, stats chart/KPI/list and settings/connect labels to at least 0.875rem. QA no longer reports visible in-scope under-14px text on those route surfaces. The 30px Meal Bank add button is now 32×32px; standard settings sections, connect fields and meal-plan slot controls meet 40px. Compact meal-plan view/history buttons remain 32px, meeting the compact minimum. |
| Home and Stats heatmap cells | Deferred to pass 2 | D4 classifies these real chart controls at 12×12px on Home and 10×10px on Stats. The owner chose to preserve the dense 52-week visualization cell size in this pass. Each chart remains inside its own horizontal overflow container, outside the `main` ancestor chain; both keep their text labels, and cells remain keyboard-focusable buttons with per-date `aria-label`s. QA reports these as the only data-cell target warnings on Home/Stats. |
| Meal Bank drawer text warnings | Deferred to pass 2 | The QA `meal-plan-next` scenario intentionally leaves the Meal Bank drawer open; small labels, the handle and hint in that overlay are visible in `meal-plan-next-390x844` / `meal-plan-next-360x740`. Drawers are explicitly out of P5 scope in D7, so no drawer styles were changed. The side handle is 32px wide, satisfying the compact target. |
| `text-clipped` probes | False positives | Reports target the vertically scrollable AppShell `.contentScroller` because `scrollHeight > clientHeight`, plus visually hidden `.sr-only` descriptions. Screenshots show no clipped visible strings; page-level and `main` horizontal overflow checks are clean. |
| F-shell-wordmark (P2 target warning) | Fixed in shared shell | The logo link has a minimum 40px height. This affects all 11 AppShell pages; `/connect` uses PublicBrowserLayout and is unaffected. P5 route screenshots show the shared logo target. |

- **Verification:** `npm run qa:pages -- --routes home,meal-plan,stats,settings,connect,meal-plan-next --sizes phone,small --theme light --full-page --out screenshots/qa/mobile-p5-final3` exited 0 with `VERDICT: CLEAN` and 12/12 captures. Empty Home was separately captured at both sizes (`screenshots/qa/mobile-p5-empty-final`) with `VERDICT: CLEAN`. Stats page full-page capture remains capped at 4000px (page height about 4,900px), so the page tail is not represented in its screenshot; probe and source review covered the additional pantry summary labels. Focused tests passed (4 files, 44 tests); `npm run typecheck` passed for web and node; `npm run lint` passed; `npm test` passed (204 files, 1,682 tests).
- **Shared impact:** shell wordmark sizing affects 11 AppShell routes. Other P5 changes are route-owned: `/`, `/meal-plan` (including next week), `/stats`, `/settings`, and `/connect`. No API/server changes were made.
- **Remaining warning interpretation:** QA's route verdict is clean, with warning-only P2 diagnostics for the deliberately preserved heatmap cell sizes, the intentionally open pass-2 drawer, and the scroll/screen-reader clipping false positives above. These are recorded as explicit deferrals or false positives, not as unreviewed route-owned findings.

## P6 implementation status

| Finding / warning | Status | Evidence and resolution |
| --- | --- | --- |
| F-grocery-list-1 | Fixed | The selected grocery-list heading wraps at phone widths and shows the complete long fixture name. The sidebar keeps its intentional ellipsis summary; the full name is available in the adjacent selected-list heading. |
| F-grocery-list-shop-1 | Fixed | Shop header title and progress now shrink and wrap within the available width. Long item names and notes wrap. The fixed shop and prep views begin below the shared AppShell header; their scroll content keeps bottom safe-area padding. |
| F-prep-lists-1 | Fixed | The prep add-item row uses a full-width type selector above a shrinkable name input and Add action at mobile widths. Both target sizes stay within the viewport. |
| F-pantry-1 | Fixed | Pantry rows now give the name/metadata column the available width and allow long names to wrap; the status remains visible. Both target sizes stay within the viewport. |
| P2 route-owned text-size warnings | Fixed | Captured grocery, prep and pantry labels, summaries, actions, filters, progress text, and item metadata now meet 0.875rem. |
| P2 route-owned small targets | Fixed | Captured filters, actions, selects, list rows, and pantry search/sort fields meet 40px. Grocery and prep checkboxes are inside 40×40px labels; the probe still reports the 16×16px native checkbox child because it measures that child rather than its associated hit area. This remaining checkbox warning is a probe false positive; tapping the surrounding label toggles the checkbox. |
| `text-clipped` probe warnings | False positives / intentional summaries | `.contentScroller` is the vertically scrollable shell, so `scrollHeight > clientHeight` does not mean text is clipped. The Pantry search label is `.sr-only` by design. Grocery sidebar list names use a visual ellipsis as compact summaries while the selected heading displays the complete name. Screenshots show no other visible text clipping. |
| Pantry 390px console error | Unresolved harness/server error | The 390×844 pantry shot reports one `Failed to load resource: the server responded with a status of 500 (Internal Server Error)`; 360×740 does not. The API URL is not included in the harness report. The pantry item list and summary render with seeded data. The page's only additional read for the selected item is its `/api/pantry/:id/grocery-link` query, making that endpoint the leading inference, but the request URL and backend cause were not directly captured. No server/API code was changed because those files are outside P6 scope. Recheck during P8. |

- **Reconfirmation:** a focused pre-fix run reproduced the long shop header, prep add-row and pantry row overflows at both target sizes; the grocery-list index and 390px offline scenario were clean. The offline banner remained below the AppShell header without overlap.
- **Verification:** `npm run qa:pages -- --routes grocery-list,grocery-list-shop-long,prep-lists,prep-lists-prep,pantry,grocery-list-offline --sizes phone,small --theme light --full-page --out screenshots/qa/mobile-p6-verified` captured 11/11 shots. Grocery list, shop-long, prep-list, prep detail and offline were CLEAN at all registered sizes. Pantry layout was CLEAN at both sizes; its 390px shot had the unresolved server 500 above. The harness only registers `grocery-list-offline` at 390×844. After the prep detail notes control was raised to 40px/0.875rem, its focused two-size run was CLEAN (2/2).
- **Focused tests:** `npx vitest run src/renderer/components/grocery-list/ItemRow.test.tsx src/renderer/pages/prep-lists.offline.test.tsx src/renderer/pages/pantry.test.tsx` passed (3 files, 27 tests). Typecheck passed for web and node; lint passed. Full suite: pending coordinator run.
- **False-positive probe detail:** the probe's shell-scroll and `.sr-only` text-clipping records are not visible clipping. The list-row ellipsis is intentional because the selected detail heading exposes the full value. Checkbox hit areas are the surrounding 40px label; the warning is emitted for the 16px child input.
- **Scope:** `/grocery-list`, `/grocery-list/shop/:id`, `/prep-lists`, `/prep-lists/prep/:id`, and `/pantry`; no API/server logic or pass-2 overlays were changed.

## P7 post-shared-change findings and status

The P7 reconfirmed seeded run is `VERDICT: CLEAN` at 390x844 and 360x740, but P2 warning diagnostics exposed route-owned controls and text that the P1 screenshot findings did not classify. D4 was applied to their visible bounds and computed font sizes:

| ID | Severity | Root cause | Sizes / screenshot slug(s) | Status and resolution |
| --- | --- | --- | --- | --- |
| F-recipes-2 | S1 | page-specific card navigation target and clipped title | both; `recipes-390x844`, `recipes-360x740` | Fixed. Recipe title links now provide a 40px minimum target and show full long titles; cards grow with content instead of clipping the title or metadata. |
| F-recipes-3 | S2 | page-specific toolbar/filter sizing and text | both; `recipes-390x844`, `recipes-360x740` | Fixed. Import, add, and export actions now reach 40px. Visible sort controls, descriptions, source badges, and recipe metadata use at least 0.875rem text. Recipe-card selection has a 40x40px clickable label around the native checkbox. |
| F-recipes-detail-2 | S2 | page-specific detail control sizing and text | both; `recipes-detail-long-390x844`, `recipes-detail-long-360x740` | Fixed. Favourite, navigation/action buttons, view controls, last-made action, servings input, and unit controls now meet 40px targets. Visible detail metadata and section labels use at least 0.875rem text. |
| F-recipes-detail-long-1 | S3 | page-specific title wrapping | both; `recipes-detail-long-390x844`, `recipes-detail-long-360x740` | No correction required. The long detail title wraps fully inside the card at both sizes. |

P2 residuals reviewed against the rendered surface:

- The ten remaining `touch-target-small` records are 16x16px checkbox inputs nested inside 40x40px clickable labels; the probe measures the child input rather than the actual label hit area. Clicking the surrounding label toggles its checkbox. This matches the pattern recorded for grocery/prep checkboxes in P6.
- The four remaining `text-clipped` records target AppShell's vertically scrollable `.contentScroller`. They come from comparing scroll height with client height, not from clipped text; the complete pages remain reachable by vertical scrolling, and screenshots show no clipped recipe text.
- No recipe-card title clipping, route horizontal overflow, or visible sub-14px recipe text remains in the post-fix report.

Verification: `npm run qa:pages -- --routes recipes,recipes-detail-long --sizes phone,small --theme light --full-page --out screenshots/qa/mobile-p7-final` captured 4/4 views with `VERDICT: CLEAN`. `npm run qa:pages -- --routes recipes --sizes phone,small --theme light --full-page --empty` captured both empty views with `VERDICT: CLEAN`; because empty mode uses its default output location, those screenshots are under `screenshots/qa/empty/`. Screenshots were inspected at both sizes; the long index title now wraps fully, header actions wrap, detail content remains inside the viewport, and the full-page recipe content is vertically reachable. The warning-only checkbox and shell-scroll records above are documented false positives.

The PageHeader contrast ripple was rechecked on all nine routes using it (`/`, `/meal-plan`, `/grocery-list`, `/prep-lists`, `/pantry`, `/recipes`, `/stats`, `/settings`, `/connect`): 18/18 seeded views captured with `VERDICT: CLEAN`. The `/recipes`, `/`, and `/settings` screenshots were visually inspected after the color change; the eyebrow remains distinguishable while meeting normal-text contrast. `src/renderer/lib/theme-contrast.test.ts` checks the CSS uses `--muted-foreground` and verifies 4.59:1 in light theme plus AA contrast in dark theme. The change only affects eyebrow text color; PageHeader and control focus styles are untouched. Keyboard traversal and rendered focus rings were not independently browser-tested in this phase.

Focused tests passed (7 files, 40 tests); typecheck passed for web and node; lint passed; `git diff --check` passed. The earlier full suite passed (204 files, 1,683 tests) before the PageHeader contrast regression test was added; P8 should run the full suite on the final combined tree.

## P1 acceptance evidence and limits

- All 12 base routes are in the registry and were captured in seeded mode at both target sizes, with the offline extra at its registered 390px size. The five named extras were covered; `meal-plan-next` and long shop produce findings, while long recipe and home menu do not.
- Empty mode captured all nine `emptyMode: run` base routes at both sizes; the three seeded-data detail routes were correctly skipped.
- Every emitted finding above has a severity, root-cause class, affected size, screenshot slug, and proposed owner layer. The shell cutoff recommendation and explicit unresolved owner decision are recorded.
- Captures were visually inspected for every generated seeded screenshot. Empty-state screenshots were compared across both sizes; their only harness finding is the home loading placeholder. Full-page screenshots of stats are limited by the harness's 4000px cap.
- Screenshot review cannot establish keyboard order, focus-visible appearance, tap target measurements, safe-area behavior under an actual device inset, or console cleanliness beyond the harness's recorded browser checks. Those checks remain necessary during implementation/re-verification.
- The user checkpoint was completed before implementation phases P2-P7; see the run log in `mobile-ui-review-orc-plan.md`.

## P8 final status (2026-11-25)

### Final route verification

| Run | Result | Coverage and residuals |
| --- | --- | --- |
| Seeded targets | `VERDICT: CLEAN`, exit 0; 33/33 shots captured | 12 base routes and all five named extras across 390x844 and 360x740; `grocery-list-offline` is registry-defined for 390x844 only. Warning-only probe findings remain for the explicitly deferred dense heatmaps, Meal Plan controls/drawer, and small checkbox inputs nested in larger labels. No page errors or console errors were reported. |
| Empty targets | `VERDICT: CLEAN`, exit 0; 18/18 shots captured, 6 expected skips | Nine empty-mode base routes at both sizes. Empty Home now renders successfully. The three data-dependent detail routes are expected skips. Warning-only findings are the same heatmap and Meal Plan compact/drawer diagnostics. |
| 320x640 ad hoc | `VERDICT: CLEAN`, exit 0; 15/15 shots captured | All 12 base routes and three applicable extras; `home-menu` and `grocery-list-offline` are not registered at this ad hoc size. No route/page errors or horizontal-overflow findings. The probe still flags the 10px Stats and 12px Home heatmap cells and known Meal Plan compact controls/drawer. |

The final captures and harness results were compared with the P1 baseline for the previously failing Home empty state, Meal Plan at 360px and next-week scenario, long Grocery/Prep/Pantry content, Stats labels, and recipe long-title scenario. These no longer appear as route S1/S2 failures in the probe reports. Direct image comparisons were made for Pantry 390x844 and Meal Plan 360x740; the other P8 images were not individually opened. The Pantry long-row text wraps within the viewport. The formerly reported Pantry 390px HTTP 500 did not recur in the final capture; the report has no browser error or request URL, so the earlier cause remains undiagnosed. Source review confirms the renderer queries `/api/pantry/:id/grocery-link` and the matching route exists; attributing the prior transient 500 to that request remains an inference, not an observed fact.

Stats full-page captures are capped by the harness at 4000px, while the pages require approximately 4,900-5,000px. The unseen tail was not visually inspected in P8. The prior P5 source/probe review covered Stats pantry-summary labels, but screenshot evidence does not cover that tail.

### Residuals and pass-2 deferrals

- **Heatmaps:** Home cells remain 12x12px and Stats cells 10x10px, below the compact target-size rule. The owner explicitly deferred resizing the dense 52-week visualization. Both charts retain their own horizontal scroll containers outside `main`, with keyboard-focusable per-date buttons and accessible names. Preserve as an explicit owner-approved deferral for pass 2.
- **Meal Plan view and undo controls — fixed in P8 follow-up:** The visible Day/Week/Month and Undo/Redo buttons rendered 32px high in the final summary at both target sizes, below the 40px standard-control minimum. Raised their owning `.viewBtn` and `.undoRedoBtn` minimum height to 2.5rem (40px). The Meal Bank drawer's small copy and 32px-wide handle remain pass-2 work because drawer/overlay contents are excluded.
- **Meal Plan profile legend text — fixed in P8:** The visible `PROFILE ACCENTS` heading and explanatory line were 12.48px in both Meal Plan and Meal Plan Next screenshots, below the 0.875rem D4 minimum. Raised the owning `.legendTitle` and `.legendHint` styles to 0.875rem while retaining their semantic text colors. This affects only the profile legend on `/meal-plan`; the visible legend is outside the excluded Meal Bank drawer. Focused phone/small route QA is recorded below.
- **Meal Plan profile keys — fixed in P8 follow-up:** Visible `DEFAULT` and `BREAKFAST` legend keys measured 11.2px at both target sizes. Raised `.legendText` to 0.875rem; this is the visible profile legend outside the excluded Meal Bank drawer.
- **Checkbox diagnostics:** grocery, prep and recipe rows contain 16px native checkbox inputs inside 40px clickable labels. The probe measures the child input, not the actual label hit area. Recorded as a probe limitation, not a route defect.
- **Pantry 500:** observed during P6 at the 390px Pantry route only; not reproduced during P8. Root cause remains unconfirmed. No API/server change was made.
- **Stats tail:** not included in the 4000px full-page screenshot cap, as stated above.
- **Other pass-2 scope:** dialogs, modals, settings tabs, drawers, Meal Events canvas and other overlays were not audited for interaction or visual behavior. Offline scenario remains limited to its registry size (390x844).

### Keyboard and focus evidence / limits

Source and component tests confirm the mobile navigation button has an accessible open/close name, Escape closes navigation, and focus returns to the trigger; focus-visible styles remain defined for the shell trigger and links. `app-shell.test.tsx` covers the Escape/focus-return behavior. P8 did not perform a live browser Tab traversal or inspect rendered focus rings on every route; visual focus appearance and full route keyboard order therefore remain unverified. Automated and browser runs were on Microsoft Edge at desktop-hosted responsive viewports, not physical phones or safe-area insets.

### Checks

| Check | Result |
| --- | --- |
| `npm run typecheck` | Exit 0; web and node both exit 0. |
| `npm run lint` | Exit 0. |
| `npm test` | Exit 0; 204 files and 1,684 tests passed. Vitest emitted a non-failing `Not implemented: navigation to another Document` message. |
| `npm run build:web` | Exit 0. Existing Browserslist data-age notice and Rollup chunks-over-500KB warning remain. |
| `npx vitest run scripts/qa` | Exit 0; 6 files and 111 tests passed. |
| Seeded `npm run qa:pages -- --sizes phone,small --theme light --full-page --out screenshots/qa/mobile-final` | Exit 0; `VERDICT: CLEAN`, 33/33 shots. Five extras included by default. |
| Empty `npm run qa:pages -- --sizes phone,small --theme light --full-page --empty --out screenshots/qa/mobile-final-empty` | Exit 0; `VERDICT: CLEAN`, 18/18 shots, 6 expected skips. |
| Ad hoc `npm run qa:pages -- --sizes 320x640 --theme light --full-page --out screenshots/qa/mobile-final-320` | Exit 0; `VERDICT: CLEAN`, 15/15 shots. |

Screenshots are under the gitignored `screenshots/qa/` directory and are not committed. Overall acceptance is met for route readiness, no remaining S1 findings, and documented residuals. The heatmap target-size warnings are owner-deferred and checkbox warnings are probe false positives. The Meal Plan profile legend typography was corrected in the focused P8 follow-up. Full visual inspection of every capture, Stats page tail, live browser focus traversal, physical-device behavior and pass-2 surfaces remain outside the evidence collected here.

### Focused P8 Meal Plan legend follow-up

| Check | Result |
| --- | --- |
| `npm run qa:pages -- --attach --routes meal-plan,meal-plan-next --sizes phone,small --theme light --full-page --out screenshots/qa/mobile-p8-legend-fix` | Exit 0; `VERDICT: CLEAN`, 4/4 views captured at 390x844 and 360x740. The visible profile heading and hint no longer appear in small-text warnings. Existing drawer/compact-control warnings remain documented above. |
| `npm run typecheck` | Exit 0; web and node checks passed. |
| `npm run lint` | Exit 0. |

QA server stopped cleanly after capture. Screenshots remain in the gitignored `screenshots/qa/` directory.

### Consolidated P8 Meal Plan follow-up

The final-summary audit of `screenshots/qa/mobile-orchestrator-final/summary.txt` confirmed that visible `DEFAULT` and `BREAKFAST` keys were 11.2px and the Day/Week/Month and Undo/Redo buttons were 32px tall on both Meal Plan routes and both target sizes. Raised `.legendText` to 0.875rem and `.viewBtn`/`.undoRedoBtn` minimum height to 2.5rem (40px). The earlier `.legendTitle`/`.legendHint` 0.875rem correction remains in place.

| Check | Result |
| --- | --- |
| `npm run qa:pages -- --attach --routes meal-plan,meal-plan-next --sizes phone,small --theme light --full-page --out screenshots/qa/mobile-p8-controls-followup` | Exit 0; `VERDICT: CLEAN`, 4/4 views. View/undo controls no longer appear in target-size warnings and visible profile legend text no longer appears in small-text warnings. Remaining target-size and small-text warnings are the excluded Meal Bank drawer handle/copy. Text-clipped warnings identify the scroll container and `sr-only` spans rather than visible clipped copy. |
| `npm run typecheck` | Exit 0; web and node checks passed. |
| `npm run lint` | Exit 0. |

QA server stopped cleanly. Captures remain under the gitignored `screenshots/qa/` directory.
