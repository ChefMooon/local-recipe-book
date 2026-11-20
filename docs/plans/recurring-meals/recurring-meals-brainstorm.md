---
name: recurring-meals
type: brainstorm
status: COMPLETED
ready_for_planning: yes
created: 2026-11-11
plans:
  - docs/plans/recurring-meals/recurring-meals-orc-plan.md
---
# Brainstorm Scope: Recurring Meals

## Goal
- Let someone planning meals create a meal (or a whole event) that repeats on a pattern, instead of adding it by hand on every date.
- Covers both original checkboxes as one feature: an open pattern ("recurring") and a bounded one ("for a certain amount of time"). Every run has an end.
- It matters for routines (weekday breakfasts, a weekly dinner) and for batch cooking or leftovers across several days.

## In Scope
- **Model:** a repeat stamps independent, ordinary meals onto each date. The copies share a run tag and show a small badge. Editing or moving one copy never changes the others.
- **Rule builder:** every N days, weeks or months; chosen weekdays; ends on a date or after a number of times.
- **Month-end:** if the day doesn't exist in a month, use that month's last day. Always calculated from the original day, so a run on the 31st gives 28 Feb and then 31 Mar.
- **Size control:** a live summary line ("Creates 26 meals, last on 14 May") and a confirm step for large runs. No fixed maximum.
- **Occupied slots:** copies are added alongside existing meals. The summary says how many target slots already hold a meal.
- **Entry points:** a Repeat section, collapsed by default, in the create dialog and in the Duplicate dialog. The Edit dialog is unchanged.
- **Repeating an existing meal:** the original joins the run (tag and badge).
- **Remove the rest of this run:** removes copies dated after the one you're on, including copies that were edited or moved.
- **Undo:** creating a run is one undo step; removing the rest of a run is one undo step; removing a single copy is an ordinary undo. A copy restored by undo keeps its run tag.
- **Events:** a whole event can be repeated, copying the group and its dishes to each date. A single dish inside an event can also be repeated as plain meals.
- **Offline:** repeat is unavailable when the meal plan is locked offline, the same as every other meal plan change.
- **Prep lists and stats:** every copy counts as a real meal, so prep quantities multiply.

## Out of Scope
- A linked series: no "this one / all following / all" on edit or drag, and no runs without an end.
- A Repeat section in the Edit dialog.
- Creating or queueing repeats while offline.
- Skipping occupied slots, or a per-run toggle for it.
- A hard cap on run size.
- Changing how grocery items link to meals.

## Repository Context
- **Confirmed:** commit 83a4dd0 added comment-only FUTURE markers (`recurring-meals`, `repeat-for-duration`, `meal-event`); there is no prep code and no recurrence field. Several markers assume a "whole series" choice on edit and drag (SlotParts.tsx:223, use-slot-drag.ts:30), which this scope drops. Other markers: meal-service.ts:1038-1041 and :1525, meal-plan.tsx:2064-2065, use-meal-undo-redo.ts:21-22, schema.ts:563-564, data-management-schemas.ts:436, grocery-service.ts:136, prep-list-service.ts:20, calendar.ts:797-799, menu-export.ts:4, change-event-bus.ts:3.
- **Confirmed:** a meal is one row with a date, meal type and sort order (prisma/schema.prisma:11-44); a slot is derived from those and can hold several meals. There is no series, rule or event field.
- **Confirmed:** each creation is one request (POST /api/meals, meal-service.ts:1042) and one undo step. There is no bulk create, and the grouped undo action (use-meal-undo-redo.ts:127) can't contain creates or deletes. The undo stack holds 50 steps (:143).
- **Confirmed:** undoing a delete recreates the meal with a new id (rebindMealId, :149).
- **Confirmed:** new meal fields must be optional, and added in the Prisma schema, the hand-written startup SQL, the table rebuild, and the strict archive import schema.
- **Confirmed:** prep lists key on meal ids, stats count rows, and grocery items link to a meal only by a free-text label.
- **Confirmed:** the offline plan (docs/plans/offline-mode/offline-mode-plan.md, Phase 13, :586-593) makes the meal plan read-only offline (Add Meal, Undo and Redo locked via `writesLocked`); the offline queue covers grocery only.
- **Confirmed:** the event-canvas brainstorm (docs/plans/meal-events-canvas/meal-events-canvas-brainstorm.md) is a draft. An event is a named group around the meals in one slot on one date (:17); multi-date events are "later" (:26); what happens when an event is duplicated is an open blocker there (:53); it never mentions repetition.
- **Unknown:** how the Duplicate dialog works today; whether a slot can hold two events; whether slots have a size limit.

## Acceptance Criteria
- From the create dialog, expanding Repeat and choosing a pattern creates the right meals on the right dates, and the summary line matched the result before confirming.
- From the Duplicate dialog, an existing meal can be repeated, and the original shows the run badge afterwards.
- A monthly run started on the 31st lands on the last day of shorter months and returns to the 31st afterwards.
- Changing one copy leaves all others untouched.
- "Remove the rest of this run" removes only later copies, including edited or moved ones.
- One undo removes a freshly created run; one undo restores a removed remainder; a restored copy is still part of its run.
- Repeating an event produces the event with its dishes on each date.
- When offline, the Repeat controls can't be used.
- Older archives still import, and existing undo history still works.

## Assumptions and Decisions
- **Settled:** copies with a run tag; full rule builder; summary plus confirm with no cap; whole events repeatable; one feature built after offline mode and the event canvas; create and Duplicate as entry points; add alongside on occupied slots; month-end shifts to the last day; edited and moved copies stay in the run; copies count fully in prep lists and stats; the three undo cases.
- **Assumption:** the original joins the run when repeating through Duplicate.
- **Assumption:** event repeat starts from the event's own duplicate action.
- **Assumption:** a dish inside an event can be repeated on its own as plain meals.
- **Open, blocking for the event part:** what duplicating an event copies (dishes, canvas layout, steps, arrows). This belongs to the event-canvas feature.
- **Open, not blocking:** what happens when a repeated event lands on a slot that already has an event.
- **Open, not blocking:** how very large runs behave (hundreds of meals created or undone at once).
- **Accepted risk:** if the event canvas slips or changes, the whole feature slips with it.

## Authorization and Handoff
- Nothing is authorised to build. No commits and no changes to the event-canvas or offline plans.
- Ready for planning: yes for the meal part; the event part is blocked until the event-canvas feature defines event duplication.

## Ledger
- **Settled:** see Assumptions and Decisions.
- **Leaning:** none outstanding.
- **Open:** event duplication definition (blocking for events); two events in one slot (not blocking); very large run behaviour (not blocking).
- **Parked:** a two-phase split (meal repeat first, event repeat later) was offered and declined in favour of one feature after the event canvas; a hard cap and a "limit how far ahead" rule were offered and declined; simpler pattern sets (days in a row only, days in a row plus weekly) were offered and declined.
- **Assumptions:** the three listed above; none were verified against the code.
