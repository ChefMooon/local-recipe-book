---
name: meal-events-canvas-orc-fixes-2
type: orc-fixes
parent: docs/plans/meal-events-canvas/meal-events-canvas-orc-plan.md
status: APPROVED
---
# Plan: Week view slot event header layout

## Plan (approved)

### Problem
In Week view, a slot with an event renders badly. `.weekSlotCell` (`src/renderer/components/meal-plan/meal-plan.module.css` ~line 1263) is `display: flex` with the default row direction, and `SlotEventHeader` is a sibling placed before `.weekSlotStack` inside it (`WeekView.tsx` ~line 885). The header and the meal stack sit side by side in a ~140px column, so the meal cards are squeezed to a sliver (text wraps one letter per line). The header content (icon, name, progress, "Open plan") is also too wide for a narrow column.

### Required change (single phase, ui: yes, effort medium)
Files: `meal-plan.module.css` (only the `.weekSlotCell` area, plus a modifier class), `WeekView.tsx` (add the modifier class when the slot has an event), `SlotEventHeader.tsx`, `slot-event.module.css`, and tests. Do not touch `SlotParts`, `SlotMealCard`, drag props, `use-slot-drag.ts`.

1. **Cell layout.** When the slot has an event, the cell is a column: add a modifier class (for example `weekSlotCellWithEvent`) to `.weekSlotCell` in `WeekView.tsx`, with `flex-direction: column; gap: 0.5rem`. Cells without an event must render exactly as before. In the with-event cell, `.weekSlotStack`, `.weekSlotEmpty` and `.weekSlotStackSingle` keep filling the remaining height (`flex: 1 1 auto`, keeping their existing min-height behaviour sensible), and `.weekSlotStack` keeps its drop props.
2. **Compact two-line card** for `SlotEventHeader` in `slot-event.module.css`:
   - Line 1: the icon and the event name, wrapping to at most 2 lines (`-webkit-line-clamp: 2`), with ellipsis. Keep `title={event.name}`.
   - Line 2: the progress chip and the "Open plan" button.
   - Use a container query on the existing `week-slot` container (the cell is `container-type: inline-size`): at 170px container width or less, the button text shortens visually to "Open" (keep `aria-label="Open plan for {name}"`; keep the full text in an `sr-only` span so the accessible name is unchanged).
   - Keep the accent left stripe, tokens only, 32px minimum hit area, focus-visible ring, and `data-testid="slot-event-header"`. Nothing in the header may overflow the cell horizontally at 900px window width.
3. **Day view.** Check the same header in `DayView.tsx` (~line 162) with the same card; adjust only if it overflows or looks broken there (the day column is wider, so the card may need no change). Do not add menus or new entry points to Day view.
4. **Tests.** Add or update tests: the with-event cell has the modifier class and the header renders before the stack; the header still exposes `Open plan for {name}` and `{n} of {m} steps done`; cells without an event do not get the modifier class. Existing pinned drag and slot tests must pass with unchanged assertions.

### UI spec
Tokens only (`var(--card)`, `var(--border)`, `var(--accent)`, `var(--muted)`, `var(--text)`), radius 10px for the card, 20px for the chip, fonts as today (name 0.875rem 700, chip and button 0.8125rem). No hard-coded colours.

### Acceptance criteria
- At window widths 1280px, 1000px and 900px, Week view: an event slot with one meal, with three meals, and with no meals shows the header card above the meals, meal cards at full cell width with readable names, and no horizontal overflow.
- The name wraps to 2 lines with ellipsis; at narrow cell width the button reads "Open".
- Cells without an event are visually unchanged.
- Light and dark themes both read correctly.

### Checks
- `npx vitest run src/renderer/components/meal-plan src/renderer/pages`
- `npm run lint`
- `npm run typecheck 2>&1 | grep -c "error TS"` stays at the baseline 66 with no meal-event matches.
- Visual check with screenshots if a browser tool works (`npm run dev:web`), otherwise record "visual check not run".

### Out of scope
Month view, the slot actions row, creating events from Day view, anything outside the files above.
