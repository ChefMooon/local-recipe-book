---
title: "Meal Plan Slot Cleanup and Prep for Expansion - Implementation Plan"
plan_profile: FULL
status: DRAFT # Options: DRAFT | IN_PROGRESS | BLOCKED | COMPLETED
verification_status: NOT_RUN # Options: NOT_RUN | PARTIAL | PASSED | FAILED
current_phase: 1 / 17
created: 2026-11-10
last_updated: 2026-11-10
---

# Overall Plan Completion Status

* **Total Phases Completed:** 0 / 17
* **Summary of Outcome:** Not started. No phase has executed and no check has been run. Phases 1-11 are the behavior-preserving cleanup (Phase A), Phase 12 adds comment-only FUTURE markers (Phase B), and Phases 13-17 fix the multi-meal slot bugs (Phase C). Nothing is verified until the ledgers below record real command output.

# Specification & Overview

### 1. Scope & Objective
- **Goal:** Clean up the Meal Plan slot code (DayView, WeekView, MonthView, the meal-plan page, `calendar.ts`) so duplicated slot logic exists once. Make slots holding 2+ meals consistent and correct. Leave greppable `// FUTURE(<key>): ...` comments at the plug-in points for three future features. Nothing in those future features is implemented. Nothing may be lost or broken.
- **In-Scope:**
  - **Phase A (Phases 1-11), behavior-preserving:**
    - Characterization tests first, then consolidation of the duplicated slot code listed in §2.
    - A single source for slot ordering and slot identity.
    - Reducing mixed responsibilities in `WeekView.tsx` and `pages/meal-plan.tsx` only where that serves the shared slot code.
  - **Phase B (Phase 12), comments only:** tagged comments with keys `recurring-meals`, `repeat-for-duration`, `meal-event`.
  - **Phase C (Phases 13-17), final and isolated:** fix bugs C1-C5 (defined in Phases 13-17), each with a test that first reproduces it.
- **Out-of-Scope:**
  - Implementing any future feature.
  - New schema, new API or new dependency in Phases A and B. Phase C adds exactly one additive API change, logged as D11.
  - Changing DayView's Duplicate/drag-preview behavior (Day keeps no Duplicate and no meal drag preview).
  - Changing Month's per-slot dot count.
  - Rewriting the page beyond the slot-related clusters.
  - The Meal Bank drawer files (`MealBankSidecar.tsx`, `MealBankSidecar.test.tsx`, Meal Bank CSS) and every other plan under `docs/plans/`.

### 2. Technical Constraints & Architecture
- **Sequencing (decided by the user):** the plan `docs/plans/meal-bank-drawer-redesign/meal-bank-drawer-redesign-orchestrate-plan.md` (status APPROVED, not complete at draft time) must finish first. At draft time `git log` HEAD is `dd13490 chore(docs): add meal bank drawer redesign plan`, which only adds that plan, so none of the drawer work has landed. Phase 1 begins with a revalidation step and STOPS if the drawer work is not finished.
- **Phases are strictly sequential.** Every phase edits shared files (`calendar.ts`, `DayView.tsx`, `WeekView.tsx`, `pages/meal-plan.tsx`, test files). Do not run phases in parallel and do not start phase N+1 before phase N's ledger rows are recorded.
- **Line numbers are approximate.** The numbers below were read at draft time, before the drawer redesign edits `pages/meal-plan.tsx` and `meal-plan.module.css`. Locate every symbol by name, never by line number alone.
- **Commands (verified in package.json):**
  - `npm test` (vitest run). Single file: `npx vitest run <path>`.
  - `npm run lint` (eslint .).
  - `npm run build:web` (vite build --config vite.web.config.mts).
  - `npm run check:changelog`.
  - **There is no typecheck script.** `tsconfig.web.json` exists. Best-effort: `npx tsc --noEmit -p tsconfig.web.json`. If it fails for reasons unrelated to touched files, record the pre-existing errors in the Phase Record and continue. Never treat a pre-existing tsc error as a blocker.
- **Standard Gate (SG)**, used by every phase ledger: `npm test`, `npm run lint` and `npm run build:web` all exit 0.
- **Project conventions:**
  - Read `.github/copilot-instructions.md`, `docs/STYLE-GUIDE.md` (before any UI work) and `docs/developer-guide.md` section 6 ("Adding Features") before the first edit.
  - The renderer must use `getPlatform()`, never `window.api`.
  - Tests use `fireEvent` only with `// @vitest-environment jsdom` as the first line (follow `src/renderer/components/meal-plan/DragPromptPaths.test.tsx`).
  - Every `styles.X` referenced in TSX must have a `.X` rule in `src/renderer/components/meal-plan/meal-plan.module.css`.
  - **This plan makes no edits to `meal-plan.module.css` in any phase.** All shared components take their class names from callers or reuse existing classes.
- **Do not commit** unless the user directs it. Use `git status --short` and `git diff` for diff checks.
- **STOP rule:** if a task is ambiguous, a named symbol cannot be found, or a characterization test fails against unmodified production code, STOP and report. Do not guess. If a characterization test fails on unmodified code, fix the test only after re-reading the code. Never change production code in Phases 1 and 2.
- **Pinned by tests (must be preserved exactly in Phase A):**
  - aria-labels, `data-*` attributes and CSS classes asserted by `WeekViewDragNav.test.tsx`, `DragPromptPaths.test.tsx` and `ProfileViews.test.tsx`.
  - `ProfileViews.test.tsx` asserts `element.className === styles.popoverMealTypeChip` exactly for the Month popover chip. Do not touch that element.
- **Symbol map at draft time (pre-drawer, approximate lines):**
  - `src/renderer/components/meal-plan/DayView.tsx` (531 lines):
    - drag state 62-66; prev/next 68-78; `clearDragState` 88; `scheduleClearDragState` 94; `canHandleDragOver` 102; `onDragStartMeal` 121; `onDragStartSlot` 141; `applyDropTarget` 182.
    - empty slot 250-341; slot-stack drop target 343-382; meal card 383-470; actions row 471-521.
  - `src/renderer/components/meal-plan/WeekView.tsx` (1618 lines):
    - `DuplicateMealAction` 106; local `MEAL_PLAN_DRAG_MIME` 182; drag state 233-237; `changeWeek` 307; `scheduleEdgeNavigation` 562.
    - slot-menu effects 646-712; `clearDragState` 725; `canHandleDragOver` 743; `getActiveDropPayload` 762; `onDragStartMeal` 765; `onDragStartSlot` 789.
    - `openSlotActionMenu` 832; `applyDropTarget` 851; `onBoardDragOverCapture` 875.
    - empty slot 1046-1157; slot-stack 1159-1200; meal card 1202-1352; actions row 1353-1506; menu portal 1557-1614.
  - `src/renderer/components/meal-plan/MonthView.tsx` (454 lines): prev/next 73-85; popover helper values 172-182; popover add button 387-403; row key 411.
  - `src/renderer/lib/calendar.ts` (773 lines): `MEAL_PLAN_DRAG_MIME_TYPE` (not exported) 91; `setMealPlanDragPayload`/`getMealPlanDragPayload` 93-152; `MealSlot` 162; `isSameDay` 644; `normalizeMealDate` 649; `mealsForDay` 652; `createMealSlots` 671; `createEmptyMeal` 742.
  - `src/renderer/pages/meal-plan.tsx` (2737 lines):
    - `updateMealsCache` 668; `isMealInSlot` 680; `getOrderedSlotMeals` 696; `applySlotOrderToMeals` 702; `isSameSlotIdentity` 737; `resolveDropTargetSlot` 754; `reorderMealsInSlot` 776; `patchMeal` 824.
    - `moveMealToBank` 853; `scheduleBankMeal` 903; `saveBankMeal` 946; `buildBankMealDraftFromRecipe` 1035; `addBankMealFromRecipe` 1072; `duplicateBankMeal` 1107; `deleteBankMeal` 1154; `onSaveMeal` 1186.
    - `onMoveMeal` 1254; `onSwapMeals` 1318; `applySlotAction` 1428; `insertMealIntoTargetSlot` 1463; `applyDropIntentAction` 1502; `onDropPayload` 1565; `onApplyPendingDropIntent` 1655.
    - `createMealFromSnapshot` 1685; `showUndoDeleteToast` 1710; `onDeleteMeal` 1745; `onConfirmTrashDelete` 1786; `slotManagerMeals` 1874; `handleDuplicateMeal` 2006; `<DayView ... dragDisabled={false}` 2270-2272; `<WeekView ... dragDisabled={false}` 2286-2288.
  - `src/renderer/components/meal-plan/use-meal-undo-redo.ts`: `MealSnapshot` 13; action types 30-97; `rebindMealId` 109; `patchMealApi` 190; `undo` 270; `redo` 358. Today's action types: add, delete, move, swap, reorder, bank-transfer. `MealSnapshot` carries `sortOrder` (used by delete restore).
  - `src/main/server/services/meal-service.ts`: `getNextSortOrder` 543 (max+10 in slot, 10 if no date); `reorderSlotMeals` 641; `applySlotBatchAction` 770; `createMeal` 1025; `updateMeal` 1109; `getPlanningWindowStats` 1490.
  - `src/main/server/routes/meals.ts`: `PATCH /meals/reorder` 167; `PATCH /meals/slot-batch` 197 (response today: action, sourceCount, targetCount, movedCount); `PATCH /meals/:id` 258.
  - `src/renderer/lib/api.ts`: `applySlotBatchAction` ≈437, `reorderSlotMeals` ≈407.
  - `src/main/server/lib/schema.ts`: `rebuildMealTable` 563.
  - `src/shared/schemas/data-management-schemas.ts`: `MealArchiveRecordSchema` 436 (`.strict()`).
  - `src/shared/menu-export.ts`: `MenuMeal`.
  - `src/main/server/services/change-event-bus.ts`: `ChangeEntity`.
  - `src/main/server/services/grocery-service.ts` and `prep-list-service.ts`: row types carrying `sourceMealIdsJson`.
- **Verified facts the plan relies on:**
  - Server slot order is `[date, mealType, sortOrder, id]` via Prisma `orderBy`.
  - `mealsForDay` (calendar.ts 652) sorts type order, then `sortOrder`, then `id.localeCompare`.
  - Page `getOrderedSlotMeals` filters without sorting.
  - `PATCH /meals/:id` forwards `sortOrder` only when it is a number. `MealService.updateMeal` writes `sortOrder` only when provided and currently selects only `id, photoPath, photoDataUrl, recipeId` from the existing row.
  - `applySlotBatchAction` renumbers 10, 20, ...
  - No test file contains `localeCompare` (checked by grep at draft time).
  - The only `ProfileViews`-style exact `className` assertion is `popoverMealTypeChip`.

### 3. Roles & Delegation

| Role | Agent or session | Model | Responsibility |
| --- | --- | --- | --- |
| Planner | pace-helm (Claude Code) with the user | Not assigned for downstream use (draft authored by sonnet-5.5) | Plan authoring and scope ownership. Resolves open decisions with the user. |
| Orchestrator | The GitHub Copilot desktop session that runs `/orch-luna` on this plan | Session model (not delegated) | Sequencing, handoff review, plan acceptance, user decisions, phase status and counts, `verification_status`, final report. |
| Implementer | Luna phase worker: a child project session (`Luna phase N`), or a `general-purpose` subagent as fallback | gpt-6-luna (reasoning_effort: medium) | Executes exactly one phase, ticks that phase's task checkboxes, fills its ledger Result/evidence cells and Phase Record with real command output. Does not set phase `Status`, the frontmatter, or the Overall Plan Completion Status. |
| Validator | The Orchestrator, optionally a final read-only `Luna validate` worker (gpt-6-luna, medium) spawned by it | Session model / gpt-6-luna (reasoning_effort: medium) | After each phase, independently re-runs that phase's Mandatory ledger commands and compares `git diff` to the phase guardrails before accepting. After Phase 17, runs the full Standard Gate and sets `verification_status`. Never marks a user-performed check passed without user attestation. |

**Execution route (`/orch-luna` in the GitHub Copilot desktop app):**
- Start the Copilot session from the repository root and run `/orch-luna docs/plans/meal-plan-slot-cleanup/meal-plan-slot-cleanup-plan.md`.
- One worker per phase, strictly in order. Create each worker only after the previous phase has been reviewed and accepted. No parallel workers and no worktrees (branch child sessions share the checkout; the orchestrator must not edit files while a worker is active).
- Worker brief (self-contained): the plan path, "Specification & Overview" §1-§2 and Decisions & Change Log, the full phase section, and the instructions: follow the STOP rule; preserve unrelated changes; do not commit; do not touch other plans; report changed files, deviations, each Mandatory command with its real output, and blockers.
- Handoff review per phase (required, from `orch-luna` step 4): inspect `git diff` against the phase's Scope & Diff Guardrails, re-run every Mandatory ledger command yourself, and only then set the phase `Status: COMPLETED`, update `Total Phases Completed` and `current_phase`. A worker's reported result is not evidence. Send gaps back to a worker for the same phase before advancing.
- A phase whose STOP rule fires, or whose Phase 1 revalidation fails, sets plan `status: BLOCKED`; report the specific failed check to the user and do not start later phases.
- Phases 5-8 and 13-17 change shared drag/undo logic; review their diffs in full, not just the ledger output.
- After Phase 17: run `npm test`, `npm run lint`, `npm run build:web`, `npm run check:changelog` once more, set `verification_status` (`PASSED` only if every Mandatory row has real evidence; Optional and **Manual Validation:** rows stay PENDING with owner), and report. Do not commit unless the user asks.

### 4. Decisions & Change Log

| Decision | Source and date | Supersedes | Affected scope or acceptance criteria |
| --- | --- | --- | --- |
| D1. Bugs are fixed in a separate FINAL phase group (Phases 13-17) after the refactor and the comments. | User/pace-scope-shaper/pace-helm, 2026-11-10 | None | Phase order; Phase A and B must not change behavior. |
| D2. This plan runs after `meal-bank-drawer-redesign`. | User/pace-scope-shaper/pace-helm, 2026-11-10 | None | Phase 1 revalidation and STOP rule. |
| D3. A meal moved to a different slot via single-meal move lands at the END of the target slot (sortOrder = max+10 of target). Implemented server-side in `MealService.updateMeal` when date or mealType changes, the caller omits `sortOrder`, and the resulting date is non-null, using `getNextSortOrder`. | Assumption based on repo evidence (createMeal, handleDuplicateMeal and applySlotBatchAction all append), 2026-11-10 | None | Phase 14. |
| D4. Single-meal cross-slot SWAP: the two meals exchange slots AND exchange `sortOrder` values. | Assumption, 2026-11-10 | None | Phase 14. |
| D5. Undo/redo of move and swap restores date, mealType, mealTypeDefinitionId and sortOrder of every affected meal. New fields are optional so existing entries stay valid. `bank-transfer` behavior is unchanged. | Assumption, 2026-11-10 | None | Phase 15. |
| D6. A new undo action type `slot-batch` restores the exact pre-action state (meal id -> date, mealType, mealTypeDefinitionId, sortOrder) of all meals in both slots, applied with sequential `PATCH /api/meals/:id` calls that carry an explicit `sortOrder`. | Assumption, 2026-11-10 | None | Phase 16. |
| D7. "Insert here" becomes ONE undo step (a `composite` action). | Assumption, 2026-11-10 | None | Phase 17. |
| D8. The renderer tie-break becomes `sortOrder` ascending then `id` ascending by plain string comparison (`a < b`), matching Prisma `orderBy id`. Done inside the single shared comparator in Phase 4, because no test depends on `localeCompare` (grep at draft time found none). Phase 1 tests must use lowercase-alphanumeric ids only. | Assumption, 2026-11-10 | None | Phase 4. |
| D9. No changelog entry is added unless `npm run check:changelog` fails. Run it in Phases 1 and 17 and report. | Assumption, 2026-11-10 | None | Phases 1 and 17 ledgers. |
| D10. Day vs Week visible differences stay exactly as today: Day has no Duplicate, no `showMealDragPreview`, always a text "+ Add". Each view keeps its own drop-payload precedence (Day reads the drag payload from `dataTransfer` only on drop; Week reads `dataTransfer` then falls back to state). The hook is parameterized, not unified. | User/pace-scope-shaper/pace-helm, 2026-11-10 | None | Phases 5-8. |
| D11. Phase 16 extends the response of `PATCH /api/meals/slot-batch` with two additive fields, `affectedBefore` and `affectedAfter`. The renderer cannot reliably read source-slot rows from its week-scoped cache after an edge-flip. | Assumption based on repo evidence (cache is keyed by view range; `applySlotAction` has only the payload meal ids), 2026-11-10 | Refines D6 ("existing endpoints") | Phase 16; existing slot-batch route test must be updated. |
| D12. The FUTURE comment convention is `// FUTURE(<key>): ...` with `//   ` continuation lines. Keys: `recurring-meals`, `repeat-for-duration`, `meal-event`. No existing convention existed. Comments go above declarations, never inside JSX. | User/pace-scope-shaper/pace-helm, 2026-11-10 | None | Phase 12. |
| D13. Helpers live in `calendar.ts` (pure), `use-slot-drag.ts` (hook), `SlotParts.tsx` (shared components), `SlotActionMenu.tsx` (Week overflow menu) and `meal-payload.ts` (payload builder). All except `calendar.ts` are "to be created". | Assumption, 2026-11-10 | None | Phases 3-11. |
| D14. Rejected: unifying `getActiveDropPayload` precedence. Do not unify it; decided against because it is a behavior change. | User/pace-scope-shaper/pace-helm, 2026-11-10 | None | Phases 5-6. |
| D15. Rejected: renaming `onSwapMeals` or the DropIntentPopover `swap` label. Do not rename public props or labels; decided against because tests pin them. Add clarifying comments only (Phase 11). | User/pace-scope-shaper/pace-helm, 2026-11-10 | None | Phase 11. |
| D16. Rejected: any graph library or dependency. Do not add one; decided against because future features are out of scope. | User/pace-scope-shaper/pace-helm, 2026-11-10 | None | All phases. |
| D17. Rejected: fixing bugs during the refactor. Do not fix C1-C5 in Phases 1-12; decided against because the user chose a separate final phase. | User/pace-scope-shaper/pace-helm, 2026-11-10 | None | Phases 1-12. |
| D18. Skipped: extracting `isSameDay(x, new Date())`. Do not extract it; decided against because one expression per view does not duplicate meaningful logic and `today` is deliberately computed once per render. | Assumption, 2026-11-10 | None | Phase 3. |
| D20. Keep Phase 10 (one meal payload builder for the six handlers). It stays test-first and skips any handler a test cannot reach. | User, 2026-11-10 | None | Phase 10 |
| D21. Execution route: this plan is run by `/orch-luna` in the GitHub Copilot desktop app (one gpt-6-luna worker per phase, orchestrator reviews and re-runs every Mandatory check) instead of `/orchestrate-implementation`. The orchestrator, not the worker, owns phase `Status`, counts and `verification_status`. `orch-luna` has no built-in validation stage, so the orchestrator validates per phase and after Phase 17. | User, 2026-11-10 | Roles & Delegation | Roles table and Execution route in §3; Phase Record wording unchanged. |
| D19. Skipped: moving `DuplicateMealAction` out of WeekView. Do not move it; decided against because only WeekView uses it (Day must not gain Duplicate), so extraction gives no benefit. | Assumption, 2026-11-10 | None | Phases 7-8. |

---

# Execution Plan & Handoffs

## Phase 1: Revalidate prerequisite, baseline, and component-level characterization tests
- **Status:** NOT_STARTED
- **Objective:** Prove the Meal Bank drawer work has landed, record a green baseline, and add tests that pin current behavior for slot ordering, 2+ meal slots in Day/Week/Month and the CSS-class rule. No production code changes.
- **Dependencies:** `meal-bank-drawer-redesign` finished (verified in Task 1).
- **Exit Deliverable:** Passing characterization tests that Phases 3-11 must keep green.

### Tasks
- [ ] 1. REVALIDATION (read-only; STOP and report if any check fails; write nothing if it fails):
  - [ ] a. Run `git status --short`. It must list NO entries under `src/renderer/components/meal-plan/`, `src/renderer/pages/meal-plan.tsx`, `src/main/`, or `src/renderer/lib/`. Uncommitted drawer work means it is unfinished.
  - [ ] b. Run `git log --oneline -n 30`. Confirm at least one commit exists after `dd13490` touching the Meal Bank drawer. Record the commit hashes.
  - [ ] c. Run `git grep -n "mealBankHandle" -- src/renderer/components/meal-plan/MealBankSidecar.tsx`. It must return at least one line.
  - [ ] d. Run `git grep -n "Undo" -- src/renderer/pages/meal-plan.tsx`. Confirm that `deleteBankMeal` now shows a toast with an `action` labelled "Undo" (the drawer plan's Phase 4 deliverable).
  - [ ] e. Read the plan `docs/plans/meal-bank-drawer-redesign/meal-bank-drawer-redesign-orchestrate-plan.md` Phase 4 and Phase 5 sections and confirm their stated deliverables exist in the code.
  - [ ] f. If any of a-e fails, STOP and report which check failed. Do not proceed.
- [ ] 2. Re-locate every symbol in the §2 Symbol map by name in the current files. Record the actual line numbers in the Phase Record. Note any symbol that moved, was renamed, or no longer exists. If a Phase 3-17 cited symbol no longer exists, STOP and report.
- [ ] 3. Read `.github/copilot-instructions.md`, `docs/STYLE-GUIDE.md`, `docs/developer-guide.md` section 6, and the test files `DragPromptPaths.test.tsx`, `ProfileViews.test.tsx`, `WeekViewDragNav.test.tsx`, `use-meal-undo-redo.test.ts`, `src/renderer/pages/meal-plan.conflict-flow.test.tsx`.
- [ ] 4. Baseline: run `npm test`, `npm run lint`, `npm run build:web`, `npm run check:changelog` and the best-effort `npx tsc --noEmit -p tsconfig.web.json`. Record pass/fail counts and any pre-existing tsc errors in the Phase Record. If `npm test`, `npm run lint` or `npm run build:web` is not green at baseline, STOP and report.
- [ ] 5. Create `src/renderer/components/meal-plan/meal-plan-css-classes.test.ts` (to be created, node environment, no jsdom pragma). It reads `meal-plan.module.css` and every non-test `.ts`/`.tsx` file in `src/renderer/components/meal-plan/` plus `src/renderer/pages/meal-plan.tsx` via `node:fs`. For every `styles.<name>` match (regex `/styles\.([A-Za-z0-9_]+)/g`) it asserts the CSS file contains a `.<name>` selector (regex `\.<name>(?![A-Za-z0-9_-])`). It reports all missing names in the failure message. This test must pass on unmodified code. If it reports missing names that are pre-existing, STOP and report (do not edit CSS).
- [ ] 6. Append to `src/renderer/lib/calendar.test.ts` a `describe("slot ordering")` block. Use lowercase-alphanumeric ids only (per D8). Build `EditableMeal` fixtures with a small local factory `makeMeal(id, type, date, sortOrder)` in the test file. Assert:
  - `mealsForDay` orders by meal-type order first, then ascending `sortOrder`.
  - Two meals with equal `sortOrder` in the same slot are ordered by ascending id (`"meal-1"` before `"meal-2"`).
  - `mealsForDay` does not mutate its input array.
  - `createMealSlots` returns one slot per enabled definition, in definition `sortOrder` order, each holding its meals in `sortOrder` order.
  - A meal whose type has no definition appears in an extra trailing slot.
  - A disabled definition appears only when a meal uses it.
  - Meals on other dates are excluded.
- [ ] 7. Create `src/renderer/components/meal-plan/SlotCharacterization.test.tsx` (to be created; first line `// @vitest-environment jsdom`; copy the `profile`, meal fixtures, `render` wrapper with `TooltipProvider` and `createDataTransfer` patterns from `DragPromptPaths.test.tsx` into this file rather than importing across test files; extend the local `createDataTransfer` with `setDragImage: vi.fn()`). Fixtures: breakfast meals `meal-a` (sortOrder 10) and `meal-b` (sortOrder 20) passed to the views in REVERSED array order, plus dinner `meal-c`. Tests (names must include the quoted tags):
  - "DayView renders a 2+ meal slot in sortOrder order": `[data-meal-plan-drag-source="calendar-meal"]` text order is `Morning Toast`, `Morning Oats`, `Evening Soup`.
  - "WeekView renders a 2+ meal slot in sortOrder order": `[data-meal-id]` order is `meal-a`, `meal-b`, `meal-c`.
  - "DayView shows Manage and Drag only for 2+ meal slots": `Manage breakfast meals` and `Drag breakfast slot` exist; `queryByLabelText("Manage dinner meals")` and `queryByLabelText("Drag dinner slot")` are null; `queryByLabelText("Add breakfast meal")` is null (Day's text "+ Add" has no aria-label).
  - "DayView has no Duplicate control": `queryByRole("button", { name: /Duplicate/ })` is null. Add the Week counterpart: `Duplicate Morning Toast` exists.
  - "meal dragstart preview": firing `dragStart` on a Day meal card does NOT call `dataTransfer.setDragImage`; firing it on a Week meal card calls it exactly once.
  - "DayView drop precedence": `dragStart` a meal, call `dataTransfer.setDragRestriction(true)`, `dragOver` then `drop` on the empty dinner "Drop here" element. Assert `onDropPayload` was NOT called (Day reads the payload from `dataTransfer` only). Pins D10. The Week counterpart is already pinned by "WeekView uses the captured drag payload when drop data is unavailable" in `DragPromptPaths.test.tsx`; do not duplicate it.
  - "MonthView lists a 2+ meal slot in sortOrder order": render `MonthView` for `2026-04-22`, click the day button whose accessible name matches `/3 meals planned/` (the date cell holds breakfast×2 + dinner×1, so the aria text is `3 meals planned`), assert the popover rows (`styles.popoverMealRow`) text order, and assert the cell contains exactly 2 elements with class `styles.monthDot` (one dot per meal type, not per meal).
- [ ] 8. Run each new test file with `npx vitest run <path>` against unmodified production code and confirm all pass. If a test fails, re-read the production code and correct the TEST. Never edit production code in this phase.
- [ ] 9. Record in the Phase Record: the drawer commit hashes, baseline results, actual symbol line numbers.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| Drawer work has landed (clean working tree for slot files, `mealBankHandle` present, bank-delete Undo present) | Mandatory | Task 1 commands a-d; outputs recorded in Phase Record | PENDING |
| Baseline is green before any change | Mandatory | `npm test; npm run lint; npm run build:web` all exit 0; counts recorded | PENDING |
| CSS-class guard test passes | Mandatory | `npx vitest run src/renderer/components/meal-plan/meal-plan-css-classes.test.ts` exits 0 | PENDING |
| Slot-ordering characterization tests pass on unmodified code | Mandatory | `npx vitest run src/renderer/lib/calendar.test.ts` exits 0 | PENDING |
| Day/Week/Month 2+ meal characterization tests pass on unmodified code | Mandatory | `npx vitest run src/renderer/components/meal-plan/SlotCharacterization.test.tsx` exits 0 | PENDING |
| No production file changed | Mandatory | `git status --short` lists only the two new test files, the new CSS guard test, and edits to `calendar.test.ts` (plus plan checkbox updates under `docs/plans/meal-plan-slot-cleanup/`) | PENDING |
| Changelog check state reported (D9) | Mandatory | `npm run check:changelog` output recorded; no changelog edit made | PENDING |
| Best-effort type check recorded | Optional | `npx tsc --noEmit -p tsconfig.web.json`; owner Implementer; list pre-existing errors | PENDING |

### Scope & Diff Guardrails
- Edit only the files named in Tasks 5-7 (plus the plan file for status). No production code.
- Do not edit `MealBankSidecar.tsx`, `MealBankSidecar.test.tsx`, or `meal-plan.module.css`, and do not modify any other plan under `docs/plans/`. Verify with `git status --short` (no matching paths).
- Fixture ids in new tests are lowercase-alphanumeric only (D8 precondition).

### Phase Record
- **Artifacts created/modified:** [Implementer fills with actual paths.]
- **Decisions/deviations:** [None, or link to the Decisions & Change Log entry.]
- **Next-phase context:** Phase 2 adds page-level characterization tests for the drop and undo flows. The baseline results and the actual line numbers recorded here replace the §2 approximations.

## Phase 2: Page-level characterization tests for drop, reorder and undo recording
- **Status:** NOT_STARTED
- **Objective:** Pin the current `onDropPayload` / `applyDropIntentAction` outcomes and the current undo recording (including today's incomplete behavior for C1-C4), so Phases 4, 11 and 13-17 can change code with a safety net.
- **Dependencies:** Phase 1 completed.
- **Exit Deliverable:** `src/renderer/pages/meal-plan.slot-drop.test.tsx` passing on unmodified code.

### Tasks
- [ ] 1. Read `src/renderer/pages/meal-plan.conflict-flow.test.tsx` fully. Read the page's imports from `@/lib/api`, `use-meal-undo-redo`, `use-meal-types` and `DropIntentPopover` to learn exactly which exports must be mocked.
- [ ] 2. Create `src/renderer/pages/meal-plan.slot-drop.test.tsx` (to be created; first line `// @vitest-environment jsdom`), modeled on the conflict-flow test:
  - Mock `@/lib/api` with `applySlotBatchAction`, `createMeal`, `createRecipe`, `fetchJson`, `listUnscheduledMeals` (resolves `[]` unless a test overrides it), `reorderSlotMeals`, all `vi.fn()`. Add any other export the page imports, discovered in Task 1.
  - Mock `use-server-config`, `config`, `toast-provider` as the conflict test does.
  - Mock `@/components/meal-plan/use-meal-undo-redo` with hoisted spies `recordAction`, `discardLast`, `undo`, `redo`.
  - Mock `use-meal-types` with one profile holding enabled definitions `breakfast`, `lunch`, `dinner` (ids `def-breakfast`, `def-lunch`, `def-dinner`).
  - Mock `DayView`, `MonthView`, `TrashDropZone`, `DuplicateMealModal`, `SlotManagerModal`, `MenuPrintExportModal`, `DeleteConfirmationModal` as null renderers; mock `EditModal` as the conflict test does.
  - Mock `WeekView` to store its latest props in a hoisted holder (`weekProps.current`) on every render and render null. Tests call `weekProps.current.onDropPayload(...)` inside `act`.
  - Mock `DropIntentPopover` to render nothing when `isOpen` is false and two buttons `Pick Swap` and `Pick Insert` (calling `onSelect("swap")` / `onSelect("insert")`) when `isOpen` is true.
  - Mock `MealBankSidecar` as null. Mocking inside a new test file is allowed; do not edit the real component or its test.
- [ ] 3. `fetchJson` mock returns, for `/api/meals?...`, these meals (all with distinct `sortOrder`, ids lowercase): breakfast on 2026-05-18: `m1` (10), `m2` (20), `m3` (30); lunch on 2026-05-18: `l1` (10); dinner on 2026-05-18: none. Meal shape follows `mealFixture` in the conflict test. For `PATCH /api/meals/<id>` it returns `{ data: { id } }`. Wait for the holder to show 4 meals before acting.
- [ ] 4. Write these tests (each name carries the tag):
  - "same-slot meal drop reorders": drop `m3` on target `{ kind: "meal", mealId: "m1", insertAfter: false }`. Expect `reorderSlotMeals` mock called with the normalized slot date ISO string, `"breakfast"`, `["m3","m1","m2"]`; `recordAction` called once with `type: "reorder"`, `previousOrderedIds: ["m1","m2","m3"]`, `nextOrderedIds: ["m3","m1","m2"]`; no PATCH call.
  - "same-slot drop that keeps order is a no-op": drop `m1` on `m2` with `insertAfter: false`. Expect no reorder call and no `recordAction`.
  - "[current behavior, changes in Phase 14] slot target move PATCH body": drop `m1` on `{ kind: "slot", slotDate: <2026-05-18T12:00:00.000Z>, slotType: "dinner" }`. Expect exactly one PATCH to `/api/meals/m1` whose parsed body has keys exactly `date`, `mealType`, `mealTypeDefinitionId` (no `sortOrder`), and `recordAction` called once with `type: "move"`.
  - "same-slot slot-target drop does nothing": drop `m1` on its own slot. Expect no PATCH, no `recordAction`.
  - "[current behavior, changes in Phase 14] cross-slot meal drop opens the popover; Swap": drop `m1` on `{ kind: "meal", mealId: "l1", insertAfter: false }`; expect no PATCH yet; click `Pick Swap`. Expect two PATCH calls (`m1` -> lunch slot, `l1` -> breakfast slot) with no `sortOrder`, and one `recordAction` with `type: "swap"`.
  - "[current behavior, changes in Phase 17] cross-slot Insert records two actions": same drop, click `Pick Insert`. Expect one PATCH for `m1`, one `reorderSlotMeals` call for the lunch slot, and `recordAction` called twice, first `type: "move"` then `type: "reorder"`.
  - "[current behavior, changes in Phase 16] slot drop on empty slot": payload `{ kind: "slot", slotDate, slotType: "breakfast", mealIds: ["m1","m2","m3"] }` onto slot `dinner` (empty). Expect `applySlotBatchAction` mock called once with `action: "move"` and no popover; `recordAction` NOT called.
  - "[current behavior, changes in Phase 16] slot drop on occupied slot opens the popover; Swap": same payload onto `lunch` (holds `l1`). Click `Pick Swap`. Expect `applySlotBatchAction` called with `action: "swap"`; `recordAction` NOT called.
  - "slot drop onto itself does nothing": no `applySlotBatchAction` call.
  - "bank meal schedules": payload `{ kind: "bank-meal", mealId: "b1" }` (make `listUnscheduledMeals` resolve one bank meal `b1`; use the response shape the page's `toBankMeal` expects) onto the dinner slot. Expect one PATCH to `/api/meals/b1` with `date`, `mealType: "dinner"`, `mealTypeDefinitionId: "def-dinner"`, `mealSubTypeDefinitionId: null`, and `recordAction` with `type: "bank-transfer"`.
- [ ] 5. Run the new file with `npx vitest run src/renderer/pages/meal-plan.slot-drop.test.tsx` against unmodified production code. If a test fails, re-read the page code and fix the TEST. Never edit production code.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| Page-level drop/reorder/undo-recording behavior is pinned | Mandatory | `npx vitest run src/renderer/pages/meal-plan.slot-drop.test.tsx` exits 0 on unmodified production code | PENDING |
| The 10 named scenarios exist | Mandatory | `git grep -c "^  it(" -- src/renderer/pages/meal-plan.slot-drop.test.tsx` prints a count >= 10 | PENDING |
| Tests that Phases 14, 16 and 17 will change are tagged | Mandatory | `git grep -n "current behavior, changes in Phase" -- src/renderer/pages/meal-plan.slot-drop.test.tsx` lists at least 5 lines | PENDING |
| Standard Gate | Mandatory | `npm test; npm run lint; npm run build:web` all exit 0 | PENDING |
| No production file changed | Mandatory | `git status --short` shows only the new test file (plus plan updates under `docs/plans/meal-plan-slot-cleanup/`) | PENDING |

### Scope & Diff Guardrails
- Do not edit `MealBankSidecar.tsx`, `MealBankSidecar.test.tsx`, `meal-plan.module.css`, or any other plan under `docs/plans/`. Verify with `git status --short` (no matching paths).
- Test-only phase. Mock children inside the new test file; never edit real components.

### Phase Record
- **Artifacts created/modified:** [Implementer fills.]
- **Decisions/deviations:** [None, or link.]
- **Next-phase context:** Phase 3 starts production edits. Tests tagged "changes in Phase N" are updated in place by the named phase.

## Phase 3: Pure helpers in calendar.ts and removal of small duplications and dead code
- **Status:** NOT_STARTED
- **Objective:** Add small pure helpers to `calendar.ts` (tests first) and replace duplicated expressions in DayView, WeekView and MonthView. Remove dead code. Behavior unchanged.
- **Dependencies:** Phase 2 completed.
- **Exit Deliverable:** `calendar.ts` exports the helpers below; the greps in the ledger hold.

### Tasks
- [ ] 1. In `src/renderer/lib/calendar.test.ts` add unit tests (written before the helpers) for each new helper listed in Task 2.
- [ ] 2. In `src/renderer/lib/calendar.ts` add these exports. Verify with `git grep` that none of the names already exists; if one does, STOP:
  - `export const MEAL_PLAN_DRAG_MIME_TYPE` (change the existing non-exported const at ≈line 91 to exported; keep its value).
  - `hasMealPlanDragTypes(dataTransfer: DataTransfer): boolean` returns true when `Array.from(dataTransfer.types ?? [])` includes `MEAL_PLAN_DRAG_MIME_TYPE` or `"text/plain"`.
  - `createEmptyMealForSlot(day: Date, type: CalendarMealType, mealTypes: MealTypeDefinitionPayload[]): EditableMeal` returns `createEmptyMeal(new Date(day), type, mealTypes.find((definition) => definition.slug === type) ?? null)`.
  - `isProfileMuted(highlightedProfileId: string | null | undefined, profileId: string): boolean` returns `highlightedProfileId != null && profileId !== highlightedProfileId`.
  - `getMealRenderKey(meal: EditableMeal): string` returns ``meal.id || `${meal.type}-${meal.date.toISOString()}-${meal.name}` ``.
  - `shiftCalendarDays(date: Date, days: number): Date` returns a copy with `setDate(getDate() + days)`.
  - `shiftCalendarMonths(date: Date, months: number): Date` returns a copy with `setDate(1)` first, then `setMonth(getMonth() + months)`.
- [ ] 3. DayView.tsx: replace the inline MIME string in `canHandleDragOver` with `hasMealPlanDragTypes(event.dataTransfer)` (keep the `isApplyingDrop`/`activePayload` checks); replace both `onAddMeal(createEmptyMeal(...))` calls with `createEmptyMealForSlot(date, type, mealTypes)`; replace `isMuted` with `isProfileMuted(highlightedProfileId, profileContext.profile.id)`; replace the meal `key` with `getMealRenderKey(meal)`; replace `prev`/`next` bodies with `setDate(shiftCalendarDays(date, -1))` and `setDate(shiftCalendarDays(date, 1))`.
- [ ] 4. WeekView.tsx:
  - Delete the local `MEAL_PLAN_DRAG_MIME` constant.
  - Use `hasMealPlanDragTypes` in `canHandleDragOver` and in `onBoardDragOverCapture` (keep `hasRecognizedDragType` as the result of the helper).
  - Replace the four `createEmptyMeal(...)` sites (empty-slot button, icon "+" button, text "+ Add" button, menu item; the menu item passes `menuTypes`) with `createEmptyMealForSlot`.
  - Replace both `isMuted` computations with `isProfileMuted`; replace the meal `key` with `getMealRenderKey`.
  - Replace `changeWeek`'s date arithmetic with `shiftCalendarDays(date, offset)`; remove the unused `return true;` so `changeWeek` returns nothing.
  - Replace the offset arithmetic inside `scheduleEdgeNavigation` with `shiftCalendarDays(date, offset)`.
- [ ] 5. MonthView.tsx:
  - Replace `prevMonth`/`nextMonth` bodies with `setDate(shiftCalendarMonths(date, -1))` / `(date, 1)`.
  - Replace the `createEmptyMeal(...)` call with `createEmptyMealForSlot(popover.date, slot.type, popoverMealTypes)`.
  - Replace `isMuted` with `isProfileMuted`; replace the row `key` with `getMealRenderKey(meal)`.
  - Remove the redundant `popoverMeals` and the duplicate `getMealTypeProfileContext` call: compute `popoverProfileContext` once, set `popoverMealTypes = popoverProfileContext?.mealTypes ?? []`, and replace `popoverMeals.length === 0` with `popoverSlots.every((slot) => slot.meals.length === 0)`. Keep the `mealsForDay` import (still used for `cellMeals`).
- [ ] 6. pages/meal-plan.tsx: delete the `dragDisabled={false}` props on `<DayView>` and `<WeekView>` (equal to the components' default). Do not change anything else in this file.
- [ ] 7. Do not extract `isSameDay(x, new Date())` (D18).
- [ ] 8. Run the Phase 1 and Phase 2 test files plus the whole suite.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| New helpers are unit-tested and exported | Mandatory | `npx vitest run src/renderer/lib/calendar.test.ts` exits 0; `git grep -n "MEAL_PLAN_DRAG_MIME_TYPE\|hasMealPlanDragTypes\|createEmptyMealForSlot\|isProfileMuted\|getMealRenderKey\|shiftCalendarDays\|shiftCalendarMonths" -- src/renderer/lib/calendar.ts` shows an exported definition of each of the 7 names | PENDING |
| MIME string appears in exactly one non-test renderer source file | Mandatory | `git grep -l --untracked "application/x-local-recipe-book-meal-plan-drag" -- src/renderer ":(exclude)*.test.ts" ":(exclude)*.test.tsx"` prints exactly `src/renderer/lib/calendar.ts` | PENDING |
| No view builds an empty meal inline | Mandatory | `git grep -n "createEmptyMeal(" -- src/renderer/components src/renderer/pages` prints no lines outside test files | PENDING |
| No inline muted/key/shift arithmetic remains in views | Mandatory | `git grep -n "highlightedProfileId != null" -- src/renderer/components` prints nothing; `git grep -n "meal.date.toISOString()}-" -- src/renderer/components` prints nothing | PENDING |
| Characterization tests from Phases 1-2 and all existing tests still pass | Mandatory | `npm test` exits 0 | PENDING |
| Standard Gate | Mandatory | `npm test; npm run lint; npm run build:web` all exit 0 | PENDING |
| CSS rule unchanged | Mandatory | `git status --short -- src/renderer/components/meal-plan/meal-plan.module.css` prints nothing | PENDING |
| **Manual Validation:** user visual smoke (see UI Validation) | Optional | User runs `npm run dev` and attests; owner: user; not claimed by any agent | PENDING |

### Scope & Diff Guardrails
- Allowed edits: `calendar.ts`, `calendar.test.ts`, `DayView.tsx`, `WeekView.tsx`, `MonthView.tsx`, and the two `dragDisabled={false}` lines in `pages/meal-plan.tsx`.
- Do not edit `MealBankSidecar.tsx`, `MealBankSidecar.test.tsx`, `meal-plan.module.css`, or any other plan under `docs/plans/`.
- Do not add Duplicate, `showMealDragPreview` or any behavior to DayView. Do not change aria-labels, `data-*` attributes or class names.

### UI Validation
- **Viewport(s):** 1280x800 and 375x812.
- **Interactions/states:** Day, Week and Month with a slot holding 2+ meals: previous/next navigation (Month goes to day 1 of the adjacent month), Add, profile muting, today highlight.
- **Requested measurements:** None. Compare against pre-phase behavior.
- **Preview limitations/fallbacks:** A built-in browser run is not claimed. jsdom tests cover DOM, aria and class structure only. The user performs the visual smoke check.

### Phase Record
- **Artifacts created/modified:** [Implementer fills.]
- **Decisions/deviations:** [None, or link.]
- **Next-phase context:** Phase 4 moves slot ordering and identity into `calendar.ts` and makes the page call them. The tie-break change (D8) lands in Phase 4.

## Phase 4: Single source for slot ordering and slot identity
- **Status:** NOT_STARTED
- **Objective:** Define slot ordering (comparator), slot identity (`isSameSlot`, `isMealInSlot`) and the pure reorder helpers once in `calendar.ts`. The page and `mealsForDay` use them. Behavior is preserved, except the tie-break change D8.
- **Dependencies:** Phase 3 completed.
- **Exit Deliverable:** `compareSlotMeals`, `isMealInSlot`, `isSameSlot`, `filterSlotMeals`, `getSortedSlotMeals`, `applySlotOrder`, `resolveDropTargetSlot`, `insertMealIdRelative` exported from `calendar.ts`. Phase 13 will switch the page from `filterSlotMeals` to `getSortedSlotMeals`.

### Tasks
- [ ] 1. Write unit tests first in `calendar.test.ts`:
  - `compareSlotMeals` orders by ascending `sortOrder`, then ascending id by plain string comparison. Use ids `"B-meal"` and `"a-meal"` with equal sortOrder: `"B-meal"` sorts first, matching Prisma `orderBy id`. This pins D8.
  - `isSameSlot(dateA, typeA, dateB, typeB)` is true only when types are equal and the calendar day matches (times of day ignored; use dates `2026-05-18T01:00` and `2026-05-18T23:00` local).
  - `isMealInSlot(meal, date, type)`.
  - `filterSlotMeals` preserves input order and filters by slot.
  - `getSortedSlotMeals` sorts by `compareSlotMeals`.
  - `applySlotOrder` reproduces the page's `applySlotOrderToMeals` behavior: slot members are rewritten in the given id order with `sortOrder = (position+1)*10`, positions of other meals untouched.
  - `resolveDropTargetSlot` returns the normalized slot for a slot target, the target meal's normalized slot for a meal target, and null for an unknown meal id.
  - `insertMealIdRelative(orderedIds, draggedId, targetId, insertAfter)` removes `draggedId`, finds `targetId` in the remainder (returns null if absent), and inserts at `index` or `index+1`.
- [ ] 2. In `calendar.ts` add, moving logic from the page (copy exact semantics, then delete the page copies in Task 4):
  - `compareSlotMeals(left: EditableMeal, right: EditableMeal): number` = `left.sortOrder - right.sortOrder || (left.id < right.id ? -1 : left.id > right.id ? 1 : 0)`.
  - `isSameSlot(leftDate: Date, leftType: CalendarMealType, rightDate: Date, rightType: CalendarMealType): boolean` = `leftType === rightType && isSameDay(leftDate, rightDate)`.
  - `isMealInSlot(meal, slotDate, slotType)` = `isSameSlot(meal.date, meal.type, slotDate, slotType)`.
  - `filterSlotMeals(sourceMeals, slotDate, slotType)` = `sourceMeals.filter((meal) => isMealInSlot(meal, slotDate, slotType))` (unsorted on purpose in Phase A).
  - `getSortedSlotMeals(sourceMeals, slotDate, slotType)` = `filterSlotMeals(...).sort(compareSlotMeals)` (the filter returns a new array, so the input is never mutated).
  - `applySlotOrder(sourceMeals, slotDate, slotType, orderedIds)` = the body of the page's `applySlotOrderToMeals`.
  - `resolveDropTargetSlot(target: MealPlanDropTarget, sourceMeals: EditableMeal[])` = the body of the page's function of the same name.
  - `insertMealIdRelative(...)` as specified in Task 1.
- [ ] 3. In `mealsForDay` replace the final two sort keys with `compareSlotMeals(left, right)` after the type-order comparison. This is the only intended behavior change (D8).
- [ ] 4. In `pages/meal-plan.tsx`:
  - Delete `isMealInSlot`, `applySlotOrderToMeals`, `isSameSlotIdentity` and `resolveDropTargetSlot` and import the `calendar.ts` versions. Rename call sites: `applySlotOrderToMeals` -> `applySlotOrder`, `isSameSlotIdentity` -> `isSameSlot`.
  - Keep a local `getOrderedSlotMeals` as a one-line wrapper over `filterSlotMeals` with the comment `// Unsorted on purpose in Phase A (cache order). Phase 13 switches this to getSortedSlotMeals.`
  - Replace the inline same-slot comparisons in `onMoveMeal` and `onSwapMeals` with `isSameSlot(...)`.
  - Replace the duplicated "remove dragged id, find target, splice" blocks in `onSwapMeals` (same-slot branch) and `insertMealIntoTargetSlot` with `insertMealIdRelative`. Keep the `draggedIndex < 0 || targetIndex < 0` early return in `onSwapMeals`, and keep the `targetIndex < 0 -> return` behavior (a null result returns).
- [ ] 5. Do not change which function the page uses for ordering in any other way, and do not fix C1-C5.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| New slot helpers are unit-tested | Mandatory | `npx vitest run src/renderer/lib/calendar.test.ts` exits 0 | PENDING |
| Page behavior unchanged | Mandatory | `npx vitest run src/renderer/pages/meal-plan.slot-drop.test.tsx src/renderer/pages/meal-plan.conflict-flow.test.tsx` exits 0 | PENDING |
| Slot ordering is defined once | Mandatory | `git grep -n "localeCompare(right.id)" -- src/renderer` prints nothing; `git grep -n "compareSlotMeals" -- src/renderer ":(exclude)*.test.ts"` shows exactly one definition (`calendar.ts`) and uses in `mealsForDay` and `getSortedSlotMeals` | PENDING |
| Slot identity is defined once | Mandatory | `git grep -n "isSameSlotIdentity\|const isMealInSlot\|const applySlotOrderToMeals" -- src/renderer ":(exclude)*.test.tsx"` prints nothing | PENDING |
| The remove-dragged/find-target/splice block exists once | Mandatory | `git grep -n "splice(insertionIndex" -- src/renderer` prints only the line inside `insertMealIdRelative` in `calendar.ts` | PENDING |
| Standard Gate | Mandatory | `npm test; npm run lint; npm run build:web` all exit 0 | PENDING |
| Forbidden paths untouched | Mandatory | `git status --short` shows no `MealBankSidecar*`, `meal-plan.module.css`, or `docs/plans/` path outside `docs/plans/meal-plan-slot-cleanup/` | PENDING |

### Scope & Diff Guardrails
- Do not sort in the page's `getOrderedSlotMeals` yet (Phase 13). Do not change `createMealSlots`' meal-type logic.
- Do not edit `MealBankSidecar.tsx`, `MealBankSidecar.test.tsx`, `meal-plan.module.css`, or any other plan.

### Phase Record
- **Artifacts created/modified:** [Implementer fills.]
- **Decisions/deviations:** D8 applied here. [Record if D8 had to be deferred because a test used `localeCompare`; if deferred, move the tie-break to Phase 13 and log it.]
- **Next-phase context:** Phase 5 creates the shared drag hook and adopts it in DayView first.

## Phase 5: Shared slot drag hook, adopted by DayView
- **Status:** NOT_STARTED
- **Objective:** Create `use-slot-drag.ts` holding the drag state and handlers duplicated between Day and Week, and make DayView use it. WeekView is unchanged in this phase.
- **Dependencies:** Phase 4 completed.
- **Exit Deliverable:** `src/renderer/components/meal-plan/use-slot-drag.ts` (to be created) with the API below; DayView has no local drag state or drag handlers.

### Tasks
- [ ] 1. Re-read `DayView.tsx` drag code: state (`draggedPayload`, `dropTargetKey`, `isApplyingDrop`), `clearDragState`, `scheduleClearDragState` (double `requestAnimationFrame`), `canHandleDragOver`, `onDragStartMeal`, `onDragStartSlot`, `applyDropTarget`, plus all `onDragOver`/`onDrop`/`onDragLeave` handlers on the empty drop-hint div, the empty "+ Add" button, the slot-stack container and the meal card.
- [ ] 2. Create `src/renderer/components/meal-plan/use-slot-drag.ts` exporting `useSlotDrag(options)`. Use these exact local names so the ledger greps hold: `clearDragState`, `scheduleClearDragState`, `canHandleDragOver`, `onDragStartMeal`, `onDragStartSlot`, `applyDropTarget`.
  - **Options:** `dragDisabled: boolean`; `onDropPayload: (payload, target, anchor) => Promise<void>`; `dropPayloadSource: "transfer" | "transfer-then-state"`; `showMealDragPreview: boolean`; `trackInsertAfter: boolean`; optional `onClear?: () => void`; optional `onBeforeApply?: () => void`; optional `onSlotDragStart?: () => void`.
  - **Returns:**
    - Values and setters: `draggedPayload`, `setDraggedPayload`, `dropTargetKey`, `setDropTargetKey`, `dropInsertAfter`, `isApplyingDrop`, `canStartDrag` (= `!isApplyingDrop && !dragDisabled`), `draggedMealId` (payload.kind "meal" id or null), `draggedSlotMealIds` (Set for kind "slot" or null).
    - Functions: `clearDragState`, `scheduleClearDragState`, `canHandleDragOver(event, activePayload)`, `getDropPayload(event)`, `onDragStartMeal(event, meal)`, `onDragStartSlot(event, slotMeals, slotDate, slotType)`, `applyDropTarget(payload, target, anchor)`.
    - Drop-prop factories: `getSlotContainerDropProps({ targetKey, slotDate, slotType, clearInsertAfterOnLeave })`, `getSlotEmptyButtonDropProps({ targetKey, slotDate, slotType })`, `getMealDropProps({ meal, targetKey })`.
  - **Behavior requirements** (copied from today's code):
    - `clearDragState` calls `onClear?.()`, then sets payload null, target key null, insertAfter null, `isApplyingDrop` false.
    - `scheduleClearDragState` runs `clearDragState` after two nested `requestAnimationFrame` callbacks.
    - `canHandleDragOver`: false if `isApplyingDrop`; true if `activePayload`; else `hasMealPlanDragTypes(event.dataTransfer)`.
    - `getDropPayload(event)`: `"transfer"` returns `getMealPlanDragPayload(event.dataTransfer)`; `"transfer-then-state"` returns that result `?? draggedPayload`. This preserves each view's current precedence exactly (D10, D14). Do not unify.
    - `onDragStartMeal`: if `!meal.id || isApplyingDrop || dragDisabled` then `preventDefault()` and return. Otherwise set `effectAllowed = "move"`, `setMealPlanDragPayload(dt, {kind:"meal", mealId})`, `setDraggedPayload(...)`, and only when option `showMealDragPreview` is true call `showMealDragPreview(dt, { name, subTypeName: meal.mealSubTypeDefinition?.name ?? null })`.
    - `onDragStartSlot`: copy DayView's logic (guards for `< 2` meals and `< 2` ids, payload `{kind:"slot", slotDate: slotDate.toISOString(), slotType, mealIds}`, `showSlotDragPreview` with title `Dragging N <type> meals`, names line of the first 3 names joined with ` • `, meta line ``${slotDate.toLocaleDateString()}${suffix}``). Call `onSlotDragStart?.()` after setting `effectAllowed`.
    - `applyDropTarget`: return if `isApplyingDrop`; call `onBeforeApply?.()`; `setIsApplyingDrop(true)`; `await onDropPayload(...)`; in `finally` call `clearDragState()`.
    - `getSlotContainerDropProps` returns `{ onDragLeave, onDragOver, onDrop }`:
      - `onDragLeave` clears `dropTargetKey` only if it equals `targetKey`, and also sets `dropInsertAfter` null when `clearInsertAfterOnLeave` is true.
      - `onDragOver`: `activePayload = draggedPayload ?? transferPayload`; if `!canHandleDragOver` return; else `preventDefault()`, `dropEffect = "move"`, `setDropTargetKey(targetKey)`, and `setDraggedPayload(activePayload)` when it is non-null.
      - `onDrop`: `preventDefault()`; `payload = getDropPayload(event)`; if null return (no scheduled clear); else `applyDropTarget(payload, {kind:"slot", slotDate: slotDate.toISOString(), slotType}, {x: event.clientX, y: event.clientY})`.
    - `getSlotEmptyButtonDropProps` returns `{ onDragOver, onDrop }` (no `onDragLeave`):
      - `onDragOver` uses only the transfer payload for `activePayload`, otherwise the same as the container.
      - `onDrop`: `payload = getDropPayload(event)`; if null call `scheduleClearDragState()` and return; else `preventDefault()` and `applyDropTarget` as above.
    - `getMealDropProps` returns `{ onDragLeave, onDragOver, onDrop }`:
      - `onDragLeave` clears the key if it matches, and sets `dropInsertAfter` null only when `trackInsertAfter` is true.
      - `onDragOver` uses `draggedPayload ?? transferPayload`; returns if `!canHandleDragOver`; returns if the payload is `kind: "meal"` with `mealId === meal.id`; computes `insertAfter = isInsertAfterPointer(event.clientY, event.currentTarget.getBoundingClientRect())` only when `trackInsertAfter` is true; calls `preventDefault()` and `stopPropagation()`; sets `dropEffect = "move"`, the key, `dropInsertAfter` (only when tracking) and `setDraggedPayload` when non-null.
      - `onDrop` calls `preventDefault()` and `stopPropagation()`; computes `insertAfter` from the pointer (always); `payload = getDropPayload(event)`; if null call `scheduleClearDragState()` and return; else `applyDropTarget(payload, {kind:"meal", mealId: meal.id, insertAfter}, anchor)`.
- [ ] 3. Rewrite DayView to call `useSlotDrag({ dragDisabled, onDropPayload, dropPayloadSource: "transfer", showMealDragPreview: false, trackInsertAfter: false })` and delete its local drag state and handlers. The empty drop-hint div and the slot-stack container spread `getSlotContainerDropProps({ targetKey: emptyTargetKey, slotDate: date, slotType: type, clearInsertAfterOnLeave: false })`. The empty "+ Add" button spreads `getSlotEmptyButtonDropProps(...)`. Meal cards spread `getMealDropProps(...)`. `draggable` uses `canStartDrag`; `onDragStart={(e) => onDragStartMeal(e, meal)}`; `onDragEnd={scheduleClearDragState}`; the slot drag handle uses `onDragStartSlot(event, slotMeals, date, type)`.
- [ ] 4. DayView's DOM, aria-labels, `data-meal-plan-drag-source`, class strings and visible behavior must not change. Do not add `showMealDragPreview` or Duplicate to Day.
- [ ] 5. Add `src/renderer/components/meal-plan/use-slot-drag.test.tsx` (to be created; jsdom pragma): render a tiny harness component using the hook with `dropPayloadSource: "transfer"` and assert `scheduleClearDragState` clears after two animation frames (use fake timers), `applyDropTarget` ignores a second call while applying, and `getDropPayload` returns null when transfer data is empty (transfer mode) but returns the state payload in `"transfer-then-state"` mode.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| Hook behavior is unit-tested | Mandatory | `npx vitest run src/renderer/components/meal-plan/use-slot-drag.test.tsx` exits 0 | PENDING |
| DayView behavior unchanged | Mandatory | `npx vitest run src/renderer/components/meal-plan/DragPromptPaths.test.tsx src/renderer/components/meal-plan/ProfileViews.test.tsx src/renderer/components/meal-plan/SlotCharacterization.test.tsx` exits 0 | PENDING |
| DayView no longer defines drag state or handlers | Mandatory | `git grep -n "useState<MealPlanDragPayload\|const clearDragState\|const scheduleClearDragState\|const applyDropTarget\|const onDragStartMeal\|const onDragStartSlot" -- src/renderer/components/meal-plan/DayView.tsx` prints nothing | PENDING |
| Day's drag primitives are defined once outside WeekView | Mandatory | `git grep -n "const scheduleClearDragState" -- src/renderer ":(exclude)*.test.tsx"` prints exactly one line in `use-slot-drag.ts` plus one in `WeekView.tsx` (Week is adopted in Phase 6) | PENDING |
| Standard Gate | Mandatory | `npm test; npm run lint; npm run build:web` all exit 0 | PENDING |
| Forbidden paths untouched | Mandatory | `git status --short` shows no `MealBankSidecar*`, `meal-plan.module.css`, or `docs/plans/` path outside `docs/plans/meal-plan-slot-cleanup/` | PENDING |
| **Manual Validation:** user drags a meal within a Day slot, to another slot, drags the whole slot via the handle | Optional | User runs `npm run dev` and attests; owner: user | PENDING |

### Scope & Diff Guardrails
- Allowed edits: new `use-slot-drag.ts`, new `use-slot-drag.test.tsx`, `DayView.tsx`.
- Do not edit `WeekView.tsx` in this phase. Do not edit Meal Bank files, CSS or other plans.

### UI Validation
- **Viewport(s):** 1280x800 and 375x812.
- **Interactions/states:** Day view with a 2+ meal slot: drag a meal within the slot (insert indicator via drop-target highlight), drag to an empty slot ("Drop here"), drag the whole slot via "Drag entire slot", Add, Manage; drag a Meal Bank card into the slot.
- **Requested measurements:** None.
- **Preview limitations/fallbacks:** A built-in browser run is not claimed. jsdom tests do not exercise real pointer drag-and-drop. The user performs the visual smoke check.

### Phase Record
- **Artifacts created/modified:** [Implementer fills.]
- **Decisions/deviations:** [None, or link.]
- **Next-phase context:** Phase 6 makes WeekView use the hook, layering auto-scroll, edge-flip and slot-menu closing through `onClear`, `onBeforeApply` and `onSlotDragStart`.

## Phase 6: WeekView adopts the shared drag hook
- **Status:** NOT_STARTED
- **Objective:** Remove Week's duplicate drag state/handlers and use `useSlotDrag`. Auto-scroll, edge-flip, scroll shadows and the slot menu stay in WeekView and attach through hook options.
- **Dependencies:** Phase 5 completed.
- **Exit Deliverable:** WeekView has no local `draggedPayload`/`dropTargetKey`/`dropInsertAfter`/`isApplyingDrop` state and no copy of the drag handlers.

### Tasks
- [ ] 1. In WeekView call `useSlotDrag({ dragDisabled, onDropPayload, dropPayloadSource: "transfer-then-state", showMealDragPreview: true, trackInsertAfter: true, onClear, onBeforeApply, onSlotDragStart })`.
  - `onClear` calls `stopAutoScrollLoop()`, `clearEdgeNavigationState()` and `setSlotActionMenu(null)` (today's `clearDragState` extras).
  - `onBeforeApply` calls `stopAutoScrollLoop()` (today's `applyDropTarget` extra).
  - `onSlotDragStart` calls `setSlotActionMenu(null)`.
  - Closures may reference functions defined later in the component; they run only after render, so there is no temporal-dead-zone problem.
- [ ] 2. Delete from WeekView: `draggedPayload`, `dropTargetKey`, `dropInsertAfter`, `isApplyingDrop` state; `clearDragState`, `scheduleClearDragState`, `canHandleDragOver`, `getActiveDropPayload`, `onDragStartMeal`, `onDragStartSlot`, `applyDropTarget`; the inline `onDragOver`/`onDrop`/`onDragLeave` handlers on the empty div, empty button, slot-stack and meal card.
- [ ] 3. Spread the hook factories exactly as in DayView, with these Week-specific arguments:
  - Empty drop-hint div: `getSlotContainerDropProps({ ..., clearInsertAfterOnLeave: true })`.
  - Slot-stack container: `clearInsertAfterOnLeave: false` (today's stack does not clear insertAfter on leave).
  - Empty button: `getSlotEmptyButtonDropProps`.
  - Meal card: `getMealDropProps`.
  - Week's `slotDate` argument is `day`.
- [ ] 4. Keep in WeekView: `onBoardDragOverCapture`, `onBoardDragLeaveCapture`, `handleDragTerminated`, auto-scroll and edge-navigation code, scroll state, the caret rendering (`dropTargetKey === mealTargetKey && dropInsertAfter !== null`) using the hook's returned values. `onBoardDragOverCapture` uses the hook's `canHandleDragOver`, `draggedPayload`, `setDraggedPayload`.
- [ ] 5. Do not extract the auto-scroll/edge-flip code (it is not slot code). Do not change any DOM, aria-label, `data-*` attribute or class.
- [ ] 6. Update `use-slot-drag.test.tsx` only if a Week-mode case is missing (the `"transfer-then-state"` case must already exist from Phase 5).

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| WeekView drag behavior unchanged (auto-scroll, edge flip, caret, preview) | Mandatory | `npx vitest run src/renderer/components/meal-plan/WeekViewDragNav.test.tsx src/renderer/components/meal-plan/DragPromptPaths.test.tsx src/renderer/components/meal-plan/ProfileViews.test.tsx src/renderer/components/meal-plan/SlotCharacterization.test.tsx` exits 0 | PENDING |
| Drag primitives exist once | Mandatory | `git grep -n "const clearDragState\|const scheduleClearDragState\|const canHandleDragOver\|const applyDropTarget\|const onDragStartMeal\|const onDragStartSlot\|const getActiveDropPayload" -- src/renderer ":(exclude)*.test.tsx"` prints only lines in `use-slot-drag.ts` | PENDING |
| Week no longer owns the duplicated state | Mandatory | `git grep -n "useState<MealPlanDragPayload\|setDropInsertAfter\|setIsApplyingDrop" -- src/renderer/components/meal-plan/WeekView.tsx` prints nothing | PENDING |
| Standard Gate | Mandatory | `npm test; npm run lint; npm run build:web` all exit 0 | PENDING |
| Forbidden paths untouched | Mandatory | `git status --short` shows no `MealBankSidecar*`, `meal-plan.module.css`, or `docs/plans/` path outside `docs/plans/meal-plan-slot-cleanup/` | PENDING |
| **Manual Validation:** user drags in Week including holding a meal at the left/right edge (auto-scroll then week flip), drops on a meal card with the insert caret, drags the whole slot | Optional | User runs `npm run dev` and attests; owner: user | PENDING |

### Scope & Diff Guardrails
- Allowed edits: `WeekView.tsx`, `use-slot-drag.test.tsx` (only to add a missing case).
- Do not edit `MealBankSidecar.tsx`, `MealBankSidecar.test.tsx`, `meal-plan.module.css`, or other plans.
- Do not unify drop-payload precedence between views (D14).

### UI Validation
- **Viewport(s):** 1280x800 and 375x812.
- **Interactions/states:** Week with a slot holding 2+ meals: drag a meal within the slot (caret above/below), drag to another day or slot, drag the whole slot, edge auto-scroll and week flip, overflow menu closes when a drag starts, Add.
- **Requested measurements:** None.
- **Preview limitations/fallbacks:** A built-in browser run is not claimed. jsdom tests do not exercise real pointer drag-and-drop. The user performs the visual smoke check.

### Phase Record
- **Artifacts created/modified:** [Implementer fills.]
- **Decisions/deviations:** [None, or link.]
- **Next-phase context:** Phase 7 extracts the shared empty-slot and meal-card renderers.

## Phase 7: Shared SlotEmpty and SlotMealCard components
- **Status:** NOT_STARTED
- **Objective:** Replace the duplicated empty-slot and meal-card JSX in Day and Week with shared components that produce identical DOM, aria, data attributes and classes.
- **Dependencies:** Phase 6 completed.
- **Exit Deliverable:** `src/renderer/components/meal-plan/SlotParts.tsx` (to be created) exporting `SlotEmpty` and `SlotMealCard`.

### Tasks
- [ ] 1. Create `SlotParts.tsx` (imports `styles` from `./meal-plan.module.css`) with `type SlotDrag = ReturnType<typeof useSlotDrag>`.
  - `SlotEmpty` props: `{ drag: SlotDrag; targetKey: string; slotDate: Date; slotType: CalendarMealType; className: string; onAdd: () => void; clearInsertAfterOnLeave?: boolean }` (`clearInsertAfterOnLeave` defaults false; Week passes true). Day passes `styles.timelineEmptySlot`; Week passes `styles.weekSlotEmpty`.
    - When `drag.draggedPayload` is truthy: render `<div className={`${className} ${active ? styles.slotDropTarget : ""}`} {...drag.getSlotContainerDropProps({...})}><span className={styles.slotDropHint}>Drop here</span></div>`. `active` means `drag.dropTargetKey === targetKey`.
    - Otherwise: `<button type="button" className={`${className} ${styles.emptySlotButton} ${active ? styles.slotDropTarget : ""}`} onClick={onAdd} {...drag.getSlotEmptyButtonDropProps({...})}><span className={styles.btnAddSlot}>+ Add</span></button>`.
  - `SlotMealCard` props: `{ drag: SlotDrag; meal: EditableMeal; targetKey: string; typeColor: string; className: string; nameClassName: string; subTypeClassName: string; notesClassName: string; includeMealIdAttribute: boolean; onEdit: (meal: EditableMeal) => void }`. It renders only the card `<button>`:
    - `className` = ``${className} ${drag.draggedMealId === meal.id ? styles.mealCardDragging : ""} ${drag.draggedSlotMealIds?.has(meal.id ?? "") ? styles.slotMealInDraggedGroup : ""} ${drag.dropTargetKey === targetKey ? styles.slotDropTarget : ""}``.
    - Attributes: `data-meal-plan-drag-source="calendar-meal"`, `data-meal-id={meal.id}` only when `includeMealIdAttribute`, `draggable={drag.canStartDrag}`, `onClick={() => onEdit(meal)}`, `onDragEnd={drag.scheduleClearDragState}`, `onDragStart={(event) => drag.onDragStartMeal(event, meal)}`, `{...drag.getMealDropProps({ meal, targetKey })}`, `style={{ "--meal-type-color": typeColor } as CSSProperties}`, `type="button"`.
    - Children: name span; sub-type span (inline `color: meal.mealSubTypeDefinition.color`) when present; notes span when `meal.notes` is truthy.
- [ ] 2. DayView uses `SlotEmpty` for both empty-slot branches and `SlotMealCard` with `className={styles.timelineMealCard}`, `nameClassName={styles.timelineMealName}`, `subTypeClassName={styles.timelineMealSubType}`, `notesClassName={styles.timelineMealNotes}`, `includeMealIdAttribute={false}`, `typeColor={typeConfig.dot}`. The `key` stays `getMealRenderKey(meal)` on the `SlotMealCard` element.
- [ ] 3. WeekView uses `SlotEmpty` with `className={styles.weekSlotEmpty}`, `clearInsertAfterOnLeave` set. WeekView keeps its own `weekMealCardShell` wrapper, the insert caret element (`data-week-insert-caret`) and `DuplicateMealAction`. Inside the wrapper it uses `SlotMealCard` with `className` = ``${styles.weekSlotMealCard} ${hasSubType ? styles.weekSlotMealCardHasSubType : ""} ${hasNotes ? styles.weekSlotMealCardHasNotes : ""} ${isTitleOnly ? styles.weekSlotMealCardTitleOnly : ""}``, `nameClassName={styles.weekChipName}`, `subTypeClassName={styles.weekMealSubType}`, `notesClassName={styles.weekMealNotes}`, `includeMealIdAttribute={true}`. Do not move `DuplicateMealAction` (D19).
- [ ] 4. Resulting DOM must match the old DOM token-for-token (class order and whitespace may differ; aria, `data-*` and the class token set may not).
- [ ] 5. Add `SlotParts.test.tsx` (to be created; jsdom) rendering `SlotEmpty` and `SlotMealCard` with a stub `drag` object (cast) to assert: drop-hint vs button branch, `data-meal-id` only when requested, `draggable` follows `canStartDrag`, the three state classes toggle.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| Shared components behave as specified | Mandatory | `npx vitest run src/renderer/components/meal-plan/SlotParts.test.tsx` exits 0 | PENDING |
| Day/Week/Month DOM, aria and drag behavior unchanged | Mandatory | `npx vitest run src/renderer/components/meal-plan/WeekViewDragNav.test.tsx src/renderer/components/meal-plan/DragPromptPaths.test.tsx src/renderer/components/meal-plan/ProfileViews.test.tsx src/renderer/components/meal-plan/SlotCharacterization.test.tsx` exits 0 | PENDING |
| Empty-slot and meal-card JSX exist once | Mandatory | `git grep -n "slotDropHint\|styles.btnAddSlot\|data-meal-plan-drag-source" -- src/renderer/components/meal-plan ":(exclude)*.test.tsx" ":(exclude)*.css"` prints lines only in `SlotParts.tsx` (the `btnAddSlot` use inside the actions row added in Phase 8 is allowed in `SlotParts.tsx` too) | PENDING |
| CSS guard still passes (no undefined `styles.X`) | Mandatory | `npx vitest run src/renderer/components/meal-plan/meal-plan-css-classes.test.ts` exits 0 | PENDING |
| Standard Gate | Mandatory | `npm test; npm run lint; npm run build:web` all exit 0 | PENDING |
| Forbidden paths untouched | Mandatory | `git status --short` shows no `MealBankSidecar*`, `meal-plan.module.css`, or `docs/plans/` path outside `docs/plans/meal-plan-slot-cleanup/` | PENDING |
| **Manual Validation:** visual smoke on Day and Week at both viewports (cards, empty slots, drop hint, insert caret, sub-type and notes layouts) | Optional | User runs `npm run dev` and attests; owner: user | PENDING |

### Scope & Diff Guardrails
- Allowed edits: new `SlotParts.tsx`, new `SlotParts.test.tsx`, `DayView.tsx`, `WeekView.tsx`.
- No new CSS classes; no edits to `meal-plan.module.css`. Day must not gain Duplicate or the meal drag preview.
- Do not edit Meal Bank files or other plans.

### UI Validation
- **Viewport(s):** 1280x800 and 375x812.
- **Interactions/states:** Day and Week with: an empty slot (+ Add), empty slot while dragging (Drop here), a slot with 1 meal, a slot with 2+ meals including meals with and without sub-type and notes (title-only, sub-type, notes layouts), a muted profile day, an unavailable Week cell.
- **Requested measurements:** None.
- **Preview limitations/fallbacks:** A built-in browser run is not claimed. The user performs the visual smoke check.

### Phase Record
- **Artifacts created/modified:** [Implementer fills.]
- **Decisions/deviations:** [None, or link.]
- **Next-phase context:** Phase 8 shares the slot actions row.

## Phase 8: Shared SlotActionsRow
- **Status:** NOT_STARTED
- **Objective:** One component renders the actions row (Add, Manage, optional overflow trigger, Drag handle) for both views, preserving each view's current differences.
- **Dependencies:** Phase 7 completed.
- **Exit Deliverable:** `SlotActionsRow` exported from `SlotParts.tsx`; Day and Week render it.

### Tasks
- [ ] 1. Add to `SlotParts.tsx` `SlotActionsRow` with props `{ drag: SlotDrag; slotMeals: EditableMeal[]; slotDate: Date; slotType: CalendarMealType; addVariant: "day-text" | "week-responsive"; desktopActionClassName?: string; onAdd: () => void; onOpenSlotManager: (date: Date, type: CalendarMealType) => void; overflow?: { isOpen: boolean; onToggle: (event: React.MouseEvent<HTMLButtonElement>) => void } }`. It renders `<div className={styles.slotActionsRow}>` containing, in this order:
  1. Add control, `disabled={Boolean(drag.draggedPayload) || drag.isApplyingDrop}`:
     - `"day-text"` (always): `<button className={styles.slotAddMoreBtn} type="button" onClick={onAdd}>+ Add</button>` (no aria-label, no `emptySlotButton`, no inner span).
     - `"week-responsive"` with `slotMeals.length >= 2`: a `Tooltip` around `<button aria-label={`Add ${slotType} meal`} className={`${styles.slotAddIconBtn} ${desktopActionClassName}`}>` containing `<Plus aria-hidden="true" size={18} weight="regular" />`, tooltip text `Add meal`.
     - `"week-responsive"` with `slotMeals.length < 2`: `<button aria-label={`Add ${slotType} meal`} className={`${styles.slotAddMoreBtn} ${styles.emptySlotButton}`}><span className={styles.btnAddSlot}>+ Add</span></button>`.
  2. When `slotMeals.length >= 2`: a `Tooltip` with the Manage button (`aria-label={`Manage ${slotType} meals`}`, class `styles.slotManageIconBtn` plus `desktopActionClassName` when given, same disabled rule, `onClick={() => onOpenSlotManager(slotDate, slotType)}`, `PencilSimple` with `className={styles.slotManageIcon}`, size 18, weight regular); tooltip `Manage meals`.
  3. When `overflow` is provided and `slotMeals.length >= 2`: a `Tooltip` with the overflow button (`aria-expanded={overflow.isOpen}`, `aria-haspopup="menu"`, `aria-label={`More actions for ${slotType} meals`}`, class `styles.slotOverflowBtn`, same disabled rule, `onClick={overflow.onToggle}`, `DotsThreeVertical` size 18); tooltip `More slot actions`.
  4. When `slotMeals.length >= 2`: a `Tooltip` with the drag-handle button (`aria-label={`Drag ${slotType} slot`}`, class `styles.slotDragHandleBtn`, `draggable={drag.canStartDrag}`, `onDragEnd={drag.scheduleClearDragState}`, `onDragStart={(event) => drag.onDragStartSlot(event, slotMeals, slotDate, slotType)}`, `DotsSixVertical` size 18); tooltip `Drag entire slot`.
- [ ] 2. DayView passes `addVariant="day-text"`, no `desktopActionClassName`, no `overflow`. WeekView passes `addVariant="week-responsive"`, `desktopActionClassName={styles.slotDesktopAction}`, `overflow={{ isOpen: slotActionMenu?.slotKey === emptyTargetKey, onToggle: (event) => openSlotActionMenu(event, day, type) }}`.
- [ ] 3. Preserve every aria-label, class and tooltip text above exactly (pinned by existing tests). Day must not gain the overflow button.
- [ ] 4. Extend `SlotParts.test.tsx` with `SlotActionsRow` cases: Day variant at 1 and 2 meals; Week variant at 1 and 2 meals; overflow aria attributes; disabled while dragging.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| Actions row cases are unit-tested | Mandatory | `npx vitest run src/renderer/components/meal-plan/SlotParts.test.tsx` exits 0 | PENDING |
| Day/Week behavior unchanged (Add, Manage, overflow menu, drag handle) | Mandatory | `npx vitest run src/renderer/components/meal-plan/DragPromptPaths.test.tsx src/renderer/components/meal-plan/ProfileViews.test.tsx src/renderer/components/meal-plan/WeekViewDragNav.test.tsx src/renderer/components/meal-plan/SlotCharacterization.test.tsx` exits 0 | PENDING |
| Actions row JSX exists once | Mandatory | `git grep -n "slotActionsRow\|slotDragHandleBtn\|slotManageIconBtn" -- src/renderer/components/meal-plan ":(exclude)*.test.tsx" ":(exclude)*.css"` prints lines only in `SlotParts.tsx` | PENDING |
| CSS guard passes | Mandatory | `npx vitest run src/renderer/components/meal-plan/meal-plan-css-classes.test.ts` exits 0 | PENDING |
| Standard Gate | Mandatory | `npm test; npm run lint; npm run build:web` all exit 0 | PENDING |
| Forbidden paths untouched | Mandatory | `git status --short` shows no `MealBankSidecar*`, `meal-plan.module.css`, or `docs/plans/` path outside `docs/plans/meal-plan-slot-cleanup/` | PENDING |
| **Manual Validation:** user checks Add, Manage, overflow menu and Drag handle at both viewports in Day and Week | Optional | User runs `npm run dev` and attests; owner: user | PENDING |

### Scope & Diff Guardrails
- Allowed edits: `SlotParts.tsx`, `SlotParts.test.tsx`, `DayView.tsx`, `WeekView.tsx`.
- No new CSS. Day keeps a text "+ Add" always, with no Duplicate and no overflow button (D10).
- Do not edit Meal Bank files or other plans.

### UI Validation
- **Viewport(s):** 1280x800 and 375x812.
- **Interactions/states:** Day and Week with 1-meal and 2+ meal slots; Add, Manage (opens slot manager), overflow menu (Week), Drag entire slot; controls disabled during an active drag.
- **Requested measurements:** None.
- **Preview limitations/fallbacks:** A built-in browser run is not claimed. The user performs the visual smoke check.

### Phase Record
- **Artifacts created/modified:** [Implementer fills.]
- **Decisions/deviations:** [None, or link.]
- **Next-phase context:** Phase 9 extracts Week's overflow menu code.

## Phase 9: Extract WeekView's slot overflow menu
- **Status:** NOT_STARTED
- **Objective:** Move the overflow-menu state, positioning, dismissal and portal out of WeekView into `SlotActionMenu.tsx`, reducing WeekView's mixed responsibilities. Behavior unchanged.
- **Dependencies:** Phase 8 completed.
- **Exit Deliverable:** `src/renderer/components/meal-plan/SlotActionMenu.tsx` (to be created) exporting `useSlotActionMenu` and `SlotActionMenu`.

### Tasks
- [ ] 1. Re-read in WeekView: the `SlotActionMenuState` type, `slotActionMenu`/`slotActionMenuPosition` state, `slotActionMenuRef`, `slotActionMenuFirstItemRef`, the `useLayoutEffect` that positions the menu, the `useEffect` that closes on outside `pointerdown` (capture) and `Escape`, the `useEffect(() => setSlotActionMenu(null), [date])`, `openSlotActionMenu`, and the `createPortal` block.
- [ ] 2. Create `SlotActionMenu.tsx`:
  - `useSlotActionMenu()` returns `{ menu, position, menuRef, firstItemRef, toggle(event, day, type), close }`. `toggle` keeps today's logic: key ``week-slot-${day.toISOString()}-${type}``; clicking the same slot again closes; the anchor is `event.currentTarget.getBoundingClientRect()`. Include the positioning layout effect (menu width fallback 176, height 104, padding 12, `top = anchor.bottom + 6`, clamped to the viewport; recompute on window `resize`; focus the first item after open) and the dismissal effect.
  - `SlotActionMenu` props: `{ menu; position; menuRef; firstItemRef; isApplyingDrop: boolean; onAddMeal: (day: Date, type: CalendarMealType) => void; onManage: (day: Date, type: CalendarMealType) => void }`. It renders the same `createPortal` content to `document.body`: `role="menu"`, `aria-label={`${menu.type} meal actions`}`, `className={styles.slotActionMenu}`, inline `left`/`top`, two `role="menuitem"` buttons (`Add meal` with `Plus` size 17, then `Manage meals` with `PencilSimple` size 17) with class `styles.slotActionMenuItem`, `disabled={isApplyingDrop}`; each action calls the handler then `close`. The portal renders only when `typeof document !== "undefined"`.
- [ ] 3. WeekView uses the hook and component. WeekView's `onAddMeal` handler for the menu resolves the day's types with `getMealTypeProfileContext(menu.day, mealTypeProfiles).mealTypes` and calls `onAddMeal(createEmptyMealForSlot(menu.day, menu.type, menuTypes))`. The `useEffect` that closes the menu on `date` change stays in WeekView and calls `close()`. The Phase 6 `onClear` and `onSlotDragStart` options call the hook's `close`. Call `useSlotActionMenu()` before `useSlotDrag`.
- [ ] 4. Do not change any aria-label, role, class or text. Do not extract auto-scroll or edge-flip code (not slot code; decided against because it is outside the stated scope).

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| Overflow menu behavior unchanged (open, Add, Manage, Escape, outside pointer) | Mandatory | `npx vitest run src/renderer/components/meal-plan/DragPromptPaths.test.tsx src/renderer/components/meal-plan/ProfileViews.test.tsx src/renderer/components/meal-plan/WeekViewDragNav.test.tsx` exits 0 | PENDING |
| Menu code leaves WeekView | Mandatory | `git grep -n "slotActionMenuRef\|createPortal\|slotActionMenuFirstItemRef" -- src/renderer/components/meal-plan/WeekView.tsx` prints nothing | PENDING |
| WeekView is smaller | Mandatory | `git diff --numstat -- src/renderer/components/meal-plan/WeekView.tsx` shows removed lines > added lines; record both numbers | PENDING |
| CSS guard passes | Mandatory | `npx vitest run src/renderer/components/meal-plan/meal-plan-css-classes.test.ts` exits 0 | PENDING |
| Standard Gate | Mandatory | `npm test; npm run lint; npm run build:web` all exit 0 | PENDING |
| Forbidden paths untouched | Mandatory | `git status --short` shows no `MealBankSidecar*`, `meal-plan.module.css`, or `docs/plans/` path outside `docs/plans/meal-plan-slot-cleanup/` | PENDING |
| **Manual Validation:** user opens the overflow menu near the viewport edge at 375x812 and 1280x800, uses Add meal and Manage meals, dismisses with Escape and an outside click | Optional | User runs `npm run dev` and attests; owner: user | PENDING |

### Scope & Diff Guardrails
- Allowed edits: new `SlotActionMenu.tsx`, `WeekView.tsx` (and a new `SlotActionMenu.test.tsx` only if no existing test already covers a behavior you moved).
- No CSS changes. Do not edit Meal Bank files or other plans.

### UI Validation
- **Viewport(s):** 1280x800 and 375x812.
- **Interactions/states:** Week overflow menu: open, positions within viewport, focus lands on the first item, Add meal, Manage meals, Escape, outside click, closes on week change and when a drag starts.
- **Requested measurements:** None.
- **Preview limitations/fallbacks:** A built-in browser run is not claimed. The user performs the visual smoke check.

### Phase Record
- **Artifacts created/modified:** [Implementer fills.]
- **Decisions/deviations:** [None, or link.]
- **Next-phase context:** Phases 10-11 consolidate page-level payload building and drop branches.

## Phase 10: One meal payload builder for the six handlers (page level)
- **Status:** NOT_STARTED
- **Objective:** Replace the repeated "meal content fields" and "snapshot" literals in the page's meal handlers with two helpers. Request bodies and recorded snapshots must be byte-for-byte equal to today's. This phase is not strictly slot code but is part of the approved approach (see the open decision in the notes).
- **Dependencies:** Phase 9 completed. The Meal Bank drawer work (already landed per Phase 1) touches some of these handlers, so re-read them in their current state.
- **Exit Deliverable:** `src/renderer/lib/meal-payload.ts` (to be created) used by `onSaveMeal`, `saveBankMeal`, `buildBankMealDraftFromRecipe`/`addBankMealFromRecipe`, `duplicateBankMeal`, `handleDuplicateMeal`, `createMealFromSnapshot`, and the three delete snapshots (`deleteBankMeal`, `onDeleteMeal`, `onConfirmTrashDelete`).

### Tasks
- [ ] 1. Characterize first. Extend `meal-plan.slot-drop.test.tsx` or create `meal-plan.payloads.test.tsx` (to be created, same mocking pattern). For each handler that can be reached through a mocked child's props, capture the exact JSON body sent via `fetchJson`/`createMeal` and the exact `recordAction` argument:
  - `onSaveMeal` (mocked `EditModal`'s save prop), `handleDuplicateMeal` (mocked `DuplicateMealModal`'s submit prop), `onDeleteMeal` (mocked `EditModal`'s delete prop) and the toast Undo that calls `createMealFromSnapshot`.
  - Bank handlers (`saveBankMeal`, `addBankMealFromRecipe`, `duplicateBankMeal`, `deleteBankMeal`) through props of a mocked `MealBankSidecar`. Read the page's `<MealBankSidecar ... />` JSX to learn the prop names; do not guess them.
  - If a handler cannot be reached from a test through child props, do NOT refactor that handler; record this in the Phase Record.
  - Run the tests on unmodified code; they must pass.
- [ ] 2. Create `src/renderer/lib/meal-payload.ts` with two pure functions:
  - `pickMealContentFields(meal)` returns `{ name, mealSubTypeDefinitionId: meal.mealSubTypeDefinitionId ?? null, ingredients, cuisine, instructions, servings, prepTime, cookTime, servingsOverride, recipeId }` (straight copies only; `notes` and `description` stay in each handler because the handlers normalize them differently: `|| null` in some, raw in others).
  - `toMealSnapshot(draft)` copies the snapshot-relevant fields from a request draft into the `MealSnapshot` shape (name, date, mealType, mealTypeDefinitionId, mealSubTypeDefinitionId, sortOrder, notes, ingredients, description, cuisine, instructions, servings, prepTime, cookTime, servingsOverride, recipeId), omitting photo fields and keeping undefined fields undefined. Unit-test both in `meal-payload.test.ts` (to be created).
- [ ] 3. In each reachable handler, build one draft object and use it for both the request body and the snapshot (for example `saveBankMeal`'s create branch builds `draft` once, calls `createMeal({ ...draft, ...photoMutationFields })`, and records `snapshot: toMealSnapshot(draft)`). Preserve per-handler differences exactly: raw vs `|| null` for `notes` and `description`; `[...array]` copies in delete snapshots; `sortOrder` sources (`(bankMeals.length + 1) * 10`, `response.data.sortOrder`, `snapshot.sortOrder`, none); presence or absence of `mealTypeDefinitionId` in snapshots.
- [ ] 4. Do not change the Meal Bank handler error handling or any drawer-plan behavior.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| Request bodies and recorded snapshots are unchanged | Mandatory | The payload characterization tests written in Task 1 pass both before and after the refactor: `npx vitest run src/renderer/pages` exits 0 | PENDING |
| Helper unit tests | Mandatory | `npx vitest run src/renderer/lib/meal-payload.test.ts` exits 0 | PENDING |
| The handlers share the helpers | Mandatory | `git grep -c "pickMealContentFields\|toMealSnapshot" -- src/renderer/pages/meal-plan.tsx` prints a count >= the number of refactored handlers recorded in the Phase Record; `git grep -n "servingsOverride: " -- src/renderer/pages/meal-plan.tsx` shows fewer lines than before (record before and after counts) | PENDING |
| Unreachable handlers are listed | Mandatory | Phase Record names every handler left unrefactored and why (or states none) | PENDING |
| Standard Gate | Mandatory | `npm test; npm run lint; npm run build:web` all exit 0 | PENDING |
| Forbidden paths untouched | Mandatory | `git status --short` shows no `MealBankSidecar*`, `meal-plan.module.css`, or `docs/plans/` path outside `docs/plans/meal-plan-slot-cleanup/` | PENDING |

### Scope & Diff Guardrails
- Allowed edits: `src/renderer/pages/meal-plan.tsx`, new `meal-payload.ts`/`meal-payload.test.ts`, new payload test file.
- Do not edit `MealBankSidecar.tsx`, `MealBankSidecar.test.tsx`, `meal-plan.module.css`, or other plans.
- No behavior change, no new error handling, no new API calls.

### Phase Record
- **Artifacts created/modified:** [Implementer fills.]
- **Decisions/deviations:** [None, or link.]
- **Next-phase context:** Phase 11 consolidates the drop-branch duplication.

## Phase 11: Consolidate drop branches in the page
- **Status:** NOT_STARTED
- **Objective:** Remove the duplicated bank-meal, dragged-meal lookup and slot-pair branches shared by `onDropPayload` and `applyDropIntentAction`, keeping each function's differing same-slot early-outs and popover behavior. Add clarifying comments for the `swap` naming mismatch without renaming anything.
- **Dependencies:** Phase 10 completed.
- **Exit Deliverable:** Three small helpers in the page used by both functions.

### Tasks
- [ ] 1. In `pages/meal-plan.tsx` add local helpers placed before `applyDropIntentAction`:
  - `dropBankMeal(payload, target)`: finds `bankMeals.find((meal) => meal.id === payload.mealId)`; returns if missing; `resolveDropTargetSlot(target, meals)`; returns if null; `await scheduleBankMeal(draggedMeal, targetSlot.date, targetSlot.type)`.
  - `resolveDraggedMeal(mealId, retained?)` = `retained ?? draggedMealRef.current ?? meals.find((meal) => meal.id === mealId)`. `onDropPayload` calls it without `retained`; `applyDropIntentAction` passes `retainedDraggedMeal`. Each call site keeps today's precedence.
  - `resolveSlotDrop(payload: slot payload, target)` returns `{ sourceSlot: { date: normalizeMealDate(new Date(payload.slotDate)), type: payload.slotType }, targetSlot }`, or null when the target slot cannot be resolved.
- [ ] 2. Use them in both functions. Keep these differences exactly:
  - `onDropPayload`: same-slot early-outs, the same-slot `onSwapMeals` shortcut, the `setPendingDropIntent` calls, and `applySlotAction("move", ...)` when the target slot is empty.
  - `applyDropIntentAction`: no same-slot early-out for slot targets (`onMoveMeal` has its own), `action === "swap"` -> `onSwapMeals`, else `insertMealIntoTargetSlot`, and slot payloads use `action === "swap" ? "swap" : "move"`.
- [ ] 3. Add comments (no renames; D15):
  - Above `onSwapMeals`: `// Despite the name: for two meals in the SAME slot this reorders (drops the dragged meal before/after the target); for meals in DIFFERENT slots it exchanges their slots.`
  - Above the `DropIntentPopover` usage in the page JSX: `// DropIntentPopover "swap" means: meal->meal exchanges the two meals' slots; slot->slot exchanges the two whole slots. "insert" means: move the dragged meal into the target slot at the drop position.`
- [ ] 4. Do not change the logic of `onMoveMeal`, `onSwapMeals`, `applySlotAction`, `insertMealIntoTargetSlot` here.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| Drop outcomes unchanged | Mandatory | `npx vitest run src/renderer/pages/meal-plan.slot-drop.test.tsx src/renderer/pages/meal-plan.conflict-flow.test.tsx` exits 0 | PENDING |
| Bank-meal branch exists once | Mandatory | `git grep -n "bankMeals.find((meal) => meal.id === payload.mealId)" -- src/renderer/pages/meal-plan.tsx` prints exactly 1 line | PENDING |
| Slot-pair resolution exists once | Mandatory | `git grep -n "new Date(payload.slotDate)" -- src/renderer/pages/meal-plan.tsx` prints exactly 1 line | PENDING |
| Public props and labels unchanged | Mandatory | `git grep -n "onSwapMeals" -- src/renderer` still lists the same definition and call sites; `npx vitest run src/renderer/components/meal-plan/DropIntentPopover.test.tsx` exits 0 | PENDING |
| Standard Gate | Mandatory | `npm test; npm run lint; npm run build:web` all exit 0 | PENDING |
| Forbidden paths untouched | Mandatory | `git status --short` shows no `MealBankSidecar*`, `meal-plan.module.css`, or `docs/plans/` path outside `docs/plans/meal-plan-slot-cleanup/` | PENDING |

### Scope & Diff Guardrails
- Allowed edits: `src/renderer/pages/meal-plan.tsx` only (and the plan file).
- Phase A ends here. Known bugs C1-C5 must still reproduce unchanged. Do not fix them.

### Phase Record
- **Artifacts created/modified:** [Implementer fills.]
- **Decisions/deviations:** [None, or link.]
- **Next-phase context:** Phase 12 adds comment-only FUTURE markers.

## Phase 12: FUTURE comments (comments only)
- **Status:** NOT_STARTED
- **Objective:** Add greppable `// FUTURE(<key>): ...` comments at the plug-in points for recurring meals, repeat-for-duration and the multi-meal event graph. Add no code.
- **Dependencies:** Phase 11 completed (the comments reference `SlotMealCard`, `use-slot-drag.ts`, `compareSlotMeals`, which Phases 4-8 create).
- **Exit Deliverable:** Comments exist for all three keys; the diff attributable to this phase adds only comment lines.

### Tasks
- [ ] 1. Before editing, record `git diff --numstat HEAD` in the Phase Record as the pre-phase baseline.
- [ ] 2. Comment format (D12): first line `// FUTURE(<key>): <text>`; continuation lines start with `//   `. Place each comment on its own lines directly above the named declaration, never inside JSX. Add each text exactly as written below. Anchor symbols were verified at draft time; if an anchor is missing, STOP and report.
- [ ] 3. `src/renderer/lib/calendar.ts`, above `createMealSlots`:
  - `// FUTURE(recurring-meals): recurring meals would expand a stored rule into per-date occurrences before slots are built here.`
  - `//   Constraints: each occurrence needs a stable meal id (undo MealSnapshot in use-meal-undo-redo.ts, grocery/prep source meal ids, SlotManagerModal and drag payloads all key on meal id); keep ordering through compareSlotMeals.`
  - `// FUTURE(repeat-for-duration): repeating a meal for a set duration would add N dated copies of one meal; it needs the same stable ids per copy and must keep slot order via sortOrder.`
- [ ] 4. `calendar.ts`, above `export type MealSlot`:
  - `// FUTURE(meal-event): a multi-meal "major event" (for example Christmas Dinner) would group dishes as a node graph: each dish a node whose steps are checkbox items, arrows connecting dishes to show order, and show/hide of dish details such as notes.`
  - `//   A slot would hold the event group; a slot is still identified only by (date, mealType) via isSameSlot. Do not add a slot entity without updating every consumer of createMealSlots.`
- [ ] 5. `src/renderer/components/meal-plan/SlotParts.tsx`, above `SlotMealCard`:
  - `// FUTURE(meal-event): this card is the plug-in point for a dish node (steps as checkboxes, show/hide details such as notes). Keep drag, aria and data-* attributes stable; they are pinned by WeekViewDragNav.test.tsx and DragPromptPaths.test.tsx.`
  - `// FUTURE(recurring-meals): a recurring occurrence would show a badge here and offer "this one" versus "whole series" when edited or dragged.`
- [ ] 6. `src/renderer/components/meal-plan/use-slot-drag.ts`, above `useSlotDrag`:
  - `// FUTURE(recurring-meals): dragging a recurring occurrence needs a payload variant for "this occurrence" versus "series"; MealPlanDragPayload is validated field by field in getMealPlanDragPayload (calendar.ts), so extend both together.`
  - `// FUTURE(meal-event): dish nodes inside an event would need their own drag payload kind; do not reuse the slot payload.`
- [ ] 7. `src/renderer/pages/meal-plan.tsx`, above `handleDuplicateMeal`:
  - `// FUTURE(repeat-for-duration): repeating a meal for N days would call createMeal once per date; it must record ONE undo step (use a composite action in use-meal-undo-redo.ts) and invalidate ["meals"] once.`
  - `// FUTURE(recurring-meals): occurrences created from a rule must not be duplicated by this handler as independent series.`
- [ ] 8. `src/renderer/components/meal-plan/use-meal-undo-redo.ts`, above `export type MealSnapshot`:
  - `// FUTURE(recurring-meals): any series or event fields added to a meal must be added here as OPTIONAL fields so existing undo/redo stack entries stay valid; rebindMealId must also remap any new meal-id references.`
  - `// FUTURE(repeat-for-duration): creating or deleting N copies must be a single undo step (composite action).`
  - `// FUTURE(meal-event): dish nodes, their step checkbox state and arrows are not in MealSnapshot; deleting and restoring an event meal would lose them unless they are snapshotted here.`
- [ ] 9. `src/main/server/services/meal-service.ts`, above `async createMeal(`:
  - `// FUTURE(recurring-meals): a recurrence rule would be stored or materialized here.`
  - `//   Constraints: any new Meal column needs prisma/schema.prisma, the raw-SQL bootstrap in src/main/server/lib/schema.ts (and possibly rebuildMealTable); new fields must be optional or defaulted so MealArchiveRecordSchema (strict) can still import older .lrb archives; publish changes through publishCommittedChange (change-event-bus.ts).`
  - `// FUTURE(repeat-for-duration): creating N dated copies should happen in one transaction with one bulk change event.`
  - `// FUTURE(meal-event): dish nodes, steps and arrows need new tables plus bootstrap SQL in schema.ts; they are also not exported by menu-export.ts or imported by MealArchiveRecordSchema until added there.`
- [ ] 10. `meal-service.ts`, above `async getPlanningWindowStats(`:
  - `// FUTURE(recurring-meals): stats count meal rows in the window; materialized occurrences count once per date, but an unmaterialized rule would be missed here.`
  - `// FUTURE(repeat-for-duration): N copies of one meal are N rows and N counts.`
- [ ] 11. `src/main/server/lib/schema.ts`, above `async function rebuildMealTable`:
  - `// FUTURE(recurring-meals): new Meal columns (recurrence rule, series id) must be added to prisma/schema.prisma AND to the CREATE/ALTER SQL in this file, and rebuildMealTable must carry them across the rebuild or the data is lost.`
  - `// FUTURE(repeat-for-duration): a duration end date or series id is also a new Meal column with the same requirement.`
  - `// FUTURE(meal-event): dish-graph tables (dishes, steps, arrows) are new tables created by bootstrap SQL here, not Meal columns.`
- [ ] 12. `src/shared/schemas/data-management-schemas.ts`, above `export const MealArchiveRecordSchema`:
  - `// FUTURE(recurring-meals): this schema is .strict(). Any new Meal field must be optional or defaulted here so older .lrb archives still import, and exports must include it.`
  - `// FUTURE(repeat-for-duration): same constraint for a series id or end date.`
  - `// FUTURE(meal-event): dish-graph records need their own optional archive sections; do not make them required.`
- [ ] 13. `src/shared/menu-export.ts`, above `export type MenuMeal`:
  - `// FUTURE(recurring-meals): menu/print export lists meals per day; decide whether occurrences appear as separate entries (each needs a unique id) before adding recurrence.`
  - `// FUTURE(meal-event): an event menu would list dishes in graph order; MenuMeal has no ordering beyond mealTypeSortOrder.`
- [ ] 14. `src/main/server/services/grocery-service.ts`, above the row type containing `sourceMealIdsJson`; and `src/main/server/services/prep-list-service.ts`, above the row type containing `sourceMealIdsJson`:
  - grocery-service: `// FUTURE(recurring-meals): grocery lists record source meals by id (sourceMealIdsJson); occurrences must have real meal ids to be included.` and `// FUTURE(meal-event): dish step checkboxes are not ingredients; do not double count ingredients shared between dishes.`
  - prep-list-service: `// FUTURE(repeat-for-duration): prep lists key on meal ids (sourceMealIds); N copies of one meal would multiply prep quantities unless intended.` and `// FUTURE(meal-event): event dishes with ordered steps would map onto prep steps; keep sourceMode semantics intact.`
- [ ] 15. `src/main/server/services/change-event-bus.ts`, above `export type ChangeEntity`:
  - `// FUTURE(recurring-meals): a new series entity needs a ChangeEntity member here, emits through the same bus, and renderer invalidation in src/renderer/lib/query-invalidation.ts.`
  - `// FUTURE(meal-event): dish-graph edits need a ChangeEntity member (or reuse "meal" with action "bulk").`
- [ ] 16. Do NOT edit `prisma/schema.prisma` (the schema note lives in `schema.ts`). Do NOT edit docs. Optional (not required): a one-line note about the `FUTURE(` convention in `docs/developer-guide.md` section 6, only if the user approves.
- [ ] 17. After editing, run `git diff --numstat HEAD` again and compare to the baseline.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| All three keys exist | Mandatory | `git grep -n "FUTURE(recurring-meals)" -- src` , `git grep -n "FUTURE(repeat-for-duration)" -- src` and `git grep -n "FUTURE(meal-event)" -- src` each print at least 1 line | PENDING |
| Every FUTURE line is a comment | Mandatory | `git grep -n "FUTURE(" -- src` output contains no line whose content (after `path:line:`) does not start with optional whitespace then `//` | PENDING |
| Each placement from Tasks 3-15 exists | Mandatory | `git grep -c "FUTURE(" -- src/renderer/lib/calendar.ts src/renderer/components/meal-plan/SlotParts.tsx src/renderer/components/meal-plan/use-slot-drag.ts src/renderer/pages/meal-plan.tsx src/renderer/components/meal-plan/use-meal-undo-redo.ts src/main/server/services/meal-service.ts src/main/server/lib/schema.ts src/shared/schemas/data-management-schemas.ts src/shared/menu-export.ts src/main/server/services/grocery-service.ts src/main/server/services/prep-list-service.ts src/main/server/services/change-event-bus.ts` shows every file with count >= 1 | PENDING |
| This phase added only comment lines | Mandatory | Compare `git diff --numstat HEAD` before and after: removed-line counts are identical per file, and the added-line delta per file equals the number of comment lines added in that file (listed in the Phase Record). Validator reviews `git diff -U0 HEAD` hunks attributable to this phase and confirms each added line begins with `//` | PENDING |
| No feature code, schema, dependency or API added | Mandatory | `git status --short` shows no change to `prisma/schema.prisma`, `package.json`, `package-lock.json`, or any route file in this phase | PENDING |
| Standard Gate | Mandatory | `npm test; npm run lint; npm run build:web` all exit 0 | PENDING |
| Forbidden paths untouched | Mandatory | `git status --short` shows no `MealBankSidecar*`, `meal-plan.module.css`, or `docs/plans/` path outside `docs/plans/meal-plan-slot-cleanup/` | PENDING |

### Scope & Diff Guardrails
- Comment lines only. No whitespace-only reformatting, no import changes, no renames.
- Do not implement any future feature (D16, D17).

### Phase Record
- **Artifacts created/modified:** [Implementer fills with each file and the count of comment lines added.]
- **Decisions/deviations:** [None, or link.]
- **Next-phase context:** Phases 13-17 are Phase C (bug fixes). Each starts by writing a failing test that reproduces the bug, then fixes it. They intentionally change behavior, so tests tagged "changes in Phase N" from Phase 2 are updated in place.

## Phase 13: C5 - page slot order derives from the shared sorted helper
- **Status:** NOT_STARTED
- **Objective:** Make the page's ordered-slot view sorted by `sortOrder` then id, so the cache order can no longer differ from the displayed order.
- **Dependencies:** Phase 12 completed.
- **Exit Deliverable:** `getOrderedSlotMeals` returns sorted meals.

### Tasks
- [ ] 1. Add a failing test to `meal-plan.slot-drop.test.tsx` named "[C5] reorder uses displayed order when cache order differs": the `/api/meals?` mock returns the breakfast meals in the order `m2` (20), `m1` (10), `m3` (30). Drop `m3` on `{ kind: "meal", mealId: "m1", insertAfter: false }`. Expect `reorderSlotMeals` called with `["m3","m1","m2"]` and `recordAction` called with `previousOrderedIds: ["m1","m2","m3"]`. Run it against the current code and record that it FAILS (record the failing output).
- [ ] 2. In `pages/meal-plan.tsx` change the local wrapper `getOrderedSlotMeals` to call `getSortedSlotMeals` and delete the Phase 4 "Unsorted on purpose" comment.
- [ ] 3. Run the test; it must pass. Run the whole page test suite.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| The C5 test failed before the fix | Mandatory | Failing output of `npx vitest run src/renderer/pages/meal-plan.slot-drop.test.tsx -t "C5"` recorded before Task 2 | PENDING |
| The C5 test passes after the fix | Mandatory | `npx vitest run src/renderer/pages/meal-plan.slot-drop.test.tsx` exits 0 | PENDING |
| No unsorted slot filter remains in the page | Mandatory | `git grep -n "filterSlotMeals" -- src/renderer/pages/meal-plan.tsx` prints nothing | PENDING |
| Standard Gate | Mandatory | `npm test; npm run lint; npm run build:web` all exit 0 | PENDING |
| Forbidden paths untouched | Mandatory | `git status --short` shows no `MealBankSidecar*`, `meal-plan.module.css`, or `docs/plans/` path outside `docs/plans/meal-plan-slot-cleanup/` | PENDING |

### Scope & Diff Guardrails
- Allowed edits: `pages/meal-plan.tsx` and `meal-plan.slot-drop.test.tsx`. Do not touch undo, server or other bug areas in this phase.

### Phase Record
- **Artifacts created/modified:** [Implementer fills.]
- **Decisions/deviations:** [None, or link. If D8 was deferred in Phase 4, apply it here and log it.]
- **Next-phase context:** Phase 14 fixes where a moved or swapped meal lands in its new slot (server and renderer).

## Phase 14: C1 - cross-slot move and swap assign a defined sortOrder (D3, D4)
- **Status:** NOT_STARTED
- **Objective:** A single-meal move to another slot lands at the END of the target slot (server-side, D3). A single-meal cross-slot swap exchanges the two meals' `sortOrder` values (D4). Today `patchMeal` sends only date/mealType/mealTypeDefinitionId, so `sortOrder` is left unchanged and may tie.
- **Dependencies:** Phase 13 completed.
- **Exit Deliverable:** `MealService.updateMeal` appends on slot change; the renderer sends exchanged `sortOrder` values on swap and optimistic caches match.

### Tasks
- [ ] 1. Write failing server tests first in `src/main/server/services/meal-service.reorder.test.ts` as a new `describe("MealService.updateMeal slot moves")`, reusing that file's mocks (`prismaMock.meal.findUnique`, `update`, `aggregate`). Have `findUnique` return `{ id, photoPath: null, photoDataUrl: null, recipeId: null, date: <Date>, mealType: "DINNER" }`. Read `updateMeal` and the file's existing tests first to learn what other mocks are needed (`mealTypeDefinition.findUnique`, `syncState`). Cases:
  - Date changes to another day, no `sortOrder` in input, `aggregate` returns `_max.sortOrder = 30`: expect `prismaMock.meal.update` data to contain `sortOrder: 40`.
  - Meal type changes on the same day with no `sortOrder`: same append behavior.
  - Date and mealType unchanged, no `sortOrder`: `update` data has NO `sortOrder` key and `aggregate` is not called.
  - An explicit `sortOrder` in input: used as-is and `aggregate` not called.
  - Moving to the bank (`date: null`) with no `sortOrder`: no `sortOrder` key and no `aggregate` call.
  Run them and record that the append cases FAIL.
- [ ] 2. In `src/main/server/services/meal-service.ts` `updateMeal`:
  - Extend the `findUnique` `select` with `date: true` and `mealType: true`.
  - After computing `normalizedDate` and `mealTypeFields`, compute `nextDate = normalizedDate !== undefined ? normalizedDate : currentMeal.date`, `nextType = mealTypeFields.mealType ?? currentMeal.mealType`.
  - Compute `slotChanged = nextDate !== null && (currentMeal.date === null || nextDate.getTime() !== currentMeal.date.getTime() || nextType !== currentMeal.mealType)`.
  - When `input.sortOrder === undefined && slotChanged`, set a local `appendedSortOrder = await this.getNextSortOrder(prisma, nextDate, nextType)` and write it into the update data; otherwise keep the existing `input.sortOrder` rule.
  - Existing tests that call `updateMeal` (`meal-service.last-made.test.ts`) may need an `aggregate` mock if they change the date; adjust those mocks minimally if (and only if) `npm test` shows they now fail.
- [ ] 3. Write failing renderer tests (update the Phase 2 tests tagged "changes in Phase 14"):
  - Slot-target move: the PATCH body still has NO `sortOrder` key (the server appends) and `recordAction` is `move` (no change here; Phase 15 extends the record).
  - Cross-slot Swap: the two PATCH bodies must contain `sortOrder` values exchanged: `m1` receives `l1`'s `sortOrder`, `l1` receives `m1`'s. Change the fixtures so the two meals have different `sortOrder`s (for example `m1` 20, `l1` 10) so the exchange is observable. Update the tag text to "C1/D4".
  - Add a unit test for the new calendar helper `getNextSlotSortOrder(meals, date, type)` (max `sortOrder` of meals in the slot + 10, or 10 when empty) in `calendar.test.ts`.
  - Record that the Swap test FAILS before the fix.
- [ ] 4. Add `getNextSlotSortOrder` to `calendar.ts` (uses `filterSlotMeals`). In `pages/meal-plan.tsx`:
  - Change `patchMeal`'s `changes` type to `Partial<Pick<EditableMeal, "date" | "type">> & { sortOrder?: number }`; include `payload.sortOrder` only when provided; return the parsed response (`CalendarMeal`) instead of nothing.
  - In `onMoveMeal` optimistic cache update, set `sortOrder: getNextSlotSortOrder(current, normalizedTargetDate, targetType)` on the moved meal (the server value replaces it after invalidation). Do not send `sortOrder` in the PATCH.
  - In the cross-slot branch of `onSwapMeals`, send `sortOrder: targetMeal.sortOrder` for the dragged meal and `sortOrder: draggedMeal.sortOrder` for the target meal, and set the same values in the optimistic cache.
- [ ] 5. Run all new and updated tests; they must pass. Run the whole suite.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| Server append tests failed before the fix | Mandatory | Failing output of `npx vitest run src/main/server/services/meal-service.reorder.test.ts -t "slot moves"` recorded before Task 2 | PENDING |
| Server: slot change appends; unchanged slot, explicit sortOrder and bank moves do not | Mandatory | `npx vitest run src/main/server/services/meal-service.reorder.test.ts src/main/server/services/meal-service.last-made.test.ts` exits 0 | PENDING |
| Renderer: swap exchanges sortOrder; move sends no sortOrder | Mandatory | `npx vitest run src/renderer/pages/meal-plan.slot-drop.test.tsx` exits 0 (swap test failed before Task 4, recorded) | PENDING |
| Helper unit test | Mandatory | `npx vitest run src/renderer/lib/calendar.test.ts` exits 0 | PENDING |
| Standard Gate | Mandatory | `npm test; npm run lint; npm run build:web` all exit 0 | PENDING |
| Forbidden paths untouched | Mandatory | `git status --short` shows no `MealBankSidecar*`, `meal-plan.module.css`, or `docs/plans/` path outside `docs/plans/meal-plan-slot-cleanup/` | PENDING |
| **Manual Validation:** user moves a meal into a slot that already holds 2+ meals and swaps two meals across slots; confirms the moved meal appears last and swapped meals keep each other's position | Optional | User runs `npm run dev` and attests; owner: user | PENDING |

### Scope & Diff Guardrails
- Allowed edits: `meal-service.ts`, `meal-service.reorder.test.ts` (and `meal-service.last-made.test.ts` only if needed), `calendar.ts`, `calendar.test.ts`, `pages/meal-plan.tsx`, `meal-plan.slot-drop.test.tsx`.
- No schema change, no route change, no API shape change. Do not touch undo code here (Phase 15).
- Edit-modal saves that change date or type also append (consequence of D3); do not special-case them.
- Do not edit Meal Bank files or other plans.

### Phase Record
- **Artifacts created/modified:** [Implementer fills.]
- **Decisions/deviations:** [None, or link.]
- **Next-phase context:** Phase 15 makes undo/redo restore the full state of moved and swapped meals, using `patchMeal`'s new return value for the server-assigned `sortOrder`.

## Phase 15: C2 - undo/redo of move and swap restores full state (D5)
- **Status:** NOT_STARTED
- **Objective:** Undo/redo of `move` and `swap` restores date, mealType, mealTypeDefinitionId and sortOrder, not just date/mealType. Existing stack entries and the `bank-transfer` behavior stay valid.
- **Dependencies:** Phase 14 completed.
- **Exit Deliverable:** Exported `undoReversibleAction` and `redoReversibleAction` in `use-meal-undo-redo.ts`; extended `MoveAction`/`SwapAction`.

### Tasks
- [ ] 1. Write failing tests first in `use-meal-undo-redo.test.ts`, mocking `@/lib/api` (`vi.mock("@/lib/api", () => ({ fetchJson: mocks.fetchJson }))`, hoisted mock). Test the new exported helpers:
  - `undoReversibleAction` for a `move` with `fromMealTypeDefinitionId: "def-a"`, `fromSortOrder: 20`: the PATCH body includes `date`, `mealType`, `mealTypeDefinitionId: "def-a"`, `sortOrder: 20`. `redoReversibleAction` uses the `to*` values.
  - A `move` in the OLD shape (no new fields) sends only `date` and `mealType` (backward compatible).
  - `swap` undo restores each meal's own pre-action state; `swap` redo gives meal1 meal2's state and vice versa, including `sortOrder` (consistent with D4).
  - Existing `bank-transfer` body unchanged.
  - Record that the new-shape tests FAIL before the implementation (the helpers do not exist yet).
- [ ] 2. In `use-meal-undo-redo.ts`:
  - Add optional fields. `MoveAction`: `fromMealTypeDefinitionId?: string | null`, `fromSortOrder?: number`, `toMealTypeDefinitionId?: string | null`, `toSortOrder?: number`. `SwapAction`: `meal1MealTypeDefinitionId?: string | null`, `meal1SortOrder?: number`, `meal2MealTypeDefinitionId?: string | null`, `meal2SortOrder?: number` (each describes that meal's PRE-action state, matching how `meal1Date`/`meal1Type` already work).
  - Create exported `undoReversibleAction(action)` and `redoReversibleAction(action)` that handle the types `move`, `swap`, `reorder`, `bank-transfer` using the existing `patchMealApi` / `reorderSlotMealsApi`. Include `mealTypeDefinitionId` / `sortOrder` in the PATCH body only when the field is not `undefined`.
  - Make the `undo` and `redo` switch cases for those four types call the helpers, then push to the opposite stack exactly as today. Leave the `add` and `delete` cases untouched.
- [ ] 3. In `pages/meal-plan.tsx`:
  - `onMoveMeal`: keep the PATCH response (Phase 14's `patchMeal` return) as `updated`. Record `fromMealTypeDefinitionId: meal.mealTypeDefinitionId`, `fromSortOrder: meal.sortOrder`, `toMealTypeDefinitionId: targetDefinition?.id ?? null`, and `toSortOrder: updated.sortOrder` only when `updated.sortOrder` is a number.
  - `onSwapMeals` cross-slot branch: record `meal1MealTypeDefinitionId`/`meal1SortOrder` from `draggedMeal` and `meal2MealTypeDefinitionId`/`meal2SortOrder` from `targetMeal` (their pre-action values).
  - Update the Phase 2 page tests to assert the extended `recordAction` payloads.
- [ ] 4. Update `rebindMealId` only if you add a new meal-id reference (none here). Run all tests.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| New-shape tests failed before the fix | Mandatory | Failing output of `npx vitest run src/renderer/components/meal-plan/use-meal-undo-redo.test.ts` recorded before Task 2 | PENDING |
| Undo/redo restore full state; old shape unchanged | Mandatory | `npx vitest run src/renderer/components/meal-plan/use-meal-undo-redo.test.ts` exits 0 | PENDING |
| Page records the extended payloads | Mandatory | `npx vitest run src/renderer/pages/meal-plan.slot-drop.test.tsx` exits 0 | PENDING |
| `bank-transfer` request bodies unchanged | Mandatory | The `bank-transfer` assertions in `use-meal-undo-redo.test.ts` and `meal-plan.slot-drop.test.tsx` pass | PENDING |
| Standard Gate | Mandatory | `npm test; npm run lint; npm run build:web` all exit 0 | PENDING |
| Forbidden paths untouched | Mandatory | `git status --short` shows no `MealBankSidecar*`, `meal-plan.module.css`, or `docs/plans/` path outside `docs/plans/meal-plan-slot-cleanup/` | PENDING |

### Scope & Diff Guardrails
- Allowed edits: `use-meal-undo-redo.ts`, `use-meal-undo-redo.test.ts`, `pages/meal-plan.tsx`, `meal-plan.slot-drop.test.tsx`.
- New fields are optional only. Do not change `bank-transfer` or the `add`/`delete` handling. Do not change `MealSnapshot`.

### Phase Record
- **Artifacts created/modified:** [Implementer fills.]
- **Decisions/deviations:** [None, or link.]
- **Next-phase context:** Phase 16 adds the `slot-batch` undo action. It extends `undoReversibleAction`/`redoReversibleAction` and the server response.

## Phase 16: C3 - slot-level move/swap is undoable (D6, D11)
- **Status:** NOT_STARTED
- **Objective:** Whole-slot move and swap record an undo action that restores the exact pre-action state of every affected meal in both slots. Today `applySlotAction` never calls `recordAction` and the hook has no such type.
- **Dependencies:** Phase 15 completed.
- **Exit Deliverable:** `slot-batch` undo action type; additive `affectedBefore`/`affectedAfter` fields on the slot-batch response.

### Tasks
- [ ] 1. Write failing tests first:
  - Server (`meal-service.reorder.test.ts`, in the existing `applySlotBatchAction` describe): the result of a `move` and of a `swap` includes `affectedBefore` and `affectedAfter`, arrays of `{ mealId, date (ISO string or null), mealType, mealTypeDefinitionId (or null), sortOrder }` for ALL meals of both slots. `affectedBefore` is built from the rows fetched before any update (`sourceMeals` then `targetMeals`); `affectedAfter` from `nextSourceMeals` then `nextTargetMeals`. The existing mock `findMany` call sequence must stay valid (no extra `findMany`).
  - Route (`src/main/server/routes/meals.slot-batch.test.ts`): update the existing success `toEqual` to include `affectedBefore` and `affectedAfter` passed through from the mocked service result.
  - Hook (`use-meal-undo-redo.test.ts`): `undoReversibleAction({ type: "slot-batch", before, after, summary })` issues one PATCH per `before` entry, sequentially, each body `{ date, mealType, mealTypeDefinitionId, sortOrder }`; `redoReversibleAction` uses `after`. Also `rebindMealId` remaps `mealId` inside `before` and `after`.
  - Page (`meal-plan.slot-drop.test.tsx`; update the two tests tagged "changes in Phase 16"): `applySlotBatchAction` mock resolves with `affectedBefore`/`affectedAfter`; expect `recordAction` called once with `type: "slot-batch"` and those arrays; the `applySlotBatchAction` mock is called as before.
  - Record that these FAIL before implementation.
- [ ] 2. Server: in `applySlotBatchAction`, build and return `affectedBefore` and `affectedAfter` alongside the existing fields (keep `movedCount`, `sourceMeals`, `targetMeals`). In `routes/meals.ts` slot-batch response `data`, add `affectedBefore: data.affectedBefore` and `affectedAfter: data.affectedAfter` (keep the existing four fields). Also return empty arrays from the `sameSlot` early return.
- [ ] 3. Renderer API: in `src/renderer/lib/api.ts` extend the `applySlotBatchAction` response type with `affectedBefore: SlotMealState[]` and `affectedAfter: SlotMealState[]`. Define `SlotMealState` once (`{ mealId: string; date: string | null; mealType: string; mealTypeDefinitionId: string | null; sortOrder: number }`) in `use-meal-undo-redo.ts`, export it, and import it from `api.ts` as a type.
- [ ] 4. Hook: add `SlotBatchAction = { type: "slot-batch"; before: SlotMealState[]; after: SlotMealState[]; summary: string }` to `MealUndoAction`. Add `slot-batch` to `undoReversibleAction`/`redoReversibleAction` (sequential `patchMealApi` per entry with explicit `sortOrder`, so a retry after a partial failure is idempotent) and to `rebindMealId`. Add the case to the `undo`/`redo` switches that call the helpers.
- [ ] 5. Page: in `applySlotAction`, capture the response of `applySlotBatchAction`; if `affectedBefore.length > 0` call `recordAction({ type: "slot-batch", before, after, summary })` with summary `Moved <n> meal(s)` for `move` and `Swapped slots` for `swap`. Keep the invalidate call.
- [ ] 6. Run all new and updated tests; they must pass.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| New tests failed before the fix | Mandatory | Failing output of the server, hook and page tests recorded before Task 2 | PENDING |
| Server returns before/after state | Mandatory | `npx vitest run src/main/server/services/meal-service.reorder.test.ts src/main/server/routes/meals.slot-batch.test.ts` exits 0 | PENDING |
| Slot-batch undo/redo restores exact state | Mandatory | `npx vitest run src/renderer/components/meal-plan/use-meal-undo-redo.test.ts` exits 0 | PENDING |
| Page records one `slot-batch` action for move and swap | Mandatory | `npx vitest run src/renderer/pages/meal-plan.slot-drop.test.tsx` exits 0 | PENDING |
| Existing response fields unchanged | Mandatory | The updated route test still asserts `action`, `sourceCount`, `targetCount`, `movedCount` | PENDING |
| Standard Gate | Mandatory | `npm test; npm run lint; npm run build:web` all exit 0 | PENDING |
| Forbidden paths untouched | Mandatory | `git status --short` shows no `MealBankSidecar*`, `meal-plan.module.css`, or `docs/plans/` path outside `docs/plans/meal-plan-slot-cleanup/` | PENDING |
| **Manual Validation:** user moves a whole slot onto an empty slot and swaps two occupied slots, then presses Undo and Redo and confirms the original and new orders return exactly, including across a week flip | Optional | User runs `npm run dev` and attests; owner: user | PENDING |

### Scope & Diff Guardrails
- Allowed edits: `meal-service.ts`, `routes/meals.ts`, `meal-service.reorder.test.ts`, `meals.slot-batch.test.ts`, `src/renderer/lib/api.ts`, `use-meal-undo-redo.ts` and its test, `pages/meal-plan.tsx`, `meal-plan.slot-drop.test.tsx`.
- The API change is additive and optional for old clients (D11). No schema change, no new dependency, no new endpoint.

### Phase Record
- **Artifacts created/modified:** [Implementer fills.]
- **Decisions/deviations:** D11 applied. [Link any deviation.]
- **Next-phase context:** Phase 17 makes "Insert here" a single undo step using a `composite` action built from the helpers.

## Phase 17: C4 - "Insert here" is one undo step (D7)
- **Status:** NOT_STARTED
- **Objective:** `insertMealIntoTargetSlot` (move into the target slot, then reorder) records ONE composite undo action. Today it records two (`move` then `reorder`).
- **Dependencies:** Phase 16 completed.
- **Exit Deliverable:** `composite` undo action; one `recordAction` call for Insert.

### Tasks
- [ ] 1. Write failing tests first:
  - Hook (`use-meal-undo-redo.test.ts`): `undoReversibleAction` for `{ type: "composite", actions: [moveAction, reorderAction], summary }` applies the sub-actions in REVERSE order (reorder undone first, then move); `redoReversibleAction` applies them in forward order. `rebindMealId` remaps ids inside composite members.
  - Page: update the test tagged "changes in Phase 17" so that after `Pick Insert` `recordAction` is called ONCE with `type: "composite"` and `actions` containing a `move` entry then a `reorder` entry. Keep the PATCH and reorder request assertions.
  - Record that they FAIL before implementation.
- [ ] 2. Hook: add `CompositeAction = { type: "composite"; actions: ReversibleMemberAction[]; summary: string }` where `ReversibleMemberAction` is `MoveAction | SwapAction | ReorderAction | BankTransferAction | SlotBatchAction` (never `composite`, `add` or `delete`). Add it to `MealUndoAction`, `undoReversibleAction`/`redoReversibleAction` (undo iterates last to first, redo first to last, each awaited) and `rebindMealId` (recurse into members). Add the `composite` case to the `undo`/`redo` switches.
- [ ] 3. Page: add an options argument `{ record?: boolean }` (default true) to `onMoveMeal` and `reorderMealsInSlot`. When `record` is false they perform the work and RETURN the action object they would have recorded (or null if nothing happened) instead of calling `recordAction`. `insertMealIntoTargetSlot` calls both with `record: false`, and if both returned actions it calls `recordAction({ type: "composite", actions: [moveAction, reorderAction], summary: `Inserted ${draggedMeal.name}` })`; if only the move happened it records the move action alone. All other callers keep the default (records as today).
- [ ] 4. Run all tests. Run `npm run check:changelog` and report the result (D9); add a changelog entry ONLY if it fails and only in the format the check requires.

### Outcome & Evidence Ledger
| Outcome / acceptance criterion | Check | Verification method | Result / evidence |
| --- | --- | --- | --- |
| New tests failed before the fix | Mandatory | Failing output recorded before Task 2 | PENDING |
| Composite undo/redo order | Mandatory | `npx vitest run src/renderer/components/meal-plan/use-meal-undo-redo.test.ts` exits 0 | PENDING |
| Insert records exactly one action | Mandatory | `npx vitest run src/renderer/pages/meal-plan.slot-drop.test.tsx` exits 0 (asserts `recordAction` called once with `type: "composite"`) | PENDING |
| Other drops still record as before (move, swap, reorder, slot-batch, bank-transfer) | Mandatory | The corresponding tests in `meal-plan.slot-drop.test.tsx` pass unchanged | PENDING |
| Changelog check reported (D9) | Mandatory | `npm run check:changelog` output recorded; entry added only if it failed | PENDING |
| Standard Gate | Mandatory | `npm test; npm run lint; npm run build:web` all exit 0 | PENDING |
| Forbidden paths untouched | Mandatory | `git status --short` shows no `MealBankSidecar*`, `meal-plan.module.css`, or `docs/plans/` path outside `docs/plans/meal-plan-slot-cleanup/` | PENDING |
| **Manual Validation:** user uses "Insert here" from the drop popover, presses Undo once, and confirms the meal returns to its original slot and position in one step; Redo reapplies it | Optional | User runs `npm run dev` and attests; owner: user | PENDING |

### Scope & Diff Guardrails
- Allowed edits: `use-meal-undo-redo.ts` and its test, `pages/meal-plan.tsx`, `meal-plan.slot-drop.test.tsx`.
- Composite members exclude `add` and `delete` (they rebind ids and touch both stacks).
- Do not edit Meal Bank files or other plans.

### Phase Record
- **Artifacts created/modified:** [Implementer fills.]
- **Decisions/deviations:** [None, or link.]
