---
name: compound-measures
type: orc-plan
status: COMPLETED
source_brainstorm: none
planner: sonnet/medium
implementer: codex gpt-6.1-terra medium
dispatch: ctx_b4f08afe661a
created: 2026-12-07
phases: 4/4
size: M
files: 15
plan_time: 4m00s
plan_usage: +6% session, +1% weekly (approximate)
impl_time: 46m02s
impl_usage: +15% session, +3% weekly
models: [codex/gpt-6.1-terra, codex/gpt-6-luna]
---

# Plan: compound-measures

## Plan (approved)

### Summary
Show "1 cup + 2 tbsp" for ingredients written as two parts. The stored quantity and unit stay single (1.125 cup). The label is derived in the renderer from the stored `parseRaw`, using a new shared parser module that the server's normalizer also uses. Weight pairs are combined at import by the same code. No schema, API or stored-field change, so existing recipes, browser mode, offline snapshots and remote mode need no data work.

### Overview

| Phase | Goal | Files | Steps | parallel_safe | Effort | Size |
|---|---|---|---|---|---|---|
| P1 | Shared pair parser; weight pairs combine on import | 5 | 5 | no | medium | M |
| P2 | Label helper; recipe list and step pills | 4 | 4 | no | medium | M |
| P3 | Label in export and print output | 4 | 4 | no | low | M |
| P4 | Changelog and architecture notes | 2 | 2 | no | low | S |

Size M · 4 phases · 15 files · 0 parallel_safe · longest chain P1 → P2 → P3 → P4 · risk medium (the parser enters the browser bundle, import behaviour changes for weight pairs, and the live test page is unverified)

### Design decisions

1. **Derive in the renderer, not on the server.** `parseRaw` is already in `RecipePayload`, so offline snapshots, browser mode and remote mode (even against an older server) work with no schema or API change.
2. **Parsing goes in a new `src/shared/ingredient-measure.ts`.** The renderer cannot import main code. `parse-ingredient` 2.1.0 and its dependency `numeric-quantity` are plain ESM, and a pattern search of their dist files found no Node APIs. The rest of the normalizer stays in main.
3. **The label helper goes in `src/renderer/lib/compound-measure.ts`.** It needs `formatFraction` and `parseFraction`. `recipe-export.ts` receives it as a callback, like `formatQuantity`.
4. **Safari compatibility.** The moved code must not use regex lookbehind or `Object.hasOwn`; neither appears in `src/renderer` or `src/shared` today. A lookbehind literal is a syntax error on iOS Safari before 16.4 and would break the whole browser bundle.
5. **Verification rule.** Show the label only when all of these hold:
   - `normalizeRecipeUnit(stored unit)` equals the first part's unit.
   - With `total` = the sum in the first unit, rounded to 3 decimals as the normalizer does, the stored quantity is within 0.001 of either `total` or `parseFraction(formatFraction(total))`.
   - The second form is needed because the edit form re-saves amounts through that round trip. For example, 1 cup + 2 tsp is stored as 1.042 and becomes 1.04 after a name-only edit.
6. **Label wording.** `${formatFraction(q1)} ${unit1} + ${formatFraction(q2)} ${unit2}`, with canonical singular units. Always `+`, even when the source wrote "plus". No part of the raw line is copied.
7. **Raw-line handling.** Apply the same cleanup and inline-weight removal as import, so `(133g)` is dropped from the parse. Notes after the second part are ignored; they are already stored in `notes`.
8. **No label** for ranges, three or more parts, mixed volume and weight, "minus", a missing second quantity ("plus more for dusting"), or a missing `parseRaw`.
9. **Weight pairs.** Combine when both units are in `TO_G` (same rule as `TO_ML`). `parsedWeightGrams` stays `null` for mass-unit rows (existing `normalizeExtractedWeight` behaviour), and grams view converts the combined quantity.
10. **Gate.** The label applies only when `unitMode === "original"` and `scale === 1`.
11. **CSV is unchanged.** Its `quantity` and `unit` columns are structured values and keep the single amount. HTML, PDF, print and Markdown show the label. Markdown source escapes `+` as `\+`, which renders as `+`. (Owner accepted at approval.)
12. **No other surfaces change.** `RecipeExportModal.tsx` (library export dialog on the recipes page) formats no amounts. `RecipeReimportModal`, `AddRecipeModal`, grocery and menu export stay as they are. `CookingMode` shows no amounts and gets none. (Owner accepted at approval.)

#### UI spec
- **Source:** `docs/STYLE-GUIDE.md` (app-wide, 4.5:1 text contrast). `docs/DESIGN.md` is scoped to the event canvas, so no guide phase. Windows Electron app plus browser client; Tailwind with tokens in `src/renderer/globals.css` and `tailwind.config.ts`.
- **Tokens and components:** reuse `IngredientRow` and the existing step pill classes. No new tokens, components, icons, tooltips or buttons.
- **Layout:** the ingredient text keeps its current `min-w-0 flex-1 tabular-nums` span and may wrap.
- **Step pill:** add `whitespace-nowrap` so a longer label is not split inside the rounded pill. It then wraps with the preceding word. (Owner accepted at approval.)
- **States and interaction:** only the amount text changes. No new states, focus order or keyboard behaviour.
- **Accessibility:** the amount stays real text; colour and contrast are unchanged.
- **Content:** as in decision 6.
- **Avoid:** side-tab accent borders, gradient text or purple-blue and neon fills, glassmorphism, nested cards, emoji as icons, decorative glows, blobs or uniform heavy rounding. No new exceptions; the existing pill shape stays.

### Phases

#### P1: Shared pair parser and weight-pair import
**depends_on:** none · **parallel_safe:** no · **effort:** medium

**Files**
- create `src/shared/ingredient-measure.ts`
- create `src/shared/ingredient-measure.test.ts`
- modify `src/main/server/lib/ingredient-normalizer.ts`
- modify `src/main/server/lib/ingredient-normalizer.test.ts`
- modify `docs/recipe-ingestion-test-guide.md`

**Steps**
1. Move these from the normalizer into the shared module and export what is used elsewhere: the `ParsedIngredient` and `ExtractedWeight` types, `parseFirstIngredient`, `cleanIngredientLine`, `parseAmount`, `canonicalMassUnit` and `extractInlineWeight`. Import from `parse-ingredient` and `@shared/recipe-units`. `normalizeIngredient` and its exports stay where they are, so `core-index.ts` and `recipe-service.ts` do not change.
2. In the moved code:
   - Replace the footnote-marker line with `.replace(/([^\s*])\s*\*+(?=\s*(?:$|[,(]))/g, "$1")`.
   - Use `Object.prototype.hasOwnProperty.call` instead of `Object.hasOwn`.
3. Replace `addCompoundVolume` with a shared `combineMeasure(parsed)`.
   - It returns `{ first: {quantity, unit}, second: {quantity, unit}, total, secondParsed } | null`.
   - Keep the current logic: description matches `^(?:\+|plus\b)\s*(.+)$`, both quantities are present, `total` is rounded to 3 decimals.
   - Accept the pair when both units are in `TO_ML`, or both are in `TO_G`, using that table to convert.
   - In `normalizeIngredient`, when it returns a pair, use `{ ...first, quantity: pair.total, description: pair.secondParsed.description }`.
4. Add `parseCompoundMeasure(raw: string): { first, second, total } | null`.
   - Return `null` unless the raw line matches `/\+|\bplus\b/i`.
   - Parse `extractInlineWeight(cleanIngredientLine(raw.trim())).working`, then call `combineMeasure`.
   - Return `null` for group headers, a non-null `quantity2` on either part, a part quantity of 0 or less, or a second description that starts with `+` or `plus`.
5. In the ingestion guide's normalization paragraph, state that same-family pairs (volume or weight) written with `+` or "plus" are stored as one quantity in the first unit.

**Tests**
- Normalizer:
  - `1 lb + 2 oz flour` and `1 lb plus 2 ounces flour` give 1.125, `lb`, name `flour`, `parsedWeightGrams` null, high confidence.
  - `1 cup + 2 Tablespoons (133g) cake flour` gives 1.125, `cup`, 133 g.
  - `8 oz + 2 tbsp cream` is not combined (quantity 8, `oz`).
- `parseCompoundMeasure`:
  - Positive: the cake flour line, the `lb + oz` line, `2 tbsp plus 1 tsp sugar`.
  - `null`: `1 cup flour`, `2 cups plus more for dusting`, `8 oz + 2 tbsp cream`, `1 cup + 2 tbsp + 1 tsp flour`, `1-2 cups + 1 tbsp flour`, `1 cup + 1-2 tbsp flour`.

**Acceptance:** the tests above pass; existing normalizer tests pass unchanged (they cover the footnote regex through `granulated sugar*`); the shared module imports nothing from main and has no lookbehind or `Object.hasOwn`.

**Checks:** `npm run test -- src/shared/ingredient-measure.test.ts src/main/server/lib/ingredient-normalizer.test.ts src/main/server/services/recipe-service.ingest-parser.test.ts scripts/run-recipe-ingestion-reports.test.ts`, then `npm run typecheck`.

**docs:** `docs/recipe-ingestion-test-guide.md`

#### P2: Label helper, ingredient list and step amounts
**depends_on:** P1 · **parallel_safe:** no · **effort:** medium · **ui: yes**

**Files**
- create `src/renderer/lib/compound-measure.ts`
- create `src/renderer/lib/compound-measure.test.ts`
- modify `src/renderer/components/recipes/RecipeDetail.tsx`
- modify `src/renderer/components/recipes/RecipeDetail.test.tsx`

**Steps**
1. Export `getCompoundAmountLabel(ingredient: Pick<RecipeIngredientPayload, "quantity" | "unit" | "parseRaw">): string | null` (type from `@shared/types`; verify the type name). Return `null` for a null quantity or empty `parseRaw`, then apply decisions 5 and 6 to `parseCompoundMeasure(parseRaw)`.
2. In the `ingredientDisplays` memo (about lines 168-204):
   - `const compound = unitMode === "original" && scale === 1 ? getCompoundAmountLabel(ingredient) : null`
   - `amountText` is `compound ?? <current expression>`.
   - In `display`, replace the two entries `quantityPart, converted.unit ?? ""` with `compound` when it is set; keep `packageSizeLabel` and name after it.
3. Add `whitespace-nowrap` to the step pill span (about line 651). `recipe-instruction-annotations.ts` needs no change because it passes `amountText` through.
4. Add tests.
   - Helper:
     - The cake flour row gives `1 cup + 2 tbsp`; the weight row gives `1 lb + 2 oz`.
     - Stored 1.04 and 1.042 for `1 cup + 2 tsp sugar` both give `1 cup + 2 tsp`.
     - `null` for a changed quantity (2), a changed unit, a null `parseRaw`, and an old broken row (quantity 1, `lb`, raw `1 lb + 2 oz flour`).
     - A changed name still gives the label.
   - `RecipeDetail`:
     - The list shows `1 cup + 2 tbsp cake flour`.
     - Grams shows `133 g cake flour`, and Original brings the label back.
     - Changing servings shows the single scaled amount, and returning to base brings the label back.
     - The Annotated view pill shows the label.
     - Rerendering with an edited quantity shows only the new amount.

**Acceptance**
- The tests above pass and existing `RecipeDetail` tests are unchanged.
- UI: the amount stays in the same position in the row; when switching scale or units, only the amount text changes.
- UI: the pill is not split across lines at a narrow width.
- UI: no new colours or tokens, and nothing from the Avoid line.

**Checks**
- `npm run test -- src/renderer/lib/compound-measure.test.ts src/renderer/components/recipes/RecipeDetail.test.tsx src/renderer/lib/recipe-instruction-annotations.test.ts src/renderer/pages/recipes/detail.test.tsx`
- `npm run typecheck`
- UI check: `npm run dev:web` (http://127.0.0.1:5318, needs a connected API) or `npm run dev`. View a recipe with a compound row in Basic and Annotated at about 375 px and 1440 px, in each theme the app offers. If it cannot be run, report "visual check not run".

**docs:** none (P4)

#### P3: Export and print
**depends_on:** P2 · **parallel_safe:** no · **effort:** low · **ui: yes**

**Files**
- modify `src/shared/recipe-export.ts`
- modify `src/shared/recipe-export.test.ts`
- modify `src/renderer/components/recipes/RecipeDetailExportModal.tsx`
- modify `src/renderer/components/recipes/RecipeDetailExportModal.test.tsx`

**Steps**
1. Add `amountLabel?: string` to `RecipeExportIngredient`. Add `compoundLabel?: (ingredient: RecipePayload["ingredients"][number]) => string | null` to `RecipeExportBuildInput`.
2. In the document builder (`buildRecipeDocument`; verify the name), call it only when `unitMode === "original" && scale === 1`, and set `amountLabel` only when the result is non-null. Leave `quantity` and `unit` as they are.
3. In `ingredientText`, use `amountLabel` in place of the quantity and unit pair when present. Do not touch `formatRecipeAsCsv` or `RECIPE_EXPORT_CSV_COLUMNS`.
4. In the modal, pass `compoundLabel: getCompoundAmountLabel` and keep the `useMemo` dependencies correct.

**Tests**
- At base servings and original units, HTML contains `1 cup + 2 tbsp` and Markdown contains `1 cup \+ 2 tbsp`.
- CSV keeps the single quantity and unit.
- No label when scaled, in grams, or with no callback.
- The modal preview shows the label for a compound fixture.

**Acceptance**
- The tests above pass, and the existing `2 cup Water` expectation still holds.
- The preview line matches the on-screen line for the amount.
- UI: no layout or control changes, and nothing from the Avoid line.

**Checks**
- `npm run test -- src/shared/recipe-export.test.ts src/renderer/components/recipes/RecipeDetailExportModal.test.tsx`
- `npm run typecheck`
- UI check: open Print / Export and view the preview; otherwise report "visual check not run".

**docs:** none (P4)

#### P4: Documentation
**depends_on:** P3 · **parallel_safe:** no · **effort:** low

**Files:** modify `CHANGELOG.md` and `docs/architecture.md`

**Steps**
1. Under `[Unreleased]`:
   - **Added:** compound amounts such as "1 cup + 2 tbsp" in recipe detail, inline step amounts, and export and print at base servings in original units.
   - **Fixed:** weight pairs such as "1 lb + 2 oz" now import as one amount; recipes already imported need re-import or a manual edit.
2. In `docs/architecture.md`, add a short note in section 2:
   - `src/shared/ingredient-measure.ts` is shared by the server normalizer and the renderer.
   - The compound label is derived from `parseRaw` at display time and is never stored.

**Acceptance:** both entries match the implemented behaviour. `docs/DESIGN.md` and `docs/developer-guide.md` need no change (CSV columns are unchanged).

**Checks:** read the diff.

**docs:** `CHANGELOG.md`, `docs/architecture.md`

**Ripple tests:** a repo search found no existing test that should break. The existing fixtures use `parseRaw: null`.

### Acceptance criteria (overall)

| Scope criterion | Covered by |
|---|---|
| Cake flour line shows "1 cup + 2 tbsp" after import | P1 and P2 tests; live page is a manual check |
| Scaling or grams shows the normal amount; returning restores the label | P2 |
| Editing amount or unit never shows old compound text | P2 |
| Unscaled, original-units export matches the screen | P3 (CSV excepted, decision 11) |
| New import of "1 lb + 2 oz flour" gives 1.125 lb, "flour", label | P1 and P2 |
| Existing valid volume pairs get the label without re-import | P2 |
| Recipe list, step amounts, export and print | P2 and P3 |
| Cooking view | Not implemented: it shows no amounts today |

### Checks (overall)
- `npm run test`: the whole suite passes.
- `npm run typecheck`: no errors.
- `npm run lint`: no new errors.
- `npm run build`: web and Electron builds and the bundled checks succeed. This confirms that `parse-ingredient` bundles for the renderer.
- `npm run docs:check:ipc` is not needed because no channels change.
- `npm run capture:readme-screenshots` is skipped, an exception to the AGENTS.md rule: the visible change only affects compound rows. Run it if a README screenshot shows one or shows step pills that reflow.

**Real-world data:** the live Sally's page has **not** been fetched or verified. Parser results were obtained from a hand-typed version of the line. If the published line differs (for example, a comma before "plus"), the label will not appear.

### Manual checks (owner)
1. In `npm run dev`, import https://sallysbakingaddiction.com/angel-food-cake/ and save it. The cake flour line should read "1 cup + 2 tbsp cake flour".
2. On that recipe, switch to Grams, then back. Change servings, then reset. Edit only the notes (label stays), then change the amount (label goes).
3. Print or save a PDF at base servings and compare the line with the screen.
4. If you use an iPad or LAN browser, rebuild, open a compound recipe, and check it again offline.
5. Open one existing recipe that has a volume pair and confirm the label appears without re-import.
6. Optional: add the URL to `src/main/server/services/recipe-ingestion-urls.txt`, run `npm run recipe:reports`, inspect the `raw` value, and revert the list.

### Risks
- A comma form ("1 cup, plus 2 tablespoons") is not recognised today and stays that way.
- `parse-ingredient` does not read "t." or "T." as units (confirmed by running it), so those pairs are neither combined nor labelled.
- Three-part lines keep today's partial combine, with the remainder left in the name. This now also applies to three-part weight lines. They get no label.
- A range as the second part still stores the low value, as volume pairs do today; weight pairs now behave the same way. No label is shown.
- A future parser change could make some labels fall back to the single amount (accepted).
- In remote mode, the label works with an older server, but the weight-pair import fix needs the server updated.
- Re-importing a previously broken weight row changes its name, so name-based carry-over of a custom weight may not match.
- The existing edit flow keeps the old `parsedWeightGrams` after an amount edit. This is unrelated to the label and is not changed here.

### Out of scope / do not touch
- Prisma schema, `schema.ts`, shared Zod schemas, data-management archives, API and IPC contracts, and any backfill.
- `AddRecipeModal`, `RecipeReimportModal`, `CookingMode`, `RecipeExportModal`, grocery lists and menu export.
- `convertIngredient`, `formatFraction`, unit aliases and the CSV columns.
- Mixed volume and weight pairs, three or more parts, "minus", and generating compound amounts the source did not write.

## Run log

### 1. Planned (2026-12-07)
- Planner: Claude sonnet, medium effort (native subagent). Scout: UI facts, Claude haiku.
- plan_time: 4m00s · plan_usage: +6% session, +1% weekly (approximate)

### 2. Implementer started (2026-12-07)
- Requested: codex, gpt-6.1-terra, medium effort (confirmation card). Run run_a7565cfd002b, dispatch ctx_b4f08afe661a, kept open.
- Usage before start: codex session 69%, weekly 27%.

### 3. Implementer report (2026-12-07)
- STATUS: partial (only because the worker did not run the full suite on the final combined state).
- PHASES: P1 luna_phase_1 medium (review corrected); P2 luna_phase_2 medium; P3 luna_phase_3 low (focused fix); P4 luna_phase_4 low.
- FILES CHANGED: 15, matching the plan; confirmed with git status.
- CHECKS RUN (worker): focused tests, typecheck, lint and npm run build passed; full suite 1821 passed after P2 only.
- CHECKS RUN (coordinator, final state): npm run test --maxWorkers=2: 214 files, 1823 tests passed. This closes the partial gap.
- DEVIATIONS: P3 full suite not run after its focused review fix; no ripple assertions updated.
- OPEN ISSUES: manual checks pending (visual views at both widths and themes, export preview, live import and editing, print/PDF, offline LAN or iPad, existing volume recipe, optional live report).
- MODELS (worker): gpt-6.1-terra medium and gpt-6-luna requested; worker says runtime identities of subagents are unverified.
- cost: stage=implement harness=codex model=gpt-6.1-terra/medium time=46m02s usage=+15% session, +3% weekly

### 4. Review started (2026-12-07)
- Reviewer: antigravity, gemini-4-neon, high effort, read-only Orca worker. Dispatch ctx_3c02b6d70fb8.
- Usage before start: Gemini 5-hour 28%, weekly 16%.

### 5. Review result (2026-12-07)
- VERDICT: clean. No findings, so no fix round.
- CHECKS RUN (reviewer): the 10 plan-specified test files (131 tests), typecheck and lint passed; no lookbehind or Object.hasOwn in changed source or built detail chunks.
- NOT REVIEWED: visual UI checks, live import, LAN/iPad offline, a rerun of npm run build and the full suite. No VISION.md in the repo.
- MODELS: Gemini 4 Neon, high effort.
- cost: stage=review harness=antigravity model=gemini-4-neon/high time=17m12s usage=+0% session, +0% weekly

### 6. Final summary (2026-12-07)
- Built: compound amount labels (such as "1 cup + 2 tbsp") in recipe detail, step pills, export and print; weight pairs combine on import. 15 files, uncommitted at wrap-up.
- Checks: full suite 1823 tests passed on the final state (coordinator); typecheck and lint passed; npm run build passed (worker).
- Review: one round, clean.
- Docs updated: docs/recipe-ingestion-test-guide.md, CHANGELOG.md, docs/architecture.md.
- Open: manual (owner) checks pending; README screenshots skipped per plan.
- Cost summary (plan size M):
  - plan: claude sonnet/medium, 4m00s, +6% session, +1% weekly (approximate)
  - implement: codex gpt-6.1-terra/medium, 46m02s, +15% session, +3% weekly
  - review: antigravity gemini-4-neon/high, 17m12s, +0% session, +0% weekly
  - total time: 1h07m14s

<!-- run-log-end -->
