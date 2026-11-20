---
name: meal-events-canvas-orc-fixes-1
type: orc-fixes
parent: docs/plans/meal-events-canvas/meal-events-canvas-orc-plan.md
status: APPROVED
---
# Plan: slot actions row, make "Plan as event" reachable on desktop

## Plan (approved)

### Problem
The slot action menu (three-dots button, `styles.slotOverflowBtn`) is `display: none` above 1200px (`src/renderer/components/meal-plan/meal-plan.module.css` ~line 3553, shown only inside `@media (max-width: 1200px)` ~line 3751). At desktop width the slot actions row shows three buttons (Add, Manage via pencil, Drag handle), so "Plan as event" / "Open event plan" in `SlotActionMenu.tsx` cannot be reached. The user wants it reachable at every width while the row stays at three buttons.

### Required change (single phase, ui: yes, effort medium)
Files: `src/renderer/components/meal-plan/SlotParts.tsx`, `SlotActionMenu.tsx`, `meal-plan.module.css` (class additions and the `.slotOverflowBtn` visibility only), plus any existing test whose assertion the change invalidates.

1. **Replace the Manage pencil button with the three-dots button in the row.** In `SlotParts.tsx` (`SlotActionsRow`, ~lines 93-135) remove the separate Manage icon button (`aria-label` `Manage {type} meals`, `PencilSimple`) from the row. The three-dots overflow button (`More actions for {type} meals`, tooltip "More slot actions") must be visible at **all widths** (remove the `display: none` default of `.slotOverflowBtn` so it shows like the other 36px icon buttons: fixed 36px width, not `flex: 1 1 auto`), in the position where the pencil was. The row is then three buttons at desktop: Add (+), three-dots, Drag handle. Keep the existing `hasMultipleMeals` and `overflow` conditions as they are (do not change which slots get the buttons).
2. **Keep Manage meals reachable.** "Manage meals" stays an item in the menu (`SlotActionMenu.tsx`), so it is still available from the menu at every width.
3. **Do not show "Add meal" in the menu while the Add (+) button is visible.** The Add (+) button is hidden at `max-width: 1200px` (class `slotDesktopAction`). Give the menu's "Add meal" item a class and hide it with CSS when `min-width: 1201px` (the Add button is visible), so it only appears in the menu at 1200px and below. Menu item order and the other items are unchanged. Do not use JS for this.
4. **Narrow layout (max-width 1200px) must still work:** Add (+) hidden from the row, three-dots visible and containing Add meal, Manage meals and Plan as event / Open event plan, Drag handle unchanged. Also check the CSS at 600px and below still lays out the row sensibly (no overflow).
5. Update only the existing tests whose assertions the change invalidates (for example tests that look for the `Manage ... meals` button in the row); list each under DEVIATIONS with file, assertion and reason. Add tests: the row has the "More actions for {type} meals" button for a slot with 2+ meals and no `Manage {type} meals` button in the row; opening the menu lists Manage meals and Plan as event. (jsdom cannot evaluate the media query, so the hide-Add-item rule is checked by the class being present on the item.)

### UI spec
Use only existing tokens and the existing icon button styling of the neighbouring buttons (`slotManageIconBtn` / `slotAddIconBtn` look: 36px, 10px radius, `var(--card)` background, `var(--cream-dark)` border, hover/focus rings as they are today). The icon is the existing `DotsThreeVertical`. Keep `aria-label`, `aria-haspopup="menu"`, `aria-expanded` and the tooltip. Keyboard focus-visible ring must remain. No hard-coded colours.

### Acceptance criteria
- At window widths above 1200px, a slot with 2+ meals shows exactly three buttons in its actions row: Add (+), three-dots (menu), Drag handle. No pencil button.
- The three-dots menu opens at every width and contains Manage meals and Plan as event (or Open event plan when the slot already has an event).
- "Add meal" is not in the menu at widths above 1200px and is in the menu at 1200px and below.
- No existing drag behaviour changes (the drag handle, `SlotMealCard`, drag data attributes are untouched).

### Checks
- `npx vitest run src/renderer/components/meal-plan src/renderer/pages`
- `npm run lint`
- `npm run typecheck 2>&1 | grep -c "error TS"` must stay at the baseline of 66, and no match for meal-event names.
- Visual check (`npm run dev:web` at 1280px and 1000px) if possible, otherwise record "visual check not run".

### Out of scope
Do not change which slots get the buttons (single-meal slots), Day view layout beyond what shares `SlotActionsRow`, or anything outside the files above.
