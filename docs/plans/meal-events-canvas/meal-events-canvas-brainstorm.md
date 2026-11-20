---
name: Meal Events Canvas
type: brainstorm
status: PLANNED
ready_for_planning: yes
created: 2026-11-11
plans: [docs/plans/meal-events-canvas/meal-events-canvas-orc-plan.md]
---
# Brainstorm Scope: Meal Events Canvas

## Goal
- **Outcome:** a "major event" (e.g. Christmas Dinner) on the Meal Plan page groups several dishes and gives one place to plan them ahead and to run the cook on the day.
- **Users:** the home cook planning a multi-dish meal, on desktop or tablet for planning and on a phone or tablet in the kitchen.
- **Why:** multi-meal slots plus notes give no step tracking, no ordering, and no overview for a large dinner.

## In Scope
- **Event:** a named group wrapping the meals in one slot on one date. Dishes stay ordinary meals. The slot shows the event name, progress (e.g. 5/14), and an "Open plan" entry.
- **Dish nodes:** each dish is a node with a checkbox checklist. The checklist is copied from the dish's steps when it joins the event, then editable for that event only (trim, reword, add). The recipe never changes.
- **Arrows:** dish to dish by default, optionally starting from a specific step. The target dish unlocks when that step, or the whole source dish, is ticked.
- **Day tags:** any checklist item can be tagged with a day offset (2 days before, day before). Earlier calendar days show a small reminder marker.
- **Show/hide details:** per-dish details such as notes can be shown or hidden.
- **Desktop and tablet:** a canvas that takes most of the window or can be expanded, with full editing (move nodes, draw arrows, edit checklists).
- **Phone:** opens on a NOW / NEXT / LATER list grouped by day, driven by the arrows and ticks. A view-only pan-and-zoom map allows ticking steps and opening a dish's checklist and notes, but not moving nodes or drawing arrows.

## Out of Scope
- **Later:** times and oven scheduling, non-recipe task nodes (set the table, buy ice), events that own several slots or dates.
- **Out:** sharing, event templates.
- **Fences:** recipes are not modified by event edits. Dishes in an event must keep behaving as normal meals elsewhere.

## Repository Context
- **Confirmed:** Electron app with an embedded server and SQLite. The same renderer runs as a browser/PWA client over the home network (iPad and phone), so phone use needs the desktop app running. Offline is a draft plan (`docs/plans/offline-mode/offline-mode-plan.md`).
- **Confirmed:** responsive layout is CSS breakpoints only; there is no "is mobile" hook.
- **Confirmed:** a slot is derived from `Meal` rows by date and meal type and can hold several meals. One meal is one dish, with its own copy of instructions, notes, and prep and cook times (`prisma/schema.prisma:11-27`, `src/shared/types.ts:111-148`).
- **Confirmed:** no event or group model exists. `FUTURE(meal-event)` placeholders describing this feature sit in `src/renderer/lib/calendar.ts:171`, `src/shared/menu-export.ts:5`, `src/main/server/lib/schema.ts:565`, `src/renderer/components/meal-plan/SlotParts.tsx:222`, and `src/renderer/components/meal-plan/use-meal-undo-redo.ts:23`.
- **Confirmed:** steps are plain strings with no identity or done-state (`src/shared/types.ts:414`), so step ticks and step-anchored arrows need new data.
- **Confirmed:** no canvas, node-graph, or drag-and-drop library; slot drag is custom pointer code (`src/renderer/components/meal-plan/use-slot-drag.ts`). Undo is a per-meal action stack. Schema changes are hand-written SQL run at startup (`src/main/server/lib/schema.ts`).
- **Confirmed:** `ModalShell` (`src/renderer/components/ui/ModalShell.tsx`) is the shared modal, with a width prop but no full-screen mode.
- **Unknown:** whether any existing overlay is canvas-sized, and whether grocery lists and menu export read event dishes as normal meals.

## Acceptance Criteria
- I can create an event in a slot, add several dishes, and see it on the calendar with progress.
- Opening it on desktop gives a large canvas where I can arrange nodes, draw arrows (including from a specific step), and edit each checklist.
- Editing an event checklist leaves the recipe unchanged.
- Ticking a step on one device shows on the other. Ticking the anchored step moves the dependent dish into NOW/NEXT.
- On a phone I get the day-grouped list by default and a view-only map I can pan, zoom, and tick from.
- Steps tagged for earlier days appear under the right day and as a marker on the calendar.
- Dish details can be shown and hidden.

## Assumptions and Decisions
- **Settled:** everything under In Scope and Out of Scope above.
- **Assumption (not blocking):** phone use over the home network with the desktop app running is acceptable for cook day.
- **Assumption (blocking for planning):** grocery lists and menu export keep working for event dishes.
- **Open (blocking):** odd states: recipe edited after its steps were copied, dish with arrows removed, arrows forming a loop, and an event moved, duplicated, deleted, or undone.
- **Open (not blocking):** near-full-window by default versus an expand button; exactly which details show/hide covers; whether to build the canvas or adopt a library (a planning decision).

## Authorization and Handoff
- **Limits:** brainstorm only. Nothing is authorized to be built.
- **Ready for planning:** yes, once scope-shaper has resolved the blocking open items.

## Ledger
- **Settled:** the canvas serves planning ahead and cook day equally; first version is the full canvas plus list, not the list-only cut.
- **Leaning:** none.
- **Open (not blocking):** whether ticks made in the phone map and list need any conflict handling when two devices are open at once.
- **Parked:** a pre-mortem round on odd states was offered and skipped; an advisor review was offered and not run.
- **Assumptions:** an event has exactly one home slot; the phone list's NOW/NEXT order can be derived from arrows and ticks alone, without times.
