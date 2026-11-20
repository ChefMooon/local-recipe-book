---
name: meal-events-canvas-orc-fixes-3
type: orc-fixes
parent: docs/plans/meal-events-canvas/meal-events-canvas-orc-plan.md
status: APPROVED
---
# Plan: canvas dish node header, readable long names

## Plan (approved)

### Problem
In the plan canvas, long dish names are unreadable. `.nodeHeader` (`src/renderer/components/meal-plan/event/event-plan.module.css` ~line 240) is one flex row holding the move handle, the name (`.nodeName`), the progress chip and three icon buttons (details, connect, more) inside a 280px node (`DISH_NODE_WIDTH` in `DishNode.tsx`). The name gets about 50px, and `overflow-wrap: anywhere` (~line 254) breaks "Chicken Burgers" into "Chic / ken / Burg / ers".

### Required change (single phase, ui: yes, effort medium)
Files: `event/DishNode.tsx`, `event/event-plan.module.css`, the existing `DishNode`/overlay/canvas tests as needed. Node width stays 280px. Do not touch the canvas geometry, `EventArrows`, or the calendar files.

1. **Two-row header.** In `DishNode.tsx` restructure the node header:
   - Row 1: the move handle (when present) and the name, the name using the full remaining width and wrapping at word boundaries.
   - Row 2: the progress chip on the left; details toggle, connect and more buttons grouped on the right (`margin-left: auto`).
   - Keep every `aria-label`, tooltip, `data-canvas-interactive`, `data-port` marker, pointer handlers and the DOM order for keyboard navigation exactly as the plan's keyboard order requires: Move handle, Show details, Connect, More. The chip stays `aria-hidden`. The node `role="group"` and its `aria-label` do not change.
2. **Name wrapping.** `.nodeName`: replace `overflow-wrap: anywhere` with `overflow-wrap: break-word` (so only a single word wider than the node splits), `hyphens: manual`, clamp to 3 lines (`display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden`), and set `title={name}` on the heading so the full name is available on hover. Keep Georgia 1rem 700.
3. **Ports and arrows.** Node heights are measured at runtime (`measurements.heights` in `EventCanvas.tsx`) and the header port and per-row ports should follow the measured layout. Verify the header port (whole dish) and the row ports still line up with arrow endpoints after the header gets taller; fix only if they do not, within `EventCanvas.tsx`/`DishNode.tsx`, without changing `canvas-geometry.ts` signatures.
4. **States unchanged:** default, hover, focus-visible, selected (2px ring), dragging, locked (dashed, lock text), done (left stripe). Tokens only, no hard-coded colours. The 32px minimum hit areas stay.
5. **Tests.** Existing assertions stay as they are. Add: the header renders the name before the actions row; the heading has a `title` equal to the full name; a very long name renders without error; keyboard order of the header controls is unchanged (Move, Show details, Connect, More).

### Acceptance criteria
- "Chicken Burgers" and a ~60 character name read as whole words at 280px width; a name of 3+ lines ends with an ellipsis; a single 40-character word does not overflow the node.
- Chip and the three icon buttons all stay visible and usable on row 2 at 280px.
- Arrows start and end at the correct node edges after the change (header port and a row port checked).
- Light and dark themes both read correctly.

### Checks
- `npx vitest run src/renderer/components/meal-plan src/renderer/pages`
- `npm run lint`
- `npm run typecheck 2>&1 | grep -c "error TS"` stays at the baseline 66 with no meal-event matches.
- Visual check with screenshots if a browser tool works (`npm run dev:web`): short name, very long name, one long word, selected, locked and done nodes, light and dark. Otherwise record "visual check not run".

### Out of scope
Node width, auto layout, canvas geometry functions, the phone list, the calendar views, anything outside the files above.
