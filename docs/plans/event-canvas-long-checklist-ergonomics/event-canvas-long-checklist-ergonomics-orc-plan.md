---
name: Event Canvas Long Checklist Ergonomics
type: orc-plan
status: COMPLETED
source_brainstorm: none
planner: gemini-4-neon/high
implementer: codex gpt-6.1-terra
dispatch: ctx_d713e1ff8704
created: 2026-11-24
phases: 5/5
size: M
files: 15
plan_time: 9m33s
plan_usage: "+16% session, +4% weekly (approx)"
impl_time: 37m46s
impl_usage: "+1% weekly (session reset mid-run)"
models: [codex/gpt-6.1-terra, codex/gpt-6-luna, claude/sonnet]
---

# Plan: Event Canvas Long Checklist Ergonomics

## Plan (approved)

# Implementation Plan: Event Canvas Long Checklist Ergonomics

## Summary
Add per-card and toolbar-wide checklist collapse (persisted locally per event in `localStorage`, starting expanded and working offline and on phone Map view), roll up hidden step-level outgoing arrows and port status to each collapsed dish's header right-port, and clamp canvas step text to 2 lines with zoom-safe overflow detection and an inline `More` / `Less` toggle—while keeping `DishSheet` and `EventNowList` unclamped and uncollapsed. Because no `docs/DESIGN.md` exists yet, Phase 1 creates it first before UI implementation phases begin.

---

## Overview

| id | goal | file count | step count | parallel_safe | effort hint | size |
| --- | --- | ---: | ---: | --- | --- | --- |
| P1 | Create `docs/DESIGN.md` codifying existing tokens/components and UI proposals | 1 | 4 | yes | low | S |
| P2 | Add per-event local collapse persistence hook/helpers and collapse/expand icons | 4 | 5 | yes | low | M |
| P3 | Add opt-in 2-line step clamping with zoom-safe `More` / `Less` toggle in `DishChecklist` | 3 | 6 | no | medium | M |
| P4 | Add per-card collapse to `DishNode`, step arrow/port roll-up in `EventArrows` & `EventCanvas`, and update ripple test | 5 | 7 | no | medium | M |
| P5 | Wire persisted collapse state and `Collapse all` / `Expand all` toolbar controls in `MealEventPlanOverlay` + `CHANGELOG.md` | 3 | 6 | no | medium | M |

Size M · 5 phases · 15 files · 2 parallel_safe · longest chain P1 → P3 → P4 → P5 · risk low (pure client-side renderer UI/layout changes with zero backend/schema changes; main subtleties—`280px` header width, dish right-port hit-zone overlap, `More` button selector collision, and CSS zoom measurement—are resolved in the design below)

---

## Design decisions

- **Per-card collapse control placed first in `.nodeHeaderControls` (Row 2) instead of Row 1 trailing edge**: `.port` on `data-dish-header-anchor` (Row 1) is `32×32px` centered on the right border (`z-index: 1`), extending `16px` into the card's right edge; placing an interactive button at Row 1's right edge would collide with the dish port's pointer hit-zone. Placing the collapse button as the first control in Row 2 (`.nodeHeaderControls`) keeps it `~100px` clear of the right port, groups all 4 card-level icon actions together, and fits cleanly in `249px` inner width once `.nodeHeaderControls` gap tightens to `0.125rem` (`2px`), `.nodeProgress` gap to `0.3rem`, and `.nodeProgressTrack` allows flexing down (`flex: 0 1 2.25rem; min-width: 1.5rem`).
- **Local per-event collapse persistence via `window.localStorage` (`meal-event-plan.collapsed-dishes.${eventId}`)**: Matches `src/renderer/components/settings/CollapsibleSection.tsx` (try/catch guarded), stores only collapsed dish IDs as a JSON string array (removing the key when empty), defaults unseen events and newly added dishes to expanded, and never invokes API mutations or `trackEdit` (no `Saving...`).
- **0-step dishes never collapse**: `canCollapse = items.length > 0 && Boolean(onToggleCollapse)`; 0-step dishes omit the collapse toggle and always render their single "Mark done" row. Even if a previously collapsed dish loses all its steps, `isCollapsed = canCollapse && collapsed` evaluates to `false`.
- **Zoom-safe overflow detection using `scrollHeight > clientHeight + 1`**: `scrollHeight` and `clientHeight` are layout-space CSS pixel integers invariant to ancestor `transform: translate(...) scale(...)` on `.world`, avoiding `getBoundingClientRect()` subpixel scaling artifacts; the `+ 1` tolerance prevents false positives from fractional `line-height: 1.35` rounding while reliably detecting a 3rd line (`~19px` taller).
- **Inline `More` / `Less` button rendered as a sibling of `<label>` (never nested inside `<label>`)**: Prevents invalid interactive nesting and ensures clicking/activating `More` / `Less` never toggles the checkbox, while clicking step text continues toggling the checkbox.
- **Step toggle accessible name disambiguation (`More — ${item.text}` / `Less — ${item.text}`)**: Satisfies WCAG 2.5.3 Label in Name (visible label `"More"` / `"Less"` leads the accessible name), differentiates step toggles for screen readers, and prevents Testing Library collisions with the card's `aria-label="More"` overflow menu button queried in 12 existing tests in `DishChecklist.test.tsx`.
- **Opt-in `clampSteps?: boolean` (default `false`) on `DishChecklist`**: `DishNode` passes `clampSteps`; `DishSheet` omits it, preserving full unclamped checklists in `DishSheet` and `EventNowList`.
- **Synchronous height & port re-measurement via `useLayoutEffect` + `onLayoutChange`**: `EventCanvas` re-measures synchronously when `collapsedDishIds` changes and passes `measure` as `onLayoutChange` to `DishNode` → `DishChecklist` (invoked in `useLayoutEffect` on step expand/collapse), eliminating 1-frame arrow lag and making layout updates deterministic in JSDOM.
- **Step arrow and header-port status roll-up when collapsed**: `EventArrows.tsx` falls back `itemRowOffsets?.get(arrow.sourceItemId) ?? dishHeaderOffsets?.get(arrow.sourceDishId)` (affecting both SVG paths and `getArrowMidpoint` delete button placement), and `EventCanvas.tsx` rolls hidden step arrows' `pending`/`satisfied` status into `portArrowStatus` for `arrow.sourceDishId` while omitting hidden step ports.
- **Toolbar `Collapse all` / `Expand all` available across desktop, compact tablet, phone Map view, and offline**: Mirrors `Show all details` / `Hide all details` on desktop (`>= 1024px`, `.tidyButton`) and compact (`601–1023px`, inside toolbar `More` menu, keeping `More` enabled offline when collapsible dishes exist while disabling write-only items inside), and renders as a `ToolbarIconButton` after `Fit to screen` on phone Map view (`<= 600px`). Hidden in List view.

### UI spec

- **Source:** none (see P1, which creates `docs/DESIGN.md`); Local-first Electron desktop app (`electron-vite`, Windows/Linux) + standalone browser/LAN web client (desktop, tablet, phone Safari/Chrome); CSS Modules (`src/renderer/components/meal-plan/event/event-plan.module.css`) + Tailwind CSS v3 + Radix UI primitives + semantic CSS custom properties in `src/renderer/globals.css`.
- **Tokens and theme:** Reuse existing semantic CSS custom properties in `src/renderer/globals.css` (both `:root` / `:root[data-theme="light"]` and `:root[data-theme="dark"]`) and local `--event-arrow-pending` in `event-plan.module.css`—zero hard-coded colors:
  - Light: `--background` (`#f5f0e8`), `--card` (`#fffdf8`), `--card-elevated` (`#fffdf8`), `--text` (`#2c2416`), `--text-muted` (`#7a6a58`), `--primary` (`#3b5e45`), `--primary-foreground` (`#fffdf8`), `--secondary` (`#d4e4d8`), `--muted` (`#ede6d6`), `--accent` (`#c5622a`), `--destructive` (`#b42318`), `--border` (`#ede6d6`), `--ring` (`#3b5e45`), `--shadow`, `--shadow-lg`, `--radius` (`10px`).
  - Dark: `--background` (`#0d1410`), `--card` (`#18241d`), `--card-elevated` (`#22352a`), `--text` (`#f3f8f3`), `--text-muted` (`#dee9df`), `--primary` (`#a5d8b3`), `--primary-foreground` (`#101613`), `--secondary` (`#21352c`), `--muted` (`#233329`), `--accent` (`#e29a68`), `--destructive` (`#ff7b72`), `--border` (`#607568`), `--ring` (`#b4e4c0`), `--shadow`, `--shadow-lg`.
- **Components:**
  - **Reuse:** `Button` (`src/renderer/components/ui/button.tsx`), `Tooltip` / `TooltipTrigger` / `TooltipContent` / `TooltipProvider` (`src/renderer/components/ui/tooltip.tsx`), `VisualIcon` (`src/renderer/components/ui/icon.tsx`), `PopoverMenu` / `MenuItem` (`src/renderer/components/meal-plan/event/DishChecklist.tsx`), `ToolbarIconButton` (`src/renderer/components/meal-plan/event/MealEventPlanOverlay.tsx`).
  - **Icons:** `@phosphor-icons/react` (`^2.1.10`, already installed; no new dependency) via `MEAL_EVENT_PLAN_ICON_REGISTRY` in `src/renderer/lib/icon-registry.ts`.
    - **Proposal (per-card collapse/expand icons):** Add `"collapse": CaretUp` and `"expand": CaretDown` to `MEAL_EVENT_PLAN_ICON_REGISTRY` (verified exported in `@phosphor-icons/react`). Why: matches `EventNowList.tsx`'s vertical fold/unfold convention and is unambiguous on a right-aligned icon row. Alternative: `CaretDown` (expanded) / `CaretRight` (collapsed), which can read as "navigate into" on a card action bar.
    - **Proposal (toolbar collapse-all/expand-all icons):** Add `"collapse-all": ArrowsInLineVertical` and `"expand-all": ArrowsOutLineVertical` (verified exported in `@phosphor-icons/react`). Why: visually distinguishes whole-board vertical collapsing from single-card carets and from `fit` (`ArrowsInSimple`). Alternative: `CaretDoubleUp` / `CaretDoubleDown`.
  - **Icon buttons vs text buttons:**
    - Per-card collapse toggle (`DishNode`): **icon-only button** (`32×32px` `.iconButton`, `variant="ghost"`, `size="icon"`) with `Tooltip` and `aria-label` (`"Collapse steps"` / `"Expand steps"`).
    - Desktop toolbar `Collapse all` / `Expand all` (`MealEventPlanOverlay`, `>= 1024px`): **icon + text button** (`.tidyButton`, matching sibling `Tidy layout` and `Show all details` buttons).
    - Compact toolbar (`601–1023px`): **icon + text `MenuItem`** inside the toolbar `More` menu.
    - Phone Map toolbar (`<= 600px`): **icon-only `ToolbarIconButton`** (`34×34px`) with `Tooltip` and `aria-label` (`"Collapse all"` / `"Expand all"`).
    - Inline step clamp toggle (`DishChecklist`): **subtle text button** (`"More"` / `"Less"`) aligned under the step text; text is clearer than an icon for reading expansion of an individual prose line.
- **Layout and sizes:**
  - Card width fixed at `280px` (`.nodeSlot`), padding `0.8rem 0.9rem` (`~249px` inner width), `16px` outer radius, `10px` control radius, `8px` row radius.
  - **Proposal (Row 2 `.nodeHeaderActions` compact spacing):** Keep `.iconButton` at `32×32px`; tighten `.nodeHeaderControls` gap from `0.25rem` to `0.125rem` (`4×32 + 3×2 = 134px`), `.nodeHeaderActions` gap from `0.45rem` to `0.35rem`, `.nodeProgress` gap from `0.4rem` to `0.3rem`, and `.nodeProgressTrack` from `flex: none; width: 2.5rem` to `flex: 0 1 2.25rem; min-width: 1.5rem`. Why: guarantees `Done` badge + two-digit counts (`12/12`) + 4 full `32×32px` buttons fit inside `249px` without wrapping or shrinking hit targets. Alternative: shrink card header buttons to `28×28px` (rejected—hurts pointer/touch target size).
  - **Proposal (collapsed card bottom spacing):** When collapsed with no details panel and no lock notice, `.nodeHeaderActionsFlush` removes `padding-bottom` and `border-bottom` so the collapsed card is symmetrical (`~88px` tall) with no dangling divider rule. Why: prevents an empty rule at the card bottom. Alternative: keep the divider always visible.
  - **Proposal (step row alignment and `More` / `Less` button geometry):** Switch `.row` and `.rowLabel` to `align-items: flex-start` (`.rowLabel` `padding: 0.35rem 0`, `.checkbox` `margin-top: 0.1rem`) so checkboxes, day chips, and `Step options` align to line 1 of multi-line steps; style `.rowExpandButton` at `0.75rem`, `font-weight: 700`, `color: var(--primary)`, transparent background, `border-radius: 6px`, `padding: 0.1rem 0.35rem`, `min-height: 24px` (`32px` on `@media (max-width: 600px)`), indented `margin-left: calc(1rem + 0.5rem - 0.35rem)` to align text left-edge with `.rowText`. Why: unobtrusive yet legible (`>= 4.5:1` contrast on `--card` in both light `#3b5e45` on `#fffdf8` [7.4:1] and dark `#a5d8b3` on `#18241d` [10.6:1]), easy to tap/click without mis-tapping the checkbox. Alternative: muted text `--text-muted` (lower visual affordance as an interactive button).
  - Breakpoints: desktop `>= 1024px`, compact tablet `601–1023px` (`COMPACT_TOOLBAR_QUERY = "(max-width: 1023px)"`), phone `<= 600px` (`PHONE_MEDIA_QUERY = "(max-width: 600px)"`); minimum supported viewport `320px` width.
- **States:**
  - **Per-card collapse toggle:** default (`ghost` iconButton), hover (`@media (hover: hover)` subtle muted fill), focus-visible (`2px solid var(--ring)`, `outline-offset: 1px`), expanded (`aria-expanded="true"`, `CaretUp`), collapsed (`aria-expanded="false"`, `CaretDown`); never disabled by `readOnly`/`writesDisabled`.
  - **Toolbar `Collapse all` / `Expand all`:** default, hover (`@media (hover: hover)`), focus-visible (`2px solid var(--ring)`, `outline-offset: 2px`), disabled (only when `!graph`, `notFound`, or zero live dishes have steps—never disabled offline).
  - **Inline step `More` / `Less`:** default (`color: var(--primary)`), hover (`@media (hover: hover)`: `background: var(--muted)` / `color-mix(in srgb, var(--primary) 12%, transparent)` and underline), focus-visible (`2px solid var(--ring)`, `outline-offset: 1px`), expanded (`aria-expanded="true"`, text `"Less"`), clamped (`aria-expanded="false"`, text `"More"`); never disabled by `readOnly`/`writesDisabled`; not rendered when text fits within 2 lines.
  - **Rolled-up dish header port:** displays `portConnectedPending` or `portConnectedSatisfied` (`pending` takes precedence over `satisfied` if multiple arrows roll up) when hidden step arrows originate from the collapsed dish.
  - **Storage failure (silent fallback):** if `localStorage` throws (quota/private mode), collapse toggles still work in-memory for the session with no error banner.
- **Interaction:**
  - Full keyboard path: `Tab` reaches toolbar `Collapse all` / `Expand all` → card `group` → `Move` handle → `Collapse steps` → `Show details` → `Connect` → `More` → step checkboxes → overflowing step `More` / `Less` buttons → `Step options` → `Add a step` input/button.
  - `Enter` / `Space` activates all collapse and `More` / `Less` buttons; clicking them calls `stopPropagation()` so they neither select the card nor open phone `DishSheet` nor start a canvas pan.
  - Tooltip opens on both pointer hover and keyboard focus (`@radix-ui/react-tooltip`).
  - No modal/confirmation needed (non-destructive local view toggle).
- **Accessibility:**
  - Target: WCAG 2.2 AA (`>= 4.5:1` text contrast, `>= 3:1` UI boundaries and focus indicators).
  - Semantic `<button type="button">` elements; `aria-expanded` on card collapse buttons and step `More` / `Less` buttons; `aria-controls={textId}` on `More` / `Less` buttons; `aria-label="More — <step text>"` / `"Less — <step text>"` satisfying WCAG 2.5.3 Label in Name.
  - Status/collapse never communicated by color or motion alone (icon direction + `aria-expanded` + accessible label change).
  - Honor `@media (prefers-reduced-motion: reduce)` (`transition-duration: 0.01ms` on `.rowExpandButton`) and `@media (forced-colors: active)` (`CanvasText` / `LinkText` border/color preservation).
  - Works under browser zoom and canvas zoom (`0.4x`–`2x`).
- **Content:**
  - Per-card tooltip & `aria-label`: `"Collapse steps"` / `"Expand steps"`.
  - Toolbar control: `"Collapse all"` / `"Expand all"`.
  - Per-step inline toggle: `"More"` / `"Less"` (accessible label `"More — ${item.text}"` / `"Less — ${item.text}"`).
- **Polish:**
  - Named-property transitions only (`background-color`, `color`, `border-color`; never `all`); hover styling gated behind `@media (hover: hover)`; instant synchronous DOM feedback on collapse/expand and `More` / `Less`; single icon library (`@phosphor-icons/react`).

---

## Phases

### P1
- **goal:** Create `docs/DESIGN.md` documenting Local Recipe Book's established visual design system and the UI proposals for event canvas checklist ergonomics so all subsequent UI phases conform to one guide.
- **depends_on:** none
- **ui:** yes
- **parallel_safe:** yes
- **effort hint:** low
- **docs:** `docs/DESIGN.md` (create)
- **files:**
  - Create `docs/DESIGN.md`
- **steps:**
  1. Inspect `src/renderer/globals.css`, `src/renderer/lib/icon-registry.ts`, `src/renderer/components/ui/tooltip.tsx`, `src/renderer/components/ui/button.tsx`, and `src/renderer/components/meal-plan/event/event-plan.module.css` to confirm exact token names and values.
  2. Write `docs/DESIGN.md` covering only relevant sections (no placeholders): Design Intent, Color Roles & Themes (Light & Dark token tables from `globals.css` plus local `--event-arrow-pending`), Typography (`system-ui` body, `--font-lora` display headings, `tabular-nums` counters), Spacing & Radii (`16px` / `12px` / `10px` / `8px` / `999px` / `50%`), Layout & Responsive Breakpoints (`>= 1024px`, `601–1023px`, `<= 600px`, `280px` dish cards), Components & States (shared UI primitives + event canvas controls, including the clearly labeled **Proposals** from the UI Spec for card header collapse placement/spacing, collapsed header divider removal, icons, and 2-line step clamping `More`/`Less`), Iconography (`@phosphor-icons/react` via `VisualIcon` and `icon-registry.ts`), Motion & Reduced Motion, Voice & Microcopy, and Accessibility (WCAG 2.2 AA, forced-colors, keyboard paths, WCAG 2.5.3).
  3. Cross-check every token name, file path, and breakpoint in `docs/DESIGN.md` against the codebase for zero drift.
  4. Verify no placeholder text or ungrounded values remain.
- **acceptance criteria:**
  - `docs/DESIGN.md` exists and accurately cites real tokens from `src/renderer/globals.css` (both light and dark themes), icon/tooltip components, and responsive breakpoints.
  - All new UI proposals for event-canvas collapse and step clamping are explicitly marked as proposals with rationale and alternatives.
  - Zero placeholders, zero invented tokens.
- **checks:**
  - `npm run lint` (ensure no markdown/repo lint failures)
  - UI check: visual check not run (documentation-only design guide phase; verified visually in P3–P5).

---

### P2
- **goal:** Implement local per-event collapse state persistence (`useEventCollapseState` + pure `localStorage` helpers) and register the four collapse/expand icons in `MEAL_EVENT_PLAN_ICON_REGISTRY`.
- **depends_on:** none
- **ui:** no
- **parallel_safe:** yes
- **effort hint:** low
- **docs:** none
- **files:**
  - Create `src/renderer/components/meal-plan/event/use-event-collapse.ts`
  - Create `src/renderer/components/meal-plan/event/use-event-collapse.test.ts`
  - Modify `src/renderer/lib/icon-registry.ts`
  - Modify `src/renderer/lib/icon-registry.test.ts`
- **steps:**
  1. In `src/renderer/lib/icon-registry.ts`, import `ArrowsInLineVertical`, `ArrowsOutLineVertical`, `CaretDown`, and `CaretUp` from `@phosphor-icons/react`, add `"collapse"`, `"expand"`, `"collapse-all"`, `"expand-all"` to `MEAL_EVENT_PLAN_ICON_KEYS`, and map them in `MEAL_EVENT_PLAN_ICON_REGISTRY`:
     - `collapse: CaretUp`
     - `expand: CaretDown`
     - `"collapse-all": ArrowsInLineVertical`
     - `"expand-all": ArrowsOutLineVertical`
  2. In `src/renderer/lib/icon-registry.test.ts`, add a `describe("meal-event-plan icon registry", ...)` block verifying `Object.keys(MEAL_EVENT_PLAN_ICON_REGISTRY).sort()` matches `[...MEAL_EVENT_PLAN_ICON_KEYS].sort()` and every entry resolves to an icon object.
  3. Create `src/renderer/components/meal-plan/event/use-event-collapse.ts` exporting:
     - `eventCollapseStorageKey(eventId: string): string` returning `` `meal-event-plan.collapsed-dishes.${eventId}` ``.
     - `readCollapsedDishIds(eventId: string): Set<string>` that reads `window.localStorage.getItem(key)` inside `try/catch`, parses JSON, validates `Array.isArray`, filters `typeof id === "string" && id.length > 0`, and returns a `Set<string>` (empty `Set` on missing/corrupt/throwing storage).
     - `writeCollapsedDishIds(eventId: string, dishIds: ReadonlySet<string>): void` inside `try/catch`: removes the key if `dishIds.size === 0`, otherwise writes `JSON.stringify([...dishIds])`.
     - `useEventCollapseState(eventId: string)` returning `{ collapsedDishIds: ReadonlySet<string>; toggleDish: (dishId: string) => void; setAllCollapsed: (dishIds: readonly string[], collapsed: boolean) => void }`:
       - Initializes state lazily from `readCollapsedDishIds(eventId)`.
       - Re-loads via `useEffect` (or ref-tracked `eventId` transition) when `eventId` changes so switching events never leaks one event's collapsed IDs into another.
       - Writes through `writeCollapsedDishIds(eventId, next)` whenever `toggleDish` or `setAllCollapsed` updates state (`setAllCollapsed(ids, true)` adds all `ids` to a new `Set`; `setAllCollapsed(ids, false)` deletes all `ids` from the `Set`—so calling it with all collapsible IDs collapses/expands every collapsible dish cleanly).
  4. Create `src/renderer/components/meal-plan/event/use-event-collapse.test.ts` (with `// @vitest-environment jsdom`) testing:
     - Defaults to empty set for unseen `eventId`.
     - Persists per-event collapsed IDs independently across two different `eventId`s and survives remount.
     - Removes the `localStorage` entry when the last collapsed dish is expanded.
     - Handles corrupt JSON, non-array JSON, non-string array entries, and throwing `localStorage.getItem`/`setItem` gracefully without throwing.
     - Re-loads correct state when `eventId` prop changes.
     - `setAllCollapsed(ids, true)` and `setAllCollapsed(ids, false)` update state and storage accurately.
  5. Run targeted tests and typecheck.
- **acceptance criteria:**
  - `MEAL_EVENT_PLAN_ICON_REGISTRY` exposes `collapse`, `expand`, `collapse-all`, `expand-all` with valid `@phosphor-icons/react` components and no new packages.
  - `useEventCollapseState` persists collapse sets per `eventId` in `localStorage`, defaults unseen events/dishes to expanded, isolates events from each other, and degrades cleanly to in-memory state if `localStorage` throws.
- **checks:**
  - `npx vitest run src/renderer/components/meal-plan/event/use-event-collapse.test.ts src/renderer/lib/icon-registry.test.ts`
  - `npm run typecheck`

---

### P3
- **goal:** Implement opt-in 2-line step clamping with zoom-safe overflow detection (`scrollHeight > clientHeight + 1`) and an inline `More` / `Less` toggle in `DishChecklist`, styled to match `docs/DESIGN.md`, leaving `DishSheet` and `EventNowList` unaffected.
- **depends_on:** P1
- **ui:** yes
- **parallel_safe:** no
- **effort hint:** medium
- **docs:** none
- **files:**
  - Modify `src/renderer/components/meal-plan/event/DishChecklist.tsx`
  - Modify `src/renderer/components/meal-plan/event/event-plan.module.css`
  - Modify `src/renderer/components/meal-plan/event/DishChecklist.test.tsx`
- **steps:**
  1. In `src/renderer/components/meal-plan/event/DishChecklist.tsx`, extend `DishChecklistProps` with two optional props:
     - `clampSteps?: boolean` (default `false`) — clamps step text to 2 lines with ellipsis and renders inline `More` / `Less` only for overflowing steps.
     - `onLayoutChange?: () => void` — called synchronously in `useLayoutEffect` after `expandedItemIds` changes (skipping initial mount) so the parent canvas re-measures heights and step row offsets without a 1-frame lag.
  2. Add ephemeral expansion and overflow state inside `DishChecklist`:
     - `expandedItemIds: ReadonlySet<string>` (initially empty; resets automatically when `DishChecklist` unmounts on card collapse or overlay close).
     - `overflowingItemIds: ReadonlySet<string>` (initially empty).
     - Track previous `item.text` per `item.id` in a ref: if an item's text changes (e.g. after editing or live sync) or an item is removed, prune that `item.id` from `expandedItemIds` so it re-measures accurately against the new text. Also prune `item.id` from `expandedItemIds` when `startEdit(item)` is called.
     - Keep `textRefs = useRef(new Map<string, HTMLSpanElement>())` and `listRef = useRef<HTMLUListElement | null>(null)` plus a ref mirroring `expandedItemIds`.
     - Implement `measureOverflow()` that checks each mounted `[itemId, el]` in `textRefs.current` when `clampSteps` is true and `!expandedIdsRef.current.has(itemId)`: mark overflowing iff `el.scrollHeight > el.clientHeight + 1`. Only call `setOverflowingItemIds` when the set contents differ.
     - Run `measureOverflow()` in `useLayoutEffect` on `[clampSteps, items, editingId, expandedItemIds, readOnly]`.
     - Attach a `ResizeObserver` on `listRef.current` (when `clampSteps` is true and `typeof ResizeObserver !== "undefined"`) and a `document.fonts?.ready` callback (guarded by an `active` flag on cleanup) calling `measureOverflow()`.
     - Run `useLayoutEffect` watching `expandedItemIds` (skipping initial render via a ref) to invoke `onLayoutChange?.()`.
  3. Update each step row's markup in `DishChecklist.tsx` (only for the `items.map(...)` list; leave the 0-step "Mark done" row unchanged):
     - Wrap `<label className={planStyles.rowLabel}>` and the conditional `<button>` inside `<div className={planStyles.rowContent}>` (so `<button>` is a sibling of `<label>`, NEVER a descendant).
     - Apply `clampSteps && !isExpanded ? planStyles.rowTextClamped : ""` to `<span className={planStyles.rowText} id={textId} ref={...}>`.
     - Render the toggle button iff `clampSteps && (isExpanded || overflowingItemIds.has(item.id))`:
       - `type="button"`
       - `className={planStyles.rowExpandButton}`
       - `aria-controls={textId}`
       - `aria-expanded={isExpanded}`
       - `aria-label={isExpanded ? \`Less — ${item.text}\` : \`More — ${item.text}\`}`
       - `onClick={(event) => { event.stopPropagation(); toggleExpanded(item.id); }}`
       - Visible text: `{isExpanded ? "Less" : "More"}`
       - Never disabled by `writesDisabled` or `readOnly`.
  4. In `src/renderer/components/meal-plan/event/event-plan.module.css`, add/update step-row styles using semantic tokens only:
     - Update `.row` to `align-items: flex-start` and `.rowLabel` to `align-items: flex-start; padding: 0.35rem 0` (keeping `.checkbox` aligned to line 1 with `margin-top: 0.1rem`; keep `.row .chip` aligned nicely with `margin-top: 0.35rem`).
     - Add `.rowContent` (`display: flex; flex: 1 1 auto; flex-direction: column; align-items: flex-start; min-width: 0;`).
     - Add `.rowTextClamped` (`display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden;`).
     - Add `.rowExpandButton`: `margin: 0.05rem 0 0.2rem calc(1rem + 0.5rem - 0.35rem); padding: 0.1rem 0.35rem; min-height: 1.5rem; border: 0; border-radius: 6px; background: transparent; color: var(--primary); font-family: inherit; font-size: 0.75rem; font-weight: 700; line-height: 1.3; cursor: pointer; transition: background-color 120ms ease-out, color 120ms ease-out;`.
     - Add `.rowExpandButton:focus-visible` (`outline: 2px solid var(--ring); outline-offset: 1px;`).
     - Under `@media (max-width: 600px)`: `.rowExpandButton { min-height: 2rem; margin-left: calc(1.25rem + 0.5rem - 0.35rem); }` (matching larger `1.25rem` mobile checkbox).
     - Under `@media (hover: hover)`: `.rowExpandButton:hover { background: var(--muted); text-decoration: underline; }` (with `@supports` `color-mix(in srgb, var(--primary) 12%, transparent)`).
     - Under `@media (prefers-reduced-motion: reduce)`: include `.rowExpandButton` in `transition-duration: 0.01ms`.
     - Under `@media (forced-colors: active)`: `.rowExpandButton { color: LinkText; }`.
  5. In `src/renderer/components/meal-plan/event/DishChecklist.test.tsx`, add unit tests covering:
     - When `clampSteps` is omitted/false (including inside `DishSheet`): no `.rowTextClamped` class and no `More` / `Less` button even when `scrollHeight > clientHeight`.
     - When `clampSteps` is true: short steps (`scrollHeight === clientHeight`) and 1px subpixel-jitter steps (`scrollHeight === clientHeight + 1`) render `.rowTextClamped` and NO `More` button; overflowing steps (`scrollHeight > clientHeight + 1`) render `More` (`aria-expanded="false"`, `aria-controls={textId}`).
     - Clicking `More` removes `.rowTextClamped`, flips button text to `Less` (`aria-expanded="true"`), invokes `onLayoutChange`, and does NOT invoke `onTick`; clicking step text invokes `onTick`.
     - Clicking `Less` restores `.rowTextClamped`, flips text back to `More`, and invokes `onLayoutChange`.
     - Works in `readOnly` and `writesDisabled` modes (toggle remains enabled).
     - Editing/updating an expanded step's text resets its expanded state and re-measures overflow.
  6. Run targeted tests and typecheck.
- **acceptance criteria:**
  - **Affected shared-component screens:** `DishNode` (canvas cards — opt-in wired in P4) and `DishSheet` (phone bottom sheet — explicitly stays unclamped because `clampSteps` defaults to `false`). `EventNowList` does not use `DishChecklist` and remains unclamped.
  - Only steps whose `scrollHeight > clientHeight + 1` show `More`; non-overflowing steps show no toggle.
  - Clicking `More` / `Less` toggles full text in place without toggling the checkbox, stops event propagation, works via mouse/touch/keyboard (`Tab`, `Enter`/`Space` with visible focus ring), and stays enabled in read-only/offline states.
  - Clicking step text continues to tick/untick the checkbox.
  - No hard-coded colors; semantic tokens only; light and dark themes + reduced motion + forced-colors covered.
- **checks:**
  - `npx vitest run src/renderer/components/meal-plan/event/DishChecklist.test.tsx`
  - `npm run typecheck`
  - UI check (deferred until P4 wires `clampSteps` onto `DishNode`, or verified on canvas in P4/P5 in light & dark themes at desktop and mobile widths).

---

### P4
- **goal:** Add per-card checklist collapse to `DishNode`, wire `clampSteps` and `onLayoutChange` into `DishNode`, implement step-level arrow roll-up and dish header-port status roll-up in `EventArrows` and `EventCanvas`, and update the ripple test in `EventCanvas.test.tsx`.
- **depends_on:** P1, P2, P3
- **ui:** yes
- **parallel_safe:** no
- **effort hint:** medium
- **docs:** none
- **files:**
  - Modify `src/renderer/components/meal-plan/event/DishNode.tsx`
  - Modify `src/renderer/components/meal-plan/event/EventArrows.tsx`
  - Modify `src/renderer/components/meal-plan/event/EventCanvas.tsx`
  - Modify `src/renderer/components/meal-plan/event/event-plan.module.css`
  - Modify `src/renderer/components/meal-plan/event/EventCanvas.test.tsx` (**ripple test**: line 185 `keeps the dish header actions on row two after the title`)
- **steps:**
  1. In `src/renderer/components/meal-plan/event/DishNode.tsx`:
     - Add optional props to `DishNodeProps`:
       - `collapsed?: boolean` (default `false`)
       - `onToggleCollapse?: (dishId: string) => void`
       - `onLayoutChange?: () => void`
     - Compute:
       - `const canCollapse = items.length > 0 && Boolean(onToggleCollapse);`
       - `const isCollapsed = canCollapse && collapsed;`
       - `const collapseLabel = isCollapsed ? "Expand steps" : "Collapse steps";`
       - `const hasBodyBelowHeader = !isCollapsed || dish.detailsVisible || state.locked;`
     - On `<article>`: add `data-collapsed={isCollapsed ? "true" : undefined}` and include `isCollapsed ? planStyles.nodeCollapsed : ""` in `classes`.
     - On `.nodeHeaderActions`: add `${!hasBodyBelowHeader ? planStyles.nodeHeaderActionsFlush : ""}`.
     - Inside `.nodeHeaderControls`, as the **first** button (before `Show details`, `connectMenu`, and `More`), render when `canCollapse`:
       - `<Tooltip>` wrapping `<Button aria-expanded={!isCollapsed} aria-label={collapseLabel} className={planStyles.iconButton} onClick={(event) => { event.stopPropagation(); onToggleCollapse?.(dish.id); }} size="icon" type="button" variant="ghost">` with `<VisualIcon aria-hidden="true" icon={isCollapsed ? MEAL_EVENT_PLAN_ICON_REGISTRY.expand : MEAL_EVENT_PLAN_ICON_REGISTRY.collapse} size={20} />` and `<TooltipContent>{collapseLabel}</TooltipContent>`.
       - Do **not** pass `disabled={readOnly}`—collapse/expand must work in read-only, offline, and phone Map views.
     - Keep `dish.detailsVisible` details panel and `state.locked` lock notice rendered even when `isCollapsed` is `true`.
     - Conditionally render `<DishChecklist ... clampSteps onLayoutChange={onLayoutChange} />` only when `!isCollapsed` (so collapsing hides all step rows and the inline "Add a step" form, and unmounts `DishChecklist` so ephemeral per-step `More` expansion resets on collapse).
  2. In `src/renderer/components/meal-plan/event/event-plan.module.css`:
     - Tighten Row 2 horizontal fit inside `280px` cards (per UI Spec & `docs/DESIGN.md`):
       - `.nodeHeaderActions`: `gap: 0.35rem;`
       - `.nodeHeaderActionsFlush`: `padding-bottom: 0; border-bottom: 0;`
       - `.nodeProgress`: `gap: 0.3rem;`
       - `.nodeProgressTrack`: `flex: 0 1 2.25rem; min-width: 1.5rem; width: 2.25rem;`
       - `.nodeHeaderControls`: `gap: 0.125rem;`
     - Verify `12/12` + `Done` badge + 4 × `32px` icon buttons stay on a single line without clipping or wrapping inside `280px`.
  3. In `src/renderer/components/meal-plan/event/EventArrows.tsx`:
     - Update `getArrowEndpoints` (lines 49–51) so step-anchored arrows fall back to the source dish's header right-port when `arrow.sourceItemId` is absent from `itemRowOffsets`:
       ```ts
       const sourceOffset = arrow.sourceItemId
         ? (itemRowOffsets?.get(arrow.sourceItemId) ??
             dishHeaderOffsets?.get(arrow.sourceDishId))
         : dishHeaderOffsets?.get(arrow.sourceDishId);
       ```
     - Confirm `getArrowMidpoint` automatically uses the updated `getArrowEndpoints`.
  4. In `src/renderer/components/meal-plan/event/EventCanvas.tsx`:
     - Add optional props to `EventCanvasProps`:
       - `collapsedDishIds?: ReadonlySet<string>`
       - `onToggleCollapse?: (dishId: string) => void`
     - Support uncontrolled fallback state (`useState<ReadonlySet<string>>(() => new Set())`) when `collapsedDishIds === undefined` so standalone `<EventCanvas>` renders support per-card collapse cleanly, while controlled usage from `MealEventPlanOverlay` delegates state to `useEventCollapseState`.
     - Add `effectiveCollapsedDishIds` to the measurement `useLayoutEffect` dependency list (`[measure, graph, positions, effectiveCollapsedDishIds]`) so collapsing/expanding updates `measurements.heights` and `measurements.rowOffsets` synchronously before paint.
     - Clear `hoveredPort` in `useEffect` whenever `effectiveCollapsedDishIds.has(hoveredPort.dishId)` (in addition to item deletion).
     - Update `portArrowStatus` `useMemo` (include `measurements.rowOffsets` in deps) so arrows whose `sourceItemId` is not in `measurements.rowOffsets` roll their `"pending"` / `"satisfied"` status onto `arrow.sourceDishId` (with `"pending"` taking priority over `"satisfied"`).
     - In `provisionalPath`, fall back `measurements.rowOffsets.get(connectDrag.itemId) ?? dishHeaderOffsets.get(connectDrag.dishId)`.
     - Pass `collapsed={effectiveCollapsedDishIds.has(dish.id)}`, `onToggleCollapse={handleToggleCollapse}`, and `onLayoutChange={measure}` to `<DishNode>`.
  5. Update the **ripple test** in `src/renderer/components/meal-plan/event/EventCanvas.test.tsx` (line 185, `keeps the dish header actions on row two after the title`): update `.slice(0, 5)` expected `aria-label` array to `[`Move ${name}`, "Collapse steps", "Show details", `Connect ${name}`, "More"]`.
  6. Add tests to `src/renderer/components/meal-plan/event/EventCanvas.test.tsx` verifying:
     - Stepped dishes (`Turkey`, `Gravy`) show `"Collapse steps"` (`aria-expanded="true"`); 0-step dish (`Stuffing`) does NOT render a collapse toggle.
     - Collapsing a dish hides its step rows and `"Add a step"` input, flips the button to `"Expand steps"` (`aria-expanded="false"`), does not select the card, leaves `detailsVisible` details panel and lock notice visible, and works when `readOnly={true}`.
     - Collapsing a source dish (`Turkey`) hides its step port (`Start arrow from step Roast`), rolls the outgoing step-level arrow `a1`'s SVG `<path>` start Y from the step row offset to `Turkey`'s header port offset (`data-dish-header-anchor` / fallback header offset, NOT card midpoint!), preserves arrow pending/satisfied class, and rolls `pending`/`satisfied` status onto `Turkey`'s dish header port (`data-port-status="pending"` → `"satisfied"` when step is done).
     - Expanding `Turkey` restores the step rows, step port (`Start arrow from step Roast`), step-level arrow start Y, and returns `Turkey`'s dish header port status to `"idle"`.
     - Clicking `More` / `Less` on an overflowing step triggers synchronous re-measurement (`measure()`), updating adjacent step port `top` and arrow SVG `<path>` coordinates (verified with `offsetTop`/`offsetHeight` spies).
  7. Run targeted tests and typecheck, then perform a visual check of canvas cards (collapsed, expanded, clamped + expanded verbose step, done + 2-digit progress badge, rolled-up arrows, under zoom `0.75x` / `1x` / `1.5x`) in light and dark themes.
- **acceptance criteria:**
  - Every stepped dish card on the canvas can collapse to header + progress + optional details + lock notice and expand back, both in editable and read-only modes; 0-step dishes show no collapse toggle.
  - While collapsed, step ports are hidden, outgoing step-level arrows originate cleanly from the source dish's header right-port (with accurate pending/satisfied status and delete-button midpoint), and the header port reflects rolled-up arrow status; expanding immediately restores step ports and step-level arrow origins.
  - Toggling a card collapse or an inline step `More` / `Less` synchronously updates node heights, step port Y positions, and arrow paths without stale coordinates (including under canvas zoom).
  - Inside `280px` cards, all 4 header controls (`Collapse steps`, `Show details`, `Connect`, `More`) + `12/12` + `Done` badge fit on one line with `32×32px` targets and no overlap with the right-edge dish port.
- **checks:**
  - `npx vitest run src/renderer/components/meal-plan/event/EventCanvas.test.tsx src/renderer/components/meal-plan/event/DishChecklist.test.tsx`
  - `npm run typecheck`
  - UI check: run `npm run dev:web` (or `npm run dev`), open an event with 12+ verbose steps and step-level arrows at typical desktop (`1440×900`) and narrow (`375×812`) viewports in both light and dark themes; inspect card header fit, collapsed cards, rolled-up arrows, clamped steps with `More`/`Less`, and canvas zoom (`0.6x`–`1.5x`).

---

### P5
- **goal:** Wire per-event persisted collapse state and toolbar `Collapse all` / `Expand all` controls (desktop toolbar, compact `More` menu including offline access, and phone Map toolbar icon button) into `MealEventPlanOverlay`, verify `Tidy layout` uses collapsed heights, add comprehensive overlay tests, and update `CHANGELOG.md`.
- **depends_on:** P1, P2, P4
- **ui:** yes
- **parallel_safe:** no
- **effort hint:** medium
- **docs:** `CHANGELOG.md` (`## [Unreleased]` → `### Added`)
- **files:**
  - Modify `src/renderer/components/meal-plan/event/MealEventPlanOverlay.tsx`
  - Modify `src/renderer/components/meal-plan/event/MealEventPlanOverlay.test.tsx`
  - Modify `CHANGELOG.md`
- **steps:**
  1. In `src/renderer/components/meal-plan/event/MealEventPlanOverlay.tsx`:
     - Import `useEventCollapseState` from `./use-event-collapse`.
     - Call `const { collapsedDishIds, toggleDish, setAllCollapsed } = useEventCollapseState(eventId);`.
     - Compute `collapsibleDishIds` (IDs of `liveDishes` that have at least one item in `graph.items`, ignoring orphaned dishes and 0-step dishes), `allCollapsed`, `allCollapseLabel` (`"Expand all"` / `"Collapse all"`), `allCollapseIcon` (`MEAL_EVENT_PLAN_ICON_REGISTRY["expand-all"]` / `["collapse-all"]`), and `toggleAllCollapsed = () => { if (!graph || collapsibleDishIds.length === 0) return; setAllCollapsed(collapsibleDishIds, !allCollapsed); }`.
     - Pass `collapsedDishIds={collapsedDishIds}` and `onToggleCollapse={toggleDish}` to `<EventCanvas>`.
  2. Wire the toolbar `Collapse all` / `Expand all` control in `MealEventPlanOverlay.tsx` across all three viewport tiers (only when `showCanvasTools`, i.e., `view === "canvas"`):
     - **Phone Map (`phone && showCanvasTools`):** Render a `<ToolbarIconButton>` right after `Fit to screen` with `disabled={toolbarDisabled || collapsibleDishIds.length === 0}`, `icon={allCollapseIcon}`, `label={allCollapseLabel}`, `onClick={toggleAllCollapsed}`.
     - **Desktop (`!compact && !phone && showCanvasTools`):** Render a `<Button className={planStyles.tidyButton} disabled={toolbarDisabled || collapsibleDishIds.length === 0} onClick={toggleAllCollapsed} type="button" variant="ghost">` right after the `Show/Hide all details` button (NOT disabled by `writesDisabled`).
     - **Compact tablet (`compact && !phone && showCanvasTools`):**
       - Update the toolbar `More` `PopoverMenu` `disabled` prop to `toolbarDisabled || (writesDisabled && !(compact && showCanvasTools && collapsibleDishIds.length > 0))` so offline users at compact widths can still open `More` to toggle collapse.
       - Inside `More`, add `disabled={writesDisabled}` to `Tidy layout`, `Rename event`, and `Delete event`, and `disabled={writesDisabled || !liveDishes.length}` to `{allDetailsLabel}`.
       - Add a `<MenuItem disabled={!collapsibleDishIds.length} icon={allCollapseIcon} onSelect={() => { close(); toggleAllCollapsed(); }}>{allCollapseLabel}</MenuItem>` right after `{allDetailsLabel}` inside the `compact && showCanvasTools` block.
  3. Confirm `handleTidy` requires no algorithm change (it already passes `canvasRef.current?.getNodeHeights()` to `autoLayout(graph, { heights })`, which now reflects collapsed card heights).
  4. In `src/renderer/components/meal-plan/event/MealEventPlanOverlay.test.tsx`:
     - Add `window.localStorage.clear()` to `afterEach` so persistence tests never leak across cases.
     - Add tests verifying:
       - Cards start expanded on first open; clicking toolbar `Collapse all` collapses all stepped live dishes, switches the button to `Expand all`, sends zero API requests, and never shows `"Saving..."`; clicking `Expand all` restores all cards.
       - Collapse state persists in `localStorage` across overlay unmount/remount for the same `eventId`, and does not bleed into a different `eventId`.
       - Works offline (`writesDisabled={true}`): both per-card `Collapse steps` and toolbar `Collapse all` (desktop AND compact `More` menu, where write actions like `Tidy layout` / `Rename event` remain disabled while `Collapse all` stays enabled) function with zero API writes.
       - Works on phone Map view (`<= 600px`): `Collapse all` icon button appears in Map toolbar (hidden in List view), tapping per-card `Collapse steps` collapses the card without opening `DishSheet`, and tapping the card body still opens `DishSheet` showing full unclamped/uncollapsed steps.
       - Compact `More` menu test (existing test at line 315): also assert `Collapse all` appears in Canvas view and is hidden in List view.
       - Toolbar `Collapse all` is disabled when all live dishes have 0 steps.
       - `Tidy layout` passes updated collapsed node heights into `autoLayout` (verified via `offsetHeight` spy returning smaller height when `[data-collapsed="true"]` is present, producing tighter stacked `posY` values).
  5. Update `CHANGELOG.md`: add a new `## [Unreleased]` section at the top above `## [1.3.2] - 2026-09-22` with `### Added` summarizing collapsible dish checklists (per card and toolbar-wide, locally persisted per event) and 2-line step clamping with inline `More` / `Less` on the event canvas.
  6. Run the full verification suite (`npm test`, `npm run typecheck`, `npm run lint`, `npm run build`) and final visual QA.
- **acceptance criteria:**
  - Toolbar `Collapse all` / `Expand all` collapses/expands all collapsible live dishes across desktop, compact tablet (`More` menu), and phone Map view, and is hidden in List view.
  - Per-event collapse state survives reloads/remounts, defaults to expanded on first open, works offline and on phone Map view, and triggers zero API requests or `Saving...` indicator.
  - `DishSheet` and `EventNowList` remain full, unclamped, and uncollapsed even when the corresponding dish card is collapsed on the canvas.
  - `Tidy layout` packs collapsed cards using their current rendered heights.
  - Keyboard Tab order reaches all new controls with visible focus rings and tooltips; screen-reader labels and `aria-expanded` states stay accurate.
  - `CHANGELOG.md` documents the feature under `## [Unreleased]`.
- **checks:**
  - `npx vitest run src/renderer/components/meal-plan/event/`
  - `npm test`
  - `npm run typecheck`
  - `npm run lint`
  - `npm run build`
  - UI check: run `npm run dev:web`, open an event plan at desktop (`1440×900`), compact (`820×900`), and phone (`375×812`) viewports in both light and dark themes; test per-card collapse, `Collapse all` / `Expand all`, page reload persistence, offline read-only behavior, `Tidy layout` while collapsed, and `DishSheet` / `List` remaining unclamped and uncollapsed.

---

## Acceptance criteria (overall)
- A dish card with 1+ steps can collapse to header + progress + optional details panel + lock notice and expand back, both per card (`Collapse steps` / `Expand steps`) and via toolbar `Collapse all` / `Expand all` (desktop toolbar, compact `More` menu, phone Map toolbar); 0-step dishes show no collapse toggle.
- Collapse state persists per event in client-side `localStorage` across reloads, defaults to expanded for unseen events/dishes, and works offline and on phone Map view without triggering backend writes or `Saving...`.
- Outgoing step-level arrows from a collapsed dish attach cleanly to the dish's header right-port (never card vertical midpoint) with accurate pending/satisfied styling and rolled-up header port status, while step ports stay hidden; expanding immediately restores step-level arrow origins and step ports.
- Verbose steps on canvas cards clamp to 2 lines with ellipsis; only overflowing steps (`scrollHeight > clientHeight + 1`, zoom-invariant) show an inline `More` / `Less` toggle that reveals/re-clamps full text without toggling the checkbox and works with mouse, touch, and keyboard.
- `DishSheet` and `EventNowList` continue rendering full, unclamped, uncollapsed steps.
- Expanding/collapsing cards or clamped steps updates node heights, step ports, and arrow paths synchronously without stale port positions or overlap glitches, and `Tidy layout` packs using current rendered heights.
- `docs/DESIGN.md` and `CHANGELOG.md` (`## [Unreleased]`) are present and accurate.

---

## Checks (overall)
All commands verified against `package.json` scripts and existing test/icon exports:
- `npm test` (`vitest run`) — all unit and component test suites pass with zero failures or warnings.
- `npm run typecheck` (`node scripts/run-typecheck.mjs`) — zero TypeScript errors in web and node configs.
- `npm run lint` (`eslint .`) — zero ESLint errors.
- `npm run build` (`npm run build:web && electron-vite build && npm run check:data-management:build && npm run check:whats-new:build`) — clean production web + Electron bundle build and artifact checks.
- Visual verification (`npm run dev:web` at `http://127.0.0.1:5173`): desktop (`1440×900`), compact (`820×900`), and phone (`375×812`) in light and dark themes, including zoomed canvas (`0.6x`–`1.5x`).

---

## Risks and open questions
- **Risks:**
  - *Line-clamp measurement timing with web fonts (`--font-lora` / system fonts):* Mitigated by triggering `measureOverflow()` in `useLayoutEffect`, via `ResizeObserver` on the step list, and on `document.fonts?.ready`.
  - *Test isolation with `localStorage`:* Persisting collapse state in `localStorage` could leak across test cases sharing `eventId: "e1"`. Mitigated by clearing `window.localStorage` in `afterEach` in `MealEventPlanOverlay.test.tsx` and `use-event-collapse.test.ts`.
  - *Ripple test in `EventCanvas.test.tsx`:* Line 185 asserts the exact first 4 header button `aria-label`s; owned and updated in P4.
  - *`docs/ARCHITECTURE.md` verification:* Checked against touched renderer files—no discrepancies found and no architectural changes introduced (no update needed).
- **Open questions (non-blocking — proposals ready for user confirmation on plan review):**
  1. Confirm the 4 proposed UI details labeled in the UI Spec and `docs/DESIGN.md`:
     - Per-card collapse button placed first in Row 2 `.nodeHeaderControls` (avoids overlapping the Row 1 dish right-port hit-zone).
     - Icons: `CaretUp`/`CaretDown` for per-card collapse/expand and `ArrowsInLineVertical`/`ArrowsOutLineVertical` for toolbar `Collapse all`/`Expand all`.
     - Phone Map toolbar gets an icon-only `Collapse all` / `Expand all` button after `Fit to screen` (so phone Map users also have one-tap canvas-wide collapse).
     - Inline `More` / `Less` styled with `--primary` text and accessible label `"More — <step text>"` / `"Less — <step text>"` (WCAG 2.5.3 + avoids collision with card `More` button).

---

## Out of scope / do not touch
- In-card `max-height` scrollable step regions (conflicts with canvas wheel-to-zoom and breaks step-level arrow anchors).
- Backend, Prisma schema, SQLite runtime schema (`src/main/server/lib/schema.ts`), API routes, or server persistence for collapse or step-expansion state.
- Auto-collapsing dishes above a step-count threshold on first open (cards always default to expanded).
- Clamping or collapsing inside `DishSheet.tsx` or `EventNowList.tsx`.
- Smart-peek or 3-state collapse modes.
- Modifying the `autoLayout` algorithm in `src/shared/meal-event-graph.ts`.
- Adding any new npm dependencies for icons or tooltips.

## Run log

### 1. Planned (2026-11-24)
- Planner: `gemini-4-neon/high` (native)
- Scouts: `flash` (UI scout)
- Time: `9m33s`
- Usage: `+16% session, +4% weekly` (approximate)

### 2. Implementer started (2026-11-24)
- Harness: `codex`
- Requested model/effort: `gpt-6.1-terra/medium`
- Run: `run_3a700a1c1138`
- Dispatch: `ctx_d713e1ff8704` (task `task_8695e8093642`, kept open)
- Pre-start usage probe (codex): session 13% (resets 1:08 p.m.), weekly 98% (resets 3:12 p.m.)

### 3. Implementer report (2026-11-24)
- STATUS: `partial` (worker reported `outcome=failed` solely due to unrun browser visual QA and pre-existing build warnings; all 5 phases' code, tests, typecheck, lint, and build succeeded)
- PHASES: `P1` `luna_phase_1` (`low`) completed; `P2` `luna_phase_2` (`low`) completed; `P3` `luna_phase_3` (`medium`) completed; `P4` `luna_phase_4` (`medium`) completed; `P5` `luna_phase_5` (`medium`) implemented (visual QA outstanding)
- FILES CHANGED (confirmed via `git status --short` / `git diff --stat`, 15 files outside `docs/plans/`): `docs/DESIGN.md` (created), `CHANGELOG.md`, `src/renderer/lib/icon-registry.ts`, `src/renderer/lib/icon-registry.test.ts`, `src/renderer/components/meal-plan/event/use-event-collapse.ts` (created), `src/renderer/components/meal-plan/event/use-event-collapse.test.ts` (created), `src/renderer/components/meal-plan/event/DishChecklist.tsx`, `src/renderer/components/meal-plan/event/DishChecklist.test.tsx`, `src/renderer/components/meal-plan/event/DishNode.tsx`, `src/renderer/components/meal-plan/event/EventArrows.tsx`, `src/renderer/components/meal-plan/event/EventCanvas.tsx`, `src/renderer/components/meal-plan/event/EventCanvas.test.tsx`, `src/renderer/components/meal-plan/event/MealEventPlanOverlay.tsx`, `src/renderer/components/meal-plan/event/MealEventPlanOverlay.test.tsx`, `src/renderer/components/meal-plan/event/event-plan.module.css`
- CHECKS RUN: focused Vitest P2 (12 pass), P3 (44 pass), P4 (63 pass), event suite (133 pass, rerun independently by orchestrator); `npm test` pass (1654 tests); `npm run typecheck` pass; `npm run lint` pass; `npm run build` pass (with Browserslist age & chunk-size warnings); `git diff --check` pass; visual browser QA (`npm run dev:web` desktop/compact/phone, light/dark, zoom) **not run**
- DEVIATIONS: P2 added batch-safe updates and regression tests after orchestrator review; P4 updated the planned ripple-test assertion in `EventCanvas.test.tsx` to include `"Collapse steps"`
- OPEN ISSUES: visual verification at desktop/compact/phone in light/dark themes and canvas zoom not run (no live browser/event surface in worker); build emitted Browserslist age & chunk-size warnings
- MODELS: orchestrator `gpt-6.1-terra/medium` (confirmed via `worker-show` `launch.effective`); subagents `gpt-6-luna` (`low` for P1–P2, `medium` for P3–P5; worker noted runtime identity/effort unverified from inside Codex)
- cost: stage=implement harness=codex model=gpt-6.1-terra/medium time=37m0s usage=+1% weekly (session window reset mid-run)

### 4. Review round 1 started (2026-11-24)
- Reviewer: `claude` `sonnet/medium` (`dispatch: ctx_0838e06501c7`, task `task_aeff138e2da9`)
- Pre-start usage probe (claude): session 0%, weekly 48% (resets Fri 2:00 p.m.)

### 5. Review round 1 report (2026-11-24)
- Reviewer: `claude` `sonnet/medium` (`dispatch: ctx_0838e06501c7`)
- Verdict: `clean` (with 1 actionable minor finding; 1 note dropped)
- Checks run by reviewer: `npx vitest run` on event dir + `icon-registry` (8 files, 136 tests pass); `npm run typecheck` (web 0, node 0); `eslint` on `src/renderer/components/meal-plan/event` and `src/renderer/lib` (clean)
- Docs & vision check: `docs/DESIGN.md` and `CHANGELOG.md` (`## [Unreleased]`) present and accurate; `docs/ARCHITECTURE.md` not contradicted; no `VISION.md` / `STRATEGY.md` present; no ADR candidate
- Distilled findings:
  - `F1` (`minor`, `src/renderer/components/meal-plan/event/use-event-collapse.ts:44-49`): `useRef({ eventId, dishIds: readCollapsedDishIds(eventId) })` runs `window.localStorage.getItem` and `JSON.parse` on every render of `MealEventPlanOverlay` (violating P2 step 3's lazy initialization), and mutates `stateRef.current` during render. Fix: lazily initialize the ref (e.g. `useRef<{ eventId: string; dishIds: Set<string> } | null>(null)` initialized only when `stateRef.current === null || stateRef.current.eventId !== eventId`, or lazy `useState(() => ...)` paired with a batch-safe ref) so `readCollapsedDishIds` runs only on mount and `eventId` change.
- Dropped: `m2` (`MealEventPlanOverlay.tsx` adding `disabled={writesDisabled}` to `Rename event` and `Delete event` in the compact `More` menu — explicitly required by P5 step 2).
- Unverified: live browser visual/UI checks (desktop/compact/phone, light/dark, canvas zoom, `249px` header fit, focus rings, contrast, real-browser `-webkit-box` line-clamp overflow).
- cost: stage=review harness=claude model=sonnet/medium time=1m5s usage=+1% session

### 6. Review fixes requested (2026-11-24)
- User choice: apply `F1` (`src/renderer/components/meal-plan/event/use-event-collapse.ts:44-49` lazy `localStorage` read + regression test)
- Target: fresh Claude fix worker (`claude` `sonnet/medium`, `dispatch: ctx_183a002801c2`, task `task_880d2d3677b7`) because Codex hit 100% weekly (resets 3:12 p.m.) on the pre-send probe
- Pre-start usage probe (claude): session 2%, weekly 48% (resets Fri 2:00 p.m.)

### 7. Review fixes result (2026-11-24)
- Worker: `claude` `sonnet/medium` (`dispatch: ctx_183a002801c2`)
- STATUS: `done` (direct, simple review fix)
- Fixed: `F1` — `src/renderer/components/meal-plan/event/use-event-collapse.ts` now uses a `null`-initialized state ref sentinel so `readCollapsedDishIds` runs only on initial mount and `eventId` change (preserving batch-safe toggles); added regression test in `src/renderer/components/meal-plan/event/use-event-collapse.test.ts` verifying `localStorage.getItem` call counts on mount, same-`eventId` re-renders, and `eventId` change.
- CHECKS RUN: focused Vitest (29 tests pass), `npm run typecheck` pass, `npm run lint` pass
- MODELS: `claude` `sonnet/medium` (confirmed via `worker-show` `launch.effective`)
- cost: stage=fixes harness=claude model=sonnet/medium time=46s usage=+0% session, +1% weekly

### 8. Completed (2026-11-24)
- **Built:** Per-card and toolbar-wide event-canvas checklist collapse with per-event `localStorage` persistence (`useEventCollapseState`), rolled-up outgoing step arrows and header right-port status when collapsed, opt-in 2-line zoom-safe step clamping with inline `More` / `Less` in `DishChecklist` (keeping `DishSheet` and `EventNowList` unclamped/uncollapsed), four new `@phosphor-icons/react` registry entries, `docs/DESIGN.md`, and `CHANGELOG.md` (`## [Unreleased]`).
- **Files changed (15 outside `docs/plans/`):** `docs/DESIGN.md`, `CHANGELOG.md`, `src/renderer/lib/icon-registry.ts`, `src/renderer/lib/icon-registry.test.ts`, `src/renderer/components/meal-plan/event/use-event-collapse.ts`, `src/renderer/components/meal-plan/event/use-event-collapse.test.ts`, `src/renderer/components/meal-plan/event/DishChecklist.tsx`, `src/renderer/components/meal-plan/event/DishChecklist.test.tsx`, `src/renderer/components/meal-plan/event/DishNode.tsx`, `src/renderer/components/meal-plan/event/EventArrows.tsx`, `src/renderer/components/meal-plan/event/EventCanvas.tsx`, `src/renderer/components/meal-plan/event/EventCanvas.test.tsx`, `src/renderer/components/meal-plan/event/MealEventPlanOverlay.tsx`, `src/renderer/components/meal-plan/event/MealEventPlanOverlay.test.tsx`, `src/renderer/components/meal-plan/event/event-plan.module.css`.
- **Checks:** Full `npm test` (1,654 pass), `npm run typecheck` (pass), `npm run lint` (pass), `npm run build` (pass with pre-existing Browserslist/chunk-size warnings), post-fix focused Vitest (29 pass), post-fix `npm run typecheck` (pass), post-fix `npm run lint` (pass). Live browser visual QA not run.
- **Review & fixes:** 1 review round (`claude` `sonnet/medium`, verdict `clean`); applied `F1` (lazy `localStorage` initialization + regression test in `use-event-collapse.ts`/`.test.ts`) via fresh `claude` `sonnet/medium` worker because Codex hit 100% weekly; dropped `m2` (in-plan behavior).
- **Docs updated:** `docs/DESIGN.md` created, `CHANGELOG.md` updated; no reviewer-reported doc gaps remain (`docs/ARCHITECTURE.md` not contradicted).
- **Open issues:** Manual live-browser visual verification (`npm run dev:web` at desktop/compact/phone in light/dark themes and canvas zoom, plus real-browser `-webkit-box` line-clamp check) remains unrun.
- **Models reported:** `codex/gpt-6.1-terra/medium` (orchestrator), `codex/gpt-6-luna` (`low` P1–P2, `medium` P3–P5), `claude/sonnet/medium` (review and `F1` fix).
- **Cost summary:**
  - `plan`: `antigravity` `gemini-4-neon/high` (`flash` scout) · `9m33s` · `+16% session, +4% weekly (approx)`
  - `implement`: `codex` `gpt-6.1-terra/medium` (`gpt-6-luna` subagents) · `37m0s` · `+1% weekly (session reset mid-run)`
  - `review`: `claude` `sonnet/medium` · `1m5s` · `+1% session`
  - `fixes`: `claude` `sonnet/medium` · `46s` · `+0% session, +1% weekly`
  - **Totals:** `48m24s` total (`37m46s` impl+fixes) · usage: antigravity `+16% session, +4% weekly (approx)`, codex `+1% weekly (session reset mid-run)`, claude `+1% session, +1% weekly` · plan size `M` (5 phases, 15 files)

<!-- run-log-end -->
