---
name: recipe-units-gram-weights
type: orc-plan
status: COMPLETED
source_brainstorm: none
planner: gemini-4-neon/high
implementer: codex gpt-6.1-terra
dispatch: ctx_c11cfc86c07c
created: 2026-12-07
phases: 7/7
size: XL
files: 51
plan_time: 15m41s
plan_usage: +16% session, +4% weekly (Gemini, approx.)
impl_time: 2h43m
impl_usage: session n/a (window reset), +7% weekly
models: [codex/gpt-6.1-terra, codex/gpt-6-luna, antigravity/gemini-4-neon]
---
# Plan: recipe-units-gram-weights

## Plan (approved)

### Summary
Replace the forced Cups unit view with **Original** (default, unit as ingested) and **Grams**, preserve package units and extract package/inline weights during ingestion, support per-recipe-line gram weights that scale with servings, and add single-recipe re-import from `sourceUrl` with a preview confirmation dialog. Pantry, shopping rollups, and `.lrb` archive import/export stay fenced and backward compatible across both Electron and browser modes.
Fit: not checked (no `VISION.md` or `STRATEGY.md`).

### Overview

| Phase | Goal | Files | Steps | `parallel_safe` | Effort | Size |
| --- | --- | ---: | ---: | --- | --- | --- |
| P1 | Shared unit vocabulary, exact-match 4-tier Grams conversion, and recipe/re-import Zod schemas | 12 | 7 | no | medium | L |
| P2 | Prisma schema, runtime SQL migration, `defaultUnitMode` migration, and `.lrb` archive compatibility | 11 | 6 | yes | medium | L |
| P3 | Ingestion normalizer: keep package units, parse package/inline weights, and update ingestion guide | 3 | 3 | yes | medium | M |
| P4a | Recipe ingredient persistence, PATCH weight route, shopping/pantry rollup fence, and pantry docs | 6 | 5 | yes | medium | L |
| P4b | Single-recipe re-import planning, preview/apply service & routes, and re-import tests | 3 | 3 | yes | medium | M |
| P5 | UI: Settings default unit, `UnitToggle`, `AddRecipeModal` unit preservation & weight field, recipe export | 9 | 5 | yes | medium | L |
| P6 | UI: `RecipeDetail` Grams view & inline weight editor, `RecipeReimportModal`, API client, changelog | 9 | 7 | no | medium | L |

Size XL · 7 phases · 51 files · 5 parallel_safe · longest chain P1 → P2 → P4a → P4b → P6 · risk medium (additive SQLite/Prisma schema change with runtime migration + live external URL re-import + cross-layer `UnitMode` rename)

---

### Design decisions

- **Schema requires additive Prisma + runtime `schema.ts` columns (corrects brief assumption):** `Recipe` ingredients live in the relational `RecipeIngredient` table (`prisma/schema.prisma:490–509`), not in JSON (`Meal.ingredientsJson` is only on `Meal`). Adding nullable `packageSizeLabel TEXT`, `parsedWeightGrams REAL`, and `userWeightGrams REAL` to `RecipeIngredient` in both `prisma/schema.prisma` and `src/main/server/lib/schema.ts` (`CREATE TABLE` + `safeRecipeIngredientAlterStatements`) keeps existing databases upgradeable without a destructive migration.
- **Separate `userWeightGrams` and `parsedWeightGrams` columns (instead of one `weightGrams` + `weightSource` pair):** Eliminates out-of-sync enum states, allows lossless clearing of a user override back to a parsed package weight or density estimate, and makes re-import carry-over trivial (preserve old `userWeightGrams` while refreshing `parsedWeightGrams` and `packageSizeLabel`). Both values store the total gram weight for the recipe's base servings so scaling is always `weight * (servings / recipe.servings)`.
- **`packageSizeLabel` stored separately from `notes`:** Package descriptors like `(10 oz)` or `(10 oz size)` are extracted into `packageSizeLabel` (normalized to `"10 oz"`) and `parsedWeightGrams` (`quantity * 10 * 28.3495`), rather than dumped into `notes`. Original view displays `<qty> <unit> (<packageSizeLabel>) <name>` (e.g., `1 bag (10 oz) miniature marshmallows` with `(colored variety)` remaining in `notes`).
- **Root cause of `"1 g"` on imported Butterscotch Confetti Squares fixed in two places:** Verified against `tmp/recipe-ingestion-reports/www-artandthekitchen-com-butterscotch-confetti-squares.json` (actual JSON-LD lines: `"1/2 cup peanut butter (smooth)"`, `"1/4 cup butter"`, `"1 package (10 oz) butterscotch chips"`, `"1 bag (10 oz size) miniature marshmallows (colored variety)"`) and `AddRecipeModal.tsx:154`. Ingestion dropped `package`/`bag` to `unit: null`, and `AddRecipeModal` coerced any non-manual-entry or `null` unit to `"g"`, which `recipe-units.ts` then converted via substring-matched `"butter"` density into `~1.04 ml`. Fixing both the normalizer and `AddRecipeModal` eliminates every nonsense conversion.
- **Single shared unit/density module in `src/shared/recipe-units.ts`:** Consolidates `UnitMode = "original" | "grams"`, `RECIPE_CANONICAL_UNITS` (expanded with package/container units: `bag`, `package`, `can`, `stick`, `jar`, `box`, `bottle`, `bunch`, `carton`, `container`, `pack`, `packet`, `pouch`, `tube`, `bar`, `loaf`, `head`, `stalk`, `sprig`, `leaf`, `sheet`, `roll`, `envelope`, `tin`), `RECIPE_UNIT_ALIASES`, `TO_ML`, `TO_G`, `COUNT_UNITS`, `PACKAGE_UNITS`, exact-match-only `DENSITY_G_PER_CUP` (removing the substring `.includes()` loop and adding `"peanut butter": 270` plus common exact variants), `fromGrams`, and `convertIngredient`. Both `src/main/server/lib/unit-converter.ts` and `src/renderer/lib/recipe-units.ts` delegate to it so server and renderer cannot drift.
- **Gram formatting and rounding:** `fromGrams(grams)` returns `kg` (up to 2 decimals) for `>= 1000 g`, nearest whole gram (`Math.round(grams)`) for `>= 10 g` (giving `283 g` for `10 oz` = `283.495 g` and `57 g` for `1/4 cup butter` = `56.75 g`), and 1 decimal place for `< 10 g`. Display never formats `g`/`kg` with vulgar fractions (`formatFraction` is used only for non-gram units).
- **4-tier Grams resolution order:** In `"grams"` mode: (1) `userWeightGrams` (exact, scales with servings), (2) `parsedWeightGrams` (scales with servings) or mass unit in `TO_G` (`g`, `kg`, `oz`, `lb`), (3) exact-match `DENSITY_G_PER_CUP[normalizedName]` for volume units in `TO_ML` (marked `approximate: true`, `source: "density-estimate"`, displayed with `~` and a visible `Estimate` label), (4) otherwise keep original quantity/unit with `approximate: false`, `source: "unconverted"`, `needsWeightPrompt: true` (pure counts, unitless lines, package units without weight, or volume units without an exact density match).
- **Preference migration (`"cup"` → `"original"`):** `UserPreference.defaultUnitMode` defaults to `"original"` in `prisma/schema.prisma`, `schema.ts`, `preference-service.ts`, and `seed.ts`. `ensureDatabaseSchema()` runs an idempotent SQL update migrating stored `'cup'` (or empty/null) values to `'original'`; `preference-service.ts` and `data-management-service.ts` also normalize legacy `"cup"` to `"original"` on read, patch, and `.lrb` archive restore.
- **Where weights are edited (resolved open decision):** Support **both** (a) an inline per-row weight editor right inside `RecipeDetail` Grams view (`PATCH /api/recipes/:id/ingredients/:ingredientId/weight`, preserving row IDs and React keys, working identically in Electron and browser over HTTP), and (b) an optional per-row `Weight (g)` numeric input in `AddRecipeModal.tsx` (which is the actual per-row recipe editor used by `RecipeDetail` and `pages/recipes.tsx`; `RecipeForm.tsx` has zero callers in `src/` and is left untouched). When editing inline at scaled servings (`scale !== 1`), the user types the weight for the currently displayed servings and the handler divides by `scale` before saving to base servings, with a 1-line helper note showing the base serving count.
- **Re-import matching & preview-then-apply flow (resolved open decision):** Two HTTP endpoints (`POST /api/recipes/:id/reimport/preview` and `POST /api/recipes/:id/reimport/apply`) reuse the existing URL ingestion pipeline while bypassing duplicate-URL/title checks for the target recipe. Matching compares existing lines that have `userWeightGrams != null` against incoming lines using normalized name matching (pass 1: lowercased punctuation-stripped single-spaced exact match; pass 2: simple trailing-`s`/`es` singularized match; 1-to-1 by occurrence index so duplicate names never cross-apply). Matched user weights carry over; unmatched user weights are dropped and explicitly listed in the preview dialog before the user confirms. Apply updates only `RecipeIngredient` rows in one transaction, preserving `Meal` links, `rating`, `lastMadeAt`, `cookNotes`, `favourite`, `instructions`, `tags`, and lineage.
- **Pantry & shopping fence:** `pantryUnitDimension` already classifies package units as `"custom"` (exact-unit-only compatibility; never adds `"bag"` to `"cup"` or `"g"`). `toBaseUnit` is updated to preserve package units instead of returning `{ quantity: null, unit: null, approximate: true }`, and `getRolledUpIngredients` keys non-volume/non-weight units by `${name}::${category}::${unit ?? ""}` while preserving a single uniform original weight unit (e.g., all `lb`) in `"original"` mode so existing recipes' shopping and pantry outputs stay unchanged and new package units are neither dropped nor mis-added.
- **`.lrb` archive compatibility:** `RecipeIngredientArchiveSchema` (which uses `.strict()`) adds optional nullable `packageSizeLabel`, `parsedWeightGrams`, and `userWeightGrams`, so new archives round-trip them and pre-existing archives without those keys remain valid.

#### UI spec

- **Source:** `docs/STYLE-GUIDE.md` (v1.2, production visual system for core pages including Recipes) and `docs/DESIGN.md` (event-canvas scope; semantic token, dark-mode, `@media (hover: hover)`, WCAG 2.2 AA, reduced-motion rules). Platform: Electron desktop + browser LAN client. Styling: Tailwind 3.4 + CSS Modules + semantic CSS custom properties in `src/renderer/globals.css`.
- **Tokens and theme:** Reuse existing semantic CSS variables (`--background`, `--foreground`, `--card`, `--card-elevated`, `--muted`, `--muted-foreground`, `--primary`, `--secondary`, `--accent`, `--destructive`, `--border`, `--input`, `--ring`, `--overlay`, `--tooltip-background`, `--tooltip-foreground`, `--tooltip-border`, `--tooltip-shadow`, `--touch-target-min`, `--touch-target-compact`) and Tailwind theme classes (`bg-white`/`bg-[var(--card)]`, `bg-cream`, `border-cream-dark`, `bg-green`, `bg-green-pale`, `text-green`, `text-text`, `text-text-muted`, `text-orange`, `rounded-card`, `rounded-btn`, `rounded-chip`, `shadow-card`). Light and dark (`html[data-theme="dark"]`) plus custom theme profiles must all read through semantic variables — zero literal hex/light-only colors on runtime UI surfaces.
- **Components:**
  - **Reuse:**
    - `src/renderer/components/ui/button.tsx` (`Button`: `default`, `accent`, `outline`, `ghost`, `danger`; `sm`, `default`, `icon`).
    - `src/renderer/components/ui/input.tsx` (`Input`).
    - `src/renderer/components/ui/ModalShell.tsx` (`ModalShell`: focus containment/return, Escape + overlay close, background scroll lock, `closeDisabled` while in flight).
    - `src/renderer/components/ui/tooltip.tsx` (`Tooltip`, `TooltipTrigger`, `TooltipContent` — Radix primitive).
    - `src/renderer/components/ui/icon.tsx` (`VisualIcon`) + `@phosphor-icons/react` (no new icon or tooltip dependencies).
    - `src/renderer/components/recipes/UnitToggle.tsx` (update options `"cup"` → `"original"` / `"Original"` and `"grams"` / `"Grams"`, add `role="group"` + `aria-pressed`).
    - `src/renderer/components/recipes/ServingsScaler.tsx` (no structural change; hosts `UnitToggle`).
    - `src/renderer/components/recipes/IngredientRow.tsx` (extend for Grams `Estimate` pill, `"Add weight"` prompt, and inline weight edit controls).
    - `src/renderer/components/recipes/AddRecipeModal.tsx` (preserve package/`null` units in unit `<select>`, add optional `Weight (g)` input per row).
    - `src/renderer/components/settings/SegmentedControl.tsx` + `src/renderer/components/settings/settings-types.ts` (`recipeUnitOptions` → `Original` / `Grams`).
  - **Create:**
    - `src/renderer/components/recipes/RecipeReimportModal.tsx` — confirmation modal built on `ModalShell` that fetches preview on open, displays loading/error/empty states, shows Current vs Re-imported ingredients, lists carried-over and dropped user weights, and commits via `Replace Ingredients`.
  - **Icon buttons vs text buttons (Rule 6 + `docs/STYLE-GUIDE.md` l.328):**
    - **Icon-only buttons (with `aria-label` + Radix `<Tooltip>` on pointer hover & keyboard focus):**
      - Edit/set weight on a line that already has a gram value or estimate: `PencilSimple` (16px, `min-h-[var(--touch-target-compact)] min-w-[var(--touch-target-compact)]`), `aria-label="Edit gram weight for <name>"` (or `"Set gram weight for <name>"` on estimates), tooltip `"Edit gram weight"` / `"Set gram weight"`.
      - Inline weight Save: `Check` (16px), `aria-label="Save gram weight for <name>"`, tooltip `"Save weight"`.
      - Inline weight Cancel: `X` (16px), `aria-label="Cancel weight edit"`, tooltip `"Cancel"`.
      - Inline Clear custom weight (shown only when `userWeightGrams != null`): `ArrowCounterClockwise` (16px), `aria-label="Clear custom weight for <name>"`, tooltip `"Clear custom weight"`.
    - **Text buttons:**
      - `"Original"` / `"Grams"` segmented buttons in `UnitToggle`.
      - `"Add weight"` compact ghost/outline button on unconverted rows in Grams view (explicit prompt required by scope).
      - **Proposal — `"Re-import"` action in `RecipeDetail` header:** `Button variant="outline" size="sm" className="min-h-10"` with leading `ArrowClockwise` (`aria-hidden="true"`) + visible text `"Re-import"`. Why: re-importing fetches a remote URL and replaces ingredients in place, which is higher-impact and more ambiguous than a local view refresh (`docs/STYLE-GUIDE.md` l.328; Rule 6 reserves text for ambiguous/primary actions). Alternative: icon-only `ArrowClockwise` button with tooltip `"Re-import from source"`.
      - Modal footer actions in `RecipeReimportModal`: `"Cancel"` (`variant="outline"`) and `"Replace Ingredients"` (`variant="accent"` per `docs/STYLE-GUIDE.md` l.258–259).
- **Layout and sizes:**
  - Minimum supported width: `360px` (mobile browser / LAN client) through desktop `1440px+`.
  - `UnitToggle`: two buttons (`Original`, `Grams`), `min-h-10`, fixed padding; switching never shifts the `ServingsScaler` bar height or page width.
  - `IngredientRow`: `flex flex-wrap items-center justify-between gap-2 py-2`; main text (`<amount> <name>`) uses `tabular-nums` for quantities so switching `Original ↔ Grams` or scaling digits (`57 g` ↔ `114 g` ↔ `1.14 kg`) stays visually aligned. Right/trailing slot holds optional `notes`, optional `Estimate` chip (`rounded-chip border border-[var(--border)] bg-[var(--muted)] px-2 py-0.5 text-xs font-semibold text-[var(--muted-foreground)]` — legible >= 4.5:1 without relying on color alone), and Grams-mode weight control (`Add weight` or pencil icon). Below `640px`, trailing notes/controls wrap onto a second line inside the same `<li>` with zero horizontal overflow.
  - Inline weight editor inside `IngredientRow`: fixed-width numeric `Input` (`w-24 tabular-nums`, `min-h-[var(--touch-target-compact)]`, `inputMode="decimal"`) + static `"g"` suffix + Check / X / optional Clear icon buttons. Typing 1–4 digits never resizes neighboring buttons. An inline error `<p role="alert">` renders directly beneath the row controls and keeps the user's input intact.
  - `AddRecipeModal` ingredient row: primary row remains `md:grid-cols-[1fr_110px_160px_auto]`; secondary row becomes `grid gap-2 md:col-span-4 md:grid-cols-[1fr_150px]` holding `Notes (optional)` and `Weight (g)` (`type="number"`, `min="0.1"`, `step="any"`, `aria-label="Weight in grams"`).
  - `RecipeReimportModal`: `ModalShell` `className="w-full max-w-3xl"`, scrollable body (`max-h-[65dvh] overflow-y-auto`), fixed header & footer. Loading state occupies a stable `min-h-48` region inside the body so transition from loading → preview does not shift modal header/footer chrome. Preview uses a two-column comparison grid (`grid gap-4 md:grid-cols-2`: Current ingredients vs Re-imported ingredients) stacking vertically below `768px`.
- **States:**
  - `UnitToggle`: `default` (`text-text-muted`), `hover` (`@media (hover: hover)` `hover:bg-green-pale hover:text-green`), `selected` (`bg-green text-white`, `aria-pressed="true"`), `focus-visible` (`ring-2 ring-[var(--ring)]`).
  - `IngredientRow` weight controls: `default`, `hover` (pointer-hover devices only), `focus-visible`, `editing` (inline input focused & selected), `pending` (Check/Clear show busy disabled state while `PATCH` is in flight; input disabled), `error` (inline `role="alert"` message e.g. `"Enter a weight greater than 0 g."` or `"Could not save weight. Check your connection and try again."` while preserving typed input), `disabled / writesLocked` (controls stay focusable with `aria-disabled="true"`, action guarded, Radix `<Tooltip>` associated via `aria-describedby` explaining `"Connect to the server to edit weights."` — never native `disabled` + `title` per `docs/STYLE-GUIDE.md` l.355–357).
  - `RecipeDetail` `"Re-import"` button: hidden when `recipe.sourceUrl` is absent or not `http:`/`https:`; when `writesLocked`, uses `aria-disabled="true"` + Radix `<Tooltip>` via `aria-describedby` (`"Connect to the server to re-import from source."`).
  - `RecipeReimportModal`: `loading` (`"Fetching latest ingredients from <host>..."` in `role="status"`), `preview-ready` (comparison lists + carried/dropped weight summaries + optional parser warnings), `empty` (0 ingredients returned → inline alert `"No ingredients were found on the source page. Your saved recipe has not been changed."`, `"Replace Ingredients"` disabled), `error` (inline `role="alert"` with `"Try Again"` button and `"Close"`), `applying` (`"Replacing..."`, `closeDisabled={true}` unless `writesLocked`).
- **Interaction:**
  - Keyboard path on `RecipeDetail`: Tab flows Hero actions (`Back to Recipes`, `Edit`, `Re-import`, `Duplicate`, `Delete`) → View tabs → `ServingsScaler` (`Decrease`, servings input, `Increase`, `Original`, `Grams`) → Ingredients list (`Add weight` / `Edit gram weight` per row).
  - Inline weight editor: Enter saves, Escape cancels and returns focus to the row's trigger button (`Add weight` or `Edit gram weight`). Opening a row editor closes any other open row editor (one active at a time).
  - `RecipeReimportModal`: `ModalShell` traps focus, locks `document.body` scroll, dismisses on Escape (first Escape closes any open tooltip, next Escape closes dialog) or overlay click unless applying, and restores focus to the `"Re-import"` button on close. Closing while preview fetch is in flight aborts the `AbortController`.
- **Accessibility:**
  - Target: WCAG 2.2 AA (`>= 4.5:1` normal text, `>= 3:1` boundaries, focus rings, active indicators).
  - `UnitToggle` uses `<div role="group" aria-label="Unit view">` with `aria-pressed` on each button.
  - Estimate status is conveyed with both `~` prefix and explicit visible `"Estimate"` text pill (never color or `~` alone).
  - Every inline weight input has an explicit accessible name (`aria-label="Weight in grams for <ingredient name>"`), `aria-invalid` + `aria-describedby` tied to the inline error element when invalid.
  - Status updates (saving weight, re-import fetch status, saved confirmation) use `role="status"` / `role="alert"` or toast announcements.
  - All transitions honor `prefers-reduced-motion` and transition named properties only (`transition-colors`), never `transition-all`.
- **Content:**
  - Product voice: practical, concise, directive (`docs/STYLE-GUIDE.md` l.417–429).
  - Labels: `"Original"`, `"Grams"`, `"Estimate"`, `"Add weight"`, `"Weight (g)"`, `"Re-import"`, `"Replace Ingredients"`, `"Kept custom weights"`, `"Custom weights that will be removed"`.
  - Error copy states next action: `"Enter a positive weight in grams."`, `"Could not save weight. Try again in a moment."`, `"Could not reach the source page. Check the link or try again."`.
- **Avoid:**
  - No side-tab accent borders (colored left or right border on cards, alerts, callouts, or rows — use a full 1px border, a tinted background, or an icon plus label).
  - No gradient text and no purple-blue or neon gradient fills.
  - No glassmorphism (`backdrop-blur` frosted cards).
  - No nested cards (do not place full shadow cards inside cards; use subtle 1px-bordered groups or `divide-y` rows).
  - No emoji as UI icons (use `@phosphor-icons/react` via `VisualIcon`).
  - No decorative glows, blobs, uniform heavy rounding, or `transition-all` on new controls.
  - Allowed exceptions: none.
- **Polish:**
  - Consistent 1px semantic borders (`border-[var(--border)]` / `border-cream-dark`), concentric radii (`rounded-card` outer → `rounded-btn` inner controls), `tabular-nums` on all numeric quantities and gram inputs, hover styles guarded for hover-capable pointers (`@media (hover: hover)` or Tailwind `hover:` consistent with existing theme rules), Phosphor icons exclusively.

---

### Phases

#### P1 — Shared unit vocabulary, exact-match 4-tier Grams conversion, and recipe schemas
- **Goal:** Establish `UnitMode = "original" | "grams"`, expand canonical recipe units with package/container units, replace substring density matching with exact-match-only 4-tier Grams resolution, preserve package units in server `toBaseUnit`, and add weight/package/re-import Zod schemas and barrel exports.
- **depends_on:** none
- **ui:** no
- **parallel_safe:** no
- **effort:** medium
- **size:** L
- **Files owned (12):**
  - `src/shared/recipe-units.ts`
  - `src/shared/types.ts`
  - `src/shared/schemas/recipe-schemas.ts`
  - `src/shared/index.ts`
  - `src/main/server/schemas/recipe-schemas.ts`
  - `src/main/server/lib/unit-converter.ts`
  - `src/main/server/core-index.ts`
  - `src/renderer/lib/recipe-units.ts`
  - `src/renderer/lib/ingredient-units.ts`
  - `src/shared/schemas/recipe-schemas.test.ts` *(ripple test)*
  - `src/main/server/lib/unit-converter.test.ts` *(ripple test)*
  - `src/renderer/lib/recipe-units.test.ts` *(ripple test)*
- **docs:** none
- **Steps:**
  1. In `src/shared/recipe-units.ts`:
     - Export `UnitMode = "original" | "grams"`, `WeightResolutionSource = "original" | "user-weight" | "parsed-weight" | "density-estimate" | "unconverted"`, and `ConvertedQuantity` (`quantity: number | null`, `unit: string | null`, `packageSizeLabel: string | null`, `approximate: boolean`, `source: WeightResolutionSource`, `needsWeightPrompt: boolean`).
     - Export `RECIPE_PACKAGE_UNITS = ["bag", "package", "can", "stick", "jar", "box", "bottle", "bunch", "carton", "container", "pack", "packet", "pouch", "tube", "bar", "loaf", "head", "stalk", "sprig", "leaf", "sheet", "roll", "envelope", "tin"] as const` and include them in `RECIPE_CANONICAL_UNITS`, `RECIPE_MANUAL_ENTRY_UNITS` (or export grouped manual entry units including package units), and `RECIPE_UNIT_ALIASES` (singular, plural, and abbreviations: `pkg`/`pkgs` → `package`, `bags` → `bag`, `cans` → `can`, `sticks` → `stick`, `jars` → `jar`, `boxes` → `box`, `bottles` → `bottle`, `bunches` → `bunch`, `cartons` → `carton`, `containers` → `container`, `packs` → `pack`, `packets` → `packet`, `pouches` → `pouch`, `tubes` → `tube`, `bars` → `bar`, `loaves` → `loaf`, `heads` → `head`, `stalks` → `stalk`, `sprigs` → `sprig`, `leaves` → `leaf`, `sheets` → `sheet`, `rolls` → `roll`, `envelopes` → `envelope`, `tins` → `tin`).
     - Export `TO_ML`, `TO_G`, `COUNT_UNITS`, `PACKAGE_UNITS`, and `DENSITY_G_PER_CUP` (keeping all existing exact entries and adding exact culinary entries including `"peanut butter": 270`, `"smooth peanut butter": 270`, `"creamy peanut butter": 270`, `"unsalted butter": 227`, `"salted butter": 227`, `"granulated sugar": 200`, `"white sugar": 200`, `"light brown sugar": 220`, `"dark brown sugar": 220`, `"oats": 90`, `"heavy cream": 238`, `"sour cream": 242`, `"yogurt": 245`, `"greek yogurt": 245`).
     - Implement `densityForExact(ingredientName: string): number | null`: normalize `name.trim().toLowerCase().replace(/\s+/g, " ")` and perform **exact key lookup only** (`Object.prototype.hasOwnProperty.call(DENSITY_G_PER_CUP, normalized)`) — no substring `.includes()` matching.
     - Implement `fromGrams(grams: number): { quantity: number; unit: "g" | "kg" }`: if `Math.abs(grams) >= 1000`, return `{ quantity: roundTo(grams / 1000, 2), unit: "kg" }`; if `Math.abs(grams) >= 10`, return `{ quantity: Math.round(grams), unit: "g" }`; else `{ quantity: roundTo(grams, 1), unit: "g" }`.
     - Implement `convertIngredient(quantity, unit, ingredientName, targetMode, options?: { userWeightGrams?: number | null; parsedWeightGrams?: number | null; packageSizeLabel?: string | null; scale?: number })`:
       - Note: `quantity` passed in is already scaled (matching existing callers); `options.userWeightGrams` and `options.parsedWeightGrams` are base-servings weights multiplied by `options.scale ?? 1`.
       - If `targetMode === "original"`: return `{ quantity, unit: unit ? unit.trim().toLowerCase() : null, packageSizeLabel: options?.packageSizeLabel ?? null, approximate: false, source: "original", needsWeightPrompt: false }` without converting.
       - If `targetMode === "grams"`:
         1. If `options?.userWeightGrams != null && options.userWeightGrams > 0`: return `{ ...fromGrams(options.userWeightGrams * scale), packageSizeLabel: null, approximate: false, source: "user-weight", needsWeightPrompt: false }`.
         2. If `options?.parsedWeightGrams != null && options.parsedWeightGrams > 0`: return `{ ...fromGrams(options.parsedWeightGrams * scale), packageSizeLabel: null, approximate: false, source: "parsed-weight", needsWeightPrompt: false }`.
         3. If `quantity != null && normalizedUnit && normalizedUnit in TO_G`: return `{ ...fromGrams(quantity * TO_G[normalizedUnit]), packageSizeLabel: null, approximate: false, source: "parsed-weight", needsWeightPrompt: false }`.
         4. If `quantity != null && normalizedUnit && normalizedUnit in TO_ML`: look up `densityForExact(ingredientName)`. If found, compute `(quantity * TO_ML[normalizedUnit] / TO_ML.cup) * density` and return `{ ...fromGrams(grams), packageSizeLabel: null, approximate: true, source: "density-estimate", needsWeightPrompt: false }`.
         5. Fallback (pure count, unitless, package without weight, or volume without exact density): return `{ quantity, unit: normalizedUnit, packageSizeLabel: options?.packageSizeLabel ?? null, approximate: false, source: "unconverted", needsWeightPrompt: true }`.
  2. In `src/shared/types.ts`:
     - Add `packageSizeLabel: string | null`, `parsedWeightGrams: number | null`, `userWeightGrams: number | null` to `RecipeIngredientPayload`.
     - Export `ReimportPreviewIngredient`, `ReimportWeightSummary`, `ReimportPreviewPayload`, `ReimportApplyInput`, `UpdateIngredientWeightInput` (or re-export inferred Zod types from `recipe-schemas.ts`).
  3. In `src/shared/schemas/recipe-schemas.ts`:
     - Add optional nullable `packageSizeLabel` (`nullableTrimmedStringSchema.optional()`), `parsedWeightGrams` (`z.number().finite().positive().max(100000).nullable().optional()`), `userWeightGrams` (`z.number().finite().positive().max(100000).nullable().optional()`) to `recipeIngredientBaseSchema` and `normalizedIngredientSchema`.
     - Add `UpdateIngredientWeightInputSchema = z.object({ userWeightGrams: z.number().finite().positive().max(100000).nullable() })`.
     - Add `ReimportApplyIngredientSchema` and `ReimportApplyInputSchema = z.object({ ingredients: z.array(ReimportApplyIngredientSchema).min(1) })`.
     - Export inferred types for all new schemas.
  4. In `src/main/server/lib/unit-converter.ts`:
     - Re-export `UnitMode`, `ConvertedQuantity`, `WeightResolutionSource`, `TO_ML`, `TO_G`, `DENSITY_G_PER_CUP`, `fromGrams`, `convertIngredient` from `@shared/recipe-units`.
     - Update `UnitCategory = "volume" | "weight" | "count" | "package"` and `getUnitCategory(unit)`: return `"package"` when `PACKAGE_UNITS.has(normalized)`.
     - Update `toBaseUnit(quantity, unit, ingredientName)`: preserve `COUNT_UNITS` and `PACKAGE_UNITS` (return `{ quantity, unit: normalizedUnit, approximate: false }`) instead of returning `{ quantity: null, unit: null, approximate: true }`.
     - Keep `fromMl(ml)` for volume rollup in `recipe-service.ts`.
  5. In `src/renderer/lib/recipe-units.ts`:
     - Replace the duplicate tables and `densityFor` substring loop with re-exports/delegation to `@shared/recipe-units` (`UnitMode`, `ConvertedQuantity`, `WeightResolutionSource`, `convertIngredient`, `fromGrams`, `densityForExact`).
  6. In `src/renderer/lib/ingredient-units.ts`:
     - Include package units (`bag`, `package`, `can`, `stick`, `jar`, `box`, `bottle`, `bunch`, `carton`, `container`, `pack`, `packet`, `pouch`, `tube`, `bar`, `loaf`, `head`, `stalk`, `sprig`, `leaf`, `sheet`, `roll`, `envelope`, `tin`) alongside weight, volume, and count units, grouped for UI `<select>` rendering, plus helper `isRecipeIngredientUnit` supporting all `RECIPE_CANONICAL_UNITS`.
  7. Update barrel exports in `src/shared/index.ts`, `src/main/server/schemas/recipe-schemas.ts`, and `src/main/server/core-index.ts`, and update ripple tests:
     - `src/shared/schemas/recipe-schemas.test.ts`: keep `"rejects unknown ingredient units"` (`"scoop"` still fails), add tests accepting `"bag"`, `"package"`, `"can"`, `"stick"`, `"jar"`, `"pkgs"` → `"package"`, and weight/package fields + `UpdateIngredientWeightInputSchema`.
     - `src/main/server/lib/unit-converter.test.ts`: port `"cup"` mode test to `"original"` mode (retiring old forced cup-conversion test), update `3.5 cup flour` expected grams from `437.5` to `438` (whole-gram rounding), add tests proving `"butterscotch chips"` never matches `"butter"` density, `toBaseUnit` preserves `"bag"`/`"can"`, and 4-tier weight source order works.
     - `src/renderer/lib/recipe-units.test.ts`: port `"cup"` mode tests to `"original"` mode, verify Butterscotch Confetti Squares lines (`1/2 cup peanut butter` → `~135 g` `density-estimate`, `1/4 cup butter` → `~57 g` `density-estimate`, `1 package (10 oz) butterscotch chips` → `283 g` `parsed-weight`, `1 bag (10 oz) miniature marshmallows` → `283 g` `parsed-weight`), verify `"2 eggs"` and `"1 cup mystery ingredient"` return `source: "unconverted"`, `approximate: false`, `needsWeightPrompt: true`, and verify `userWeightGrams` overrides `parsedWeightGrams` and scales with `scale`.
- **Acceptance criteria:**
  - `UnitMode` is `"original" | "grams"` with zero `"cup"` mode branches remaining in shared/server/renderer unit converters.
  - `convertIngredient` returns exact-match density estimates only (`"butterscotch chips"` does NOT match `"butter"`; `"peanut butter"` matches `270 g/cup` → `~135 g` for `1/2 cup`; `"butter"` matches `227 g/cup` → `~57 g` for `1/4 cup`).
  - 4-tier Grams priority holds: `userWeightGrams` > `parsedWeightGrams` / mass unit > exact density > unconverted (`needsWeightPrompt: true`, `approximate: false`).
  - `toBaseUnit(1, "bag", "butterscotch chips")` returns `{ quantity: 1, unit: "bag", approximate: false }`.
  - All P1 unit and schema tests pass.
- **Checks:**
  - `npx vitest run src/shared/schemas/recipe-schemas.test.ts src/main/server/lib/unit-converter.test.ts src/renderer/lib/recipe-units.test.ts`

---

#### P2 — Database schema, runtime migration, preferences, and `.lrb` archive compatibility
- **Goal:** Add `packageSizeLabel`, `parsedWeightGrams`, and `userWeightGrams` to `RecipeIngredient`, migrate `UserPreference.defaultUnitMode` from `"cup"` to `"original"`, and ensure `.lrb` export/import round-trips new fields and imports legacy archives cleanly.
- **depends_on:** P1
- **ui:** no
- **parallel_safe:** yes *(disjoint files from P3 and P5)*
- **effort:** medium
- **size:** L
- **Files owned (11):**
  - `prisma/schema.prisma`
  - `src/main/server/lib/schema.ts`
  - `src/main/server/services/preference-service.ts`
  - `src/main/server/lib/seed.ts`
  - `src/shared/schemas/data-management-schemas.ts`
  - `src/main/server/services/data-management-service.ts`
  - `src/shared/schemas/data-management-schemas.test.ts` *(ripple test)*
  - `src/main/server/services/data-management-service.test.ts` *(ripple test)*
  - `src/main/server/services/data-management-import.test.ts` *(ripple test)*
  - `docs/local-recipe-book-config.md` *(doc)*
  - `docs/data-management.md` *(doc)*
- **docs:** `docs/local-recipe-book-config.md` (User Preferences section: `defaultUnitMode` options `original`, `grams`); `docs/data-management.md` (Archive Contract → Scope semantics: optional `RecipeIngredient` fields `packageSizeLabel`, `parsedWeightGrams`, `userWeightGrams`, legacy archive compatibility without version bump, and `defaultUnitMode` `"cup"` → `"original"` normalization on restore)
- **Steps:**
  1. In `prisma/schema.prisma`:
     - On `model UserPreference`: change `defaultUnitMode String @default("cup")` → `defaultUnitMode String @default("original")`.
     - On `model RecipeIngredient`: add nullable `packageSizeLabel String?`, `parsedWeightGrams Float?`, `userWeightGrams Float?`.
  2. In `src/main/server/lib/schema.ts`:
     - Update `CREATE TABLE IF NOT EXISTS "UserPreference"` default for `"defaultUnitMode"` to `'original'`.
     - Update `CREATE TABLE IF NOT EXISTS "RecipeIngredient"` to include `"packageSizeLabel" TEXT`, `"parsedWeightGrams" REAL`, `"userWeightGrams" REAL`.
     - Add those 3 columns to `safeRecipeIngredientAlterStatements` so existing SQLite databases gain them automatically via `ensureMissingColumns("RecipeIngredient", ...)`.
     - In `ensureDatabaseSchema()`, add an idempotent migration statement:
       `UPDATE "UserPreference" SET "defaultUnitMode" = 'original' WHERE "defaultUnitMode" = 'cup' OR "defaultUnitMode" IS NULL OR trim("defaultUnitMode") = ''`.
  3. Run `npm run db:push` and `npm run db:generate` against the intended development database (stop any running Electron instance first if SQLite/Prisma engine is locked, per `AGENTS.md`).
  4. In `src/main/server/services/preference-service.ts` and `src/main/server/lib/seed.ts`:
     - Change `DEFAULT_PREFERENCE_VALUES.defaultUnitMode` and `seed.ts` default from `"cup"` to `"original"`.
     - Add a `normalizeDefaultUnitMode(value: string): "original" | "grams"` helper (`value.trim().toLowerCase() === "grams" ? "grams" : "original"`) applied in both `serializePreferences` and `normalizePatch` so legacy `"cup"` values map cleanly to `"original"`.
  5. In `src/shared/schemas/data-management-schemas.ts` and `src/main/server/services/data-management-service.ts`:
     - In `RecipeIngredientArchiveSchema`, add optional nullable fields:
       `packageSizeLabel: z.string().nullable().optional()`,
       `parsedWeightGrams: z.number().finite().positive().nullable().optional()`,
       `userWeightGrams: z.number().finite().positive().nullable().optional()`.
     - In `data-management-service.ts`: export those 3 fields (defaulting to `null`) in `exportRecipes`, persist them (`?? null`) in `applyImport` `tx.recipeIngredient.createMany`, and normalize `defaultUnitMode === "cup"` → `"original"` in `safePreferenceDatabaseData` on restore.
  6. Update ripple tests and docs:
     - `src/shared/schemas/data-management-schemas.test.ts`: verify both new archive payloads (with `packageSizeLabel`, `parsedWeightGrams`, `userWeightGrams`, `defaultUnitMode: "original"`) and legacy archive payloads (omitting the 3 new ingredient fields, `defaultUnitMode: "cup"`) validate cleanly.
     - `src/main/server/services/data-management-service.test.ts` & `data-management-import.test.ts`: update fixtures/assertions for `defaultUnitMode: "original"`, add round-trip assertion for `userWeightGrams`/`parsedWeightGrams`/`packageSizeLabel`, and verify restoring a legacy archive with `defaultUnitMode: "cup"` normalizes to `"original"`.
     - Update `docs/local-recipe-book-config.md` line 108: `- \`defaultUnitMode\`: options \`original\`, \`grams\`` (default `original`).
     - Update `docs/data-management.md` under `## Archive Contract` → `### Scope semantics` (alongside the `recurrenceRunId` compatibility note): document that recipe ingredients carry optional nullable `packageSizeLabel`, `parsedWeightGrams`, and `userWeightGrams` fields exported without bumping the archive version, pre-existing archives omitting those keys still import cleanly as `null`, and restoring legacy preferences with `defaultUnitMode: "cup"` normalizes to `"original"`.
- **Acceptance criteria:**
  - Fresh and existing SQLite databases have `RecipeIngredient.{packageSizeLabel, parsedWeightGrams, userWeightGrams}` after `ensureDatabaseSchema()`.
  - Existing rows in `UserPreference` with `defaultUnitMode = 'cup'` migrate to `'original'`.
  - `.lrb` export includes the new ingredient weight/package fields and `.lrb` import round-trips them while continuing to accept older `.lrb` archives without them.
  - `npm run db:generate` succeeds cleanly and all P2 tests pass.
- **Checks:**
  - `npm run db:push && npm run db:generate`
  - `npx vitest run src/shared/schemas/data-management-schemas.test.ts src/main/server/services/data-management-service.test.ts src/main/server/services/data-management-import.test.ts`

---

#### P3 — Ingredient normalizer: preserve package units and parse package/inline weights
- **Goal:** Keep original package units (`bag`, `package`, `can`, `stick`, `jar`, etc.) during ingestion, extract package or inline parenthetical weights (`(10 oz)`, `(10 oz size)`, `(200 g)`, `10-oz`) into `parsedWeightGrams` and `packageSizeLabel` instead of dropping them into `notes`, and document the extraction rules and reference case.
- **depends_on:** P1
- **ui:** no
- **parallel_safe:** yes *(disjoint files from P2 and P5)*
- **effort:** medium
- **size:** M
- **Files owned (3):**
  - `src/main/server/lib/ingredient-normalizer.ts`
  - `src/main/server/lib/ingredient-normalizer.test.ts`
  - `docs/recipe-ingestion-test-guide.md` *(doc)*
- **docs:** `docs/recipe-ingestion-test-guide.md` (`Review a report` and `Ingestion flow and code paths` sections: package units, package/inline weight extraction into `packageSizeLabel` and `parsedWeightGrams`, and Butterscotch Confetti Squares reference case)
- **Steps:**
  1. In `src/main/server/lib/ingredient-normalizer.ts`:
     - Replace local `UNIT_SYNONYMS` and `CANONICAL_UNITS` with `RECIPE_UNIT_ALIASES`, `RECIPE_CANONICAL_UNITS`, `COUNT_UNITS`, `PACKAGE_UNITS`, `TO_G`, `TO_ML`, and `normalizeRecipeUnit` from `@shared/recipe-units`.
     - Extend `NormalizedIngredient` with `raw: string`, `packageSizeLabel: string | null`, and `parsedWeightGrams: number | null`.
     - Add pre-parse weight extraction (`extractInlineWeight(raw: string)`):
       - Match parenthetical mass patterns such as `(10 oz)`, `(10 oz size)`, `(14.5 oz)`, `(200 g)`, `(1.5 lb)`, `(250 g each)` via case-insensitive regex `\(\s*(\d+(?:\.\d+)?|\d+\s+\d+\/\d+|\d+\/\d+)\s*(g|grams?|kg|kilograms?|oz|ounces?|lb|lbs|pounds?)(?:\s+(?:size|each|pkg|package|bag|can|jar|box|bottle|container|carton|pouch|pack|tin))?\s*\)`. Remove the matched weight parenthetical from the working string so `parse-ingredient` sees clean `"1 bag butterscotch chips"` instead of `"(10 oz) bag ..."`, while leaving non-weight parentheticals like `(smooth)` and `(colored variety)` intact for `collectNotes`.
       - Also match hyphenated package-weight patterns after a leading quantity such as `"1 10-oz bag butterscotch chips"` or `"2 14.5-oz cans crushed tomatoes"` (`^(\d+(?:\.\d+)?|\d+\s+\d+\/\d+|\d+\/\d+)\s+(\d+(?:\.\d+)?)-(g|kg|oz|lb)\s+(<package-unit-alias>)\b`), extracting the weight and leaving `"1 bag butterscotch chips"`.
     - Extend `promoteLeadingCountUnit` → `promoteLeadingUnit` to promote leading count **and** package unit aliases (e.g., `jar`, `bottle`, `tin`, `pouch`, `bag`, `package`, `can`, `stick`) when `parse-ingredient` returns `unitOfMeasure: null` (verified via Node: `parse-ingredient` leaves `jar`, `bottle`, `tin`, `pouch` in `description`).
     - Compute `parsedWeightGrams` and `packageSizeLabel` from the extracted weight + parsed quantity/unit:
       - Normalize `packageSizeLabel` as `"<amount> <canonicalMassUnit>"` (e.g., `"10 oz"`, `"200 g"`).
       - Convert the extracted weight to grams using `TO_G`.
       - If the main unit is a package/count unit or `null` (e.g. `1 package (10 oz)`, `2 (14.5 oz) cans`), multiply by `quantity ?? 1` to get total line `parsedWeightGrams`, and keep `packageSizeLabel`.
       - If the main unit is a volume unit in `TO_ML` (e.g. `1 1/4 cup (250 g) brown sugar`), the parenthetical weight is already the total weight for that line — do NOT multiply by `quantity`, set `parsedWeightGrams = extractedGrams`, and set `packageSizeLabel = null` (so Original view stays clean `"1¼ cup brown sugar"`).
       - If the main unit is already a mass unit in `TO_G`, leave `parsedWeightGrams = null` and `packageSizeLabel = null`.
     - Populate `raw: raw.trim()` on every returned `NormalizedIngredient`.
  2. In `src/main/server/lib/ingredient-normalizer.test.ts`:
     - Keep existing count-unit promotion tests.
     - Add tests covering all 4 actual Butterscotch Confetti Squares lines (`"1/2 cup peanut butter (smooth)"`, `"1/4 cup butter"`, `"1 package (10 oz) butterscotch chips"`, `"1 bag (10 oz size) miniature marshmallows (colored variety)"`) plus brief variants (`"1 (10 oz) bag butterscotch chips"`, `"1 (200 g) package cream cheese"`, `"2 (14.5 oz) cans crushed tomatoes"`, `"1 10-oz bag chips"`, `"1 (16 oz) jar salsa"`, `"1 stick (1/2 cup) butter"`, `"1 1/4 cup (250 g) brown sugar"`, `"2 eggs"`).
     - Assert `(10 oz)` / `(10 oz size)` do NOT appear in `notes`, while `(smooth)` and `(colored variety)` DO remain in `notes`.
  3. In `docs/recipe-ingestion-test-guide.md`:
     - Update `## Review a report` and `## Ingestion flow and code paths` to document package-unit preservation and package/inline weight extraction (`packageSizeLabel`, `parsedWeightGrams`), and add the Butterscotch Confetti Squares ingredient lines as a reference case showing how package weights stay out of `notes` while non-weight parentheticals remain in `notes`.
- **Acceptance criteria:**
  - `"1 package (10 oz) butterscotch chips"` → `quantity: 1, unit: "package", packageSizeLabel: "10 oz", parsedWeightGrams: ~283.5, notes: null, confidence: "high"`.
  - `"1 bag (10 oz size) miniature marshmallows (colored variety)"` → `quantity: 1, unit: "bag", packageSizeLabel: "10 oz", parsedWeightGrams: ~283.5, notes: "(colored variety)", confidence: "high"`.
  - `"1 (10 oz) bag butterscotch chips"` → `quantity: 1, unit: "bag", packageSizeLabel: "10 oz", parsedWeightGrams: ~283.5, notes: null, confidence: "high"`.
  - `"2 (14.5 oz) cans crushed tomatoes"` → `quantity: 2, unit: "can", packageSizeLabel: "14.5 oz", parsedWeightGrams: ~822.14, confidence: "high"`.
  - `"1 (16 oz) jar salsa"` → `quantity: 1, unit: "jar", packageSizeLabel: "16 oz", parsedWeightGrams: ~453.59, confidence: "high"`.
  - `"1 1/4 cup (250 g) brown sugar"` → `quantity: 1.25, unit: "cup", parsedWeightGrams: 250, packageSizeLabel: null`.
  - `"2 eggs"` → `quantity: 2, unit: null, parsedWeightGrams: null, packageSizeLabel: null`.
- **Checks:**
  - `npx vitest run src/main/server/lib/ingredient-normalizer.test.ts`

---

#### P4a — Recipe ingredient persistence, PATCH weight endpoint, and shopping/pantry rollup fence
- **Goal:** Persist and serialize the new ingredient fields across `RecipeService`, add `PATCH /api/recipes/:id/ingredients/:ingredientId/weight`, harden shopping/pantry rollups for newly kept package units, and document pantry unit boundaries.
- **depends_on:** P2, P3
- **ui:** no
- **parallel_safe:** yes *(disjoint files from P5)*
- **effort:** medium
- **size:** L
- **Files owned (6):**
  - `src/main/server/services/recipe-service.ts`
  - `src/main/server/routes/recipes.ts`
  - `src/main/server/services/recipe-service.ingest-parser.test.ts`
  - `src/main/server/services/recipe-service.weights.test.ts` *(create)*
  - `src/main/server/services/pantry-calculation.test.ts`
  - `docs/pantry.md` *(doc)*
- **docs:** `docs/pantry.md` (`Units and packages` section: package units such as `bag`, `can`, `package`, `stick`, `jar` remain distinct custom units that never merge with volume/weight, and pantry does not consume per-line recipe gram weights yet)
- **Steps:**
  1. In `src/main/server/services/recipe-service.ts`:
     - Update `SerializedRecipeIngredient`, `serializeRecipe`, `toExportRecipeIngredient`, `buildRecipeIngestionReport`, `ingestFromUrl`, `createRecipe`, `updateRecipe`, and `importRecipes` to pass through and persist `packageSizeLabel`, `parsedWeightGrams`, and `userWeightGrams` (plus `parseRaw` and `parseConfidence` from `ingestFromUrl` into the returned draft).
     - Fix `normalizedRowsFromInput` for structured `input.ingredients`: preserve explicit `ingredient.unit` (including `null` when explicitly passed as `null`, using `ingredient.unit !== undefined ? ingredient.unit : normalized.unit`), `ingredient.packageSizeLabel ?? normalized.packageSizeLabel`, `ingredient.parsedWeightGrams ?? normalized.parsedWeightGrams`, and `ingredient.userWeightGrams ?? null` without stripping/mangling already-structured rows.
  2. Add `updateIngredientWeight(recipeId: string, ingredientId: string, userWeightGrams: number | null): Promise<SerializedRecipe>` to `RecipeService` and register `PATCH /recipes/:id/ingredients/:ingredientId/weight` in `src/main/server/routes/recipes.ts`:
     - Validates `UpdateIngredientWeightInputSchema`, verifies the `RecipeIngredient` exists with `{ id: ingredientId, recipeId }` (`404` if missing), updates only `userWeightGrams` on that single row in a transaction (preserving its `id` and all other fields), emits `publishCommittedChange("recipe", "update", recipeId)`, and returns `200 { data: SerializedRecipe }`.
  3. Harden shopping/pantry rollup fence in `getRolledUpIngredients` and update `formatForTelegram` in `src/main/server/services/recipe-service.ts`:
     - Change default `unitMode: UnitMode = "original"`.
     - For `category === "count" || category === "package"` (or when `base.unit !== "ml" && base.unit !== "g"`), key `grouped` by `${name}::${category}::${base.unit ?? ""}` so `"1 bag"` + `"1 bag"` = `"2 bag"`, while `"1 bag"` never merges with `"2 cup"` or `"1 can"`.
     - Track `originalUnits` per group: when `unitMode === "original"` and `baseUnit === "g"` and all entries in the group shared one unit in `TO_G` (e.g. `"lb"` or `"oz"`), convert back to that unit; otherwise use `fromGrams(entry.baseQuantity)`. When `baseUnit === "ml"` and `unitMode === "original"`, keep `fromMl(entry.baseQuantity)` (unchanged for existing recipes).
     - Update `formatForTelegram` to pass `{ userWeightGrams, parsedWeightGrams, packageSizeLabel }` to `convertIngredient`.
  4. Update `docs/pantry.md` under `## Units and packages`:
     - Document that kept recipe package units (`bag`, `can`, `package`, `stick`, `jar`, etc.) are treated as distinct custom units in pantry and shopping calculations, never silently merge with volume or weight units, and pantry calculations do not use per-line recipe gram weights yet.
  5. Update & create tests:
     - `src/main/server/services/recipe-service.ingest-parser.test.ts`: add a Butterscotch Confetti Squares JSON-LD fixture test using the verified lines from `artandthekitchen.com` (`"1/2 cup peanut butter (smooth)"`, `"1/4 cup butter"`, `"1 package (10 oz) butterscotch chips"`, `"1 bag (10 oz size) miniature marshmallows (colored variety)"`), asserting extracted units, `packageSizeLabel`, `parsedWeightGrams`, and `notes`.
     - `src/main/server/services/recipe-service.weights.test.ts` *(create)*: test `updateIngredientWeight` (set, update, clear to `null`, preserve row ID, 404 on unknown/wrong-recipe ingredient) and `getRolledUpIngredients` (`"1 bag"` + `"2 cup"` + `"1 bag"` → `"2 bag"` and `"2 cup"` separately; existing cup/weight recipes unchanged).
     - `src/main/server/services/pantry-calculation.test.ts`: add regression tests for `"bag"` / `"can"` / `"package"` against `"cup"` and `"g"` pantry stock (full requirement preserved, never mis-added or throwing).
- **Acceptance criteria:**
  - `PATCH /api/recipes/:id/ingredients/:ingredientId/weight` persists and clears `userWeightGrams` without changing row IDs.
  - `buildRecipeIngestionReport`, `createRecipe`, `updateRecipe`, and JSON export/import preserve `packageSizeLabel`, `parsedWeightGrams`, and `userWeightGrams`.
  - Shopping rollup and pantry calculations never drop `"bag"`/`"can"` or mis-add them to `"cup"`/`"g"`, and existing recipe results are unchanged.
- **Checks:**
  - `npx vitest run src/main/server/services/recipe-service.ingest-parser.test.ts src/main/server/services/recipe-service.weights.test.ts src/main/server/services/pantry-calculation.test.ts`

---

#### P4b — Single-recipe re-import planning, preview/apply endpoints, and tests
- **Goal:** Implement deterministic ingredient matching and user-weight carry-over (`planRecipeReimport`), expose non-mutating preview and transactional in-place apply HTTP routes, and verify preservation of meal plans, ratings, `lastMadeAt`, `cookNotes`, and user weights.
- **depends_on:** P4a
- **ui:** no
- **parallel_safe:** yes *(disjoint files from P5; runs sequentially after P4a on `recipe-service.ts` and `routes/recipes.ts`)*
- **effort:** medium
- **size:** M
- **Files owned (3):**
  - `src/main/server/services/recipe-service.ts`
  - `src/main/server/routes/recipes.ts`
  - `src/main/server/services/recipe-service.reimport.test.ts` *(create)*
- **docs:** none *(verified `docs/architecture.md` — lowercase, no `docs/ARCHITECTURE.md` exists — lists only high-level `routes/` folders and generic `/api/*` data-flow examples, not individual recipe HTTP routes)*
- **Steps:**
  1. In `src/main/server/services/recipe-service.ts`:
     - Export pure helper `planRecipeReimport(existingIngredients, incomingIngredients)`: matches existing lines with `userWeightGrams != null` to incoming lines 1-to-1 (pass 1: exact normalized name `name.trim().toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim()`; pass 2: singularized trailing `s`/`es` match). Copies matched `userWeightGrams` onto the incoming line (`carriedUserWeight: true`), records `preservedWeights`, and records unmatched existing user weights in `droppedWeights`.
     - Add `previewReimportFromUrl(id: string, options?: { signal?: AbortSignal })`: loads existing recipe (`404` if missing; `400` if no valid `http:`/`https:` `sourceUrl`), runs Defuddle + `fetchRecipeHtml` + `buildRecipeIngestionReport` without duplicate-recipe checks, runs `planRecipeReimport`, and returns `ReimportPreviewPayload` without mutating the DB.
     - Add `applyReimport(id: string, input: ReimportApplyInput)`: in one `prisma.$transaction`, verifies recipe exists, deletes only `tx.recipeIngredient` for `recipeId: id`, creates the new `RecipeIngredient` rows (including `packageSizeLabel`, `parsedWeightGrams`, `userWeightGrams`, `parseRaw`, `parseConfidence`, `order`), updates `Recipe.updatedAt`, emits `publishCommittedChange("recipe", "update", id)`, and returns `SerializedRecipe`. Does NOT modify `Meal`, `rating`, `lastMadeAt`, `cookNotes`, `favourite`, `instructions`, `tags`, or `RecipeLink`.
  2. In `src/main/server/routes/recipes.ts`:
     - Add `POST /recipes/:id/reimport/preview` (passes `c.req.raw.signal`, returns `200 { data }` or `404`/`400`).
     - Add `POST /recipes/:id/reimport/apply` (validates `ReimportApplyInputSchema`, returns `200 { data }` or `404`/`400`).
  3. Create `src/main/server/services/recipe-service.reimport.test.ts`:
     - Test `planRecipeReimport` (exact match, plural/singular match, duplicate-name 1-to-1 matching, dropped unmatched weight reporting).
     - Test `previewReimportFromUrl` (rejects recipe without `sourceUrl`, returns preview without mutating DB).
     - Test `applyReimport` (replaces ingredients in place while verifying `Meal` links, `rating`, `lastMadeAt`, `cookNotes`, `favourite`, `tags`, and carried-over `userWeightGrams` are preserved).
- **Acceptance criteria:**
  - `POST /api/recipes/:id/reimport/preview` returns proposed ingredients + `preservedWeights` + `droppedWeights` without mutating the DB, and rejects recipes without a valid `http(s)` `sourceUrl`.
  - `POST /api/recipes/:id/reimport/apply` replaces ingredients in place while keeping meal-plan links, ratings, `lastMadeAt`, `cookNotes`, and carried-over `userWeightGrams`.
  - All P4b tests pass.
- **Checks:**
  - `npx vitest run src/main/server/services/recipe-service.reimport.test.ts`

---

#### P5 — UI: Settings default unit, `UnitToggle`, `AddRecipeModal` unit & weight editing, and recipe export
- **Goal:** Switch Settings and `UnitToggle` to **Original** / **Grams**, fix `AddRecipeModal` so it preserves package and unitless (`null`) ingredients and lets users edit per-line gram weights, and update recipe print/export to use the 4-tier Grams converter and `packageSizeLabel`.
- **depends_on:** P1
- **ui:** yes
- **parallel_safe:** yes *(disjoint files from P2, P3, P4a, P4b)*
- **effort:** medium
- **size:** L
- **Files owned (9):**
  - `src/renderer/components/settings/settings-types.ts`
  - `src/renderer/components/recipes/UnitToggle.tsx`
  - `src/renderer/components/recipes/AddRecipeModal.tsx`
  - `src/shared/recipe-export.ts`
  - `src/renderer/components/recipes/RecipeDetailExportModal.tsx`
  - `src/renderer/components/recipes/RecipeIconControls.test.tsx` *(ripple test)*
  - `src/renderer/components/recipes/AddRecipeModal.test.tsx` *(ripple test)*
  - `src/renderer/components/recipes/RecipeDetailExportModal.test.tsx` *(ripple test)*
  - `src/shared/recipe-export.test.ts` *(ripple test)*
- **docs:** none
- **Screens affected:** Settings → Appearance (`AppearanceSettings.tsx` consumes `recipeUnitOptions`), Recipe Detail (`ServingsScaler` → `UnitToggle`, `AddRecipeModal`, `RecipeDetailExportModal`), Recipes index (`AddRecipeModal` for Add / Import review / Edit).
- **Steps:**
  1. In `src/renderer/components/settings/settings-types.ts`:
     - Update `recipeUnitOptions` to `[{ label: "Original", value: "original" }, { label: "Grams", value: "grams" }]`.
  2. In `src/renderer/components/recipes/UnitToggle.tsx`:
     - Replace `(["cup", "grams"] as const)` with `(["original", "grams"] as const)` and labels `"Original"` / `"Grams"`.
     - Add `role="group" aria-label="Unit view"` on the container and `aria-pressed={value === mode}` on each button, keeping `min-h-10` and `focus-visible` ring tokens.
  3. In `src/renderer/components/recipes/AddRecipeModal.tsx`:
     - Extend `IngredientDraft` with `unit: RecipeIngredientUnit | ""`, `weightGrams: string`, `weightEdited: boolean`, `parsedWeightGrams: number | null`, `initialUserWeightGrams: number | null`, `packageSizeLabel: string | null`, `parseRaw: string | null`, `parseConfidence: "high" | "low" | null`.
     - Fix `createEmptyIngredient()` to default `unit: ""` (unitless, NOT `"g"`).
     - Fix `toIngredientGroups()` line 154: preserve `null` as `""` and preserve any canonical/package unit (`isRecipeIngredientUnit(normalized) ? normalized : ""`), NEVER coercing unknown or `null` units to `"g"`. Populate `weightGrams` with `userWeightGrams ?? parsedWeightGrams` (rounded cleanly via `String(Math.round(val * 10) / 10)`), keeping `weightEdited: false` until the user edits the field.
     - Update the unit `<select>` to include `<option value="">No unit</option>` plus grouped options (Weight, Volume, Count, Package: `bag`, `package`, `can`, `stick`, `jar`, `box`, `bottle`, etc.) with `aria-label="Unit"`.
     - Add an optional `Weight (g)` numeric `Input` (`placeholder="Weight (g)"`, `aria-label="Weight in grams"`, `type="number"`, `min="0.1"`, `step="any"`, `inputMode="decimal"`) next to `Notes (optional)` in the row's second line (`grid gap-2 md:col-span-4 md:grid-cols-[1fr_150px]`).
     - On submit in `handleSave()`: emit `unit: ingredient.unit || null`, preserve `packageSizeLabel`, `parsedWeightGrams`, `parseRaw`, `parseConfidence`, and set `userWeightGrams`: if `weightEdited` is true, parse positive finite number or `null` when blank (showing an inline/toast validation error if non-empty and `<= 0` or `NaN`); if `weightEdited` is false, keep `initialUserWeightGrams`.
  4. In `src/shared/recipe-export.ts` and `src/renderer/components/recipes/RecipeDetailExportModal.tsx`:
     - Update `RecipeExportQuantity` to include optional `packageSizeLabel?: string | null` and `source?: string`, and pass the ingredient's `userWeightGrams`, `parsedWeightGrams`, `packageSizeLabel`, and `scale` into `convertQuantity` (keeping backward compatibility for tests that pass a 4-arg mock `convertQuantity`).
     - Update `ingredientText` so Original exports include `(${packageSizeLabel})` when present (e.g., `1 bag (10 oz) miniature marshmallows`), Grams exports format `g`/`kg` without fractions, and density estimates include `(estimate)` (e.g., `~57 g butter (estimate)`).
     - Update `RecipeDetailExportModal.tsx` to pass `{ userWeightGrams, parsedWeightGrams, packageSizeLabel, scale }` to `convertIngredient` and use decimal formatting for `g`/`kg` units while keeping `formatFraction` for non-gram units.
  5. Update ripple tests:
     - `src/renderer/components/recipes/RecipeIconControls.test.tsx`: update `unitMode="original"` and button query `"Original"` (`aria-pressed`), verifying hit area (`min-h-10`) and keyboard focusability.
     - `src/renderer/components/recipes/AddRecipeModal.test.tsx`: add tests verifying (a) an imported ingredient with `unit: "bag"`, `packageSizeLabel: "10 oz"`, `parsedWeightGrams: 283.5` and a unitless ingredient (`2 eggs`, `unit: null`) are NOT coerced to `"g"`, (b) editing `Weight (g)` saves `userWeightGrams`, and (c) leaving `Weight (g)` untouched preserves `parsedWeightGrams` without creating a bogus `userWeightGrams`.
     - `src/renderer/components/recipes/RecipeDetailExportModal.test.tsx` & `src/shared/recipe-export.test.ts`: port `unitMode="cup"` to `unitMode="original"`, add Grams export test proving user/parsed weights and density estimates format without vulgar fractions.
- **Acceptance criteria:**
  - `UnitToggle` renders `"Original"` and `"Grams"` inside `role="group" aria-label="Unit view"` with `aria-pressed` states and `min-h-10` hit areas; switching between them does not shift `ServingsScaler` height or width.
  - Opening Butterscotch Confetti Squares or `"2 eggs"` in `AddRecipeModal` preserves `"package"`, `"bag"`, and `""` (`null`) units — never silently substituting `"g"` — and persists per-row `Weight (g)` edits cleanly.
  - Tab reaches every control in `UnitToggle`, `AddRecipeModal` ingredient rows, and `RecipeDetailExportModal` in DOM order with visible focus rings.
  - No hard-coded light-only colors on runtime UI controls (semantic tokens only) and no patterns from the UI spec's **Avoid** line appear.
- **Checks:**
  - `npx vitest run src/renderer/components/recipes/RecipeIconControls.test.tsx src/renderer/components/recipes/AddRecipeModal.test.tsx src/renderer/components/recipes/RecipeDetailExportModal.test.tsx src/shared/recipe-export.test.ts`

---

#### P6 — UI: `RecipeDetail` Grams view, inline weight editing, `RecipeReimportModal`, API client, and changelog
- **Goal:** Wire the new API client methods, render Original and 4-tier Grams views (with `Estimate` badge and `"Add weight"` / edit / clear inline controls) in `RecipeDetail` + `IngredientRow`, add the `"Re-import"` button and `RecipeReimportModal` confirmation preview dialog, and update `CHANGELOG.md`.
- **depends_on:** P4a, P4b, P5
- **ui:** yes
- **parallel_safe:** no
- **effort:** medium
- **size:** L
- **Files owned (9):**
  - `src/renderer/lib/api.ts`
  - `src/renderer/pages/recipes/detail.tsx`
  - `src/renderer/components/recipes/IngredientRow.tsx`
  - `src/renderer/components/recipes/RecipeDetail.tsx`
  - `src/renderer/components/recipes/RecipeReimportModal.tsx` *(create)*
  - `src/renderer/components/recipes/RecipeDetail.test.tsx` *(ripple test)*
  - `src/renderer/components/recipes/RecipeReimportModal.test.tsx` *(create)*
  - `src/renderer/pages/recipes/detail.test.tsx` *(ripple test)*
  - `CHANGELOG.md` *(doc)*
- **docs:** `CHANGELOG.md` (Unreleased → Added & Changed entries for Original/Grams views, per-line gram weights, package-weight ingestion, and single-recipe re-import)
- **Screens affected:** Recipe Detail (`/recipes/:recipeId`) in both Electron and browser modes.
- **Steps:**
  1. In `src/renderer/lib/api.ts`:
     - Add `updateRecipeIngredientWeight(recipeId: string, ingredientId: string, userWeightGrams: number | null): Promise<RecipePayload>` (`PATCH /api/recipes/${recipeId}/ingredients/${ingredientId}/weight`).
     - Add `previewRecipeReimport(recipeId: string, options?: { signal?: AbortSignal }): Promise<ReimportPreviewPayload>` (`POST /api/recipes/${recipeId}/reimport/preview`).
     - Add `applyRecipeReimport(recipeId: string, input: ReimportApplyInput): Promise<RecipePayload>` (`POST /api/recipes/${recipeId}/reimport/apply`).
  2. In `src/renderer/pages/recipes/detail.tsx`:
     - Replace `"cup" | "grams"` types with `UnitMode` from `@/lib/recipe-units`.
     - Change line 159: `const defaultUnitMode: UnitMode = preferences?.defaultUnitMode === "grams" ? "grams" : "original";`.
  3. In `src/renderer/components/recipes/IngredientRow.tsx`:
     - Extend props to support: `display`, `notes`, `isEstimate`, `needsWeightPrompt`, `canEditWeight` (true in Grams view), `hasUserWeight`, `currentGramsForDisplay`, `isScaled`, `baseServings`, `isEditing`, `isSaving`, `error`, `writesLocked`, `onStartEdit`, `onCancelEdit`, `onSaveWeight(grams: number)`, `onClearWeight()`.
     - Render main display with `tabular-nums`, optional `Estimate` chip (`rounded-chip border border-[var(--border)] bg-[var(--muted)] px-2 py-0.5 text-xs font-semibold text-[var(--muted-foreground)]`, visible text `"Estimate"` — not color-only), and optional `notes`.
     - In Grams view when not editing:
       - If `needsWeightPrompt`: render `"Add weight"` compact button (`min-h-[var(--touch-target-compact)]`, guarded by `aria-disabled={writesLocked || undefined}` + Radix `<Tooltip>` with `aria-describedby` when `writesLocked`).
       - Else (user weight, parsed weight, or density estimate): render icon-only `PencilSimple` button (`min-h-[var(--touch-target-compact)] min-w-[var(--touch-target-compact)]`, `aria-label` `"Set gram weight for <name>"` or `"Edit gram weight for <name>"`, Radix `<Tooltip>`).
     - When `isEditing`: render fixed-width inline numeric `Input` (`w-24 tabular-nums`, `inputMode="decimal"`, `aria-label="Weight in grams for <name>"`, `aria-invalid`, `aria-describedby` on error) + `"g"` suffix + `Check` (Save), `X` (Cancel), and (when `hasUserWeight`) `ArrowCounterClockwise` (Clear custom weight) icon buttons with Radix `<Tooltip>`s. Support `Enter` to save and `Escape` to cancel with focus returning to the row's trigger button. When `isScaled`, show concise helper text `"Saved for ${baseServings} servings."`. Render inline validation/network error in `role="alert"` preserving user input.
  4. Create `src/renderer/components/recipes/RecipeReimportModal.tsx`:
     - Built on `ModalShell` (`max-w-3xl`, `closeDisabled={isApplying && !writesLocked}`).
     - On `open`, fetches `previewRecipeReimport(recipe.id, { signal })` with an `AbortController` (aborted on close/unmount).
     - Renders stable loading state (`min-h-48`, `role="status"` `"Fetching latest ingredients..."`), error state (`role="alert"` + `"Try Again"` button), empty state (`proposedIngredients.length === 0`, warning + disabled `"Replace Ingredients"`), and preview state:
       - Two-column comparison (`grid gap-4 md:grid-cols-2`): **Current ingredients** vs **Re-imported ingredients** (formatted in Original view with `packageSizeLabel` and parsed/carried gram weight hints).
       - Explicit summary callout (full 1px border + tinted surface, no side-tab border) for `preservedWeights` (`"Kept custom weights"`) and `droppedWeights` (`"Custom weights that will be removed"`) when non-empty, plus any parser `warnings`.
       - Explicit reassurance copy: `"Meal plans, ratings, last-made history, and cook notes will stay unchanged."`.
     - Footer: `"Cancel"` (`variant="outline"`) and `"Replace Ingredients"` (`variant="accent"`, disabled while loading, applying, empty, errored, or `writesLocked`).
  5. In `src/renderer/components/recipes/RecipeDetail.tsx`:
     - Replace `"cup" | "grams"` with `UnitMode`. Sync `unitMode` initial state with `defaultUnitMode`.
     - Update print summary line 439: `Units: {unitMode === "grams" ? "Grams" : "Original"}`.
     - Update `ingredientDisplays` `useMemo`:
       - Pass `{ userWeightGrams: ingredient.userWeightGrams, parsedWeightGrams: ingredient.parsedWeightGrams, packageSizeLabel: ingredient.packageSizeLabel, scale }` to `convertIngredient`.
       - Format quantity: for `converted.unit === "g" || converted.unit === "kg"`, use plain decimal formatting (never `formatFraction`); for all other units, use `formatFraction`.
       - Include `(${converted.packageSizeLabel})` right after `converted.unit` when present (e.g. `1 bag (10 oz) miniature marshmallows`).
       - Keep `~` prefix only when `converted.approximate === true` (`source === "density-estimate"`).
     - Manage single active inline-edit state (`editingIngredientId`, `savingWeightId`, `weightError`), calling `updateRecipeIngredientWeight(recipe.id, ingredientId, nextBaseGrams)` (dividing entered grams by `scale` when `scale !== 1`), updating React Query cache (`recipeKeys.detail(recipe.id)` and `recipeKeys.all`), and keeping input on error.
     - Add `"Re-import"` button (`Button variant="outline" size="sm" className="min-h-10"` with leading `ArrowClockwise` icon) in the hero action bar when `recipe.sourceUrl` is a valid `http:`/`https:` URL (using `aria-disabled="true"` + Radix `<Tooltip>` via `aria-describedby` when `writesLocked`). Clicking opens `RecipeReimportModal`; confirming updates React Query caches (`recipeKeys.detail`, `recipeKeys.all`), shows a success toast, and closes the modal.
  6. Update ripple tests and create new tests:
     - `src/renderer/components/recipes/RecipeDetail.test.tsx`: update `defaultUnitMode="original"`, add tests for:
       - Butterscotch Confetti Squares in Original view (`½ cup peanut butter`, `¼ cup butter`, `1 package (10 oz) butterscotch chips`, `1 bag (10 oz) miniature marshmallows`) and Grams view (`~135 g peanut butter` + `Estimate`, `~57 g butter` + `Estimate`, `283 g butterscotch chips`, `283 g miniature marshmallows`).
       - Pure count (`2 eggs`) staying `2 eggs` in Grams view with `"Add weight"` prompt, entering a weight via keyboard (`Enter`), scaling with servings (`ServingsScaler`), clearing custom weight, and showing inline error while keeping input on failure.
       - Offline `writesLocked` keeping controls focusable with `aria-disabled="true"` and blocking mutations.
       - `"Re-import"` button visibility (shown only with `http`/`https` `sourceUrl`).
     - `src/renderer/components/recipes/RecipeReimportModal.test.tsx`: test loading → preview comparison, carried-over and dropped weight lists, error + retry, empty-ingredients guard, Escape close & abort, and `"Replace Ingredients"` calling `applyRecipeReimport`.
     - `src/renderer/pages/recipes/detail.test.tsx`: add test verifying legacy `defaultUnitMode: "cup"` or missing preference resolves to `"original"` and `"grams"` resolves to `"grams"`.
  7. Update `CHANGELOG.md` under `## [Unreleased]` (`### Added` and `### Changed`).
- **Acceptance criteria:**
  - Butterscotch Confetti Squares displays exact Original quantities/package sizes by default and exact Grams (`~135 g` Estimate, `~57 g` Estimate, `283 g`, `283 g`) with zero nonsense conversions (`ml` for chips, `1 g` for bags, or vulgar fractions on grams).
  - Entering a per-line gram weight via `"Add weight"` or pencil edit persists via HTTP (works identically in Electron and browser), updates Grams view immediately, scales with servings, and stays local to that recipe.
  - Clicking `"Re-import"` previews incoming ingredients plus kept/dropped user weights before applying; confirming replaces ingredients in place and keeps meal plans, ratings, last-made, and cook notes.
  - Layout stability: switching `Original ↔ Grams`, scaling from 1 to 10+ servings (`tabular-nums`), typing 1–4 digits in the fixed-width weight input, and loading → preview in `RecipeReimportModal` keep sibling controls and modal chrome anchored without horizontal overflow at `360px` or `1440px`.
  - Keyboard & accessibility: Tab reaches every control in order with visible focus; `Enter`/`Escape` work in the inline weight editor with focus return; `RecipeReimportModal` traps and returns focus; `writesLocked` uses `aria-disabled="true"` + tooltip (`aria-describedby`); `Estimate` uses text + `~` (not color alone); semantic tokens only; no patterns from the UI spec's **Avoid** line appear.
- **Checks:**
  - `npx vitest run src/renderer/components/recipes/RecipeDetail.test.tsx src/renderer/components/recipes/RecipeReimportModal.test.tsx src/renderer/pages/recipes/detail.test.tsx`

---

### Acceptance criteria (overall)
1. **Original + Grams views (Cups removed):** Recipe Detail defaults to **Original** (unit as ingested) and toggles to **Grams**; Settings default unit mode offers **Original** and **Grams** and migrates legacy `"cup"` to `"original"`.
2. **Butterscotch Confetti Squares end-to-end:** Ingested or re-imported from the real JSON-LD lines (`"1/2 cup peanut butter (smooth)"`, `"1/4 cup butter"`, `"1 package (10 oz) butterscotch chips"`, `"1 bag (10 oz size) miniature marshmallows (colored variety)"`), Original view shows `½ cup peanut butter` (`(smooth)`), `¼ cup butter`, `1 package (10 oz) butterscotch chips` (or `1 bag (10 oz)` when the source says `bag`), and `1 bag (10 oz) miniature marshmallows` (`(colored variety)`); Grams view shows `~135 g peanut butter` (`Estimate`), `~57 g butter` (`Estimate`), `283 g butterscotch chips`, and `283 g miniature marshmallows`.
3. **No nonsense conversions:** Substring density matches (`"butterscotch"` → `"butter"`) are eliminated; `AddRecipeModal` never coerces `null` or package units to `"g"`; grams never render as fractions.
4. **Per-line gram weights:** Users can add, edit, or clear a gram weight per ingredient line (inline in Grams view or in `AddRecipeModal`); weights persist on that recipe line only, override parsed/estimate values in Grams view, and scale linearly with servings. Pure counts (`"2 eggs"`) stay counts with an `"Add weight"` prompt.
5. **Single-recipe re-import:** Recipes with an `http(s)` `sourceUrl` offer `"Re-import"`, show a preview confirmation (including kept and dropped user weights) before writing, and replace only ingredient lines in place while preserving meal plans, ratings, `lastMadeAt`, `cookNotes`, and matched user weights.
6. **Fences hold:** Pantry deductions/forecasts/daily usage and shopping rollups remain unchanged for existing recipes and safely preserve package units without mis-adding `"1 bag"` to `"2 cup"`. `.lrb` archives export/import new fields and accept pre-existing archives cleanly.

---

### Checks (overall)
Run once after P6 completes (all commands from repo root):
1. `npm run test` — full Vitest suite passes with zero failures.
2. `npm run typecheck` — both `tsconfig.web.json` and `tsconfig.node.json` pass with zero errors.
3. `npm run lint` — ESLint passes with zero errors.
4. `npm run docs:check:ipc` — passes (no IPC channels changed; confirms zero drift).
5. `npm run build` — builds browser bundle (`build:web`), Electron bundles (`electron-vite build`), and runs `check:data-management:build` and `check:whats-new:build`.
6. Optional README screenshot check: run `npm run capture:readme-screenshots` if any README screenshot includes the Recipe Detail page or Settings Appearance section.

*Verification note:* All parser and conversion rules were verified directly against the repository's `parse-ingredient` package via Node and against the saved diagnostic report for `artandthekitchen.com/butterscotch-confetti-squares/` in gitignored `tmp/recipe-ingestion-reports/`. Live network fetching of `artandthekitchen.com` is not exercised in automated Vitest runs and is covered in Manual checks below.

---

### Manual checks (owner)
1. **Desktop Electron (light & dark themes, 1440×900 and minimum window width):**
   - Launch `npm run dev`. Open Settings → Appearance and verify Default unit mode shows **Original** (migrated from legacy Cup) and **Grams**.
   - Open an existing saved Butterscotch Confetti Squares recipe (or import `https://www.artandthekitchen.com/butterscotch-confetti-squares/`), add a custom gram weight to one ingredient (e.g. `140 g` on peanut butter), link it to a meal plan day, and set a rating + cook note.
   - Click **Re-import**, verify the preview lists the refreshed ingredients (`package (10 oz)`, `bag (10 oz)`) and shows the custom weight under kept weights, then click **Replace Ingredients**.
   - Confirm Original view shows `½ cup peanut butter`, `¼ cup butter`, `1 package (10 oz) butterscotch chips`, `1 bag (10 oz) miniature marshmallows`; switch to **Grams** and confirm `140 g` (custom), `~57 g` (`Estimate`), `283 g`, `283 g`. Scale servings to 2× and confirm all weights double. Clear the custom weight and confirm `~135 g` (`Estimate`) returns. Confirm the meal plan link, rating, last-made date, and cook note are untouched.
   - Toggle dark theme and inspect `UnitToggle`, `Estimate` pill, inline weight editor, and `RecipeReimportModal` contrast and focus rings.
2. **Browser LAN client (mobile ~360px & desktop viewport, online and offline):**
   - Connect a browser client (`npm run dev:web` or LAN static web URL), verify Original/Grams toggle, inline weight editing, and Re-import work identically over HTTP with no horizontal overflow at 360px.
   - Disconnect the server to enter `writesLocked` offline mode and verify `"Add weight"`, weight edit icon, and `"Re-import"` remain focusable with `aria-disabled="true"` and explanatory tooltips while blocking writes.
3. **`.lrb` archive round-trip:**
   - Export an `all` `.lrb` archive in Settings → Data Management, inspect or re-import it, and confirm per-line weights and package sizes round-trip intact.

---

### Risks and open questions
- **Prisma schema change on packaged/existing databases (mitigated):** Because `RecipeIngredient` is relational (not JSON), adding `packageSizeLabel`, `parsedWeightGrams`, and `userWeightGrams` requires both `prisma/schema.prisma` and runtime `ALTER TABLE` reconciliation in `src/main/server/lib/schema.ts`. P2 covers both layers and tests legacy DB/archive compatibility.
- **Exact wording on `artandthekitchen.com` ("package" vs "bag"):** The saved diagnostic report (`tmp/recipe-ingestion-reports/www-artandthekitchen-com-butterscotch-confetti-squares.json`) shows `artandthekitchen.com` actually publishes `"1 package (10 oz) butterscotch chips"` and `"1 bag (10 oz size) miniature marshmallows (colored variety)"` (whereas the brief's approximate memory wrote `"1 (10 oz) bag"` for both). The normalizer handles **both** wordings (`1 package (10 oz) ...`, `1 bag (10 oz size) ...`, and `1 (10 oz) bag ...`), keeping whichever package unit the source wrote.
- **External site reachability for live re-import:** Re-import relies on `npx defuddle` + HTTP fetch to `sourceUrl`. Sites that block scrapers, change markup, or go offline will surface an inline error in `RecipeReimportModal` (or empty-ingredient guard) without touching the saved recipe.
- **Unused `RecipeForm.tsx`:** `src/renderer/components/recipes/RecipeForm.tsx` has zero imports anywhere in `src/`; per-row weight editing is built into the active `AddRecipeModal.tsx` and inline in `RecipeDetail.tsx` rather than reviving `RecipeForm.tsx`.
- **Open questions:** none (all design decisions resolved and recorded above; the `"Re-import"` visible-label button choice is labeled as a proposal in the UI spec).

---

### Out of scope / do not touch
- Cups view and Metric/US unit-system views (removed/excluded).
- Cross-recipe shared density table or `"remember this weight for this ingredient"` feature (parked).
- Automatic backfill of existing saved recipes from their existing `notes` text.
- Pantry and shopping list calculations using per-line gram weights (parked; only fenced against regressions with newly kept package units).
- `docs/DESIGN.md` (event-canvas design guide — unrelated).
- `src/renderer/components/recipes/RecipeForm.tsx` (unused component with no callers).
- Native Electron IPC channels (`src/shared/ipc.ts`, `src/preload/index.ts`, `src/main/ipc/index.ts`) — recipe operations stay purely on the Hono HTTP API so Electron and browser modes share one path.

## Run log
### 1. Planned (2026-12-07)
- Planner: gemini-4-neon/high (Orca worker, Antigravity); 1 revision (P4 split, doc coverage)
- plan_time: 15m41s (draft 12m22s, revision 2m17s, UI scout 1m02s)
- plan_usage: +16% Gemini five-hour, +4% weekly (approximate)
- Scouts: 1 UI scout (Claude haiku, coordinator); 4 research scouts (flash, planner)

### 2. Implementer started (2026-12-07)
Harness codex, requested gpt-6.1-terra / medium, orchestrating gpt-6-luna. Run run_1e3e6861dee8, dispatch ctx_c11cfc86c07c, current worktree, kept open. Usage before start: session 16%, weekly 12%.

### 3. Implementer report (2026-12-07)
- STATUS: done
- PHASES: P1, P2, P3, P4a, P4b, P5, P6 completed by luna_phase_1 .. luna_phase_6 (gpt-6-luna medium requested; runtime model/effort of subagents unverified)
- FILES CHANGED: 51 modified + 4 new (shared units/schemas, Prisma + runtime schema, normalizer, recipe service/routes, archive service, recipe UI incl. RecipeReimportModal, docs, changelog, tests)
- CHECKS RUN: full suite --maxWorkers=2 pass (212 files, 1759 tests); typecheck, lint, docs:check:ipc, build, git diff --check pass; db:push + db:generate on file:./data/local-recipe-book.dev.db
- DEVIATIONS: P4b widened shared preview/apply schema and barrels (preserved/dropped weight lists, warnings, carried flag); ripple test fixture updates (RecipeDetailExportModal, EditModal, RecipeCard, meal-plan.slot-drop); meal-to-recipe.ts initializes new nullable fields
- OPEN ISSUES: manual checks pending (Electron light/dark and widths, live re-import + weight scaling/persistence, browser LAN mobile/desktop and offline locked controls, archive round-trip); 360px/1440px layout not inspected
- MODELS: orchestrator gpt-6.1-terra/medium (launch confirmed by Orca)
- cost: stage=implement harness=codex model=gpt-6.1-terra/medium time=2h16m usage=session n/a (window reset), +7% weekly

### 4. Review round 1 (2026-12-07)
Reviewer antigravity gemini-4-neon/high, dispatch ctx_8afd601e23a8. Verdict: fixes-needed. Checks: vitest (1759), typecheck, lint, docs:check:ipc pass. Unverified: db:push/generate, build, all visual and live checks.
- F1 minor (reviewer: major) recipe-service.ts:2200 non-HTTP or malformed sourceUrl is rewritten to https:// (or throws a raw TypeError) before the protocol check; no local file access. Fix: parse and check protocol first; add test.
- F2 major recipe-service.ts:505-538 structured input with unit null loses a leading package/count word from the name; explicit null packageSizeLabel/parsedWeightGrams falls back to re-parsed values (coordinator confirmed in code).
- F3 major RecipeDetail.tsx:116 servings reset on any recipe object change, e.g. after saving a weight (coordinator confirmed in code).
- F4 major IngredientRow.tsx:83, RecipeDetail.tsx weight editor stays open after switching to Original or changing recipe.
- F5 minor RecipeReimportModal.tsx unrounded weights, stale apply error, double space.
- F6 minor recipe-service.ts:2248-2299 re-import apply drops quantity numerator/denominator.
- F7 minor ingredient-normalizer.ts zero denominator and out-of-range parsed weights.
- F8 minor AddRecipeModal.tsx / IngredientRow.tsx plural unit aliases not normalized, tabular-nums, 100000 g upper bound.
- F9 minor IngredientRow.tsx duplicate DOM ids; UnitToggle.tsx focus ring.
- F10 minor RecipeDetail.tsx:216 writes [] into unpopulated recipes cache.
- F11 minor recipe-service.ts:2791 Telegram format omits package size.
- Dropped: none; F1 downgraded.
- cost: stage=review harness=antigravity model=gemini-4-neon/high time=12m usage=+1% session

### 5. Fixes sent (2026-12-07)
User chose: apply all (F1-F11). Fixes file: recipe-units-gram-weights-orc-fixes-1.md. Sent to the implementer as follow-up dispatch ctx_1aeb2f750ca8. Usage before: session 23%, weekly 20%.

### 6. Fixes result (2026-12-07)
- STATUS: done; F1-F11 all fixed (luna_fix_1, gpt-6-luna medium requested; runtime identity unverified)
- CHECKS RUN: full suite --maxWorkers=2 pass (212 files, 1770 tests); typecheck, lint, docs:check:ipc, build, capture:readme-screenshots, git diff --check pass
- DEVIATIONS: none. OPEN ISSUES: manual checks pending; updated controls not visually validated
- cost: stage=fixes harness=codex model=gpt-6.1-terra/medium (follow-up in the same terminal; Orca reports no effective model) time=27m usage=+16% session, +3% weekly

### 7. Completed (2026-12-07)
- Built: Original/Grams unit views, package unit and weight ingestion, per-line gram weights, single-recipe re-import with preview, archive and preference compatibility.
- Files: 51 modified, 4 new, uncommitted. Checks (final, as reported by the implementer): 212 files / 1770 tests, typecheck, lint, docs:check:ipc, build, capture:readme-screenshots pass.
- Review: 1 round, F1-F11, all applied and reported fixed; no re-review of the fixes.
- Open: manual checks (Electron light/dark and widths, live re-import with weight scaling/persistence, browser LAN online/offline mobile/desktop, archive round-trip); no visual validation.
- Models: gpt-6.1-terra/medium orchestrator; gpt-6-luna subagents (runtime identity unverified); gemini-4-neon/high reviewer.
- Cost summary (size XL):
  - plan: gemini-4-neon/high, 15m41s, +16% session, +4% weekly (Gemini)
  - implement: codex gpt-6.1-terra/medium, 2h16m, session n/a, +7% weekly
  - review: antigravity gemini-4-neon/high, 12m, +1% session
  - fixes: codex gpt-6.1-terra/medium, 27m, +16% session, +3% weekly
  - total time: about 3h11m

### 8. Manual checks completed (2026-12-07)
The owner reported the manual checks completed. This closes the "manual checks pending" items in entries 3, 6 and 7. No code changes came out of them. The review fixes were not re-reviewed.

<!-- run-log-end -->
