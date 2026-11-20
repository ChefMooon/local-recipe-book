---
name: recurring-meals
type: orc-plan
status: COMPLETED
impl_time: 1h24m
impl_usage: +19% session, +3% weekly (approximate)
models: [codex/gpt-6.1-terra, codex/gpt-6-luna, claude/sonnet]
source_brainstorm: docs/plans/recurring-meals/recurring-meals-brainstorm.md
planner: opus/medium
implementer: codex gpt-6.1-terra/medium
dispatch: ctx_7dbd45bc4177
created: 2026-11-20
phases: 9/9
size: L
files: 41
plan_time: 14m45s
plan_usage: +9% session, +1% weekly (approximate)
---
# Plan: recurring-meals

## Plan (approved)

### Summary
A repeat stamps ordinary meals onto each date. Every copy carries a nullable `recurrenceRunId` and a small badge. A pure shared function expands the rule into dates, using calendar-date maths so DST and time zones can't shift them. Creating copies, removing copies and restoring them all go through three batch endpoints, each in one transaction with one bulk change event. New `batch-add` and `batch-delete` undo actions make each of these a single undo step. Events are deferred (D1), because event duplication is undefined.

### Overview
| id | goal | files | steps | parallel_safe | effort | size |
|---|---|---|---|---|---|---|
| P1 | Pure recurrence-date engine in `src/shared` | 2 | 5 | yes | low | S |
| P2 | `recurrenceRunId` column, single-create plumbing, archive | 9 (+1 conditional) | 9 | no | medium | L |
| P3 | Batch create / batch delete / remove-after endpoints | 5 | 7 | no | medium | M |
| P4 | Renderer plumbing and batch undo actions | 9 | 9 | no | medium | L |
| P5 | Run badge on meal cards (ui) | 5 | 6 | yes | low | M |
| P6 | Shared Repeat section and preview hook (ui) | 5 | 7 | yes | medium | M |
| P7 | Create dialog Repeat and "Remove rest of run" (ui) | 6 | 9 | no | medium | L |
| P8 | Duplicate dialog Repeat mode (ui) | 4 | 7 | no | medium | M |
| P9 | Docs | 1-2 | 3 | no | low | S |
| D1 | DEFERRED: event repeat (do not implement) | n/a | n/a | n/a | n/a | n/a |

`Size L (borderline XL: three L phases) · 9 phases · ~41 files · 3 parallel_safe (P1, P5, P6) · longest chain P2 → P3 → P4 → P5 → P7 → P8 → P9 · risk medium-high (hand-written SQL schema with a table-rebuild path, a new undo action family that must rebind ids, an interaction change in the Duplicate dialog)`

### Design decisions
1. **Column.** `recurrenceRunId TEXT NULL` on `Meal`, with index `Meal_recurrenceRunId_idx`. It is free text, not a foreign key, so archive import needs no id mapping.
2. **Archive versions are not bumped.** Add `recurrenceRunId: z.string().nullable().optional().default(null)` to the strict meal schema. Export always emits the key. Older archives still import.
3. **Dates are expanded on the client.** `src/shared/recurrence.ts` works on `CivilDate {year, month, day}` with UTC-only maths. The renderer sends an explicit list of normalized ISO dates, which is safe when the LAN/PWA server sits in another time zone.
4. **Rule semantics.**
   - `frequency` is day, week or month, with `interval ≥ 1`.
   - `weekdays` (Mon = 0) applies to weekly runs only. It defaults to the start date's weekday.
   - Weekly with interval N uses Monday-based week indexes. A date counts if `index % N === 0` and its weekday is in the set.
   - Monthly takes `min(startDay, daysInMonth)` from the original day, so a run from the 31st gives 28/29 Feb and then 31 Mar.
   - The end is a count (including the first date) or an inclusive until-date. There is no cap.
   - **Proposal:** the start date is the first occurrence only if it matches the chosen weekdays. Alternative: always include it.
5. **Three batch endpoints**, each one transaction with one `("meal","bulk")` event, reserved in the transaction and emitted after commit:
   - `POST /api/meals/batch` takes `{runId?, meals[], tagMealId?}` and returns `{runId, meals, taggedMeal, sourceTagChanged}`.
   - `POST /api/meals/batch-delete` takes `{ids[], untagMealId?}`.
   - `POST /api/meals/runs/:runId/remove-after` takes `{mealId}`. It deletes run meals dated after the anchor, including edited or moved ones, and keeps the anchor. It returns 404 for a missing anchor and 400 if the anchor isn't in the run or has no date.
6. **The server generates the run id** with `randomUUID`. The client sends one only on redo or restore, because `crypto.randomUUID` is missing in insecure LAN-http contexts.
7. **The original joins the run (Duplicate).** With `tagMealId`, the server tags an untagged original in the same transaction and reports `sourceTagChanged`. An already-tagged original keeps its run and the new copies join it. Undo untags only if `sourceTagChanged` was true.
8. **Copy details.**
   - `sortOrder` comes from `getNextSortOrder`, plus 10 per extra item in the same slot within one request.
   - **Proposal:** photos are not copied. This matches Duplicate today. The create dialog shows "Photos are not added to repeated meals."
   - `syncRecipeLastMadeAt` runs once per distinct recipe for batch create and delete.
   - Photo files of deleted meals are removed after commit.
9. **Tag mutability.** `PATCH` and `updateMeal` ignore `recurrenceRunId`, so editing never changes membership. `POST /meals` accepts it, so single-copy restores keep it. It goes into `toMealSnapshot` but not into `pickMealContentFields`, so a plain Duplicate of a copy doesn't join the run.
10. **Undo.**
    - `BatchAddAction` undoes by batch-deleting the ids (plus `untagMealId`). It redoes by batch-creating the snapshots with the stored `runId`, then rebinds old ids to new ones.
    - `BatchDeleteAction` undoes by batch-creating the snapshots with the `runId`, and redoes by batch-deleting.
    - `rebindMealId` gets cases for both and a `never` exhaustiveness default.
    - Single-copy restore keeps the tag through all three paths: `createMealApi`, `createMealFromSnapshot` and `toMealSnapshot`.
    - A batch counts as one of the 50 stack entries and needs one request per undo or redo.
11. **Summary and occupancy.** The summary is computed on the client. Occupancy reuses `GET /api/meals?from=&to=` and counts target (date, mealType) slots that already hold a meal.
12. **Confirm step (proposal).** Runs of more than 25 meals show an inline confirm inside the dialog, with no nested modal, to avoid clashing focus traps. Alternative: a 50-meal threshold, or `alert-dialog`.
13. **Duplicate dialog interaction (proposal).**
    - With Repeat collapsed, behavior is unchanged: one click duplicates.
    - With Repeat expanded, a day/type click selects the start (`aria-pressed`) instead of firing.
    - A "Create N copies" button then appears below the grid.
    - Copies never land on the source date.
14. **"Remove rest of run" goes in the EditModal footer (proposal).** It shows only for a saved, dated, tagged meal when the dialog isn't read-only. It uses an inline confirm and then a toast with Undo. Unscheduled copies are never removed.
15. **Badge.** An icon pill positioned absolutely inside the card. It doesn't touch the existing `draggable`, `aria-*` or `data-*` attributes, or the card's child-span layout classes.
16. **Offline.** No new lock mechanism:
    - Repeat sits inside `WriteLockFieldset`.
    - `writesDisabled` disables the Duplicate Repeat controls.
    - Page handlers return early on `writesLocked`.
    - "Remove rest of run" isn't rendered when `readOnly`.

**UI spec** (source: `docs/STYLE-GUIDE.md`; platform: Electron desktop plus a LAN PWA; Tailwind and CSS modules)
- **Tokens.** Variables from `src/renderer/globals.css` only (`--card`, `--muted`, `--muted-foreground`, `--primary`, `--border`, `--ring`, `--radius`, `--accent`), with light and dark from `:root[data-theme]`. No hex literals. Pill radius is 99px.
- **Reuse.** `components/ui/button.tsx`, `input.tsx`, `tooltip.tsx`, `icon.tsx` (phosphor), and the EditModal's select styling.
- **Create.** `RunBadge.tsx`, `repeat/RepeatSection.tsx` and its CSS module. The weekday chips are new, since none exist today.
- **Buttons.** The disclosure is text plus a `Repeat` icon. "Create N meals", "Create N copies" and "Remove rest of run" are text buttons, because they are primary or destructive. No icon-only buttons are added, so no new tooltips.
- **Layout.** The section sits below the date/type controls in EditModal and above the week grid in Duplicate. Rows are "Every [n] [unit]", weekday chips (at least 32px, wrapping), an "Ends" fieldset (after N times / on date), and the summary. It fits the `min(100%, 40rem)` panel at 900×600 and wraps at 600px.
- **States.**
  - Disclosure: default, hover, focus, expanded, disabled.
  - Chip: selected is `aria-pressed` with a filled `--primary` and a check glyph, so colour isn't the only cue.
  - Inputs: invalid state with `aria-describedby`.
  - Summary: pending, ready, empty ("This pattern creates no meals. Change the end or days.") and an occupancy-error line.
  - Create button: disabled, pending ("Creating…"), and error `role="alert"` ("Couldn't create the repeated meals. Nothing was added. Try again.").
- **Interaction.** Tab order: disclosure, interval, unit, chips, Ends radios, count/date, then the footer action. The inline confirms move focus to their confirm button, and Back or Cancel returns it. `ModalShell` keeps the focus trap.
- **Accessibility.** The summary is `role="status"` and polite. The chip group has an accessible label. The badge has sr-only text "Part of a repeat run", with a fallback to `aria-describedby` if the card button has an explicit `aria-label`. Badge contrast must be at least 3:1 in both themes.
- **Copy.**
  - "Creates 26 meals, last on May 14. 3 of those slots already have a meal."
  - Duplicate: "Creates 8 copies, last on May 14. The original joins the run."
  - Large-run confirm: "This adds 52 meals, last on May 14, 2027." with buttons "Create 52 meals" / "Back".
  - Remove: "Remove every meal in this run dated after May 14? Edited and moved meals in the run are removed too." with buttons "Remove later meals" / "Cancel".
  - Toast: "Removed 12 later meals from this run", with Undo.

### Phases

**P1: Recurrence engine** (depends on none; parallel_safe yes; low; S)
- **Files:** create `src/shared/recurrence.ts` and `recurrence.test.ts`.
- **Steps:**
  1. Export the types `CivilDate`, `Weekday`, `RecurrenceFrequency` and `RecurrenceRule`.
  2. Export the helpers `toDateKey`, `civilFromLocalDate`, `localDateFromCivil`, `weekdayOf` and `daysInMonth`.
  3. Export `expandRecurrence(start, rule, {excludeDateKeys?})` returning ascending `CivilDate[]`. Excluded dates are skipped before counting. It returns `[]` for an invalid rule and must not loop when until is before the start.
  4. Export `validateRecurrenceRule` with error codes `interval`, `weekdays`, `count` and `until-before-start`.
  5. Tests: every 2 days with count 5; weekly Mon/Wed/Fri with interval 2 across DST weekends; a start date on an unselected weekday; monthly from Jan 31, including Feb 29 in 2028; monthly interval 3; inclusive until; exclusion still produces the full count; a year boundary.
- **Acceptance:** all cases pass, and the module imports nothing from renderer or main.
- **Checks:** `npx vitest run src/shared/recurrence.test.ts`, `npm run typecheck`.

**P2: Column, single-create plumbing, archive** (depends on none; parallel_safe no; medium; L)
- **Files:** modify `prisma/schema.prisma`, `src/main/server/lib/schema.ts`, `src/shared/types.ts`, `meal-service.ts`, `routes/meals.ts`, `data-management-service.ts`, `data-management-schemas.ts`, `data-management-schemas.test.ts`, `data-management-import.test.ts`; conditional: `scripts/check-data-management-build.mjs`.
- **Steps:**
  1. Use `git show --stat ad7729f` as the checklist and mirror every `mealSubTypeDefinitionId` site.
  2. Prisma: add the field and `@@index`. Run `db:push`, then `db:generate`.
  3. `schema.ts`: add the column to the Meal CREATE and to `safeMealAlterStatements`; add it to `rebuildMealTable`'s CREATE, INSERT and SELECT lists, handled the way `mealSubTypeDefinitionId` is; create the index as the last Meal step of `ensureDatabaseSchema`, after the alters and any rebuild (read the function to confirm the order).
  4. Types: add `recurrenceRunId?: string | null` to `MealPayload`.
  5. `meal-service.ts`: add the field to the row type, serializer, `createMeal` input and create data, and not to `updateMeal`.
  6. Routes: POST accepts a string or null `recurrenceRunId`. PATCH is unchanged.
  7. Archive: export emits the field, import writes `?? null`, and the schema is `.nullable().optional().default(null)`. Version constants stay unchanged.
  8. Grep `scripts/` and tests for key lists that pin archive keys.
  9. Tests: an archive record without the key parses to `null`; a record with the key round-trips; an unknown extra key is still rejected.
- **Acceptance:** fresh and existing databases both start with the column and index. POST stores and returns the tag, PATCH ignores it, and old archives import.
- **Checks:** `npx vitest run src/shared/schemas src/main/server`, typecheck (baseline web 72 / node 51), and a manual `npm run dev` against a copy of an existing database and a fresh one.

**P3: Batch endpoints** (depends on P2; parallel_safe no; medium; M)
- **Files:** create `src/shared/schemas/meal-batch-schemas.ts`, `meal-service.batch.test.ts`, `routes/meals.batch.test.ts`; modify `meal-service.ts` and `routes/meals.ts`.
- **Steps:**
  1. zod schemas for the three requests, with no maximum length, and response types.
  2. Extract the POST normaliser into `normalizeMealCreateBody` and reuse it per item. Strip photo fields, `id` and `recurrenceRunId` from items. Register the new routes before the `/meals/:id…` routes. Validation failures return 400, and a missing anchor returns 404.
  3. Check that `@prisma/client` is at least 5.12 in `package.json`. If so, use `createMany`. Otherwise use a sequential create loop.
  4. `createMealBatchInTx` pre-resolves types and dates, pre-generates ids, computes `sortOrder`, inserts, re-reads in request order and syncs recipes once per recipe. It doesn't emit.
  5. `createMealBatch` runs one transaction: resolve the tag per decision 7, `createMealBatchInTx`, then `reserveCommittedChange(tx,"meal","bulk",runId)`. It emits after commit.
  6. `deleteMealsInTx`, `deleteMealBatch` and `removeRunMealsAfter` (`date: {gt: anchor.date}`). Photo files are deleted after commit.
  7. Tests (extend the prismaMock with `createMany`, `deleteMany` and `update`): order preserved; slot sort increments; tag set only when null; one bulk event after commit; recipe sync per distinct recipe; photo files deleted after commit; remove-after excludes the anchor, earlier dates and null dates; route 400/404 paths.
- **Acceptance:** one transaction and one bulk event per call, and no rows on failure.
- **Checks:** `npx vitest run src/main/server`, typecheck, lint.

**P4: Renderer plumbing and batch undo** (depends on P3; parallel_safe no; medium; L)
- **Files:** modify `lib/api.ts`, `lib/calendar.ts`, `lib/meal-payload.ts`, `use-meal-undo-redo.ts`, `pages/meal-plan.tsx` (restore paths only), `use-meal-undo-redo.test.ts`, `meal-payload.test.ts`, `calendar.test.ts`, `meal-plan-undo.test.tsx`.
- **Steps:**
  1. `api.ts`: add the field to `CreateMealInput`, plus `createMealBatch`, `deleteMealBatch` and `removeRunMealsAfter`.
  2. `calendar.ts`: add the field to `EditableMeal`, map it in `toEditableMeal`, and set `null` in `createEmptyMeal`.
  3. `meal-payload.ts`: add the field to the union and `toMealSnapshot`, not to `pickMealContentFields`.
  4. Hook: add the optional field to `MealSnapshot` and to the `createMealApi` JSON.
  5. Hook: add `BatchAddAction` and `BatchDeleteAction`, the `rebindMealId` cases and the `never` default, and the inline undo/redo branches with the existing toast, push-back and `isProcessingRef` patterns.
  6. Hook: add `restoreBatchDelete(action)`, mirroring `restoreDelete`.
  7. `meal-plan.tsx`: thread the field through `DeletedMealSnapshot`, `toDeletedMealSnapshot` and `createMealFromSnapshot`. Check the three delete paths carry it.
  8. Tests: rebind for both new types; batch-add undo sends the ids plus `untagMealId`; redo rebinds pairwise; batch-delete undo restores with the `runId` and `sortOrder`; single-copy `restoreDelete` keeps the tag; `pickMealContentFields` excludes it; a locked hook records nothing.
  9. Old stack entries still type-check, because the field is optional.
- **Acceptance:** all three restore paths keep the tag, and each batch is exactly one undo entry.
- **Checks:** `npx vitest run src/renderer/components/meal-plan/use-meal-undo-redo.test.ts src/renderer/lib src/renderer/pages/meal-plan-undo.test.tsx`, typecheck.

**P5: Run badge** (`ui: yes`; depends on P4; parallel_safe yes; low; M)
- **Files:** create `RunBadge.tsx`; modify `SlotParts.tsx`, `MonthView.tsx`, `meal-plan.module.css`, `SlotParts.test.tsx`.
- **Steps:**
  1. `RunBadge` is an `aria-hidden` phosphor `Repeat` icon (12px) in a `.runBadge` pill, plus sr-only text.
  2. `SlotMealCard` renders it as the last child when the meal is tagged, absolutely positioned top-right. Existing attributes stay untouched.
  3. CSS uses tokens only: `--muted` background, `--primary` icon, 99px radius.
  4. MonthView gets the badge only if it renders individual meals. Otherwise skip it and report.
  5. Update `meal-plan-css-classes.test.ts` only if it enumerates classes.
  6. Tests: the badge is present for tagged meals and absent for untagged. `WeekViewDragNav` and `DragPromptPaths` tests pass unchanged.
- **Affected screens:** Meal plan Week, Day and possibly Month.
- **UI acceptance:** the card's height and classes are unchanged, tokens only, 3:1 contrast in both themes, and a screen reader announces the text.
- **UI check:** `npm run dev` at 900×600 and 1200×800, light and dark, or report "visual check not run".
- **Checks:** `npx vitest run src/renderer/components/meal-plan`, typecheck, lint.

**P6: Repeat section** (`ui: yes`; depends on P1; parallel_safe yes; medium; M)
- **Files:** create under `components/meal-plan/repeat/`: `RepeatSection.tsx`, `RepeatSection.module.css`, `use-repeat-preview.ts`, `RepeatSection.test.tsx`, `use-repeat-preview.test.ts`.
- **Steps:**
  1. `use-repeat-preview` returns `{dates, errors, summaryText, occupied, occupancyStatus}`. Dates go from `expandRecurrence` through `localDateFromCivil` to `normalizeMealDate`. Occupancy follows decision 11.
  2. `RepeatSection` props are `{startDate, mealType, expanded, onExpandedChange, rule, onRuleChange, disabled, noun, excludeDateKeys?, onPreviewChange}`. The rule state lives in the parent.
  3. Export `defaultRepeatRule(start)`: weekly, interval 1, the start's weekday, count 4 (proposal). Weekdays track the start until the user edits them.
  4. Markup per the UI spec. The disclosure copies the EditModal photo-section pattern.
  5. CSS module with tokens only, and chips at least 32px.
  6. A null `startDate` shows the no-date hint ("Pick a date to repeat this meal.") and disables the controls.
  7. Tests: collapsed by default; expand shows the controls; chips toggle `aria-pressed`; the month hint appears for day 31; an invalid interval gives a field error; the summary matches `expandRecurrence`; mocked `fetchJson` drives the occupancy sentence; `disabled` disables everything.
- **UI acceptance:** Tab reaches every control in order with visible focus, the summary is announced, errors are tied to fields, tokens only, and the layout fits 40rem and wraps at 600px.
- **UI check:** render inside EditModal after P7, or report "visual check not run".
- **Checks:** `npx vitest run src/renderer/components/meal-plan/repeat`, typecheck, lint.

**P7: Create dialog and "Remove rest of run"** (`ui: yes`; depends on P4, P5, P6; parallel_safe no; medium; L)
- **Files:** create `lib/meal-run.ts` and `meal-run.test.ts`; modify `EditModal.tsx`, `EditModal.test.tsx`, `pages/meal-plan.tsx`, `meal-plan.offline.test.tsx`.
- **Steps:**
  1. `meal-run.ts` has `buildRunItems` and `snapshotsFromMeals`, with unit tests.
  2. EditModal gets props `onCreateRun?(meal, dates)` and `onRemoveRestOfRun?(meal)`.
  3. For a new meal, `RepeatSection` renders below the date/type controls, plus the photo hint if a photo is set.
  4. When Repeat is expanded with at least one date, Save reads "Create N meals", and more than 25 shows the inline confirm. Confirm calls `onCreateRun` and then `onClose`. On error the dialog stays open with `role="alert"`.
  5. The footer gets "Remove rest of run" (outline) with an inline confirm, and a "Repeat run" pill beside the title when tagged.
  6. Page `onCreateMealRun`: return early on `writesLocked`, call `createMealBatch`, then `recordAction({type:"batch-add", …, summary:"Repeated <name> (<n> meals)"})`, then invalidate.
  7. Page `onRemoveRestOfRun`: return early on `writesLocked`, call `removeRunMealsAfter`. Zero deleted shows an info toast only ("No later meals in this run."). Otherwise `recordAction({type:"batch-delete"})` and an undo toast calling `restoreBatchDelete`.
  8. Tests: Repeat is absent for existing meals, the label and the 25-meal confirm, the remove button's visibility rules, and the read-only and offline lock cases.
  9. Manual QA with `npm run dev`: create a weekday-breakfast run and confirm it matches the summary; undo once removes all copies and redo restores them with the badge; remove the rest from a mid-run copy (include an edited and a moved copy) and undo once restores them with badges; delete one copy and toast-Undo it, and it keeps the badge.
- **Affected screens:** the Add/Edit meal dialog (all entry points).
- **UI acceptance:** Repeat is collapsed by default, Tab order and focus return follow the spec, destructive confirms use text buttons with neutral copy, and tokens only in both themes.
- **UI check:** both sizes, both themes.
- **Checks:** `npx vitest run src/renderer`, typecheck, lint.

**P8: Duplicate dialog Repeat mode** (`ui: yes`; depends on P7; parallel_safe no; medium; M)
- **Files:** modify `DuplicateMealModal.tsx`, `DuplicateMealModal.test.tsx`, `pages/meal-plan.tsx`, `meal-run.test.ts`.
- **Steps:**
  1. New prop `onDuplicateRepeat?(target, dates)`. `onDuplicate` is unchanged.
  2. `RepeatSection` renders above the grid (`noun="copies"`, source date excluded).
  3. Collapsed mode is byte-for-byte as today.
  4. Expanded mode: a click selects the target (`aria-pressed`), and the selection persists across week navigation. A summary and a "Create N copies" button appear below the grid, with the 25-meal inline confirm and the pending, error and `writesDisabled` states.
  5. Page `handleDuplicateMealRepeat`: return early on `writesLocked`, call `createMealBatch({meals, tagMealId: source.id})`, then `recordAction({type:"batch-add", runId, tagMealId: sourceTagChanged ? source.id : null, …})`, close, invalidate. Errors go to `setDuplicateMealError`.
  6. Tests: the existing single-click test passes, expanded mode selects instead of firing, dates exclude the source date, and `writesDisabled` disables the controls.
  7. Manual QA: repeat an existing meal and the original shows the badge; undo removes the copies and the original's badge, and redo restores both; repeating an already-tagged meal joins its run.
- **Affected screens:** the Duplicate meal dialog (WeekView card action).
- **UI acceptance:** collapsed mode is unchanged, the selected target has `aria-pressed` and a non-colour-only style, and the keyboard path follows the spec.
- **UI check:** both sizes, both themes.
- **Checks:** `npx vitest run src/renderer`, typecheck, lint.

**P9: Docs** (depends on P8; parallel_safe no; low; S)
- Document the three endpoints, the Repeat behavior (month-end, occupied slots, original joins, remove rest, undo, offline), and the `recurrenceRunId` column with its three-site schema sync. There is no IPC change.
- **Files:** the docs file that covers meal routes (grep `docs/` for `slot-batch`, else `docs/developer-guide.md`), and the Duplicate behavior doc if one exists.
- **Checks:** `npm run lint`.

**D1: DEFERRED, do not implement.** Event repeat waits until the event-canvas feature defines event duplication. The meal engine exposes what it will reuse:
- `expandRecurrence` and `validateRecurrenceRule`.
- `createMealBatchInTx` and `deleteMealsInTx`, which neither open a transaction nor emit.
- The `runId` reuse semantics of `POST /api/meals/batch`.
- The batch undo snapshot model.

Not to be invented here: whether an event group carries a run id, its undo shape, and two events in one slot.

### Acceptance criteria (overall)
- Repeat creates meals on exactly the dates the summary listed.
- Duplicate can repeat an existing meal, and the original shows the badge.
- A monthly run from the 31st lands on the last day of shorter months and returns to the 31st.
- Editing or moving one copy leaves the others untouched.
- "Remove rest of run" removes only later copies, including edited or moved ones.
- One undo removes a fresh run, one undo restores a removed remainder, and restored copies keep the run tag.
- Repeat controls and "Remove rest of run" are unusable when `writesLocked`.
- Older archives import, and existing undo entries still work.
- Events are not delivered (D1).

### Checks (overall)
- `npm test` passes in full.
- `npm run typecheck` shows no new errors beyond the baseline (web 72 / node 51).
- `npm run lint` is clean.
- `npm run build` succeeds, including `check:data-management:build`.
- `db:push` then `db:generate` after the schema edit.
- Manual QA scripts in P7 and P8, plus starting against an existing database.
- The planner could not run any of these.

### Risks and open questions
- **Schema statement order.** If the index runs before the column exists, startup fails on existing databases. P2 pins its placement. `rebuildMealTable` must mirror the `mealSubTypeDefinitionId` handling exactly.
- **Very large runs.** Transaction timeouts, request size and snapshot memory. If Prisma is below 5.12 and falls back to a create loop, a run of hundreds of meals may hit the 5-second default timeout. Report it rather than silently adding a cap.
- **Unverified facts checked inside phases:** the Prisma version (P3), the statement order in `schema.ts` (P2), how MonthView renders meals (P5).
- **Open, defaults applied:** unscheduled copies are kept by "remove rest"; photos aren't copied; a start date that doesn't match the chosen weekdays isn't created; the confirm threshold is 25; Duplicate never lands on the source date, even for a different meal type; date format follows "May 14", not the scope's "14 May"; the create dialog title still says "Edit meal".
- **Events:** blocked on the event canvas (accepted risk).

### Out of scope / do not touch
- Linked series and "this / all following / all".
- Runs without an end.
- Repeat in the Edit dialog.
- Offline creation or queueing of repeats.
- Skipping occupied slots or a per-run toggle.
- A hard cap on run size.
- Grocery-to-meal linking.
- Event-canvas and offline-mode plans and code.
- The `DATA_ARCHIVE_*` constants.
- `docs/STYLE-GUIDE.md`, and no new DESIGN.md.
- Commits.

## Run log

### 1. Planned (2026-11-20)
- Planner: opus (native subagent), effort medium; plans from scout digests only, no repo access.
- Scouts: sonnet x3 (server create/API, schema and archive, undo and dialogs), haiku x1 (UI).
- plan_time: 14m45s (summed scouts and planner).
- plan_usage: +9% session, +1% weekly (approximate; includes other sessions).

### 2. Implementer started (2026-11-20)
- Harness codex, requested gpt-6.1-terra/medium (Terra orchestrates Luna), dispatch ctx_7dbd45bc4177, run run_4fa771cf5089.
- Pre-start usage: codex session 0%, weekly 70%.

### 3. Implementer report (2026-11-20)
- STATUS: partial (implementation done P1-P9, D1 deferred; manual UI/e2e QA not run).
- PHASES: luna_phase_1..9 (low/medium) plus luna_fix_1..6 corrections (undo snapshots, duplicate retagging, UTC+14 dates, confirm copy/focus, archive fixture).
- FILES: ~41 touched (37 uncommitted paths outside docs/plans, 29 modified tracked files, +1066/-84).
- CHECKS: npm test pass (182 files/1349 tests) before last fixes; renderer/server/targeted suites pass; lint pass; build pass (before last test/fixture edits); typecheck fails on existing errors, baseline equivalence unproven; db:push/generate and dev startup reported OK on isolated DB copies. Not run: manual P7/P8 QA, visual 900x600/1200x800 both themes, contrast.
- DEVIATIONS: extra server response snapshots for remove-after undo; explicit restored sortOrder; time-zone fixes; CSS module touched; slot-drop test and archive fixture updated.
- OPEN: manual QA and visual checks; typecheck baseline; full test/build not rerun after last fixes.
- MODELS: orchestrator requested terra/medium, Orca launched gpt-6.1-terra/medium; Luna identities unverified by worker.
- cost: stage=implement harness=codex model=gpt-6.1-terra/medium time=1h12m usage=+19% session, +3% weekly (approximate)

### 4. Review round 1 (2026-11-20)
- Reviewer: orc-phase-verifier subagent (claude sonnet, medium). cost: stage=review harness=claude model=sonnet/medium time=~7m usage=n/a
- Verdict: PARTIAL. P1-P4, P9 pass; schema order, archive, batch endpoints, undo rebinding, D1 all verified. Full vitest 182 files/1350 pass, lint clean, build ok, typecheck 66 TS errors (baseline equivalence unproven; none in feature code).
- Distilled findings: R1 Duplicate dialog resets rule on every target click (major); R2 no locked/offline tests for Repeat and Remove rest of run (minor); R3 batch-add redo ignores new sourceTagChanged (major); R4 summary role=status mounted only when expanded (minor a11y); R5 field-error colour uses --accent, hardcoded chip font (minor); R6 stale FUTURE comments in schema.ts and meal-service.ts (minor).
- Dropped: locale consistency of date text, optional runId UUID validation, manual QA/visual items (not code fixes).

### 5. Fixes sent (2026-11-20)
- User chose: apply all 6 (R1-R6). Sent to implementer as follow-up dispatch ctx_74c6213db845. Baseline usage: codex session 19%, weekly 73%.

### 6. Fixes result (2026-11-20)
- STATUS: done. R1-R6 all fixed (Luna medium for R1-R3, low for R4-R6); regression tests added.
- Checks: focused vitest (45 files/279 tests) pass; lint pass; typecheck 66 diagnostics vs 67 before, no added lines; git diff --check pass.
- Deviation: no error token existed, so a --destructive token was added to src/renderer/globals.css (light and dark).
- Open: manual visual/AT checks not run; existing typecheck errors remain.
- cost: stage=fixes harness=codex model=gpt-6.1-terra/medium time=12m usage=+5% session, +1% weekly (approximate)

### 7. Re-review and final summary (2026-11-20)
- Re-review (orc-phase-verifier, claude sonnet, low; cost: stage=review harness=claude model=sonnet/low time=~1m usage=n/a): PASSED, R1-R6 verified, no blockers. Vitest 58 files/431 tests pass, lint clean. Minor: other FUTURE(...) pointer comments elsewhere left as is.
- Built: recurring meals (P1-P9; D1 event repeat deferred), ~41 files, uncommitted. Checks: full npm test/build passed before last fixes; focused tests and lint pass after; typecheck 66 pre-existing diagnostics, no new ones found. Not run: manual P7/P8 QA, visual checks both sizes/themes, contrast, AT.
- Review rounds: 1 (6 fixes applied, 0 skipped) plus 1 re-review.
- Models: codex gpt-6.1-terra/medium orchestrator; gpt-6-luna low/medium subagents (runtime identity reported unverified); reviewer claude sonnet.
- Cost summary:
  - plan: opus/medium, 14m45s, +9% session, +1% weekly (size L)
  - implement: codex gpt-6.1-terra/medium, 1h12m, +19% session, +3% weekly
  - review 1: claude sonnet/medium, ~7m, usage n/a
  - fixes: codex gpt-6.1-terra/medium, 12m, +5% session, +1% weekly
  - re-review: claude sonnet/low, ~1m, usage n/a
  - totals: ~1h47m wall time; usage deltas listed per harness, not summed.

<!-- run-log-end -->
