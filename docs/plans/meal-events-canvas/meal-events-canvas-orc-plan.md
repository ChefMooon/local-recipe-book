---
name: Meal Events Canvas
type: orc-plan
status: COMPLETED
source_brainstorm: docs/plans/meal-events-canvas/meal-events-canvas-brainstorm.md
planner: opus/medium
implementer: claude sonnet/medium
dispatch: ctx_5c7a1d4b404e
created: 2026-11-20
phases: 13/13
size: XL
files: 53
plan_time: ~10m43s
plan_usage: +14% session, +1% weekly (approximate)
impl_time: ~1h45m (incl. rate-limit pause and 2 fix rounds, approximate)
impl_usage: claude session ~+48% (approximate)
models: [claude/sonnet, claude/haiku, codex/gpt-6.1-terra]
---
# Plan: Meal Events Canvas

## Plan (approved)

NEEDS (none block the plan; each changes one step. Each phase opens with a "verify first" step and a fixed fallback):
1. Whether `src/main/server/services/meal-service.batch.test.ts` runs against a real SQLite database or a mocked Prisma client (decides test style for P2 and P4).
2. The markup of the Week and Day view day headers (P7 needs it for the reminder chip).
3. Whether `SlotActionMenu` is rendered for slots with only one meal.
4. Whether `writesDisabled` is already available inside `src/renderer/pages/meal-plan.tsx`.
5. How `GET /meals` serializes `Meal.date`, and the name of the day-key helper in `src/renderer/lib/calendar.ts` that `createMealSlots` uses.
6. The exact file for `ApiPaths` under `src/shared/api/constants` (file or folder with `index.ts`).
7. Whether `src/renderer/lib/query-invalidation.test.ts`, `change-event-bus.test.ts` or `sync.test.ts` list every `ChangeEntity` value (ripple tests if so).
8. The z-index of the Radix toast viewport (if below 1060, toasts hide behind the overlay).
9. The value of the dark-theme `--text-muted` token.

### Summary
Meal events are built as four new tables. Each event belongs to one (date, mealType) slot and links to ordinary `Meal` rows by `mealId`. Each dish gets its own copy of the meal's steps when it joins. The server is the only authority for loop checks and for keeping events in step with slot changes. One shared pure module works out locks, progress, NOW/NEXT/LATER and reminder days. The renderer adds a full-window overlay with an SVG canvas built on pointer events, a phone list and a read-only map. No new dependencies.

### Overview

| id | goal | files | steps | parallel_safe | effort | size |
|---|---|---|---|---|---|---|
| P1 | Shared types, zod schemas, pure graph logic | 5 | 6 | no | medium | M |
| P2 | DB tables, Prisma models, meal-event-service, ChangeEntity | 6 | 9 | no | medium | L |
| P3 | HTTP routes, app mount, ApiPaths | 4 | 5 | no | low | M |
| P4 | Hook events into meal-service (move/swap/delete/reorder/update) and archive replace | 3 | 7 | yes (with P3) | medium | M |
| P5 | Renderer data layer, invalidation, media-query hook | 5 | 6 | no | medium | M |
| P6 | Slot event header, reminder marker, create-event modal | 5 | 5 | yes (with P4, P8) | medium | M |
| P7 | Wire into Week/Day/Month views, SlotActionMenu, meal-plan page | 5 | 7 | no | medium | M |
| P8 | Canvas geometry, viewport hook, SVG arrows | 4 | 5 | yes | medium | M |
| P9 | Plan overlay shell, canvas render, dish nodes, ticking | 5 (+1 shared) | 8 | no | medium | L |
| P10 | Checklist editing, day tags, details toggle, add/remove/reset dish, confirm panel | 3 (+2 shared) | 7 | no | medium | M |
| P11 | Node move, arrow drawing, keyboard connect/move | 3 (+2 shared) | 7 | no | medium | M |
| P12 | Phone NOW/NEXT/LATER list, read-only map, dish sheet, view switch | 3 (+1 shared) | 6 | no | medium | M |
| P13 | Undo-delete relink (new meal ids) | 2 (+1 shared) | 4 | yes (with P10-P12) | low | S |

`Size XL · 13 phases · ~53 files · 4 parallel_safe · longest chain P1 → P2 → P3 → P5 → P6 → P7 → P9 → P10 → P11 → P12 · risk high (new tables plus changes to meal-service delete/move paths, a hand-built canvas, several unverified repo facts)`

### Design decisions

**Data model.** New tables only. No new `Meal` columns, so `rebuildMealTable` and archive import of old `.lrb` files stay safe.
- `MealEvent`: `id`, `name` (1-80 characters), `date` DATETIME NOT NULL, `mealType` TEXT NOT NULL, `notes` TEXT NULL, `createdAt`, `updatedAt`. Index on (`date`, `mealType`). Why: a slot is not a table, so the event stores its own slot key.
- `MealEventDish`: `id`, `eventId`, `mealId` TEXT NULL, `orphanedAt` DATETIME NULL, `posX` REAL NULL, `posY` REAL NULL, `detailsVisible` INTEGER 0/1 default 0, `sortOrder` INTEGER, `createdAt`. Index on `eventId`. Partial unique index on `mealId` WHERE `mealId IS NOT NULL`. Why: a meal belongs to at most one event; an orphaned dish has a NULL `mealId`.
- `MealEventItem`: `id`, `eventId`, `dishId`, `text` (1-500 characters), `sortOrder`, `dayOffset` INTEGER default 0 (allowed 0-7), `doneAt` DATETIME NULL, `createdAt`, `updatedAt`. Indexes on `dishId` and `eventId`. Why: stable item ids; `doneAt` gives last-write-wins ticks.
- `MealEventArrow`: `id`, `eventId`, `sourceDishId`, `sourceItemId` NULL, `targetDishId`, `createdAt`. Unique on (`sourceDishId`, `targetDishId`). Index on `eventId`. Why: one arrow per dish pair; changing the anchor step is a PATCH.
- **No FK constraints** on the new tables. All cascades happen explicitly in service code inside the same transaction. Why: whether `foreign_keys` is ON is unknown.
- New models also go in `prisma/schema.prisma` with `@default(cuid())`. The partial unique index exists only in the SQL in `schema.ts`.

**Membership and the odd states (the blocking items, all decided here):**
- **Joining.** Creating an event wraps the meals in the slot you tick in the dialog (all ticked by default). Meals added to the slot later do **not** join on their own; the plan lists "In this slot, not in the event" with an Add action. Why: there are many meal-create paths and auto-join on all of them is risky.
- **Copy on join.** A dish's checklist is copied from `Meal.instructionsJson`: blank lines dropped, `dayOffset` 0. Never synced again. Editing the recipe or the meal leaves the checklist alone. **Reset checklist** (with confirmation) copies the meal's current steps again. Arrows anchored on steps that get removed switch to starting from the whole dish.
- **Live fields.** Dish name, notes, description, servings and prep/cook time are read live from the Meal when the graph is fetched.
- **Removing a dish** (confirmed). Deletes its items and every arrow into or out of it. The meal stays on the calendar.
- **Deleting a step that anchors arrows.** Those arrows switch to `sourceItemId = NULL` (whole dish). No confirmation.
- **Loops.** Self-arrows and duplicate arrows are rejected, and so is any arrow that would close a cycle. The server checks with `wouldCreateCycle` and answers 409. The cycle check counts arrows on orphaned dishes too, because those can be relinked later. The client uses the same function to disable invalid targets. If bad data ever contains a cycle, the derivation ignores the arrows in it.
- **Slot move (`applySlotBatchAction` move).** The event moves with the slot, in the same transaction. If the target slot already has an event, the move is rejected with 409: "That slot already has an event. Swap the slots instead."
- **Slot swap.** The events swap date and mealType.
- **Undoing a slot batch** replays the reverse batch, so the event follows.
- **Moving one meal out of the event's slot** (update, reorder, bank transfer). Its dish becomes **orphaned**: `mealId = NULL`, `orphanedAt = now`, items and arrows kept. While orphaned it is hidden and its arrows are ignored. If the same meal id returns to the event's slot within 24 hours, it relinks automatically (this makes undo of a single move work).
- **Deleting a meal** (single, batch, run removal). Its dish is orphaned in the same transaction.
- **Undoing a delete** recreates the meal with a **new id**. The undo action carries the `eventDishId` snapshot and calls `POST /meal-events/dishes/:dishId/relink`. The server accepts only if the dish is orphaned and the new meal is in the event's slot; otherwise 409 and the renderer shows a toast.
- **Orphan cleanup.** Orphans older than 24 hours are deleted (dish, its items, arrows touching it) at the start of `listEventsInRange` and `getEventGraph`. Why: undo stacks are in memory only, so after a day nothing can relink; avoids touching bootstrap.
- **Duplicate and repeat.** Copies are plain meals. Events are never duplicated. A copy placed in the event's slot shows up under "not in the event".
- **Deleting an event** (confirmed). Deletes the event, its dishes, items and arrows. Meals stay. Not on the meal undo stack.
- **Event edits** (ticks, arrows, checklist edits, layout) are not undoable in v1.
- **Archive.** **Deferred.** Export leaves events out; import ignores them. A "replace" import deletes all four event tables inside the same transaction, before `tx.meal.deleteMany()`, so no orphans remain. Why: unknown whether meal ids survive import; optional sections can come in v2 without breaking anything. Flagged under Risks.
- **Menu export, grocery, prep.** Unchanged. They read `Meal` rows. Ordering the menu by graph order is deferred.

**Derivation.** Pure module `src/shared/meal-event-graph.ts`. Works on `YYYY-MM-DD` keys with UTC string date maths; no times.
- **Arrow satisfied.** If it has an anchor step, that step is done. Otherwise every item of the source dish is done. A source dish with no items counts as done, and so does an orphaned or missing source.
- **Locked.** A dish is locked if **any** arrow into it is unsatisfied (AND rule).
- **Due date.** `due(item) = eventDate - dayOffset`. `activeDate` is the earliest due date among undone items.
- **Status of each undone item:** dish locked -> **LATER**, with `blockedBy` naming the source dish and step; unlocked, due on `activeDate`, first undone item of its dish by `sortOrder` -> **NOW**; unlocked, due on `activeDate`, not first -> **NEXT**; unlocked, due after `activeDate` -> **LATER**.
- **Output.** Day groups sorted by date, each with `isOverdue` (date < today), `isToday`, `isEventDay`; items in NOW, NEXT, LATER order, then dish `sortOrder`, then item `sortOrder`. Done items listed per day separately.
- **Progress** = done items / total items across live dishes.
- **Reminders.** For each `dayOffset > 0` with undone items, a count. The renderer turns these into dates with its own day-key helper.
- **Auto layout.** Column = longest-path depth, row = order within the column. `x = col*340`, `y = row*280`. Used when `posX` is null and by **Tidy layout**.

**API.** Route file `src/main/server/routes/meal-events.ts`, exported `mealEventsRoutes`, mounted at `/api`. Bodies zod-validated. Responses `{data}`. Errors `{error}` with 400 (validation), 404 (not found), 409 (conflict).
- `GET /meal-events?from&to`: list of `MealEventSummary { id, name, date, mealType, dishes:{dishId,mealId}[], doneCount, totalCount, undoneByOffset: Record<number,number> }`.
- `GET /meal-events/:id`: `MealEventGraph { event, dishes (live, with joined meal fields), items, arrows, availableSlotMeals:{id,name}[] }`.
- `POST /meal-events {date, mealType, name, mealIds?}` (without `mealIds`, all meals in the slot).
- `PATCH /meal-events/:id {name?, notes?}` and `DELETE /meal-events/:id`.
- `POST /meal-events/:id/dishes {mealIds}` and `DELETE /meal-events/:id/dishes/:dishId`.
- `PATCH /meal-events/:id/dishes/:dishId {posX?, posY?, detailsVisible?}` and `PATCH /meal-events/:id/layout {positions:[{dishId,posX,posY}]}`.
- `POST /meal-events/:id/dishes/:dishId/reset-checklist` and `POST /meal-events/dishes/:dishId/relink {mealId}`.
- `POST /meal-events/:id/dishes/:dishId/items {text, dayOffset?, afterItemId?}` and `PATCH /meal-events/:id/dishes/:dishId/items/reorder {itemIds}`.
- `PATCH /meal-events/:id/items/:itemId {text?, dayOffset?, done?}` and `DELETE /meal-events/:id/items/:itemId`.
- `POST /meal-events/:id/arrows {sourceDishId, sourceItemId?, targetDishId}`, `PATCH /meal-events/:id/arrows/:arrowId {sourceItemId: string|null}`, `DELETE /meal-events/:id/arrows/:arrowId`.

**Ticks and concurrency.** A tick is a PATCH on one item: `done:true` sets `doneAt = now` only if null (repeats change nothing); `done:false` sets it to null. Last write wins. No whole-graph PUT. The renderer updates the graph cache optimistically and rolls back on error. Node positions are PATCHed only on pointerup, or after 400 ms with no keyboard movement.

**Sync.** Add `"mealEvent"` to `ChangeEntity`. Every service mutation calls `publishCommittedChange("mealEvent", action, eventId)`. In `ENTITY_TO_QUERY_KEYS`: `mealEvent: ["meal-events"]`; add `"meal-events"` to the `meal` entry (meal moves and deletes change events, and meal-service publishes only `"meal"`); add `"meal-events"` to `DATA_MANAGEMENT_QUERY_KEY_PREFIXES`. Query keys: `["meal-events","range",from,to]` and `["meal-events","graph",id]`. While the overlay is open, the graph query also refetches every `LIST_REFETCH_INTERVAL_MS`.

**Offline fence.** When `writesDisabled` is set, ticks and edits are off and the overlay shows a message. Meal-event queries are **not** added to the offline snapshot allowlist in v1. Ticking offline is not supported on any tier.

**Canvas approach.** Built in-house: a transformed HTML node layer plus an SVG arrow layer, driven by pointer events. `touch-action:none` on the surface. Drag the background to pan; wheel zooms around the cursor; two-finger pinch zooms; scale limited to 0.4-2. Dragging a node by its handle moves it; dragging from a port draws an arrow. No library. Why: graphs are small (fewer than 30 nodes), the repo has no graph library, and the dependency surface stays small. Calendar HTML5 drag-and-drop and `MealPlanDragPayload` are **unchanged**; dish nodes never use calendar drag.

**Phone detection.** New hook `src/renderer/lib/use-media-query.ts` with `useMediaQuery(query)` and `useIsPhone()` = `(max-width: 600px)`. At 600px or less the plan opens in List and the map is read-only. Above 600px it opens in Canvas with full editing. The List view is available at every size. Why: 600 is an existing breakpoint, and tablets need editing.

**Overlay.** A new full-window overlay, not a ModalShell variant, following the `MenuPrintExportModal.tsx:604` precedent: `fixed inset-0`, `z-[1060]`, its own focus trap, scroll lock and focus restore. Always full window (Electron's minimum width is already 900px, so an expand button adds nothing). Open state lives in the `?event=<id>` search param on the meal plan page, so Back closes it on a phone and the URL can be deep-linked. Confirmations and errors are drawn **inside** the overlay (`EventConfirmPanel` with `role="alertdialog"`, and an inline error banner), because AlertDialog (z 1002), ModalShell (z 1000) and possibly the toast viewport sit beneath z 1060.

**Calendar integration.**
- `SlotEventHeader` renders in Week and Day views as a **sibling before** `div.weekSlotStack`, outside its drop props. If the slot has an event but no meals, it renders above `SlotEmpty`.
- `SlotParts`, `SlotMealCard`, drag `data-*` attributes and aria are untouched, so the pinned tests keep passing.
- Month view: a non-interactive `span.monthEventMarker` inside the cell button. `buildMonthCellAriaLabel` gains an optional `eventInfo` parameter.
- Week and Day reminder chip: see P7.

**UI spec**
- **Source.** The project has no DESIGN.md. `docs/STYLE-GUIDE.md` v1.2 serves as the design system, per `.github/copilot-instructions.md`. No DESIGN.md phase is planned. Platform: Electron desktop (Windows primary) plus LAN browser/PWA. Styling: Tailwind 3 + CSS Modules.
- **Tokens and theme.**
  - Overlay background `var(--background)`. Nodes, toolbar and sheet `var(--card)` (dark: `var(--card-elevated)` for the selected node). Day headers and chips `var(--muted)`. Structural borders `var(--border)`. Selected and focus `var(--ring)`.
  - NOW marker and the slot header's left stripe `var(--accent)`. Satisfied arrow solid 2px `var(--primary)` (`var(--green)` in light). Pending arrow dashed 2px `var(--text-muted)`. Selected arrow 3px `var(--accent)`. Destructive `var(--destructive)`.
  - Shadows `var(--shadow)`, `var(--shadow-lg)` (sheet). Radius: nodes 16px, controls 10px, chips 20px.
  - Typography: overlay title Georgia 1.4rem 700 (proposal; page titles are 2rem but the header is compact; alternative 1.6rem). Eyebrow per the style guide. Body system-ui 0.9rem. Chips 0.8125rem in `var(--text)`. Muted text at least 0.875rem.
  - Both themes from tokens only. No hard-coded colours.
- **Components, reused.** `components/ui/button.tsx` (variant `ghost`, size `icon`), `ui/tooltip.tsx`, `ui/icon.tsx` and `lib/icon-registry.ts` (Phosphor), `ui/ModalShell.tsx` (only for `CreateMealEventModal`), `ui/input.tsx`, `ui/textarea.tsx`, `settings/SegmentedControl.tsx` (Canvas/List switch), checkbox row pattern from `grocery-list/ItemRow.tsx`, `lib/safe-area.ts` for sheet padding.
- **Components, created** (under `src/renderer/components/meal-plan/`): `SlotEventHeader.tsx` (also exports `EventReminderMarker`), `CreateMealEventModal.tsx`, `slot-event.module.css`; in `event/`: `MealEventPlanOverlay.tsx`, `EventCanvas.tsx`, `DishNode.tsx`, `DishChecklist.tsx`, `EventArrows.tsx`, `ConnectMenu.tsx`, `EventNowList.tsx`, `DishSheet.tsx`, `EventConfirmPanel.tsx`, `canvas-geometry.ts`, `use-canvas-viewport.ts`, `event-plan.module.css`. The giant `meal-plan.module.css` is **not** touched (its class names are pinned by a test).
- **Layout and sizes.** Overlay: 56px header (eyebrow "Event plan · {date} · {meal type}", title, progress, switch, close); 48px toolbar for canvas and edit actions; then the view. Phone (600px or less): header wraps to two rows; toolbar shows only zoom, fit and list/map. Node 280px wide, auto height, details collapsible. At the 900x600 minimum the toolbar never wraps; extra actions fold into a "More" menu below 1024px. Phone list: single column, max 640px, centred. Dish sheet at the bottom, max height 80dvh, safe-area bottom padding. Slot header: one line, truncated name, plus progress and an "Open plan" button.
- **States.** Node: default; hover (border `var(--text-muted)`); focus-visible (green ring); selected (2px `var(--ring)`); dragging (`var(--shadow-lg)`). Locked node: dashed border, Lock icon, text "Waiting on {dish}[: {step}]". Done node: CheckCircle icon, text "Done", green left stripe. Pending save: "Saving..." in an aria-live region; error: inline banner "Couldn't save. Try again." Checkbox row: default, checked (struck-through plus check), disabled (offline/read-only), pending (optimistic). Port: hover, active-drag, drop target valid (ring) or invalid (not-allowed cursor plus tooltip "Would create a loop"). Arrow: pending dashed, satisfied solid, selected. Empty event: "No dishes yet" plus the slot's meals. Empty checklist: "No steps. Add one below." Loading: skeleton nodes. Fetch error: banner with Retry.
- **Interaction.** Opening sends focus to the close button. Escape closes the top-most layer first (confirm, sheet, menu, overlay). Tab wraps. Focus returns to the "Open plan" button; page scroll locked. Keyboard order: header, toolbar, nodes (by `sortOrder`), and inside each node: Move handle, Show details, Connect, More, checkboxes, step menus, Add step. On the Move handle: arrow keys move 16px, Shift+arrow 64px; focusing a node outside the viewport pans to it (instant under reduced motion). Canvas surface focused: `+`/`-` zoom, `0` fits. Arrows without a pointer: Connect (ConnectMenu) picks the target dish and "Start from" (Whole dish, or a step), lists incoming and outgoing arrows each with a "Remove arrow" icon button. Destructive actions confirmed in `EventConfirmPanel`: remove dish, delete event, reset checklist. Deleting a step is not confirmed.
- **Accessibility (WCAG 2.2 AA).** Nothing by colour alone: locked = icon + text + dashed border; arrow state by dash pattern; NOW/NEXT/LATER have text headings. Icon controls at least 32px hit area (`min-h-8 min-w-8`), phone checkbox rows at least 44px; every icon-only button has `aria-label` and a tooltip that also shows on keyboard focus. Nodes are `role="group"` with `aria-label` "{dish}, {done} of {total} steps done[, waiting on {dish}]". The SVG is `aria-hidden`; its information is available through ConnectMenu. Progress announced via `aria-live="polite"` on tick. With `prefers-reduced-motion`: no animated pan/zoom and no entry fade. Text contrast at least 4.5:1, borders and indicators at least 3:1 (dark `--text-muted` unverified; NEEDS 9).
- **Microcopy.** Slot menu: "Plan as event" / "Open event plan". Create modal: title "Plan as event", field "Event name" (placeholder "e.g. Christmas Dinner"), "Dishes", primary "Create event". Slot header: "{n}/{m}" with aria "{n} of {m} steps done", button "Open plan". Toolbar: "Add dish", "Show all details" / "Hide all details", "Tidy layout", "Zoom in", "Zoom out", "Fit to screen", "Rename event", "Delete event". Day tags: "Event day", "Day before", "{n} days before". List: headings "Overdue · {date}", "Today · {date}", "Event day · {date}"; sections "Now", "Next", "Later"; "Done ({n})"; "Waiting on {dish}: {step}". Offline: "You're offline. Ticking is paused until you reconnect." Confirm remove dish: "Remove {dish} from {event}? Its event checklist and {k} arrows will be deleted. The meal stays on your calendar." Button "Remove dish". Confirm delete event: "Delete {event}? The plan, checklists and arrows will be deleted. The {n} meals stay on your calendar." Button "Delete event". Confirm reset: "Replace {dish}'s checklist with its current steps? Edits and ticks for this dish will be lost." Button "Reset checklist". Relink failure toast: "Meal restored, but it couldn't rejoin {event}."

### Phases

**P1 Shared contract and pure logic.** depends_on: none. parallel_safe: no. Effort medium.
- Owns (create): `src/shared/meal-event-types.ts`, `src/shared/schemas/meal-event-schemas.ts`, `src/shared/schemas/meal-event-schemas.test.ts`, `src/shared/meal-event-graph.ts`, `src/shared/meal-event-graph.test.ts`.
- Steps:
  1. Write the types `MealEvent`, `MealEventDishView`, `MealEventItem`, `MealEventArrow`, `MealEventGraph`, `MealEventSummary` and `TaskStatus = "now"|"next"|"later"`, matching the API section.
  2. Write a zod schema for each request body. Limits: name 1-80, text 1-500, dayOffset integer 0-7, ids non-empty strings. `sourceItemId` nullable on PATCH. Use `.strict()`.
  3. Write the graph functions: `wouldCreateCycle`, `isArrowSatisfied`, `getDishStates`, `getEventProgress`, `deriveTaskList(graph, {eventDateKey, todayKey})`, `getReminderOffsets`, `autoLayout`, `addDaysToKey`.
  4. Derivation tests: the AND rule; anchored versus whole-dish arrows; empty dish counts as done; orphan or missing sources ignored; defensive cycle ignored; NOW is the first undone item per unlocked dish on `activeDate`; ticking the anchored step moves the target from LATER to NOW/NEXT; overdue and today flags; ordering.
  5. `wouldCreateCycle` tests: self-arrow, two-node loop, three-node loop, valid diamond.
  6. Schema tests: valid and invalid bodies.
- Acceptance: all exports typed; tests cover every rule in Design decisions.
- Checks: `npx vitest run src/shared/meal-event-graph.test.ts src/shared/schemas/meal-event-schemas.test.ts`, `npm run lint`, no new typecheck errors.

**P2 DB, service, change entity.** depends_on: P1. parallel_safe: no. Effort medium. Size L.
- Owns: modify `src/main/server/lib/schema.ts`, `prisma/schema.prisma`, `src/main/server/services.ts`, `src/main/server/services/change-event-bus.ts`. Create `src/main/server/services/meal-event-service.ts` and `meal-event-service.test.ts`.
- Ripple tests: `change-event-bus.test.ts` and `src/main/server/sync.test.ts` if they list entities (NEEDS 7); `lib/bootstrap.test.ts` if it counts schema statements.
- Steps:
  1. Verify NEEDS 1 and NEEDS 5.
  2. Append the four `CREATE TABLE IF NOT EXISTS` statements and indexes (including the partial unique index on `MealEventDish("mealId") WHERE "mealId" IS NOT NULL`) to `SCHEMA_STATEMENTS`, in the existing table style.
  3. Replace the marker at `schema.ts:564` with a pointer to these tables.
  4. Add the four Prisma models (no relations); run `npm run db:generate`.
  5. Add `"mealEvent"` to `ChangeEntity` and update the marker at line 4.
  6. Implement the service. Public functions: `listEventsInRange`, `getEventGraph`, `createEvent`, `updateEvent`, `deleteEvent`, `addDishes`, `removeDish`, `updateDish`, `updateLayout`, `resetDishChecklist`, `relinkDish`, `addItem`, `updateItem`, `deleteItem`, `reorderItems`, `addArrow`, `updateArrow`, `deleteArrow`. Transaction helpers (do not publish): `moveEventsForSlotBatchInTx(tx, {kind:"move"|"swap", from, to})` (throws a conflict when moving onto a slot that has an event); `orphanDishesForMealsInTx(tx, mealIds)`; `reconcileMealMembershipInTx(tx, mealIds)` (orphan if the meal left the slot, relink if it returned within 24 hours); `purgeAllEventsInTx(tx)`. Every rule from Design decisions applies. Multi-row writes run in `$transaction`. Match slots with the same date normalization and where clause that `applySlotBatchAction` uses. Throw typed `MealEventConflictError` and `MealEventNotFoundError`.
  7. Each public mutation calls `publishCommittedChange("mealEvent", action, eventId)`, or uses reserve/emit inside a transaction.
  8. `purgeStaleOrphans()` (older than 24 hours) runs at the start of `listEventsInRange` and `getEventGraph`.
  9. Export the singleton from `services.ts`.
- Tests: creation copies steps and the meal's instructions stay unchanged after an item edit; cycle, self and duplicate arrows return a conflict; removing a dish deletes its arrows; deleting an anchoring item switches the arrow to whole dish, as does reset for removed steps; tick idempotency (`doneAt` kept); orphan, relink, mismatched relink, purge after 24 hours (inject a clock); slot-batch move and swap helpers. Use the harness from NEEDS 1; if Prisma is mocked, assert the calls.
- Acceptance: tables created on a fresh DB and again on an existing one (idempotent); all service rules tested.
- Checks: `npm run db:generate`, `npx vitest run src/main/server/services/meal-event-service.test.ts src/main/server/services/change-event-bus.test.ts src/main/server/sync.test.ts src/main/server/lib/bootstrap.test.ts`, lint, no new typecheck errors.

**P3 Routes.** depends_on: P2. parallel_safe: no. Effort low.
- Owns: create `src/main/server/routes/meal-events.ts` and `routes/meal-events.test.ts`. Modify `src/main/server/app.ts` and the `ApiPaths` module (NEEDS 6).
- Steps: (1) add `ApiPaths.mealEvents` constants; (2) implement every endpoint with `safeParse`, mapping typed errors to 404/409 as `{error}`; (3) mount with `app.route("/api", mealEventsRoutes)`; (4) tests in the `meals.reorder.test.ts` style (`vi.mock('../services.js')`, `app.request`) covering 200, 400, 404, 409 for create, tick, addArrow and relink.
- Acceptance: every endpoint answers with the documented shapes.
- Checks: `npx vitest run src/main/server/routes/meal-events.test.ts`, lint, typecheck delta.

**P4 Meal-service and archive integration.** depends_on: P2. parallel_safe: yes, alongside P3. Effort medium.
- Owns: modify `src/main/server/services/meal-service.ts` and `src/main/server/services/data-management-service.ts`. Create `src/main/server/services/meal-service.meal-event.test.ts`.
- Ripple tests: `meal-service.batch.test.ts`, `meals.reorder.test.ts` (update mocks if the transaction now calls `mealEventDish`).
- Steps:
  1. In `applySlotBatchAction`, call `moveEventsForSlotBatchInTx` before re-dating meals in the same transaction. Let the conflict error surface as the route's error response.
  2. In `deleteMeal` (run in a transaction, or call before the Prisma delete) and in `deleteMealsInTx`, call `orphanDishesForMealsInTx`. This covers `deleteMealBatch` and `removeRunMeals`/`removeRunMealsAfter`.
  3. In `updateMeal`, `reorderSlotMeals` and any other `meal.update`/`updateMany` in this file that changes `date` or `mealType` (grep for them), call `reconcileMealMembershipInTx` for the affected ids.
  4. In data-management-service, call `purgeAllEventsInTx(tx)` right before `tx.meal.deleteMany()` at about line 2223, and before every other bulk `meal.deleteMany` (grep). Leave import (about line 2468) unchanged.
  5. Test: slot move carries the event; moving onto a slot with an event is rejected and nothing changes; swap swaps the events; delete orphans the dish; single-meal move out and back orphans then relinks; archive replace leaves no event rows.
  6. Regression: `listMealsInRange` output is unchanged for event meals.
  7. Do not add `Meal` fields; the marker at about line 1176 stays.
- Acceptance: grocery, menu and prep inputs unchanged; every odd state behaves as decided.
- Checks: `npx vitest run src/main/server`, lint, typecheck delta.

**P5 Renderer data layer.** depends_on: P1, P3. parallel_safe: no. Effort medium.
- Owns: modify `src/renderer/lib/query-invalidation.ts`. Create `src/renderer/lib/meal-events-api.ts`, `meal-events-api.test.ts`, `src/renderer/lib/use-media-query.ts`, `use-media-query.test.ts`.
- Ripple tests: `query-invalidation.test.ts` if it exists.
- Steps: (1) update the invalidation map as in Design decisions; (2) fetch wrappers with `fetchJson` and `ApiPaths`; (3) hooks: `useMealEventsInRange(from, to)` (callers pass `to` plus 7 days), `useMealEventGraph(id, {live})` with the refetch interval while open, mutation hooks (`useTickItem` updates `["meal-events","graph",id]` optimistically and rolls back on error; every mutation invalidates `["meal-events"]` on settle); (4) helpers using the calendar day-key helper (NEEDS 5): `findEventForSlot(events, date, mealType)`, `getReminderEntriesForDate(events, dateKey)`, `buildMealEventDishIndex(events): Map<mealId, {eventId, dishId, eventName}>`; (5) `useMediaQuery` (matchMedia plus change listener, SSR-safe default false) and `useIsPhone()` with `PHONE_MEDIA_QUERY = "(max-width: 600px)"`; (6) tests (jsdom, mock `@/lib/api`): optimistic tick and rollback, helper matching, media-query switching via mocked matchMedia.
- Acceptance: hooks return typed data; an SSE `mealEvent` frame invalidates the event queries.
- Checks: `npx vitest run src/renderer/lib`, lint, typecheck delta.

**P6 Slot header, marker, create modal.** depends_on: P5. parallel_safe: yes, alongside P4 and P8. Effort medium. ui: yes.
- Owns (create): `components/meal-plan/SlotEventHeader.tsx` (also exports `EventReminderMarker`), `CreateMealEventModal.tsx`, `slot-event.module.css`, `SlotEventHeader.test.tsx`, `CreateMealEventModal.test.tsx`.
- Steps: (1) `SlotEventHeader` props `{event, onOpen}`: CookingPot icon, name, `{done}/{total}` with aria text, "Open plan" button, accent left stripe plus label; (2) `EventReminderMarker` with `variant: "inline-span" | "button"`, event name and count (span form inside the month cell button; button form opens the plan in List view); (3) `CreateMealEventModal` on ModalShell with name input and slot-meal checkboxes, calls `useCreateMealEvent`, returns the new id via `onCreated(id)`, inline errors including 409 slot-has-event, Submit disabled while pending or name empty; (4) tokens-only styles; (5) tests: role and label queries, progress aria, validation, submit payload.
- UI acceptance: the header reads "Christmas Dinner 5/14 Open plan" in both themes with no truncation overflow; the modal traps focus; Create is disabled with an empty name.
- UI check: covered in P7.
- Checks: `npx vitest run src/renderer/components/meal-plan/SlotEventHeader.test.tsx src/renderer/components/meal-plan/CreateMealEventModal.test.tsx`, lint.

**P7 Calendar wiring.** depends_on: P6. parallel_safe: no. Effort medium. ui: yes.
- Owns (modify): `WeekView.tsx`, `DayView.tsx`, `MonthView.tsx`, `SlotActionMenu.tsx`, `src/renderer/pages/meal-plan.tsx`.
- Ripple tests: `WeekViewDragNav.test.tsx`, `DragPromptPaths.test.tsx`, SlotParts/SlotCharacterization tests, `meal-plan.slot-drop.test.tsx`, `meal-plan-undo.test.tsx`, `meal-plan.offline.test.tsx`, and any MonthView/aria-label tests. They need `@/lib/api` mocks to return `[]` for `/meal-events`. Do not change their assertions.
- Steps: (1) verify NEEDS 2 and 3; (2) in `meal-plan.tsx`, call `useMealEventsInRange` for the view range with `to` extended by 7 days and pass events down; (3) add `openEventPlan(id, view?)` setting `?event=id[&view=list]` via `useSearchParams`, and hold `CreateMealEventModal` state there; (4) Week and Day views render `SlotEventHeader` before `weekSlotStack` (or before `SlotEmpty` when the slot has no meals), outside the drop props; (5) Day reminder chip (`EventReminderMarker` variant `button`, one per event): if the day header is a non-interactive element append inside it, if it is a button insert a sibling `div` row directly after; (6) Month view: span marker plus extended aria via the optional parameter on `buildMonthCellAriaLabel` (star for event day, bell for reminder day); (7) SlotActionMenu: "Plan as event" / "Open event plan" item (if the menu exists only for slots with 2+ meals, accept that for v1).
- UI acceptance: creating an event from the slot menu shows the header with its progress in Week and Day views; the Month cell shows the marker and a screen reader reads the event name; a day before the event with a "Day before" step shows the chip; all pinned drag tests pass unchanged.
- UI check: `npm run dev:web` at 1280px and 900px, light and dark, and at 390px. Otherwise record "visual check not run".
- Checks: `npx vitest run src/renderer/components/meal-plan src/renderer/pages`, lint, typecheck delta.

**P8 Canvas geometry and viewport.** depends_on: P1. parallel_safe: yes. Effort medium.
- Owns (create), in `components/meal-plan/event/`: `canvas-geometry.ts`, `canvas-geometry.test.ts`, `use-canvas-viewport.ts`, `EventArrows.tsx`.
- Steps: (1) pure geometry: `zoomAt(viewport, point, factor)` clamped 0.4-2, `fitToBounds(rects, size, padding)`, `screenToWorld`/`worldToScreen`, `arrowPath(from, to)` as a cubic bezier from right edge to left edge, `portPoint(nodeRect, rowOffset?)`, `panToReveal(viewport, rect, size)`; (2) `use-canvas-viewport` holds `{x, y, scale}` with pointer handlers: background drag pans, wheel zooms around the cursor and prevents default, pinch tracks two pointerIds, `zoomIn`/`zoomOut`/`fit`/`reveal`; honours reduced motion (no transition); (3) `EventArrows` is an `aria-hidden` SVG with an arrowhead `<marker>`, styles from `isArrowSatisfied`, selected arrow gets a midpoint delete button rendered in the HTML layer by the parent; (4) tests for all geometry functions.
- Acceptance: geometry tests pass; the hook has no DOM layout dependency apart from a passed-in container size.
- Checks: `npx vitest run src/renderer/components/meal-plan/event/canvas-geometry.test.ts`, lint.

**P9 Overlay, canvas render, ticking.** depends_on: P7, P8. parallel_safe: no. Effort medium. Size L. ui: yes.
- Owns: create `event/MealEventPlanOverlay.tsx`, `event/EventCanvas.tsx`, `event/DishNode.tsx`, `event/event-plan.module.css`, `event/MealEventPlanOverlay.test.tsx`. Modify `meal-plan.tsx`.
- Steps: (1) overlay portalled to body as `fixed inset-0 z-[1060]` with scroll lock, focus trap, Escape layering, focus restore, header (with progress `aria-live`) and toolbar (zoom, fit, Tidy layout); (2) inline error banner and offline message when `writesDisabled` is set (NEEDS 4); (3) `EventCanvas` props `{graph, readOnly, selectedDishId, onSelect}` renders the transformed node layer plus `EventArrows`, positions from `posX`/`posY` or `autoLayout` when null; (4) `DishNode` shows header (handle, name, progress, lock/done status text), read-only checklist rows with working checkboxes (`useTickItem`), and the day chip; (5) mount the overlay in `meal-plan.tsx` while `?event` is present, closing removes the param; (6) on a 404 show "This event no longer exists" with a Close button; (7) tests: opens with focus on Close, Escape closes, a tick sends PATCH `{done:true}` and updates the UI optimistically, locked node text, `writesDisabled` disables checkboxes; (8) Tidy layout sends `PATCH /layout`.
- UI acceptance: "Open plan" fills the window; nodes and arrows render; ticking updates progress in the header and on the calendar after refetch; ticking in a second browser window shows up through SSE.
- UI check: dev:web at 900x600 and 1440x900, light and dark, plus two windows for the sync test. Otherwise "visual check not run".
- Checks: `npx vitest run src/renderer/components/meal-plan`, lint, typecheck delta.

**P10 Checklist and dish editing.** depends_on: P9. parallel_safe: no. Effort medium. ui: yes.
- Owns: create `event/DishChecklist.tsx`, `event/EventConfirmPanel.tsx`, `event/DishChecklist.test.tsx`. Modify `event/DishNode.tsx`, `event/MealEventPlanOverlay.tsx`, `event/event-plan.module.css`.
- Steps: (1) `DishChecklist` (`readOnly` prop): rows with checkbox and text; step menu (DotsThreeVertical, "Step options") offering Edit text inline (Enter saves, Escape cancels), a "Day" select (Event day / Day before / 2-7 days before), Move up / Move down (reorder endpoint) and Delete step; an "Add step" row at the end; (2) DishNode "Show details" / "Hide details" icon toggle (Eye / EyeSlash) PATCHing `detailsVisible`, details showing meal notes, description, servings and prep/cook time (read-only); (3) DishNode "More" menu: Reset checklist, Remove from event (both confirmed); (4) overlay toolbar: "Add dish" popover listing `availableSlotMeals` with Add buttons (empty: "Add meals to this slot on the calendar first."), "Show all details" / "Hide all details" PATCHing every dish, More: Rename event (inline input) and Delete event (confirmed; closes the overlay on success); (5) `EventConfirmPanel` is `role="alertdialog"` drawn inside the overlay, focus moved to Cancel; (6) tests: edit, add and delete step, change day tag, details toggle, confirm flows send the right requests; (7) recipe safety: edit flows must never call any `/meals` or `/recipes` write endpoint (assert in test).
- UI acceptance: editing a step leaves the meal's steps unchanged in EditModal; day chips show; details show and hide and persist after reload.
- UI check and checks: as in P9.

**P11 Arrows and node movement.** depends_on: P10. parallel_safe: no. Effort medium. ui: yes.
- Owns: create `event/ConnectMenu.tsx`, `event/ConnectMenu.test.tsx`, `event/EventCanvas.test.tsx`. Modify `event/EventCanvas.tsx`, `event/DishNode.tsx`, `event/event-plan.module.css`.
- Steps: (1) pointer drag on the node handle moves the node in world coordinates and PATCHes on pointerup (off when `readOnly`); (2) ports: one on the node header (whole dish) and one per checklist row (anchored); dragging from a port draws a provisional bezier; dropping on a node calls `addArrow`; targets `wouldCreateCycle` rejects show "Would create a loop" and do nothing; (3) Enter on a port opens ConnectMenu with that step preselected; (4) clicking an arrow selects it and shows a midpoint "Remove arrow" icon button, Delete/Backspace on a selected arrow removes it; (5) ConnectMenu lists target dishes (radio; cycle targets disabled with the reason), a "Start from" select, an "Add arrow" button, and the existing incoming and outgoing arrows with remove buttons and an anchor select (PATCH); (6) Move handle keyboard: arrows move 16px, Shift 64px, PATCH after 400 ms idle, focusing a node calls `reveal`; (7) tests: keyboard connect creates the arrow, a cycle target is disabled, a server 409 shows the banner, keyboard move PATCHes, readOnly hides ports and handle.
- UI acceptance: drawing an arrow from a step makes the target show "Waiting on X: step"; ticking that step unlocks it; every arrow action also works by keyboard alone; touch drag works on a tablet-width touch emulator.
- UI check: as in P9, plus touch emulation at 1024px. Checks: as in P9.

**P12 Phone list, map, sheet.** depends_on: P11. parallel_safe: no. Effort medium. ui: yes.
- Owns: create `event/EventNowList.tsx`, `event/DishSheet.tsx`, `event/EventNowList.test.tsx`. Modify `event/MealEventPlanOverlay.tsx`.
- Steps: (1) `EventNowList` renders `deriveTaskList` with today's key from the renderer day-key helper: day sections with headings, Now/Next/Later subsections, rows (44px checkbox, step, dish name, "Waiting on..."), and a "Done ({n})" disclosure button; (2) `DishSheet` is a bottom sheet inside the overlay (`role="dialog"`, labelled, Close and Escape, safe-area padding) showing the dish checklist (tickable, `DishChecklist readOnly`) and details; (3) overlay SegmentedControl "Canvas | List", labelled "Map" instead of "Canvas" on a phone; the default comes from `useIsPhone()`, or from `?view=list` when the reminder chip opened the plan (scroll to that day); on a phone the canvas is `readOnly` and tapping a node header opens DishSheet; (4) tests: grouping and ordering, ticking the anchored step moves the dependent dish's first step into Now, phone default with a mocked matchMedia, readOnly map has no move or connect controls.
- UI acceptance: at 390px it opens on the list; the map pans and pinch-zooms; steps can be ticked in the sheet; a reminder chip opens the list at the right day.
- UI check: dev:web at 390px and 480px, light and dark. Otherwise "visual check not run". Checks: as in P9.

**P13 Undo relink.** depends_on: P9 (for `meal-plan.tsx` order) and P5. parallel_safe: yes, alongside P10-P12. Effort low.
- Owns: modify `components/meal-plan/use-meal-undo-redo.ts`, `use-meal-undo-redo.test.ts`, and `meal-plan.tsx`.
- Steps: (1) add `eventDishId?: string` to `MealSnapshot`; (2) in the hook's `delete` and `batch-delete` undo cases, after the POST that recreates the meal, call relink for each snapshot that has an `eventDishId` using the new id; on a 409 show the relink-failure toast; invalidate `["meal-events"]`; `rebindMealId` unchanged; (3) in `meal-plan.tsx`, when recording delete or batch-delete actions, enrich snapshots from `buildMealEventDishIndex`; (4) tests: undoing a delete calls relink with the new id, a 409 shows the toast, snapshots without the field behave as before.
- Acceptance: deleting an event dish and pressing Undo brings it back into the event with checklist, ticks and arrows.
- Checks: `npx vitest run src/renderer/components/meal-plan/use-meal-undo-redo.test.ts src/renderer/pages/meal-plan-undo.test.tsx`, lint.

### Acceptance criteria (overall)
- Create an event from a slot; it wraps the chosen meals; the calendar shows its name, progress and "Open plan" (P6, P7).
- On desktop the plan opens full window; arrange nodes, draw arrows dish to dish and from a specific step (pointer and keyboard), and edit checklists (P9-P11).
- Editing an event checklist never changes the recipe or the meal's steps (P2 and P10 tests).
- A tick on one device appears on another through SSE and invalidation; ticking an anchored step moves the dependent dish's first step into NOW (P1, P5, P9, P12).
- On a phone (600px or less): the day-grouped NOW/NEXT/LATER list is the default, and the read-only map pans, zooms and ticks (P12).
- Steps tagged for earlier days are grouped under the right day and show as markers on Month, Week and Day views (P1, P7).
- Dish details can be shown and hidden, per dish and for all dishes (P10).
- Grocery, menu export and prep see event dishes as ordinary meals (P4 regression).
- Slot move, swap, meal delete with undo, duplicate, recipe edit and archive replace behave as decided (P2, P4, P13).

### Checks (overall)
- `npm test`: all suites pass, including new ones and the ripple tests (assertions unchanged).
- `npm run lint`: no errors.
- `npm run build`: succeeds. CI runs build, lint and test only.
- `npm run db:generate` after P2.
- Typecheck: exit code 1 is the baseline (about 72 web + 51 node pre-existing errors), so check for **no new errors**: before P1 record `npm run typecheck 2>&1 | grep -c "error TS"`; after each phase the count must not rise; `npm run typecheck 2>&1 | grep -E "meal-event|meal-events|MealEvent|SlotEventHeader|use-media-query|event/"` must print nothing.
- Visual and QA checks (`npm run dev:web`, `npm run qa:pages`) are manual; if not run, each UI phase records "visual check not run".
- Two-device sync can only be checked by hand, with two browser windows or a real phone on the LAN.

### Risks and open questions
- **Odd-state decisions to flag:** orphaning plus the 24-hour automatic relink window and lazy orphan cleanup on read; moving a slot onto one that has an event is rejected rather than merged; deleting and editing events are not undoable; meals don't join an event automatically; duplicates are never members; Reset checklist is the only way to pick up recipe or meal changes; cycle checks include orphaned dishes; empty dishes count as done.
- **Archive deferred:** restoring a `.lrb` archive deletes all event plans (replace mode), and exports don't contain them. v2 adds optional `.strict()`-compatible sections per the marker at `data-management-schemas.ts:438`.
- **Unverified repo facts:** SQLite `foreign_keys` pragma (design does not depend on it); Week/Day header markup and SlotActionMenu visibility (P7 has fallbacks); the meal-service test harness, how `Meal.date` is serialized, and the day-key helper (a mismatch could misplace events or reminders across timezones; derivation works on date keys to reduce that); where `writesDisabled` is available; the `ApiPaths` path; whether existing tests list `ChangeEntity` values; the toast z-index (the relink toast fires while the overlay may be closed); contrast of dark `--text-muted` for pending arrows.
- **meal-service is a high-traffic file:** missing one `date`/`mealType` write path would leave an event out of step with its meals. P4 must grep every `meal.update`/`updateMany`.
- **Canvas work:** pointer and pinch behaviour can't be fully tested in jsdom, so geometry is pure and unit-tested and gestures are checked by hand. Touch support for calendar HTML5 drag-and-drop is unknown and is not used by the canvas.
- **Two devices:** last write wins per item; edits to the same step text can overwrite each other silently. Accepted for v1.
- **Offline:** plans are not in the offline snapshot; ticking needs a connection. Stated fence.
- **Open, non-blocking:** whether the 600px phone threshold suits large phones in landscape; alternative is adding `(pointer: coarse) and (max-height: 500px)`.

### Out of scope / do not touch
- Out of scope: times or oven scheduling, non-recipe task nodes, events spanning several slots or dates, sharing, templates, ordering the menu export by graph, offline queuing of ticks, archive sections for events.
- Do not modify: `SlotParts`, `SlotMealCard` markup, `use-slot-drag.ts`, `MealPlanDragPayload`/`getMealPlanDragPayload`, `meal-plan.module.css`, `createMealSlots`, grocery generation (`lib/grocery.ts`), `grocery-service.ts`, `prep-list-service.ts`, `src/shared/menu-export.ts`, the recipe services or schemas, `Meal` columns, `rebuildMealTable`, `data-management-schemas.ts`, the offline snapshot allowlist, and `docs/DESIGN.md` (do not create it).

## Run log

### 1. Planned (2026-11-20)
- Planner: Claude opus, medium effort (native subagent, no repo access; planned from scout digests).
- Scouts: sonnet (data and server), sonnet (renderer), haiku (UI standards).
- plan_time: about 10m43s (scouts 41s + 78s + 76s, planner 448s).
- plan_usage: +14% session, +1% weekly (approximate; includes other sessions and review time).

### 2. Implementer started (2026-11-20)
- Harness: claude, requested sonnet/medium; dispatch ctx_5c7a1d4b404e, run run_59e2d5f61867 (kept open).
- Pre-start usage (claude): session 1%, weekly 97%.

### 3. Implementer report (2026-11-20)
- Question answered: formerMealId column on MealEventDish approved (auto-relink); worker hit the weekly rate limit during P10, resumed after reset.
- STATUS done; DELEGATION delegated (orc-phase-implementer, sonnet; haiku for one rename fix); P1-P13 done. 25 tracked files changed plus new files (44 entries in git status outside docs/plans).
- CHECKS: npm test 197 files / 1539 tests pass; lint clean; build ok; typecheck 66 errors vs baseline 66, no meal-event matches.
- DEVIATIONS: extra `formerMealId` column (approved).
- OPEN: no visual/dev:web check run on any UI phase; "Plan as event" only reachable from Week slot menu for slots with 2+ meals; meal-type-service.ts meal updates (lines ~404, ~757) not checked for event sync; phone toolbar hides Rename/Delete/Add dish.
- MODELS: launched claude sonnet/medium (matches requested).
- cost: stage=implement harness=claude model=sonnet/medium time=~71m (includes rate-limit pause) usage=session +48% / weekly n/a (weekly window reset mid-run; other sessions included)

### 4. Review round 1 (2026-11-20)
- Reviewer: codex gpt-6.1-terra/high (Orca worker, dispatch ctx_d43c77fb1f7f). Verdict: fixes-needed. Nothing dropped.
- F1 major: meal-type-service.ts:757 rename leaves MealEvent.mealType stale; update events with the meals, handle collisions, publish, test.
- F2 major: meal-plan.tsx:385 run delete may include meals outside the fetched event range, so no eventDishId on undo; capture dish refs for every deleted meal (or return from delete response), test.
- F3 major: routes/meal-events.ts:91 nested dish/item/arrow routes ignore the event id; verify child ownership, 404 on mismatch, cross-event tests.
- F4 minor: WeekView.tsx:803 reminder click passes no date; pass the selected day, test multiple dates.
- Reviewer ran: git diff --check pass, npm test pass, lint pass, typecheck baseline not verified. Not reviewed: visual, touch, two-window sync, build.
- cost: stage=review harness=codex model=gpt-6.1-terra/high time=n/a usage=n/a

### 5. Fixes chosen and sent (2026-11-20)
- User chose apply all (F1-F4). Sent to implementer ctx_5c7a1d4b404e.

### 6. Fixes result (2026-11-20)
- F1-F4 applied via fresh orc-phase-implementer subagents (sonnet). npm test 199 files / 1551 tests pass; lint clean; build ok; typecheck 66 = baseline, no meal-event matches.
- Caveats: F1 moves a renamed type's events only on dates where a renamed meal exists (an event with no meals on its date keeps the old type); single deleteMeal responses carry no event refs, so single deletes still use the visible-range fallback; no visual check run.
- cost: stage=fixes harness=claude model=sonnet/medium time=n/a usage=n/a

### 7. Re-review (2026-11-20)
- Reviewer: codex gpt-6.1-terra/low (dispatch ctx_e66697d8930d). Verdict: fixes-needed. F2-F4 confirmed fixed; tests 1551 pass, lint pass.
- R1 major: meal-type-service.ts:443 legacy backfill orphans earlier dishes when several meals share a slot, then moves the event for the last meal only; group slot updates or reconcile all affected meals after the event move, test multiple dishes.
- R2 major: meal-type-service.ts:816 renaming one definition moves the whole slot event even when dishes belong to meals of another definition with the same slug; reconcile all affected memberships or reject/handle mixed-definition slots, test.
- cost: stage=review harness=codex model=gpt-6.1-terra/low time=n/a usage=n/a

### 8. Round 3 fixes chosen and sent (2026-11-20)
- User chose to fix R1 and R2, then wrap up (no further review unless asked). Sent to implementer.

### 9. Round 3 result and final summary (2026-11-20)
- R1 and R2 fixed (one orc-phase-implementer, sonnet): legacy backfill grouped per slot in one transaction with reconcile after the single event move, conflicting group skipped; rename orphans dishes whose meals stayed in the old slot (formerMealId set). Edge case left: legacy meals with differently-cased old type strings on one date form separate groups as before.
- Final checks: npm test 199 files / 1554 tests pass; lint clean; build ok; typecheck 66 = baseline.
- Built: all 13 phases (4 new tables, meal-event-service, routes, meal-service/archive hooks, renderer data layer, slot header/modal, calendar wiring, canvas overlay, checklists, arrows, phone list/map, undo relink). Extra column formerMealId (approved).
- Review: round 1 (4 findings, all fixed), round 2 low-effort re-review (R1, R2 fixed, not re-reviewed).
- Known gaps: no visual/dev:web/touch/two-window check on any UI phase; Plan as event only in Week slot menu for 2+ meal slots; single deleteMeal uses visible-range fallback for undo relink; phone toolbar hides Rename/Delete/Add dish.
- Cost summary: plan ~10m43s (opus/medium, +14% session); implement+fixes claude sonnet/medium ~1h45m (+~48% session); reviews codex gpt-6.1-terra high then low (time/usage n/a). Size XL, 13 phases, ~53 planned files.

### 10. Follow-up: slot menu reachability (2026-11-20)
- Found by the user: the three-dots slot menu is hidden above 1200px, so "Plan as event" was unreachable on desktop. User asked to replace the Manage pencil button with the three-dots button (row stays three buttons) and hide "Add meal" in the menu while the Add button is visible.
- Task file: docs/plans/meal-events-canvas/meal-events-canvas-orc-fixes-1.md. New implementer: codex gpt-6.1-terra/medium, dispatch ctx_f58c33db0f2a (kept open). Pre-start usage: codex session 9%, weekly 76%.

### 11. Slot menu fix result and header layout task (2026-11-20)
- Codex ctx_f58c33db0f2a done: SlotParts, SlotActionMenu, meal-plan.module.css, SlotParts/SlotActionMenu tests, ProfileViews.test (tooltip assertion removed). Focused tests pass, lint pass, typecheck 66 = baseline. Deviation: Manage pencil kept for DayView rows without overflow. A follow-up fixed focus on the CSS-hidden Add item. Visual check not run (Playwright CLI unavailable).
- User reported Week view event header layout bug (header beside the meal stack in a row flex cell). Chose stacked compact card. Task file docs/plans/meal-events-canvas/meal-events-canvas-orc-fixes-2.md sent to the same Codex worker.
- cost: stage=fixes harness=codex model=gpt-6.1-terra/medium time=n/a usage=n/a

### 12. Week header layout result (2026-11-20)
- Codex ctx_761c62e2cca6 done: WeekView.tsx (event-cell modifier), meal-plan.module.css (event cell column), SlotEventHeader.tsx + slot-event.module.css (compact header), WeekViewDragNav.test.tsx (new assertions). Tests 43 files / 447 pass (rerun by worker), lint pass, typecheck 66 = baseline. No deviations. Visual checks at 1280/1000/900px, light/dark not run.
- cost: stage=fixes harness=codex model=gpt-6.1-terra/medium time=n/a usage=n/a

### 13. Canvas node header task sent (2026-11-20)
- User reported unreadable long dish names in canvas nodes; chose a two-row header (name on top, chip and icon buttons below) plus word-boundary wrapping and a 3-line clamp. Task file docs/plans/meal-events-canvas/meal-events-canvas-orc-fixes-3.md sent to Codex ctx_761c62e2cca6.

### 14. Canvas node header result (2026-11-20)
- Codex ctx_a38966430536 done: DishNode.tsx (two-row header, title on name), event-plan.module.css (layout, clamped wrapping), EventCanvas.test.tsx (structure and keyboard order). Tests 43 files / 448 pass, lint pass, typecheck 66 = baseline. No deviations. Visual check not run; port/arrow alignment verified by code reading only.
- cost: stage=fixes harness=codex model=gpt-6.1-terra/medium time=n/a usage=n/a

### 15. Code-quality review and cleanup task (2026-11-20)
- Node header alignment fixed directly by the coordinator at the user's request (.nodeHeaderTitle align-items: center).
- Two read-only sonnet/high reviews (server+shared, renderer) found dead code and duplication, no bugs. Dropped: optional file splits (EventCanvas.tsx, meal-event-service.ts), focus-trap hook, PopoverMenu/ConnectMenu extraction, service wiring, naming and URL-param refactors (deferred).
- User chose: safe cleanups + shared slot module. Task file docs/plans/meal-events-canvas/meal-events-canvas-orc-fixes-4.md sent to Codex ctx_a38966430536. Lint and 857 focused tests passed before the cleanup.

### 16. Cleanup result (2026-11-20)
- Codex ctx_9fe20c366b0b done (phases A and B). Verified by the coordinator: lint clean, npm test 200 files / 1561 tests pass, build ok, typecheck 66 = baseline with no meal-event matches.
- Deferred (not done): focus-trap hook, PopoverMenu/ConnectMenu extraction, single MealEventService wiring, readOnly/writesDisabled naming, URL-param parsing in one place, splitting EventCanvas.tsx and meal-event-service.ts.
- Visual checks still not run on any UI change.

<!-- run-log-end -->
